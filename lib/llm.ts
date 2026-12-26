import { google } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModelV2 } from "@ai-sdk/provider";

export type Candidate = { name: string; model: LanguageModelV2 };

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

/** Quota, overload, server and timeout errors: worth moving to the next model. Anything else is a real error. */
function isCapacityError(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string; name?: string };
  if (e?.name === "FirstResponseTimeout") return true;
  if (e?.statusCode === 429 || (e?.statusCode ?? 0) >= 500) return true;
  return /quota|rate.?limit|resource.?exhausted|high demand|overloaded|unavailable/i.test(e?.message ?? "");
}

/**
 * A busy free-tier model sometimes accepts a request and then sits on it. If a model has not
 * started answering by then, the call is cancelled and the next model gets the request.
 */
export const FIRST_RESPONSE_TIMEOUT_MS = 15_000;

export async function withFirstResponseTimeout<T>(
  signal: AbortSignal | undefined,
  isLast: boolean,
  call: (signal: AbortSignal | undefined) => PromiseLike<T>,
): Promise<T> {
  // The last model has nothing to fall back to, so it gets as long as it needs.
  if (isLast) return call(signal);
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = Object.assign(new Error(`No response within ${FIRST_RESPONSE_TIMEOUT_MS / 1000}s`), { name: "FirstResponseTimeout" });
      controller.abort(err);
      reject(err);
    }, FIRST_RESPONSE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

const COOLDOWN_MS = 15 * 60_000;
const coolingUntil = new Map<string, number>();
/** How many model calls each model answered in this process (reported by the evals). */
export const modelCallsServed = new Map<string, number>();

/**
 * Tries models that are not cooling down first, then the cooling ones as a last resort: a model that
 * was busy a minute ago may have recovered, and failing the request without asking it is worse.
 */
export async function firstAvailable<T>(chain: Candidate[], call: (m: LanguageModelV2, isLast: boolean) => PromiseLike<T>): Promise<T> {
  const now = Date.now();
  const isCooling = (c: Candidate) => (coolingUntil.get(c.name) ?? 0) > now;
  const order = [...chain.filter((c) => !isCooling(c)), ...chain.filter(isCooling)];
  let lastError: unknown;
  for (const [i, c] of order.entries()) {
    try {
      const result = await call(c.model, i === order.length - 1);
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
    doGenerate: (options) =>
      firstAvailable(chain, (m, isLast) =>
        withFirstResponseTimeout(options.abortSignal, isLast, (abortSignal) => m.doGenerate({ ...options, abortSignal })),
      ),
    doStream: (options) =>
      firstAvailable(chain, (m, isLast) =>
        withFirstResponseTimeout(options.abortSignal, isLast, (abortSignal) => m.doStream({ ...options, abortSignal })),
      ),
  };
  return { model, name: chain.map((c) => c.name).join(" -> ") };
}
