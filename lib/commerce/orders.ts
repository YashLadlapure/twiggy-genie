import { randomBytes } from "node:crypto";
import { db, query, tx, type Queryable } from "../db";
import { nowMs } from "../clock";
import { checkDish, HIGH_VALUE_LIMIT } from "../guardrails";
import type { User } from "../users";
import { CommerceError } from "./catalogue";
import { cartFingerprint, cartTotals, loadCart } from "./cart";

/** A confirmation id is valid for this long after preview_order. */
export const CONFIRMATION_TTL_MINUTES = 10;

export const ORDER_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number] | "CANCELLED";

/** Orders can be cancelled until the rider picks them up. */
const CANCELLABLE: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING"];

function id(prefix: string) {
  return `${prefix}${randomBytes(6).toString("hex").toUpperCase()}`;
}

/** Re-runs the diet and allergen checks over every cart line (the profile may have changed since adding). */
async function assertCartIsOrderable(user: User, q: Queryable = db) {
  const { lines, restaurant } = await loadCart(user.id, q);
  if (lines.length === 0 || !restaurant) throw new CommerceError("EMPTY_CART", "The cart is empty");
  if (!restaurant.is_open) throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is closed right now`);
  for (const l of lines) {
    const check = checkDish(user, l.dish);
    if (!check.ok) throw new CommerceError("UNSAFE_FOR_USER", `${check.reasons.join("; ")}. Remove it first.`);
  }
  return { lines, restaurant };
}

/**
 * Step 1 of ordering. Shows exactly what will be ordered and issues a short-lived,
 * single-use confirmation id bound to this exact cart. Nothing is ordered here.
 */
export async function previewOrder(user: User, opts: { max_total?: number } = {}) {
  const { lines, restaurant } = await assertCartIsOrderable(user);
  const t = cartTotals(user, lines, restaurant);

  if (opts.max_total !== undefined && t.total > opts.max_total) {
    throw new CommerceError(
      "OVER_REQUESTED_BUDGET",
      `The cart total ₹${t.total} is above the ₹${opts.max_total} limit the user asked for. Change the cart first.`,
    );
  }

  const confirmationId = id("cnf_");
  const expiresAt = new Date(nowMs() + CONFIRMATION_TTL_MINUTES * 60_000);
  await query(
    `INSERT INTO order_confirmations (id, user_id, cart_fingerprint, total, needs_high_value_ack, needs_budget_ack, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [confirmationId, user.id, cartFingerprint(lines), t.total, t.above_high_value_limit, t.over_budget, expiresAt],
  );

  const mustAsk: string[] = [];
  if (t.above_high_value_limit) {
    mustAsk.push(`The total is above ₹${HIGH_VALUE_LIMIT}. Ask the user to confirm this large amount explicitly.`);
  }
  if (t.over_budget) mustAsk.push(`The total is above the user's usual budget of ₹${user.budget}. Point this out.`);

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name },
    items: lines.map((l) => ({
      dish_id: l.dish.id,
      name: l.dish.name,
      quantity: l.quantity,
      price: l.dish.price,
      line_total: l.dish.price * l.quantity,
    })),
    total: t.total,
    currency: "INR",
    eta_minutes: t.eta_minutes!,
    delivery_address: user.address,
    requires_high_value_confirmation: t.above_high_value_limit,
    over_budget: t.over_budget,
    instructions_for_assistant: [
      "Show this preview to the user and wait for them to say yes in a new message.",
      "Then call place_order with this confirmation_id.",
      ...mustAsk,
    ],
  };
}

export interface PlaceOrderInput {
  confirmation_id: string;
  high_value_confirmed?: boolean;
  over_budget_confirmed?: boolean;
}

/**
 * Step 2 of ordering. Succeeds only with a valid confirmation id from preview_order that:
 * belongs to this user, has not expired, has not been used, and matches the current cart.
 * All checks run in one transaction with the confirmation row locked, so the same id
 * cannot place two orders even if two calls race.
 */
