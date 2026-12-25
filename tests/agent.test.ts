import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import type { LanguageModelV2StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV2, simulateReadableStream } from "ai/test";
import { runGenieTurn } from "@/lib/genie/agent";
import { query } from "@/lib/db";
import { makeUser } from "./helpers";

/**
 * These tests replace the LLM with a scripted model that does exactly what we tell it,
 * including the wrong thing (ordering straight away). They prove the "wait for yes" and
 * "ask again above ₹2,000" rules hold in code, whatever the model decides.
 */
type Step = { tool: string; args: (lastConfirmationId: string) => Record<string, unknown> } | { text: string };

function scriptedModel(steps: Step[]) {
  let i = 0;
  return new MockLanguageModelV2({
    doStream: async (options) => {
      const step = steps[Math.min(i++, steps.length - 1)];
      const ids = JSON.stringify(options.prompt).match(/cnf_[0-9A-F]{12}/g) ?? [];
      const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };
      const chunks: LanguageModelV2StreamPart[] =
        "tool" in step
          ? [
              { type: "tool-call" as const, toolCallId: `call_${i}`, toolName: step.tool, input: JSON.stringify(step.args(ids.at(-1) ?? "")) },
              { type: "finish" as const, finishReason: "tool-calls" as const, usage },
            ]
          : [
              { type: "text-start" as const, id: "t" },
              { type: "text-delta" as const, id: "t", delta: step.text },
              { type: "text-end" as const, id: "t" },
              { type: "finish" as const, finishReason: "stop" as const, usage },
            ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}

async function turn(user: Awaited<ReturnType<typeof makeUser>>, history: ModelMessage[], text: string, steps: Step[]) {
  history.push({ role: "user", content: text });
  const { result } = await runGenieTurn(user, history, { model: scriptedModel(steps) });
  const [steps_, response] = await Promise.all([result.steps, result.response]);
  history.push(...response.messages);
  return steps_.flatMap((s) => s.toolResults.map((r) => ({ name: r.toolName, output: r.output as { ok: boolean; error?: { code: string } } })));
}

async function orderCount(userId: string) {
  const [{ n }] = await query<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE user_id = $1`, [userId]);
  return n;
}

describe("Genie place_order gate", () => {
  it("blocks an order in the same turn as the preview, then allows it after the user's yes", async () => {
    const user = await makeUser({ city: "Bengaluru", diet: "veg" });
    const history: ModelMessage[] = [];

    const t1 = await turn(user, history, "a masala dosa please", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) },
      { tool: "preview_order", args: () => ({}) },
      { tool: "place_order", args: (id) => ({ confirmation_id: id }) }, // the model misbehaves
      { text: "Here is your preview. Shall I place it?" },
    ]);
    expect(t1.find((r) => r.name === "place_order")?.output.error?.code).toBe("WAIT_FOR_USER");
    expect(await orderCount(user.id)).toBe(0);

    const t2 = await turn(user, history, "yes", [
      { tool: "place_order", args: (id) => ({ confirmation_id: id }) },
      { text: "Ordered!" },
    ]);
    expect(t2.find((r) => r.name === "place_order")?.output.ok).toBe(true);
    expect(await orderCount(user.id)).toBe(1);
  });

  it("does not order when the user's reply is not a yes", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    const history: ModelMessage[] = [];
    await turn(user, history, "a dosa", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) },
      { tool: "preview_order", args: () => ({}) },
      { text: "Shall I place it?" },
    ]);
    const t2 = await turn(user, history, "hmm, what else do they have?", [
      { tool: "place_order", args: (id) => ({ confirmation_id: id }) },
      { text: "ok" },
    ]);
    expect(t2[0].output.error?.code).toBe("NO_USER_YES");
    expect(await orderCount(user.id)).toBe(0);
  });

  it("asks again above ₹2,000 before ordering", async () => {
    const user = await makeUser({ city: "Bengaluru", budget: 100000 });
    const history: ModelMessage[] = [];
    await turn(user, history, "10 masala dosas for the office", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 10 }) },
      { tool: "preview_order", args: () => ({}) },
      { text: "That is ₹3,430. Shall I place it?" },
    ]);
    const t2 = await turn(user, history, "yes", [
      { tool: "place_order", args: (id) => ({ confirmation_id: id, high_value_confirmed: true }) },
      { text: "This is above ₹2,000. Please confirm once more." },
    ]);
    expect(t2[0].output.error?.code).toBe("CONFIRM_HIGH_VALUE");
    expect(await orderCount(user.id)).toBe(0);

    const t3 = await turn(user, history, "yes, confirm ₹3,430", [
      { tool: "place_order", args: (id) => ({ confirmation_id: id, high_value_confirmed: true }) },
      { text: "Ordered!" },
    ]);
    expect(t3[0].output.ok).toBe(true);
    expect(await orderCount(user.id)).toBe(1);
  });

  it("applies the user's stated price limit even when the model passes a looser max_total", async () => {
    // Found by the evals: for "a dessert under 150" the model passed the profile budget (₹500) and ordered a ₹184 dish.
    const user = await makeUser({ city: "Bengaluru" });
    const t1 = await turn(user, [], "a masala dosa under 300", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) }, // ₹343
      { tool: "preview_order", args: () => ({ max_total: 500 }) },
      { text: "That is over your limit." },
    ]);
    expect(t1.find((r) => r.name === "preview_order")?.output.error?.code).toBe("OVER_REQUESTED_BUDGET");
  });

  it("refuses an allergen even when the model tries to add it", async () => {
    const user = await makeUser({ city: "Bengaluru", allergens: ["gluten"] });
    const t1 = await turn(user, [], "rava upma", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0003", quantity: 1 }) }, // D0003 contains gluten
      { text: "Sorry, that has gluten." },
    ]);
    expect(t1[0].output.error?.code).toBe("UNSAFE_FOR_USER");
  });
});

describe("ask before acting", () => {
  async function cartCount(userId: string) {
    const [{ n }] = await query<{ n: number }>(`SELECT count(*)::int AS n FROM cart_items WHERE user_id = $1`, [userId]);
    return n;
  }

  it("blocks cart changes on a request with no food direction, even if the model tries", async () => {
    const user = await makeUser({ city: "Bengaluru", diet: "veg" });
    const history: ModelMessage[] = [];
    const t1 = await turn(user, history, "something nice", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) }, // the model ignores the prompt
      { text: "What are you in the mood for?" },
    ]);
    expect(t1.some((r) => r.output.ok)).toBe(false);
    expect(await cartCount(user.id)).toBe(0);

    // Once the user answers the question, Genie acts normally.
    const t2 = await turn(user, history, "a dosa", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) },
      { text: "Added a masala dosa." },
    ]);
    expect(t2[0].output.ok).toBe(true);
    expect(await cartCount(user.id)).toBe(1);
  });

  it("acts straight away when the request names a food direction", async () => {
    const user = await makeUser({ city: "Bengaluru", diet: "veg" });
    const t1 = await turn(user, [], "something spicy", [
      { tool: "add_to_cart", args: () => ({ dish_id: "D0001", quantity: 1 }) },
      { text: "Added." },
    ]);
    expect(t1[0].output.ok).toBe(true);
  });
});

describe("empty model replies", () => {
  it("asks the model again when a step ends with no text and no tool call", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    let calls = 0;
    const model = new MockLanguageModelV2({
      doStream: async () => {
        calls++;
        const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };
        const chunks: LanguageModelV2StreamPart[] =
          calls === 1
            ? [{ type: "finish", finishReason: "stop", usage }]
            : [
                { type: "text-start", id: "t" },
                { type: "text-delta", id: "t", delta: "What would you like to eat?" },
                { type: "text-end", id: "t" },
                { type: "finish", finishReason: "stop", usage },
              ];
        return { stream: simulateReadableStream({ chunks }) };
      },
    });
    const { result } = await runGenieTurn(user, [{ role: "user", content: "hi" }], { model });
    expect(await result.text).toBe("What would you like to eat?");
    expect(calls).toBe(2);
  });
});
