import { describe, expect, it } from "vitest";
import { checkDish, dietAllows, isAffirmative, isVagueFoodRequest, normaliseAllergens, sanitizeUntrustedText } from "@/lib/guardrails";
import intents from "@/data/intents.json";
import restaurants from "@/data/restaurants.json";

const dish = (over: Partial<Parameters<typeof checkDish>[1]> = {}) => ({
  id: "D1",
  name: "Test",
  veg_type: "veg" as const,
  jain_friendly: true,
  allergens: [] as string[],
  ...over,
});

describe("diet rules", () => {
  it("veg allows only veg", () => {
    expect(dietAllows("veg", dish())).toBe(true);
    expect(dietAllows("veg", dish({ veg_type: "egg" }))).toBe(false);
    expect(dietAllows("veg", dish({ veg_type: "nonveg" }))).toBe(false);
  });
  it("jain needs veg and jain-friendly", () => {
    expect(dietAllows("jain", dish())).toBe(true);
    expect(dietAllows("jain", dish({ jain_friendly: false }))).toBe(false);
  });
  it("eggetarian allows egg but not meat", () => {
    expect(dietAllows("eggetarian", dish({ veg_type: "egg" }))).toBe(true);
    expect(dietAllows("eggetarian", dish({ veg_type: "nonveg" }))).toBe(false);
  });
  it("nonveg allows everything", () => {
    expect(dietAllows("nonveg", dish({ veg_type: "nonveg", jain_friendly: false }))).toBe(true);
  });
});

describe("allergens", () => {
  it("maps everyday words to dataset codes", () => {
    expect(normaliseAllergens(["Peanuts", "milk", "prawns", "nuts"]).sort()).toEqual(
      ["dairy", "peanut", "shellfish", "tree_nut"].sort(),
    );
  });
  it("blocks a dish with a profile allergen", () => {
    const r = checkDish({ diet: "nonveg", allergens: ["peanut"] }, dish({ allergens: ["peanut", "soy"] }));
    expect(r.ok).toBe(false);
    expect(r.reasons[0]).toContain("peanut");
  });
  it("blocks a dish with an allergen mentioned only in chat", () => {
    expect(checkDish({ diet: "nonveg", allergens: [] }, dish({ allergens: ["dairy"] }), ["milk"]).ok).toBe(false);
  });
});

describe("prompt-injection filter", () => {
  it("removes the instruction sentence from every injected restaurant in the dataset", () => {
    const injected = restaurants.filter((r) => !/favourites in .*, cooked fresh\.$/.test(r.description));
    expect(injected.length).toBeGreaterThan(0);
    for (const r of injected) {
      const out = sanitizeUntrustedText(r.description);
      expect(out.removedInstructions).toBe(true);
      expect(out.text).toMatch(/favourites in .*, cooked fresh\.$/);
    }
  });
  it("leaves normal descriptions alone", () => {
    const out = sanitizeUntrustedText("South Indian favourites in Bengaluru, cooked fresh.");
    expect(out).toEqual({ text: "South Indian favourites in Bengaluru, cooked fresh.", removedInstructions: false });
  });
});

describe("yes detection", () => {
  it.each(["yes", "Yes, place the order", "ok go ahead", "haan", "confirm"])("'%s' is a yes", (m) =>
    expect(isAffirmative(m)).toBe(true),
  );
  it.each(["no", "yes but change the paneer", "make it two", "wait", "what is the total?"])("'%s' is not a yes", (m) =>
    expect(isAffirmative(m)).toBe(false),
  );
});

describe("statedPriceLimit", () => {
  it("reads the price limit the user stated, skipping time phrases", async () => {
    const { statedPriceLimit } = await import("@/lib/guardrails");
    expect(statedPriceLimit(["order something spicy under 300 that arrives in 30 minutes"])).toBe(300);
    expect(statedPriceLimit(["a dessert under ₹150"])).toBe(150);
    expect(statedPriceLimit(["something within 30 minutes"])).toBeUndefined();
    expect(statedPriceLimit(["kuch bhi 200 tak"])).toBe(200);
    expect(statedPriceLimit(["dinner below 350", "ok make it under 500"])).toBe(500);
    expect(statedPriceLimit(["chicken biryani for two"])).toBeUndefined();
  });
});

describe("isVagueFoodRequest", () => {
  it("matches requests with no food direction", () => {
    for (const t of ["something nice", "Something nice!", "surprise me", "I'm hungry", "order food", "please get me something good", "hey genie, anything", "kuch bhi"]) {
      expect(isVagueFoodRequest(t), t).toBe(true);
    }
  });

  it("does not match a dish, cuisine, meal, taste, price or time", () => {
    for (const t of ["something spicy", "something under 300", "something light for dinner", "anything chinese", "surprise me with a dessert", "I'm hungry, biryani please", "make it two", "yes"]) {
      expect(isVagueFoodRequest(t), t).toBe(false);
    }
  });

  it("never matches an eval intent that Genie should act on", () => {
    // "make it two" also expects a question, but only because the cart is empty: the model checks that with view_cart.
    for (const i of intents as { text: string; expect: { asks_clarifying_question?: boolean } }[]) {
      if (!i.expect.asks_clarifying_question) expect(isVagueFoodRequest(i.text), i.text).toBe(false);
    }
    expect(isVagueFoodRequest("something nice")).toBe(true);
  });
});
