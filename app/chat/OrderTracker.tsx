"use client";

import { useEffect, useState } from "react";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const LABEL: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Being prepared",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

interface Tracking {
  order_id: string;
  status: string;
  total: number;
  minutes_remaining: number;
  items: { name: string; quantity: number }[];
}

/** Live tracking: the server pushes each status change over Server-Sent Events. */
export function OrderTracker({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Tracking | null>(null);

  useEffect(() => {
    const es = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/events`);
    es.addEventListener("status", (e) => {
      const data = JSON.parse((e as MessageEvent).data) as Tracking;
      setOrder(data);
      if (data.status === "DELIVERED" || data.status === "CANCELLED") es.close();
    });
    return () => es.close();
  }, [orderId]);

  const reached = order ? STEPS.indexOf(order.status) : -1;
  const cancelled = order?.status === "CANCELLED";
  return (
    <div className="tracker" aria-live="polite">
      <div className="tracker-head">
        <p className={`status ${cancelled ? "cancelled" : order?.status === "DELIVERED" ? "delivered" : ""}`}>
          {order ? (LABEL[order.status] ?? order.status) : "Connecting…"}
        </p>
        <span className="id mono">{orderId}</span>
      </div>
      {order && !cancelled && (
        <div className="timeline">
          {STEPS.map((s, i) => {
            // Steps behind the current one are done; the last step is done once reached.
            const done = i < reached || (i === reached && s === "DELIVERED");
            return (
              <div key={s} className={`tl ${done ? "done" : i === reached ? "current" : ""}`}>
                <i>{done ? "✓" : ""}</i>
                <span>{LABEL[s]}</span>
              </div>
            );
          })}
        </div>
      )}
      {order && (
        <p className="items">
          {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · ₹{order.total}
          {order.minutes_remaining > 0 && !cancelled ? ` · about ${order.minutes_remaining} min left` : ""}
        </p>
      )}
    </div>
  );
}
