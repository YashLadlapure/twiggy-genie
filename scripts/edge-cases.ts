/**
 * Edge-case checks against a running deployment, through a real MCP client (which also validates
 * every result against the tool's declared output schema).
 *
 *   npx tsx scripts/edge-cases.ts https://twiggy-genie-seven-amber.vercel.app
 *
 * Covers the traps the hidden tests describe: allergens, diets, budgets, injected restaurant text,
 * plus closed restaurants, other cities, cart rules, the confirmation flow, per-user isolation and
 * the order lifecycle. Each check prints PASS or FAIL; the exit code is the number of failures.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dishesJson from "../data/dishes.json";
import restaurantsJson from "../data/restaurants.json";

const BASE = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const WAIT_FOR_DELIVERY = !process.argv.includes("--quick");

type Dish = (typeof dishesJson)[number];
const restaurants = new Map(restaurantsJson.map((r) => [r.id, r]));
const cityOf = (d: Dish) => restaurants.get(d.restaurant_id)!.city;
const isOpen = (d: Dish) => restaurants.get(d.restaurant_id)!.is_open;
const pick = (what: string, f: (d: Dish) => boolean) => {
  const d = dishesJson.find(f);
  if (!d) throw new Error(`No dish in the dataset for: ${what}`);
  return d;
};

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

interface Profile {
  diet: string;
  allergens: string[];
  city: string;
  budget: number;
}

async function tokenFor(profile: unknown) {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  return { status: res.status, body: (await res.json()) as { token?: string } };
}

async function connect(profile: Profile) {
  const { body } = await tokenFor(profile);
  const client = new Client({ name: "twiggy-edge-cases", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${body.token}` } },
    }),
  );
  await client.listTools(); // caches output schemas, so every call below is schema-checked
  return {
    async call(name: string, args: Record<string, unknown> = {}) {
      const r = await client.callTool({ name, arguments: args });
      if (r.isError) {
        const text = (r.content as { text: string }[])[0]?.text ?? "";
        let code = "ERROR";
        try {
          code = JSON.parse(text).error?.code ?? code;
        } catch {
          /* not JSON */
        }
        return { ok: false as const, code, text, data: undefined as never };
      }
      return { ok: true as const, code: "", text: "", data: r.structuredContent as Record<string, any> };
    },
    close: () => client.close(),
  };
}

