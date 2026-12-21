import { db, query, tx, type Queryable } from "../db";
import { etaMinutes, travelMinutes } from "../geo";
import { checkDish, HIGH_VALUE_LIMIT, MAX_QUANTITY_PER_DISH } from "../guardrails";
import type { User } from "../users";
import { CommerceError, getDish, getRestaurant, type DishRow, type RestaurantRow } from "./catalogue";

export interface CartLine {
  dish: DishRow;
  quantity: number;
}

export async function loadCart(
  userId: string,
  q: Queryable = db,
): Promise<{ lines: CartLine[]; restaurant: RestaurantRow | null }> {
  const rows = await q.query<DishRow & { quantity: number }>(
    `SELECT d.*, c.quantity FROM cart_items c JOIN dishes d ON d.id = c.dish_id
     WHERE c.user_id = $1 ORDER BY c.added_at, d.id`,
    [userId],
  );
  const lines = rows.map(({ quantity, ...dish }) => ({ dish: dish as DishRow, quantity }));
  const restaurant = lines.length ? await getRestaurant(lines[0].dish.restaurant_id, q) : null;
  return { lines, restaurant };
}

/** Same cart => same fingerprint. Used to tie a confirmation id to the exact cart that was previewed. */
export function cartFingerprint(lines: CartLine[]): string {
  return lines
    .map((l) => `${l.dish.id}x${l.quantity}`)
    .sort()
    .join(",");
}

export function cartTotals(user: User, lines: CartLine[], restaurant: RestaurantRow | null) {
  const total = lines.reduce((s, l) => s + l.dish.price * l.quantity, 0);
  const travel = restaurant ? travelMinutes(restaurant, user) : 0;
  const prep = Math.max(0, ...lines.map((l) => l.dish.prep_minutes));
  return {
    total,
    prep_minutes: prep,
    travel_minutes: travel,
    eta_minutes: lines.length ? etaMinutes(prep, travel) : null,
    over_budget: lines.length > 0 && total > user.budget,
    above_high_value_limit: total > HIGH_VALUE_LIMIT,
  };
}

export async function viewCart(user: User) {
  const { lines, restaurant } = await loadCart(user.id);
  const t = cartTotals(user, lines, restaurant);
  return {
    restaurant: restaurant ? { restaurant_id: restaurant.id, name: restaurant.name, is_open: restaurant.is_open } : null,
    items: lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      price: l.dish.price,
      quantity: l.quantity,
      line_total: l.dish.price * l.quantity,
      veg_type: l.dish.veg_type,
      allergens: l.dish.allergens,
    })),
    item_count: lines.reduce((s, l) => s + l.quantity, 0),
    total: t.total,
    currency: "INR",
    eta_minutes: t.eta_minutes,
    budget: user.budget,
    over_budget: t.over_budget,
    above_high_value_limit: t.above_high_value_limit,
    high_value_limit: HIGH_VALUE_LIMIT,
  };
}

export interface AddToCartInput {
  dish_id: string;
  quantity: number;
  mode?: "add" | "set";
  replace_cart?: boolean;
  extra_allergens?: string[];
}

/**
 * Adds or updates a dish. Every safety rule is checked here, on the server,
 * regardless of what the caller (Genie, Claude Desktop, a script) believes:
 * diet, allergens, closed restaurant, city, one restaurant per cart, quantity limits.
 */
export async function addToCart(user: User, input: AddToCartInput) {
  const dish = await getDish(input.dish_id);
  if (!dish) throw new CommerceError("NOT_FOUND", `No dish with id ${input.dish_id}`);
  const restaurant = (await getRestaurant(dish.restaurant_id))!;
  const mode = input.mode ?? "add";

  if (!Number.isInteger(input.quantity) || input.quantity < 0 || input.quantity > MAX_QUANTITY_PER_DISH) {
    throw new CommerceError("BAD_QUANTITY", `Quantity must be a whole number from 0 to ${MAX_QUANTITY_PER_DISH}`);
  }
  if (mode === "add" && input.quantity === 0) {
    throw new CommerceError("BAD_QUANTITY", "Use mode 'set' with quantity 0 to remove a dish");
  }

  // Removing never needs the other checks.
  if (mode === "set" && input.quantity === 0) {
    await query(`DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2`, [user.id, dish.id]);
    return viewCart(user);
  }

  const safety = checkDish(user, dish, input.extra_allergens);
  if (!safety.ok) throw new CommerceError("UNSAFE_FOR_USER", `Not added. ${safety.reasons.join("; ")}.`);
  if (!restaurant.is_open) {
    throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders right now`);
  }
  if (restaurant.city.toLowerCase() !== user.city.toLowerCase()) {
    throw new CommerceError(
      "OUT_OF_AREA",
      `${restaurant.name} is in ${restaurant.city}; your delivery address is in ${user.city}`,
    );
  }

  await tx(async (q) => {
    const current = await q.query<{ dish_id: string; restaurant_id: string; quantity: number }>(
      `SELECT c.dish_id, d.restaurant_id, c.quantity FROM cart_items c JOIN dishes d ON d.id = c.dish_id WHERE c.user_id = $1`,
      [user.id],
    );
    const otherRestaurant = current.find((c) => c.restaurant_id !== restaurant.id);
    if (otherRestaurant) {
      if (!input.replace_cart) {
        throw new CommerceError(
          "DIFFERENT_RESTAURANT",
          "Your cart has dishes from another restaurant. A cart holds one restaurant; pass replace_cart: true to empty it first.",
        );
      }
      await q.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
    }
    const existing = otherRestaurant ? undefined : current.find((c) => c.dish_id === dish.id);
    const newQty = mode === "add" ? (existing?.quantity ?? 0) + input.quantity : input.quantity;
    if (newQty > MAX_QUANTITY_PER_DISH) {
      throw new CommerceError("BAD_QUANTITY", `At most ${MAX_QUANTITY_PER_DISH} of one dish per order`);
    }
    await q.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [user.id, dish.id, newQty],
    );
  });
  return viewCart(user);
}

export async function clearCart(userId: string) {
  await query(`DELETE FROM cart_items WHERE user_id = $1`, [userId]);
}
