"use client";

import { BagIcon, ClockIcon } from "../Icons";

export interface Cart {
  restaurant: { name: string; is_open: boolean } | null;
  items: { dish_id: string; name: string; price: number; quantity: number; line_total: number }[];
  total: number;
  eta_minutes: number | null;
  budget: number;
  over_budget: boolean;
  above_high_value_limit: boolean;
}

export function CartPanel({ cart }: { cart: Cart | null }) {
  const count = cart?.items.reduce((n, it) => n + it.quantity, 0) ?? 0;
  return (
    <div className="side-section">
      <h3 className="side-title">
        Your cart {count > 0 && <span className="badge">{count} item{count === 1 ? "" : "s"}</span>}
      </h3>
      {!cart || cart.items.length === 0 ? (
        <div className="empty-cart">
          <span className="ic">
            <BagIcon />
          </span>
          <span>Your cart is empty.</span>
          <span className="small">Ask Genie for something to eat.</span>
        </div>
      ) : (
        <>
          <p className="restaurant">{cart.restaurant?.name}</p>
          <div>
            {cart.items.map((it) => (
              <div className="line" key={it.dish_id}>
                <span>
                  <span className="q">{it.quantity}×</span>
                  {it.name}
                </span>
                <span>₹{it.line_total}</span>
              </div>
            ))}
            <div className="total">
              <span>Total</span>
              <span>₹{cart.total}</span>
            </div>
          </div>
          {cart.eta_minutes !== null && (
            <span className="badge" style={{ justifySelf: "start" }}>
              <ClockIcon size={13} /> About {cart.eta_minutes} min to your door
            </span>
          )}
          {cart.over_budget && <p className="warn">Above your usual ₹{cart.budget}</p>}
          {cart.above_high_value_limit && <p className="warn">Above ₹2,000: needs a second confirmation</p>}
        </>
      )}
    </div>
  );
}