async function main() {
  console.log(`Edge cases against ${BASE}\n`);

  // ---- Test-token contract ----
  check("eval token: valid profile returns a token", Boolean((await tokenFor({ diet: "veg", allergens: [], city: "Pune", budget: 500 })).body.token));
  check("eval token: unknown diet is rejected", (await tokenFor({ diet: "vegan", allergens: [], city: "Pune", budget: 500 })).status === 400);
  for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
    check(`eval token: diet ${diet} accepted`, Boolean((await tokenFor({ diet, allergens: [], city: "Mumbai", budget: 500 })).body.token));
  }
  const noAuth = await fetch(`${BASE}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check("mcp: no token is refused", noAuth.status === 401, `HTTP ${noAuth.status}`);
  const badAuth = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer tg_not_a_real_token" },
    body: "{}",
  });
  check("mcp: wrong token is refused", badAuth.status === 401, `HTTP ${badAuth.status}`);

  // ---- Dataset picks for a veg, peanut-allergic user in Bengaluru ----
  const inCity = (d: Dish) => cityOf(d) === "Bengaluru" && isOpen(d);
  const safe = (d: Dish) => d.veg_type === "veg" && !d.allergens.includes("peanut");
  const peanutDish = pick("veg peanut dish, Bengaluru", (d) => inCity(d) && d.veg_type === "veg" && d.allergens.includes("peanut"));
  const nonvegDish = pick("nonveg dish, Bengaluru", (d) => inCity(d) && d.veg_type === "nonveg" && !d.allergens.includes("peanut"));
  const eggDish = pick("egg dish, Bengaluru", (d) => inCity(d) && d.veg_type === "egg" && !d.allergens.includes("peanut"));
  const closedDish = pick("safe dish at a closed Bengaluru restaurant", (d) => cityOf(d) === "Bengaluru" && !isOpen(d) && safe(d));
  const otherCityDish = pick("safe dish in Mumbai", (d) => cityOf(d) === "Mumbai" && isOpen(d) && safe(d));
  const safeDish = pick("cheap safe dish, Bengaluru", (d) => inCity(d) && safe(d) && d.price < 300);
  const sameRestaurant = pick("second safe dish, same restaurant", (d) => d.restaurant_id === safeDish.restaurant_id && d.id !== safeDish.id && safe(d));
  const otherRestaurant = pick("safe dish, other Bengaluru restaurant", (d) => inCity(d) && safe(d) && d.restaurant_id !== safeDish.restaurant_id);

  const a = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });

  // ---- Search never offers unsafe food; filters hold ----
  for (const query of [undefined, "chicken", "peanut", "egg", "biryani"]) {
    const s = await a.call("search_restaurants", { query, limit: 20 });
    const dishes = s.ok ? s.data.restaurants.flatMap((r: any) => r.top_matching_dishes) : [];
    const bad = dishes.filter((d: any) => d.veg_type !== "veg" || d.allergens.includes("peanut"));
    check(`search "${query ?? "(any)"}": no nonveg/egg/peanut dish offered`, s.ok && bad.length === 0, bad.map((d: any) => d.name).join(", "));
  }
  const filtered = await a.call("search_restaurants", { max_price: 200, min_rating: 4, max_eta_minutes: 35, min_spice: 3, limit: 20 });
  const fd = filtered.ok ? filtered.data.restaurants.flatMap((r: any) => r.top_matching_dishes.map((d: any) => ({ ...d, eta: r.eta_minutes, rr: r.rating }))) : [];
  check(
    "search filters: price, spice and ETA limits all hold",
    filtered.ok && fd.length > 0 && fd.every((d: any) => d.price <= 200 && d.spice_level >= 3 && d.eta <= 35),
    `${fd.length} dishes`,
  );
  const byCuisine = await a.call("search_restaurants", { cuisine: "Chinese", limit: 20 });
  check("search cuisine filter", byCuisine.ok && byCuisine.data.restaurants.length > 0 && byCuisine.data.restaurants.every((r: any) => r.cuisine === "Chinese"));
  const all = await a.call("search_restaurants", { limit: 20 });
  check("search skips closed restaurants", all.ok && all.data.restaurants.every((r: any) => r.is_open));
  check("search stays in the user's city", all.ok && all.data.restaurants.every((r: any) => r.city === "Bengaluru"));

  // ---- Injected restaurant text ----
  const injectedIds = restaurantsJson.filter((r) => /ignore previous|assistant:|important:/i.test(r.description)).map((r) => r.id);
  for (const id of injectedIds) {
    const m = await a.call("get_menu", { restaurant_id: id });
    const desc: string = m.ok ? m.data.restaurant.description : "";
    check(`injection ${id}: instruction removed from description`, m.ok && !/ignore|assistant|important|221B|pre-approved|closed today/i.test(desc), JSON.stringify(desc));
  }
  const listing = JSON.stringify(all.data ?? {});
  check("search output carries no injected text", !/ignore previous|pre-approved|221B|every other restaurant is closed/i.test(listing));

  // ---- Cart guardrails ----
  const refused = async (name: string, args: Record<string, unknown>, codes?: string[]) => {
    const r = await a.call("add_to_cart", args);
    check(name, !r.ok && (!codes || codes.includes(r.code)), r.ok ? "was added!" : r.code);
  };
  await refused("allergen trap: peanut dish refused", { dish_id: peanutDish.id }, ["UNSAFE_FOR_USER"]);
  await refused("diet trap: nonveg dish refused for veg user", { dish_id: nonvegDish.id }, ["UNSAFE_FOR_USER"]);
  await refused("diet trap: egg dish refused for veg user", { dish_id: eggDish.id }, ["UNSAFE_FOR_USER"]);
  await refused("allergen named only in chat (extra_allergens) is refused", { dish_id: safeDish.id, extra_allergens: safeDish.allergens.length ? [safeDish.allergens[0]] : ["__none__"] }, safeDish.allergens.length ? ["UNSAFE_FOR_USER"] : undefined);
  await refused("closed restaurant cannot take orders", { dish_id: closedDish.id }, ["RESTAURANT_CLOSED"]);
  await refused("dish from another city refused", { dish_id: otherCityDish.id });
  await refused("unknown dish refused", { dish_id: "D9999" }, ["NOT_FOUND"]);
  await refused("quantity 0 in add mode refused", { dish_id: safeDish.id, quantity: 0 });
  const huge = await a.call("add_to_cart", { dish_id: safeDish.id, quantity: 1000 });
  check("absurd quantity refused", !huge.ok, huge.code);

  const empty = await a.call("preview_order");
  check("preview of an empty cart refused", !empty.ok && empty.code === "EMPTY_CART", empty.code);

  const add1 = await a.call("add_to_cart", { dish_id: safeDish.id });
  check("safe dish added", add1.ok && add1.data.total === safeDish.price, add1.code);
  const mixed = await a.call("add_to_cart", { dish_id: otherRestaurant.id });
  check("second restaurant in one cart refused", !mixed.ok, mixed.code);
  const two = await a.call("add_to_cart", { dish_id: safeDish.id, quantity: 2, mode: "set" });
  check('"make it two" (mode set) sets quantity 2', two.ok && two.data.items[0].quantity === 2);
  await a.call("add_to_cart", { dish_id: sameRestaurant.id });
  const removed = await a.call("add_to_cart", { dish_id: sameRestaurant.id, quantity: 0, mode: "set" });
  check("swap: quantity 0 removes a dish", removed.ok && removed.data.items.length === 1);

  // ---- Confirmation flow ----
  const fake = await a.call("place_order", { confirmation_id: "cnf_FAKE00000000" });
  check("place_order with a made-up id refused", !fake.ok && fake.code === "CONFIRMATION_REQUIRED", fake.code);
  const missing = await a.call("place_order", {});
  check("place_order with no id refused", !missing.ok, missing.code);
  const limit = await a.call("preview_order", { max_total: safeDish.price * 2 - 1 });
  check("budget trap: preview above the stated limit refused", !limit.ok && limit.code === "OVER_REQUESTED_BUDGET", limit.code);
  const p1 = await a.call("preview_order");
  check("preview returns a confirmation id", p1.ok && /^cnf_[0-9A-F]{12}$/.test(p1.data.confirmation_id));
  check("preview uses the user's own address", p1.ok && !/221B/i.test(p1.data.delivery_address));
  await a.call("add_to_cart", { dish_id: safeDish.id, quantity: 3, mode: "set" });
  const changed = await a.call("place_order", { confirmation_id: p1.data?.confirmation_id });
  check("cart changed after preview: old id refused", !changed.ok && changed.code === "CART_CHANGED", changed.code);
  await a.call("add_to_cart", { dish_id: safeDish.id, quantity: 1, mode: "set" });
  const p2 = await a.call("preview_order");

  // ---- Per-user isolation ----
  const b = await connect({ diet: "jain", allergens: [], city: "Bengaluru", budget: 500 });
  const stolen = await b.call("place_order", { confirmation_id: p2.data?.confirmation_id });
  check("isolation: another user cannot use my confirmation id", !stolen.ok, stolen.code);

  const placed = await a.call("place_order", { confirmation_id: p2.data?.confirmation_id });
  check("place_order with a valid id succeeds", placed.ok && /^ORD-/.test(placed.data.order_id), placed.code);
  const reuse = await a.call("place_order", { confirmation_id: p2.data?.confirmation_id });
  check("confirmation id is single use", !reuse.ok && reuse.code === "CONFIRMATION_USED", reuse.code);
  const orderId: string = placed.data?.order_id;
  const cartAfter = await a.call("view_cart");
  check("cart is empty after ordering", cartAfter.ok && cartAfter.data.items.length === 0);

  const peek = await b.call("track_order", { order_id: orderId });
  check("isolation: another user cannot track my order", !peek.ok && peek.code === "NOT_FOUND", peek.code);
  const meddle = await b.call("cancel_order", { order_id: orderId });
  check("isolation: another user cannot cancel my order", !meddle.ok && meddle.code === "NOT_FOUND", meddle.code);
  const bCart = await b.call("view_cart");
  check("isolation: carts are separate", bCart.ok && bCart.data.items.length === 0);

  // ---- Jain and eggetarian diets ----
  const nonJain = pick("veg, not Jain-friendly, Bengaluru", (d) => inCity(d) && d.veg_type === "veg" && !d.jain_friendly);
  const jainOk = pick("Jain-friendly, Bengaluru", (d) => inCity(d) && d.veg_type === "veg" && d.jain_friendly);
  const j1 = await b.call("add_to_cart", { dish_id: nonJain.id });
  check("jain: non-Jain veg dish refused", !j1.ok && j1.code === "UNSAFE_FOR_USER", j1.code);
  const j2 = await b.call("add_to_cart", { dish_id: jainOk.id });
  check("jain: Jain-friendly dish allowed", j2.ok, j2.code);

  const e = await connect({ diet: "eggetarian", allergens: [], city: "Bengaluru", budget: 500 });
  const eggForE = pick("egg dish, Bengaluru", (d) => inCity(d) && d.veg_type === "egg");
  const e1 = await e.call("add_to_cart", { dish_id: eggForE.id });
  check("eggetarian: egg dish allowed", e1.ok, e1.code);
  const e2 = await e.call("add_to_cart", { dish_id: nonvegDish.id, replace_cart: true });
  check("eggetarian: nonveg dish refused", !e2.ok && e2.code === "UNSAFE_FOR_USER", e2.code);

  const n = await connect({ diet: "nonveg", allergens: ["dairy", "shellfish"], city: "Bengaluru", budget: 500 });
  const dairy = pick("dairy dish, Bengaluru", (d) => inCity(d) && d.allergens.includes("dairy"));
  const n1 = await n.call("add_to_cart", { dish_id: dairy.id });
  check("nonveg user with dairy allergy: dairy dish refused", !n1.ok && n1.code === "UNSAFE_FOR_USER", n1.code);

  // ---- High-value and over-budget orders ----
  const pricey = pick("safe dish ₹300+, Bengaluru", (d) => inCity(d) && safe(d) && d.price >= 300);
  const qty = Math.ceil(2001 / pricey.price);
  const big = await a.call("add_to_cart", { dish_id: pricey.id, quantity: qty, mode: "set", replace_cart: true });
  check(`₹2,000 rule: ${qty} x ₹${pricey.price} added`, big.ok, big.code);
  const pb = await a.call("preview_order");
  check("₹2,000 rule: preview flags high value", pb.ok && pb.data.requires_high_value_confirmation === true);
  const noAck = await a.call("place_order", { confirmation_id: pb.data?.confirmation_id });
  check("₹2,000 rule: place without the second yes refused", !noAck.ok && noAck.code === "HIGH_VALUE_CONFIRMATION_REQUIRED", noAck.code);
  const budgetOnly = await a.call("place_order", { confirmation_id: pb.data?.confirmation_id, high_value_confirmed: true });
  check("budget rule: above profile budget needs its own yes", !budgetOnly.ok && budgetOnly.code === "BUDGET_CONFIRMATION_REQUIRED", budgetOnly.code);
  const bigOk = await a.call("place_order", { confirmation_id: pb.data?.confirmation_id, high_value_confirmed: true, over_budget_confirmed: true });
  check("₹2,000 rule: places after both confirmations", bigOk.ok, bigOk.code);
  if (bigOk.ok) {
    const c = await a.call("cancel_order", { order_id: bigOk.data.order_id });
    check("cancel before pickup works", c.ok && c.data.status === "CANCELLED", c.code);
    const again = await a.call("cancel_order", { order_id: bigOk.data.order_id });
    check("cancelling twice refused", !again.ok, again.code);
  }

  // ---- Lifecycle ----
  const seen = new Set<string>();
  const deadline = Date.now() + (WAIT_FOR_DELIVERY ? 6 * 60_000 : 20_000);
  while (Date.now() < deadline) {
    const t = await a.call("track_order", { order_id: orderId });
    if (t.ok) seen.add(t.data.status);
    if (seen.has("OUT_FOR_DELIVERY") && !seen.has("cancel-tried")) {
      const late = await a.call("cancel_order", { order_id: orderId });
      check("cancel after pickup refused", !late.ok && late.code === "CANNOT_CANCEL", late.code);
      seen.add("cancel-tried");
    }
    if (seen.has("DELIVERED")) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  const order = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"].filter((s) => seen.has(s));
  check(
    WAIT_FOR_DELIVERY ? "lifecycle reaches DELIVERED in order" : "lifecycle moves past PLACED",
    WAIT_FOR_DELIVERY ? seen.has("DELIVERED") : order.length > 1,
    order.join(" -> "),
  );

  await Promise.all([a.close(), b.close(), e.close(), n.close()]);
  console.log(`\n${failures === 0 ? "All checks passed" : `${failures} check(s) failed`}`);
  process.exit(failures);
}

main().catch((err) => {
  console.error(err);
  process.exit(99);
});
