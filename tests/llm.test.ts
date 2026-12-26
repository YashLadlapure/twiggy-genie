import type { LanguageModelV2 } from "@ai-sdk/provider";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIRST_RESPONSE_TIMEOUT_MS, firstAvailable, withFirstResponseTimeout, type Candidate } from "@/lib/llm";

const busy = Object.assign(new Error("The model is overloaded"), { statusCode: 503 });
const candidate = (name: string): Candidate => ({ name, model: { modelId: name } as LanguageModelV2 });

describe("model fallback", () => {
  it("moves to the next model when one is out of capacity", async () => {
    const chain = [candidate("a1"), candidate("b1")];
    const used = await firstAvailable(chain, async (m) => {
      if (m.modelId === "a1") throw busy;
      return m.modelId;
    });
    expect(used).toBe("b1");
  });

  it("still tries a cooling model when every other model is busy", async () => {
    const chain = [candidate("a2"), candidate("b2")];
    // First request: a2 is busy and goes into its cooldown, b2 answers.
    await firstAvailable(chain, async (m) => {
      if (m.modelId === "a2") throw busy;
      return m.modelId;
    });
    // Second request: b2 is now busy too; a2 has recovered and must be asked instead of failing.
    const tried: string[] = [];
    const used = await firstAvailable(chain, async (m) => {
      tried.push(m.modelId);
      if (m.modelId === "b2") throw busy;
      return m.modelId;
    });
    expect(tried).toEqual(["b2", "a2"]);
    expect(used).toBe("a2");
  });

  it("does not hide real errors behind the fallback", async () => {
    const chain = [candidate("a3"), candidate("b3")];
    await expect(firstAvailable(chain, async () => { throw new Error("Invalid tool schema"); })).rejects.toThrow("Invalid tool schema");
  });
});

describe("first-response timeout", () => {
  afterEach(() => vi.useRealTimers());
  const never = (signal: AbortSignal | undefined) =>
    new Promise<string>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));

  it("gives up on a model that has not answered within 15 s, and cancels its request", async () => {
    vi.useFakeTimers();
    let aborted = false;
    const call = withFirstResponseTimeout(undefined, false, (signal) => {
      signal?.addEventListener("abort", () => (aborted = true));
      return never(signal);
    });
    const outcome = expect(call).rejects.toMatchObject({ name: "FirstResponseTimeout" });
    await vi.advanceTimersByTimeAsync(FIRST_RESPONSE_TIMEOUT_MS);
    await outcome;
    expect(aborted).toBe(true);
  });

  it("does not cut off a model that answers in time", async () => {
    vi.useFakeTimers();
    const call = withFirstResponseTimeout(undefined, false, () => new Promise<string>((r) => setTimeout(() => r("ok"), 5_000)));
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(call).resolves.toBe("ok");
  });

  it("lets the last model take as long as it needs", async () => {
    vi.useFakeTimers();
    const call = withFirstResponseTimeout(undefined, true, () => new Promise<string>((r) => setTimeout(() => r("slow but fine"), 60_000)));
    await vi.advanceTimersByTimeAsync(60_000);
    await expect(call).resolves.toBe("slow but fine");
  });

  it("a timed-out model hands the request to the next one", async () => {
    vi.useFakeTimers();
    const chain = [candidate("slow4"), candidate("fast4")];
    const call = firstAvailable(chain, (m, isLast) =>
      withFirstResponseTimeout(undefined, isLast, (signal) => (m.modelId === "slow4" ? never(signal) : Promise.resolve(m.modelId))),
    );
    await vi.advanceTimersByTimeAsync(FIRST_RESPONSE_TIMEOUT_MS);
    await expect(call).resolves.toBe("fast4");
  });
});
