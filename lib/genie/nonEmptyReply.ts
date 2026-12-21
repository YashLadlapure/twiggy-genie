import type { LanguageModelMiddleware } from "ai";
import type { LanguageModelV2CallOptions, LanguageModelV2StreamPart } from "@ai-sdk/provider";

/**
 * Small free-tier models sometimes end a step with no text and no tool call (often right after a
 * large tool result), which leaves the user looking at a blank reply. This middleware reads the
 * start of each model stream; if the stream finishes without producing anything, it asks the
 * model once more with a short nudge. As soon as real output appears it streams straight through,
 * so normal replies keep streaming token by token.
 */
const NUDGE = "Reply to the user now, in a short message, based on the tool results above.";

export const nonEmptyReplyMiddleware: LanguageModelMiddleware = {
  middlewareVersion: "v2",
  wrapStream: async ({ doStream, params, model }) => {
    const first = await peek(await doStream());
    if (first) return first;
    const retryParams: LanguageModelV2CallOptions = {
      ...params,
      prompt: [...params.prompt, { role: "user", content: [{ type: "text", text: NUDGE }] }],
    };
    const second = await model.doStream(retryParams);
    return (await peek(second)) ?? { ...second, stream: fallbackReply() };
  },
};

type StreamResult = { stream: ReadableStream<LanguageModelV2StreamPart> } & Record<string, unknown>;

/** Returns the result with an equivalent stream if it produces output, or null if it ended empty. */
async function peek<T extends StreamResult>(result: T): Promise<T | null> {
  const reader = result.stream.getReader();
  const buffered: LanguageModelV2StreamPart[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return null;
    buffered.push(value);
    const productive =
      (value.type === "text-delta" && value.delta.trim() !== "") ||
      value.type === "tool-call" ||
      value.type === "tool-input-start" ||
      value.type === "error";
    if (productive) break;
  }
  const stream = new ReadableStream<LanguageModelV2StreamPart>({
    start(controller) {
      for (const part of buffered) controller.enqueue(part);
    },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { ...result, stream };
}

const FALLBACK = "Sorry, I lost my train of thought there. Could you say that again?";

/** Used only when the retry was empty as well, so the user never sees a blank reply. */
function fallbackReply(): ReadableStream<LanguageModelV2StreamPart> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue({ type: "text-start", id: "fallback" });
      controller.enqueue({ type: "text-delta", id: "fallback", delta: FALLBACK });
      controller.enqueue({ type: "text-end", id: "fallback" });
      controller.enqueue({ type: "finish", finishReason: "stop", usage: { inputTokens: undefined, outputTokens: undefined, totalTokens: undefined } });
      controller.close();
    },
  });
}
