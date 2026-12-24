import type { LanguageModelV2 } from "@ai-sdk/provider";
import { describe, expect, it } from "vitest";
import { firstAvailable, type Candidate } from "@/lib/llm";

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
