"use client";

import Markdown from "react-markdown";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@/lib/users";
import { CartPanel, type Cart } from "./CartPanel";
import { OrderTracker } from "./OrderTracker";
import { useVoice } from "./useVoice";

interface ToolPart {
  type: string;
  toolCallId: string;
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: unknown;
  output?: Record<string, unknown> & { ok?: boolean };
  errorText?: string;
}

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants",
  get_menu: "Reading the menu",
  add_to_cart: "Updating the cart",
  view_cart: "Checking the cart",
  preview_order: "Preparing a preview",
  place_order: "Placing the order",
  track_order: "Tracking the order",
  cancel_order: "Cancelling the order",
};

/** Suggestions change with the time of day (a small bonus feature). */
function suggestions(): string[] {
  const h = new Date().getHours();
  if (h < 11) return ["A light breakfast under ₹200", "Idli or dosa, ready in 30 minutes"];
  if (h < 16) return ["A quick veg lunch under ₹300", "Something spicy under ₹300 in 30 minutes"];
  if (h < 19) return ["A snack under ₹150", "Chaat or street food nearby"];
  return ["Dinner for two under ₹800", "Biryani, not too spicy", "A dessert under ₹150"];
}

export function ChatClient({ user }: { user: User }) {
  const { messages, sendMessage, status, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<Cart | null>(null);
  const [orders, setOrders] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  const send = useCallback(
    (text: string) => {
      if (!text.trim() || busy) return;
      sendMessage({ text });
      setInput("");
    },
    [busy, sendMessage],
  );
  const voice = useVoice(send);

  const refreshCart = useCallback(async () => {
    const res = await fetch("/api/cart");
    if (res.ok) setCart(await res.json());
  }, []);

  // Refresh the cart panel whenever a tool finishes, and pick up newly placed orders.
  const finishedTools = messages.flatMap((m) => m.parts).filter((p) => (p as ToolPart).state === "output-available");
  useEffect(() => {
    void refreshCart();
    const placed = finishedTools
      .filter((p) => p.type === "tool-place_order" && (p as ToolPart).output?.ok)
      .map((p) => String((p as ToolPart).output!.order_id));
    setOrders((prev) => (placed.length !== prev.length ? placed : prev));
  }, [finishedTools.length, refreshCart]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Scroll only the message list; scrollIntoView would also scroll the page and hide the top bar.
    const list = listRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  // Read Genie's finished replies aloud when voice replies are on.
  const lastSpoken = useRef("");
  useEffect(() => {
    if (status !== "ready" || !voice.speakReplies) return;
    const last = messages.at(-1);
    if (last?.role !== "assistant" || last.id === lastSpoken.current) return;
    lastSpoken.current = last.id;
    voice.speak(textOf(last));
  }, [status, messages, voice]);

  return (
    <div className="chat-shell">
      <section className="chat-main">
        <div className="messages" ref={listRef}>
          {messages.length === 0 && (
            <div className="msg assistant">
              <div className="bubble">
                Hi{user.name ? ` ${user.name}` : ""}! I&apos;m Genie. Tell me what you feel like eating. I know you&apos;re{" "}
                {user.diet}
                {user.allergens.length ? ` and avoid ${user.allergens.join(", ")}` : ""}, delivering in {user.city}.
              </div>
            </div>
          )}
          {messages.map((m) => (
            <Message key={m.id} message={m} onConfirm={() => send("Yes, place the order")} busy={busy} />
          ))}
          {status === "submitted" && <p className="typing">Genie is thinking…</p>}
          {error && <p className="error">{error.message || "Something went wrong. Please try again."}</p>}
        </div>
        <div className="composer">
          {messages.length === 0 && (
            <div className="chips">
              {suggestions().map((s) => (
                <button key={s} type="button" onClick={() => send(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={voice.listening ? "Listening…" : "e.g. something spicy under ₹300, arriving in 30 minutes"}
              aria-label="Message Genie"
            />
            {voice.supported && (
              <button
                type="button"
                className={voice.listening ? "" : "secondary"}
                onClick={voice.listening ? voice.stop : voice.listen}
                title="Speak your order"
                aria-label="Speak your order"
              >
                {voice.listening ? "■" : "🎤"}
              </button>
            )}
            <button disabled={busy || !input.trim()}>Send</button>
          </form>
          {voice.supported && (
            <label className="small muted" style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
              <input
                type="checkbox"
                checked={voice.speakReplies}
                onChange={(e) => voice.setSpeakReplies(e.target.checked)}
                style={{ width: "auto" }}
              />
              Read replies aloud
            </label>
          )}
        </div>
      </section>
      <aside className="side">
        <CartPanel cart={cart} />
        {orders.map((id) => (
          <OrderTracker key={id} orderId={id} />
        ))}
      </aside>
    </div>
  );
}

function textOf(m: UIMessage) {
  return m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");
}

function Message({ message, onConfirm, busy }: { message: UIMessage; onConfirm: () => void; busy: boolean }) {
  return (
    <div className={`msg ${message.role}`}>
      {message.parts.map((part, i) => {
        if (part.type === "text") {
          return part.text.trim() ? (
            <div key={i} className="bubble md">
              <Markdown>{part.text}</Markdown>
            </div>
          ) : null;
        }
        if (part.type.startsWith("tool-")) {
          const tp = part as unknown as ToolPart;
          const name = tp.type.slice(5);
          return (
            <div key={i}>
              <ToolTrace name={name} part={tp} />
              {name === "preview_order" && tp.state === "output-available" && tp.output?.ok && (
                <PreviewCard preview={tp.output} onConfirm={onConfirm} busy={busy} />
              )}
            </div>
          );
        }
        return null;
      })}
    </div>
  );
}

/** A readable trace of each tool call: what Genie asked for and what came back. */
function ToolTrace({ name, part }: { name: string; part: ToolPart }) {
  const failed = part.state === "output-error" || (part.state === "output-available" && part.output?.ok === false);
  const running = part.state === "input-streaming" || part.state === "input-available";
  const error = part.output?.error as { code?: string; message?: string } | undefined;
  return (
    <details className={`tool ${failed ? "err" : ""}`}>
      <summary>
        {running ? "⏳" : failed ? "⛔" : "✓"} <b>{TOOL_LABELS[name] ?? name}</b> <code>{name}</code>
        {failed && error?.code ? ` — ${error.code}` : ""}
      </summary>
      <pre>{JSON.stringify({ input: part.input, output: part.output ?? part.errorText }, null, 2)}</pre>
    </details>
  );
}

function PreviewCard({ preview, onConfirm, busy }: { preview: Record<string, unknown>; onConfirm: () => void; busy: boolean }) {
  const items = preview.items as { name: string; quantity: number; line_total: number }[];
  const restaurant = preview.restaurant as { name: string };
  return (
    <div className="preview">
      <h4>Order preview · {restaurant.name}</h4>
      {items.map((it) => (
        <div className="line" key={it.name}>
          <span>
            {it.quantity} × {it.name}
          </span>
          <span>₹{it.line_total}</span>
        </div>
      ))}
      <div className="total">
        <span>Total</span>
        <span>₹{String(preview.total)}</span>
      </div>
      <p className="small muted">
        Arrives in about {String(preview.eta_minutes)} min · {String(preview.delivery_address)}
      </p>
      {preview.requires_high_value_confirmation ? <p className="warn">Above ₹2,000: Genie will ask you once more.</p> : null}
      {preview.over_budget ? <p className="warn">Above your usual budget.</p> : null}
      <div className="actions">
        <button onClick={onConfirm} disabled={busy}>
          Yes, place the order
        </button>
      </div>
    </div>
  );
}
