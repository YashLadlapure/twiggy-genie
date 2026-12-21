import { google } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

/**
 * Picks the LLM from whichever free-tier key is configured.
 * Gemini first (best tool calling on the free tier), then Groq, then OpenRouter.
 * LLM_MODEL overrides the default model id for the chosen provider.
 */
export function getModel(): { model: LanguageModel; name: string } {
  const override = process.env.LLM_MODEL?.trim() || undefined;

  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const id = override ?? "gemini-2.5-flash";
    return { model: google(id), name: `google/${id}` };
  }
  if (process.env.GROQ_API_KEY) {
    const id = override ?? "llama-3.3-70b-versatile";
    const groq = createOpenAICompatible({
      name: "groq",
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY,
    });
    return { model: groq.chatModel(id), name: `groq/${id}` };
  }
  if (process.env.OPENROUTER_API_KEY) {
    const id = override ?? "meta-llama/llama-3.3-70b-instruct:free";
    const openrouter = createOpenAICompatible({
      name: "openrouter",
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
    });
    return { model: openrouter.chatModel(id), name: `openrouter/${id}` };
  }
  throw new Error("No LLM configured. Set GOOGLE_GENERATIVE_AI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY.");
}

/**
 * Price per million tokens (USD) at the provider's paid rates, used to report what the evals
 * would cost on a paid plan. On the free tiers the real cost is $0; the report says so.
 */
export const PAID_PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  "google/gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "google/gemini-2.5-flash-lite": { input: 0.1, output: 0.4 },
  "groq/llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
};
