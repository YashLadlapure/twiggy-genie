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

  const reached = order ? STEPS.indexOf(order.status) : 0;
  return (
    <div className="card" style={{ padding: "0.9rem" }}>
      <h3>Order {orderId}</h3>
      {!order ? (
        <p className="small muted">Connecting…</p>
      ) : (
        <>
          <p className="status" style={{ margin: 0, color: order.status === "CANCELLED" ? "var(--bad)" : undefined }}>
            {LABEL[order.status] ?? order.status}
          </p>
          {order.status !== "CANCELLED" && (
            <div className="steps" aria-label={`Step ${reached + 1} of ${STEPS.length}`}>
              {STEPS.map((s, i) => (
                <span key={s} className={i <= reached ? "done" : ""} />
              ))}
            </div>
          )}
          <p className="small muted">
            {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · ₹{order.total}
            {order.minutes_remaining > 0 ? ` · about ${order.minutes_remaining} min left` : ""}
          </p>
        </>
      )}
    </div>
  );
}
