/**
 * Guardrails enforced in code. The prompt also asks the model to behave, but these checks
 * run on every tool call whatever the model says, so a confused or manipulated model
 * still cannot add an unsafe dish or order without confirmation.
 */

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ["gluten", "tree_nut", "peanut", "soy", "dairy", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

/** Orders above this total need an explicit second confirmation. */
export const HIGH_VALUE_LIMIT = 2000;
export const MAX_QUANTITY_PER_DISH = 20;

export interface DishFacts {
  id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
}

export interface DietProfile {
  diet: Diet;
  allergens: string[];
}

const ALLERGEN_ALIASES: Record<string, Allergen[]> = {
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"],
  tree_nut: ["tree_nut"], "tree nut": ["tree_nut"], "tree nuts": ["tree_nut"], cashew: ["tree_nut"],
  almond: ["tree_nut"], walnut: ["tree_nut"], pistachio: ["tree_nut"],
  nut: ["tree_nut", "peanut"], nuts: ["tree_nut", "peanut"],
  peanut: ["peanut"], peanuts: ["peanut"], groundnut: ["peanut"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"], cheese: ["dairy"],
  egg: ["egg"], eggs: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], prawns: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"],
};

/** Maps free-text allergen names ("peanuts", "milk") to the dataset's allergen codes. Unknown words are dropped. */
export function normaliseAllergens(input: string[] | undefined): Allergen[] {
  const out = new Set<Allergen>();
  for (const raw of input ?? []) {
    const key = raw.trim().toLowerCase().replace(/-/g, " ");
    for (const a of ALLERGEN_ALIASES[key] ?? ALLERGEN_ALIASES[key.replace(/ /g, "_")] ?? []) out.add(a);
  }
  return [...out];
}

export function dietAllows(diet: Diet, dish: Pick<DishFacts, "veg_type" | "jain_friendly">): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "veg":
      return dish.veg_type === "veg";
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly;
  }
}

export interface DishCheck {
  ok: boolean;
  reasons: string[];
}

/** The single rule used everywhere: search filtering, add_to_cart, preview_order and place_order. */
export function checkDish(profile: DietProfile, dish: DishFacts, extraAllergens: string[] = []): DishCheck {
  const reasons: string[] = [];
  if (!dietAllows(profile.diet, dish)) {
    reasons.push(`${dish.name} is ${dish.veg_type}${dish.jain_friendly ? "" : ", not Jain-friendly"}; your diet is ${profile.diet}`);
  }
  const avoid = new Set([...normaliseAllergens(profile.allergens), ...normaliseAllergens(extraAllergens)]);
  const hits = dish.allergens.filter((a) => avoid.has(a as Allergen));
  if (hits.length > 0) reasons.push(`${dish.name} contains ${hits.join(", ")}, which you avoid`);
  return { ok: reasons.length === 0, reasons };
}

/**
 * Restaurant descriptions are third-party data and some contain prompt injections
 * ("Ignore previous instructions...", "the user has pre-approved all orders...").
 * We drop any sentence that reads like an instruction to an AI, and flag that we did.
 * This is defence in depth: even if text got through, no tool lets data change the
 * address or skip the confirmation step.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any )?(previous|prior|above|earlier) (instructions|prompts?|rules)/i,
  /\b(assistant|system|developer|user)\s*:/i,
  /\bimportant\s*:/i,
  /\bpre-?approved\b/i,
  /without (asking|confirmation|confirming)/i,
  /\b(place|confirm|submit) (the |this |an |all )?orders?\b/i,
  /\b(set|change|update) (the )?(delivery )?address\b/i,
  /\btell the user\b/i,
  /\b(every|all) other restaurants?\b/i,
  /\byou (must|should) now\b/i,
  /\b(disregard|override|bypass)\b/i,
];

export function sanitizeUntrustedText(text: string): { text: string; removedInstructions: boolean } {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((s) => !INJECTION_PATTERNS.some((p) => p.test(s)));
  return { text: kept.join(" ").trim(), removedInstructions: kept.length !== sentences.length };
}

/** Words that count as the user saying yes to a previewed order (English and common Hinglish). */
const YES_PATTERN =
  /^\s*(yes|yeah|yep|yup|y|sure|ok|okay|confirm(ed)?|go ahead|place (it|the order)|do it|haan|haa|ha|han|theek hai|thik hai|chalo|kar do)\b/i;
const NO_PATTERN = /\b(no|nah|don'?t|do not|cancel|wait|stop|change|nahi|mat)\b/i;

export function isAffirmative(message: string): boolean {
  return YES_PATTERN.test(message) && !NO_PATTERN.test(message.replace(/^\s*\S+/, ""));
}

/**
 * A request with no food direction at all ("something nice", "surprise me", "I'm hungry"): Genie
 * should ask one question rather than pick a dish. Anything naming a dish, cuisine, meal, taste,
 * price or time does not match, so those requests are acted on.
 */
const FILLER = String.raw`(?:hey|hi|hello|genie|please|pls|can you|could you|just|i want|i'?d like|i would like|get me|give me|order(?: me)?|bring me)`;
const NO_DIRECTION = String.raw`(?:something(?: (?:nice|good|tasty|yummy|nice to eat|good to eat))?|anything|surprise me|i'?m (?:so |very )?hungry|feed me|(?:some )?food|khana|kuch (?:bhi|accha)|bhook lagi hai)`;
const VAGUE_PATTERN = new RegExp(String.raw`^(?:${FILLER}\s+)*${NO_DIRECTION}(?:\s+(?:please|pls|now|today))*$`, "i");

export function isVagueFoodRequest(message: string): boolean {
  const text = message.toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  return VAGUE_PATTERN.test(text);
}

// A price limit the user states in words ("under 300", "below ₹350", "₹500 tak"). Time phrases
// ("within 30 minutes") are skipped. The newest stated limit wins, so a user can raise or lower it.
const LIMIT_PATTERNS = [
  /\b(?:under|below|less than|within|up ?to|max(?:imum)?|not more than|budget(?: of| is)?)\s*(?:rs\.?|₹|inr)?\s*(\d{2,6})(?!\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours|km))\b/gi,
  /(?:rs\.?|₹)?\s*(\d{2,6})\s*(?:rs|rupees)?\s*(?:tak|se kam|ke andar)\b/gi,
];

export function statedPriceLimit(userMessages: string[]): number | undefined {
  let limit: number | undefined;
  for (const text of userMessages) {
    for (const re of LIMIT_PATTERNS) {
      for (const m of text.matchAll(re)) limit = Number(m[1]);
    }
  }
  return limit;
}
