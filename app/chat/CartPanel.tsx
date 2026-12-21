"use client";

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
  return (
    <div>
      <h3>Your cart</h3>
      {!cart || cart.items.length === 0 ? (
        <p className="small muted">Empty. Ask Genie for something to eat.</p>
      ) : (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            {cart.restaurant?.name}
          </p>
          {cart.items.map((it) => (
            <div className="line" key={it.dish_id}>
              <span>
                {it.quantity} × {it.name}
              </span>
              <span>₹{it.line_total}</span>
            </div>
          ))}
          <div className="total">
            <span>Total</span>
            <span>₹{cart.total}</span>
          </div>
          {cart.eta_minutes !== null && <p className="small muted">About {cart.eta_minutes} min to your door</p>}
          {cart.over_budget && <p className="warn">Above your usual ₹{cart.budget}</p>}
          {cart.above_high_value_limit && <p className="warn">Above ₹2,000: needs a second confirmation</p>}
        </>
      )}
    </div>
  );
}
