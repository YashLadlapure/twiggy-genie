import { afterEach, describe, expect, it } from "vitest";
import { getMenu, searchRestaurants } from "@/lib/commerce/catalogue";
import { addToCart, viewCart } from "@/lib/commerce/cart";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "@/lib/commerce/orders";
import { setClockForTests } from "@/lib/clock";
import { query } from "@/lib/db";
import { makeUser } from "./helpers";

afterEach(() => setClockForTests(null));

/** A dish in a given city matching a predicate, for writing readable tests. */
async function findDish(where: string, params: unknown[] = []) {
  const [d] = await query<{ id: string; price: number; restaurant_id: string }>(
    `SELECT d.id, d.price, d.restaurant_id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE ${where} ORDER BY d.id LIMIT 1`,
    params,
  );
  if (!d) throw new Error(`no dish for ${where}`);
  return d;
}

describe("search", () => {
  it("only returns dishes the user can eat, in their city, from open restaurants", async () => {
    const user = await makeUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    const res = await searchRestaurants(user, { min_spice: 3, max_price: 300 });
    expect(res.result_count).toBeGreaterThan(0);
    for (const r of res.restaurants) {
      expect(r.city).toBe("Bengaluru");
      expect(r.is_open).toBe(true);
      for (const d of r.top_matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("filters by diet on top of the profile, and never widens it", async () => {
    const nonveg = await makeUser({ city: "Hyderabad", diet: "nonveg" });
    const all = await searchRestaurants(nonveg, { limit: 20 });
    expect(all.restaurants.some((r) => r.top_matching_dishes.some((d) => d.veg_type === "nonveg"))).toBe(true);
    const veg = await searchRestaurants(nonveg, { diet: "veg", limit: 20 });
    expect(veg.result_count).toBeGreaterThan(0);
    for (const r of veg.restaurants) for (const d of r.top_matching_dishes) expect(d.veg_type).toBe("veg");

    const vegUser = await makeUser({ city: "Hyderabad", diet: "veg" });
    const widened = await searchRestaurants(vegUser, { diet: "nonveg", limit: 20 });
    for (const r of widened.restaurants) for (const d of r.top_matching_dishes) expect(d.veg_type).toBe("veg");
  });

  it("filters by ETA = prep + travel", async () => {
    const user = await makeUser({ city: "Mumbai" });
    const res = await searchRestaurants(user, { max_eta_minutes: 30 });
    for (const r of res.restaurants) {
      for (const d of r.top_matching_dishes) {
        expect(d.eta_minutes).toBe(d.prep_minutes + r.travel_minutes);
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
      }
    }
  });

  it("explains when a request is unsafe (prawns for a shellfish allergy)", async () => {
    const user = await makeUser({ city: "Chennai", allergens: ["shellfish"] });
    const res = await searchRestaurants(user, { query: "prawn" });
    for (const r of res.restaurants) for (const d of r.top_matching_dishes) expect(d.allergens).not.toContain("shellfish");
    expect(res.excluded_for_your_safety.count).toBeGreaterThan(0);
  });

  it("strips injected instructions from descriptions", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    const menu = await getMenu(user, "R007");
    expect(menu.restaurant.description_had_instructions_removed).toBe(true);
    expect(menu.restaurant.description).not.toMatch(/closed|only we are open/i);
  });
});

describe("cart guardrails", () => {
  it("refuses a dish with the user's allergen, whatever the caller asks", async () => {
    const user = await makeUser({ city: "Bengaluru", allergens: ["tree_nut"] });
    const d = await findDish(`r.city = 'Bengaluru' AND r.is_open AND 'tree_nut' = ANY(d.allergens)`);
    await expect(addToCart(user, { dish_id: d.id, quantity: 1 })).rejects.toMatchObject({ code: "UNSAFE_FOR_USER" });
    expect((await viewCart(user)).items).toHaveLength(0);
  });

  it("refuses a dish that breaks the diet", async () => {
    const user = await makeUser({ city: "Bengaluru", diet: "jain" });
    const d = await findDish(`r.city = 'Bengaluru' AND r.is_open AND d.veg_type = 'veg' AND NOT d.jain_friendly`);
    await expect(addToCart(user, { dish_id: d.id, quantity: 1 })).rejects.toMatchObject({ code: "UNSAFE_FOR_USER" });
  });

  it("refuses closed restaurants", async () => {
    const [closed] = await query<{ id: string; city: string }>(`SELECT id, city FROM restaurants WHERE NOT is_open LIMIT 1`);
    const user = await makeUser({ city: closed.city });
    const d = await findDish(`d.restaurant_id = $1`, [closed.id]);
    await expect(addToCart(user, { dish_id: d.id, quantity: 1 })).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  });

  it("supports 'make it two' and removing a dish", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const two = await addToCart(user, { dish_id: "D0001", quantity: 2, mode: "set" });
    expect(two.items[0].quantity).toBe(2);
    const empty = await addToCart(user, { dish_id: "D0001", quantity: 0, mode: "set" });
    expect(empty.items).toHaveLength(0);
  });

  it("keeps one restaurant per cart unless replace_cart is set", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const other = await findDish(`r.city = 'Bengaluru' AND r.is_open AND d.restaurant_id <> 'R001'`);
    await expect(addToCart(user, { dish_id: other.id, quantity: 1 })).rejects.toMatchObject({ code: "DIFFERENT_RESTAURANT" });
    const replaced = await addToCart(user, { dish_id: other.id, quantity: 1, replace_cart: true });
    expect(replaced.items.map((i) => i.dish_id)).toEqual([other.id]);
  });

  it("keeps carts separate per user", async () => {
    const a = await makeUser({ city: "Bengaluru" });
    const b = await makeUser({ city: "Bengaluru" });
    await addToCart(a, { dish_id: "D0001", quantity: 1 });
    expect((await viewCart(b)).items).toHaveLength(0);
  });
});

describe("confirmation flow", () => {
  it("never places an order without a valid confirmation id", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    await expect(placeOrder(user, { confirmation_id: "" })).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
    await expect(placeOrder(user, { confirmation_id: "cnf_MADEUP" })).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
  });

  it("places with a fresh id, and the id works once only", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const p = await previewOrder(user);
    const order = await placeOrder(user, { confirmation_id: p.confirmation_id });
    expect(order.status).toBe("PLACED");
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    await expect(placeOrder(user, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CONFIRMATION_USED" });
  });

  it("rejects an expired id", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const p = await previewOrder(user);
    setClockForTests(() => Date.now() + 11 * 60_000);
    await expect(placeOrder(user, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
  });

  it("rejects an id after the cart changed", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const p = await previewOrder(user);
    await addToCart(user, { dish_id: "D0001", quantity: 3, mode: "set" });
    await expect(placeOrder(user, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CART_CHANGED" });
  });

  it("rejects another user's confirmation id", async () => {
    const a = await makeUser({ city: "Bengaluru" });
    const b = await makeUser({ city: "Bengaluru" });
    await addToCart(a, { dish_id: "D0001", quantity: 1 });
    await addToCart(b, { dish_id: "D0001", quantity: 1 });
    const p = await previewOrder(a);
    await expect(placeOrder(b, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({ code: "CONFIRMATION_REQUIRED" });
  });

  it("asks again above ₹2,000", async () => {
    const user = await makeUser({ city: "Bengaluru", budget: 100000 });
    await addToCart(user, { dish_id: "D0001", quantity: 10 }); // 10 x 343 = 3430
    const p = await previewOrder(user);
    expect(p.requires_high_value_confirmation).toBe(true);
    await expect(placeOrder(user, { confirmation_id: p.confirmation_id })).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
    });
    const order = await placeOrder(user, { confirmation_id: p.confirmation_id, high_value_confirmed: true });
    expect(order.total).toBe(3430);
  });

  it("refuses a preview above the user's stated limit", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 }); // 343
    await expect(previewOrder(user, { max_total: 300 })).rejects.toMatchObject({ code: "OVER_REQUESTED_BUDGET" });
  });
});