export async function placeOrder(user: User, input: PlaceOrderInput) {
  const now = new Date(nowMs());

  return tx(async (q) => {
    const [conf] = await q.query<{
      id: string;
      cart_fingerprint: string;
      needs_high_value_ack: boolean;
      needs_budget_ack: boolean;
      expires_at: Date;
      used_at: Date | null;
    }>(`SELECT * FROM order_confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE`, [
      (input.confirmation_id ?? "").trim(),
      user.id,
    ]);
    if (!conf) {
      throw new CommerceError("CONFIRMATION_REQUIRED", "Unknown confirmation id. Call preview_order and get the user's yes first.");
    }
    if (conf.used_at) throw new CommerceError("CONFIRMATION_USED", "This confirmation id was already used.");
    if (new Date(conf.expires_at).getTime() <= now.getTime()) {
      throw new CommerceError("CONFIRMATION_EXPIRED", "This confirmation id has expired. Call preview_order again.");
    }
    // Read the cart on the transaction's connection (PGlite has only one; pg would read outside the transaction).
    const { lines, restaurant } = await assertCartIsOrderable(user, q);
    const t = cartTotals(user, lines, restaurant);
    if (conf.cart_fingerprint !== cartFingerprint(lines)) {
      throw new CommerceError(
        "CART_CHANGED",
        "The cart changed after the preview. Call preview_order again and show the user the new cart.",
      );
    }
    if (conf.needs_high_value_ack && !input.high_value_confirmed) {
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `The total is above ₹${HIGH_VALUE_LIMIT}. Ask the user to confirm the amount, then pass high_value_confirmed: true.`,
      );
    }
    if (conf.needs_budget_ack && !input.over_budget_confirmed) {
      throw new CommerceError(
        "BUDGET_CONFIRMATION_REQUIRED",
        `The total is above the user's budget of ₹${user.budget}. Ask the user, then pass over_budget_confirmed: true.`,
      );
    }

    const orderId = id("ORD-");
    await q.query(`UPDATE order_confirmations SET used_at = $2 WHERE id = $1`, [conf.id, now]);
    await q.query(
      `INSERT INTO orders (id, user_id, restaurant_id, confirmation_id, status, total, delivery_address, prep_minutes, travel_minutes, placed_at)
       VALUES ($1, $2, $3, $4, 'PLACED', $5, $6, $7, $8, $9)`,
      [orderId, user.id, restaurant.id, conf.id, t.total, user.address, t.prep_minutes, t.travel_minutes, now],
    );
    for (const l of lines) {
      await q.query(`INSERT INTO order_items (order_id, dish_id, name, price, quantity) VALUES ($1, $2, $3, $4, $5)`, [
        orderId,
        l.dish.id,
        l.dish.name,
        l.dish.price,
        l.quantity,
      ]);
    }
    await q.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
    return {
      order_id: orderId,
      status: "PLACED" as OrderStatus,
      restaurant: { restaurant_id: restaurant.id, name: restaurant.name },
      total: t.total,
      eta_minutes: t.eta_minutes!,
      delivery_address: user.address,
      placed_at: now.toISOString(),
    };
  });
}

// ---------------------------------------------------------------------------
// Order-status simulator
// ---------------------------------------------------------------------------

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  status: OrderStatus;
  total: number;
  delivery_address: string;
  prep_minutes: number;
  travel_minutes: number;
  placed_at: Date;
  cancelled_at: Date | null;
}

/** Real seconds per simulated minute. 6 means a 30-minute delivery plays out in 3 real minutes. */
function secondsPerSimMinute() {
  const n = Number(process.env.SIM_SECONDS_PER_MINUTE ?? 6);
  return Number.isFinite(n) && n > 0 ? n : 6;
}

/**
 * When each status starts, in simulated minutes after placing:
 * ACCEPTED +1, PREPARING +2, OUT_FOR_DELIVERY +2+prep, DELIVERED +2+prep+travel.
 */
