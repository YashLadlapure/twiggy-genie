import { google } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV2 } from "@ai-sdk/provider";

type Candidate = { name: string; model: LanguageModelV2 };

/**
 * Free-tier models from every configured key, best first. Gemini has the best tool calling on the
 * free tier; each Gemini model has its own daily quota, so several are listed. LLM_MODEL puts one
 * model id (for the first configured provider) at the front.
 */
function candidates(): Candidate[] {
  const override = process.env.LLM_MODEL?.trim() || undefined;
  const list: Candidate[] = [];

  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const ids = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"];
    if (override) ids.unshift(override);
    for (const id of new Set(ids)) list.push({ name: `google/${id}`, model: google(id) as LanguageModelV2 });
  }
  if (process.env.GROQ_API_KEY) {
    const groq = createOpenAICompatible({ name: "groq", baseURL: "https://api.groq.com/openai/v1", apiKey: process.env.GROQ_API_KEY });
    const id = (!list.length && override) || "llama-3.3-70b-versatile";
    list.push({ name: `groq/${id}`, model: groq.chatModel(id) });
  }
  if (process.env.OPENROUTER_API_KEY) {
    const openrouter = createOpenAICompatible({ name: "openrouter", baseURL: "https://openrouter.ai/api/v1", apiKey: process.env.OPENROUTER_API_KEY });
    const id = (!list.length && override) || "meta-llama/llama-3.3-70b-instruct:free";
    list.push({ name: `openrouter/${id}`, model: openrouter.chatModel(id) });
  }
  return list;
}

/** Quota and overload errors: worth moving to the next model. Anything else is a real error. */
function isCapacityError(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string };
  return e?.statusCode === 429 || e?.statusCode === 503 || /quota|rate.?limit|resource.?exhausted|high demand|overloaded/i.test(e?.message ?? "");
}

const COOLDOWN_MS = 15 * 60_000;
const coolingUntil = new Map<string, number>();
/** How many model calls each model answered in this process (reported by the evals). */
export const modelCallsServed = new Map<string, number>();

async function firstAvailable<T>(chain: Candidate[], call: (m: LanguageModelV2) => PromiseLike<T>): Promise<T> {
  const now = Date.now();
  const ready = chain.filter((c) => (coolingUntil.get(c.name) ?? 0) <= now);
  let lastError: unknown;
  for (const c of ready.length ? ready : chain) {
    try {
      const result = await call(c.model);
      modelCallsServed.set(c.name, (modelCallsServed.get(c.name) ?? 0) + 1);
      return result;
    } catch (err) {
      if (!isCapacityError(err)) throw err;
      coolingUntil.set(c.name, Date.now() + COOLDOWN_MS);
      console.warn(`[llm] ${c.name} is out of capacity, trying the next model`);
      lastError = err;
    }
  }
  throw lastError;
}

/**
 * The model Genie uses: the first free model in the chain that has capacity. When a free tier's
 * quota runs out mid-day, requests move to the next model instead of failing.
 */
export function getModel(): { model: LanguageModelV2; name: string } {
  const chain = candidates();
  if (!chain.length) throw new Error("No LLM configured. Set GOOGLE_GENERATIVE_AI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY.");
  const model: LanguageModelV2 = {
    specificationVersion: "v2",
    provider: "twiggy-fallback",
    modelId: chain[0].name,
    supportedUrls: {},
    doGenerate: (options) => firstAvailable(chain, (m) => m.doGenerate(options)),
    doStream: (options) => firstAvailable(chain, (m) => m.doStream(options)),
  };
  return { model, name: chain.map((c) => c.name).join(" -> ") };
}