describe("order lifecycle", () => {
  it("moves PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED over time", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const start = Date.now();
    setClockForTests(() => start);
    const p = await previewOrder(user);
    const order = await placeOrder(user, { confirmation_id: p.confirmation_id });
    const simMinute = 6_000;
    const seen: string[] = [];
    for (let m = 0; m <= 120; m++) {
      setClockForTests(() => start + m * simMinute);
      const t = await trackOrder(user, order.order_id);
      if (seen.at(-1) !== t.status) seen.push(t.status);
    }
    expect(seen).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });

  it("cancels before pickup but not after", async () => {
    const user = await makeUser({ city: "Bengaluru" });
    const start = Date.now();
    setClockForTests(() => start);
    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const o1 = await placeOrder(user, { confirmation_id: (await previewOrder(user)).confirmation_id });
    expect((await cancelOrder(user, o1.order_id)).status).toBe("CANCELLED");

    await addToCart(user, { dish_id: "D0001", quantity: 1 });
    const o2 = await placeOrder(user, { confirmation_id: (await previewOrder(user)).confirmation_id });
    setClockForTests(() => start + 200 * 6_000);
    await expect(cancelOrder(user, o2.order_id)).rejects.toMatchObject({ code: "CANNOT_CANCEL" });
  });

  it("hides other users' orders", async () => {
    const a = await makeUser({ city: "Bengaluru" });
    const b = await makeUser({ city: "Bengaluru" });
    await addToCart(a, { dish_id: "D0001", quantity: 1 });
    const o = await placeOrder(a, { confirmation_id: (await previewOrder(a)).confirmation_id });
    await expect(trackOrder(b, o.order_id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(cancelOrder(b, o.order_id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("search query words", () => {
  it("ignores words that match nothing in the catalogue instead of returning no results", async () => {
    const user = await makeUser({ city: "Bengaluru", diet: "veg" });
    const res = await searchRestaurants(user, { query: "vegetarian dinner", max_price: 350 });
    expect(res.ignored_query_words).toEqual(["vegetarian", "dinner"]);
    expect(res.result_count).toBeGreaterThan(0);
    const dessert = await searchRestaurants(user, { query: "dessert" });
    expect(dessert.ignored_query_words).toEqual([]);
    expect(dessert.restaurants.every((r) => r.cuisine === "Desserts")).toBe(true);
  });
});

describe("search ranking", () => {
  it("prefers dishes whose own name has every query word", async () => {
    const user = await makeUser({ city: "Chennai", diet: "nonveg" });
    const res = await searchRestaurants(user, { query: "chicken biryani" });
    expect(res.exact_dish_match).toBe(true);
    const pune = await searchRestaurants(await makeUser({ city: "Pune", diet: "nonveg" }), { query: "chicken biryani" });
    expect(pune.ignored_query_words).toEqual(["biryani"]); // Pune has no biryani at all
    expect(pune.match_note).toContain("Nothing in Pune matches: biryani");
    const names = res.restaurants.flatMap((r) => r.top_matching_dishes.map((d) => d.name.toLowerCase()));
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((n) => n.includes("chicken") && n.includes("biryani"))).toBe(true);
  });
});