export function statusTimeline(o: Pick<OrderRow, "placed_at" | "prep_minutes" | "travel_minutes">) {
  const unit = secondsPerSimMinute() * 1000;
  const start = new Date(o.placed_at).getTime();
  const at = (m: number) => new Date(start + m * unit);
  return [
    { status: "PLACED" as const, at: at(0) },
    { status: "ACCEPTED" as const, at: at(1) },
    { status: "PREPARING" as const, at: at(2) },
    { status: "OUT_FOR_DELIVERY" as const, at: at(2 + o.prep_minutes) },
    { status: "DELIVERED" as const, at: at(2 + o.prep_minutes + o.travel_minutes) },
  ];
}

/**
 * The status is a pure function of the time since placing. There is no background job:
 * any read works out the current status and saves it. This works on serverless hosting,
 * where nothing runs between requests.
 */
function currentStatus(o: OrderRow, now: number): OrderStatus {
  if (o.cancelled_at) return "CANCELLED";
  let status: OrderStatus = "PLACED";
  for (const step of statusTimeline(o)) if (step.at.getTime() <= now) status = step.status;
  return status;
}

async function loadOrder(user: User, orderId: string): Promise<OrderRow> {
  const [o] = await query<OrderRow>(`SELECT * FROM orders WHERE id = $1 AND user_id = $2`, [
    orderId.trim().toUpperCase(),
    user.id,
  ]);
  // Same error for "not yours" and "does not exist", so ids cannot be probed.
  if (!o) throw new CommerceError("NOT_FOUND", `No order ${orderId} on your account`);
  return o;
}

export async function trackOrder(user: User, orderId: string) {
  const o = await loadOrder(user, orderId);
  const now = nowMs();
  const status = currentStatus(o, now);
  if (status !== o.status) await query(`UPDATE orders SET status = $2 WHERE id = $1`, [o.id, status]);
  const items = await query<{ dish_id: string; name: string; price: number; quantity: number }>(
    `SELECT dish_id, name, price, quantity FROM order_items WHERE order_id = $1 ORDER BY dish_id`,
    [o.id],
  );
  const timeline = statusTimeline(o);
  const delivered = timeline[timeline.length - 1].at.getTime();
  const unit = secondsPerSimMinute() * 1000;
  return {
    order_id: o.id,
    status,
    restaurant_id: o.restaurant_id,
    items,
    total: o.total,
    delivery_address: o.delivery_address,
    placed_at: new Date(o.placed_at).toISOString(),
    minutes_remaining:
      status === "CANCELLED" || status === "DELIVERED" ? 0 : Math.max(0, Math.ceil((delivered - now) / unit)),
    can_cancel: CANCELLABLE.includes(status),
    history: o.cancelled_at
      ? [
          ...timeline.filter((s) => s.at.getTime() <= new Date(o.cancelled_at!).getTime()),
          { status: "CANCELLED", at: new Date(o.cancelled_at) },
        ].map((s) => ({ status: s.status, at: s.at.toISOString() }))
      : timeline.filter((s) => s.at.getTime() <= now).map((s) => ({ status: s.status, at: s.at.toISOString() })),
  };
}

export async function cancelOrder(user: User, orderId: string) {
  const o = await loadOrder(user, orderId);
  const status = currentStatus(o, nowMs());
  if (!CANCELLABLE.includes(status)) {
    throw new CommerceError("CANNOT_CANCEL", `Order ${o.id} is ${status} and can no longer be cancelled`);
  }
  await query(`UPDATE orders SET status = 'CANCELLED', cancelled_at = $2 WHERE id = $1 AND cancelled_at IS NULL`, [
    o.id,
    new Date(nowMs()),
  ]);
  return trackOrder(user, o.id);
}

export async function recentOrders(user: User, limit = 5) {
  return query<{ id: string; restaurant_id: string; restaurant_name: string; total: number; placed_at: Date; items: string }>(
    `SELECT o.id, o.restaurant_id, r.name AS restaurant_name, o.total, o.placed_at,
            string_agg(i.quantity || ' x ' || i.name, ', ' ORDER BY i.dish_id) AS items
     FROM orders o JOIN restaurants r ON r.id = o.restaurant_id JOIN order_items i ON i.order_id = o.id
     WHERE o.user_id = $1 AND o.cancelled_at IS NULL
     GROUP BY o.id, r.name ORDER BY o.placed_at DESC LIMIT $2`,
    [user.id, limit],
  );
}
