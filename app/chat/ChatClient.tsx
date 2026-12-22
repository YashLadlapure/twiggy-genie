"use client";

import Markdown from "react-markdown";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@/lib/users";
import { ArrowIcon, ClockIcon, MicIcon, PinIcon, SendIcon, SparkIcon, StopIcon } from "../Icons";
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

/** What became of an order preview: still open, ordered, or replaced by a newer preview. */
type PreviewState = "active" | "placed" | "replaced";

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

const DIET_LABEL: Record<string, string> = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-veg",
};

/** Suggestions change with the time of day (a small bonus feature). */
function suggestions(): string[] {
  const h = new Date().getHours();
  if (h < 11) return ["A light breakfast under ₹200", "Idli or dosa, ready in 30 minutes", "South Indian under ₹250", "Something light and healthy"];
  if (h < 16) return ["A quick veg lunch under ₹300", "Something spicy under ₹300 in 30 minutes", "A thali for one", "Biryani, not too spicy"];
  if (h < 19) return ["A snack under ₹150", "Chaat or street food nearby", "Something sweet under ₹200", "Tea-time snacks for two"];
  return ["Dinner for two under ₹800", "Biryani, not too spicy", "A dessert under ₹150", "Same as last time"];
}

const isTool = (p: UIMessage["parts"][number]) => p.type.startsWith("tool-");
const okOutput = (p: ToolPart) => p.state === "output-available" && p.output?.ok !== false;

export function ChatClient({ user }: { user: User }) {
  const { messages, sendMessage, status, error } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<Cart | null>(null);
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

  // Walk every tool call in order: which orders were placed, and what became of each preview.
  const { orders, previews, finished } = useMemo(() => {
    const orders: string[] = [];
    const previews = new Map<string, PreviewState>();
    let openPreview: string | null = null;
    let finished = 0;
    for (const p of messages.flatMap((m) => m.parts).filter(isTool) as unknown as ToolPart[]) {
      if (p.state === "output-available") finished++;
      if (!okOutput(p)) continue;
      if (p.type === "tool-preview_order") {
        if (openPreview) previews.set(openPreview, "replaced");
        previews.set(p.toolCallId, "active");
        openPreview = p.toolCallId;
      } else if (p.type === "tool-place_order") {
        orders.push(String(p.output!.order_id));
        if (openPreview) previews.set(openPreview, "placed");
        openPreview = null;
      }
    }
    return { orders, previews, finished };
  }, [messages]);

  // Refresh the cart panel whenever a tool finishes.
  useEffect(() => {
    void refreshCart();
  }, [finished, refreshCart]);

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

  const firstName = user.name.replace(/\s*\(demo\)$/, "").split(" ")[0];

  return (
    <div className="chat-shell">
      <section className="chat-main">
        <div className="messages" ref={listRef}>
          {messages.length === 0 && (
            <div className="welcome">
              <div>
                <h2>{firstName ? `Hi ${firstName}, hungry?` : "Hungry?"}</h2>
                <p className="lead">
                  Tell Genie what you feel like. It only shows dishes that fit your profile, and orders after you say
                  yes.
                </p>
              </div>
              <div className="suggest-grid">
                {suggestions().map((s) => (
                  <button key={s} type="button" className="suggest" onClick={() => send(s)}>
                    {s}
                    <span className="arrow">
                      <ArrowIcon size={16} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => (
            <Message key={m.id} message={m} previews={previews} onConfirm={() => send("Yes, place the order")} busy={busy} />
          ))}
          {status === "submitted" && (
            <div className="msg assistant typing">
              <span className="avatar">
                <SparkIcon size={16} />
              </span>
              <span className="dots" aria-label="Genie is thinking">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
          {error && <p className="error">{error.message || "Something went wrong. Please try again."}</p>}
        </div>

        <div className="composer-wrap">
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            {voice.supported && (
              <button
                type="button"
                className={`icon mic ${voice.listening ? "on" : "soft"}`}
                onClick={voice.listening ? voice.stop : voice.listen}
                title={voice.listening ? "Stop listening" : "Speak your order"}
                aria-label={voice.listening ? "Stop listening" : "Speak your order"}
              >
                {voice.listening ? <StopIcon /> : <MicIcon />}
              </button>
            )}
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={voice.listening ? "Listening…" : "Something spicy under ₹300, in 30 minutes…"}
              aria-label="Message Genie"
            />
            <button className="icon" disabled={busy || !input.trim()} aria-label="Send">
              <SendIcon />
            </button>
          </form>
          <div className="composer-foot">
            <span>Genie never orders without your yes.</span>
            {voice.supported && (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={voice.speakReplies}
                  onChange={(e) => voice.setSpeakReplies(e.target.checked)}
                />
                Read replies aloud
              </label>
            )}
          </div>
        </div>
      </section>

      <aside className="side">
        <div className="side-section">
          <h3 className="side-title">
            Ordering for <a href="/profile">Edit</a>
          </h3>
          <div className="profile-card">
            <div className="row">
              <span className={`badge ${user.diet === "nonveg" ? "nonveg" : "veg"}`}>
                <span className="dot" /> {DIET_LABEL[user.diet] ?? user.diet}
              </span>
              {user.allergens.map((a) => (
                <span key={a} className="badge allergen">
                  No {a.replace("_", " ")}
                </span>
              ))}
              <span className="badge">Usual ₹{user.budget}</span>
            </div>
            <div className="addr">
              <PinIcon size={15} />
              <span>{user.address}</span>
            </div>
          </div>
        </div>
        <CartPanel cart={cart} />
        {orders.length > 0 && (
          <div className="side-section">
            <h3 className="side-title">Your orders</h3>
            {[...orders].reverse().map((id) => (
              <OrderTracker key={id} orderId={id} />
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function textOf(m: UIMessage) {
  return m.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ");
}

function Message({
  message,
  previews,
  onConfirm,
  busy,
}: {
  message: UIMessage;
  previews: Map<string, PreviewState>;
  onConfirm: () => void;
  busy: boolean;
}) {
  const isUser = message.role === "user";
  const tools = message.parts.filter(isTool) as unknown as ToolPart[];
  return (
    <div className={`msg ${message.role}`}>
      {!isUser && (
        <span className="avatar">
          <SparkIcon size={16} />
        </span>
      )}
      <div className="msg-body">
        {tools.length > 0 && (
          <div className="trace">
            {tools.map((tp) => (
              <ToolTrace key={tp.toolCallId} name={tp.type.slice(5)} part={tp} />
            ))}
          </div>
        )}
        {message.parts.map((part, i) => {
          if (part.type === "text") {
            return part.text.trim() ? (
              <div key={i} className="bubble md">
                {isUser ? part.text : <Markdown>{part.text}</Markdown>}
              </div>
            ) : null;
          }
          const tp = part as unknown as ToolPart;
          if (tp.type === "tool-preview_order" && tp.state === "output-available" && tp.output?.ok) {
            return (
              <PreviewCard
                key={i}
                preview={tp.output}
                state={previews.get(tp.toolCallId) ?? "replaced"}
                onConfirm={onConfirm}
                busy={busy}
              />
            );
          }
          return null;
        })}
      </div>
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
        <span className={`st ${running ? "run" : failed ? "err" : "ok"}`}>{running ? "" : failed ? "!" : "✓"}</span>
        <b>{TOOL_LABELS[name] ?? name}</b>
        {failed && error?.code && <span className="code-err">{error.code}</span>}
        <code>{name}</code>
      </summary>
      <pre>{JSON.stringify({ input: part.input, output: part.output ?? part.errorText }, null, 2)}</pre>
    </details>
  );
}

function PreviewCard({
  preview,
  state,
  onConfirm,
  busy,
}: {
  preview: Record<string, unknown>;
  state: PreviewState;
  onConfirm: () => void;
  busy: boolean;
}) {
  const items = preview.items as { name: string; quantity: number; line_total: number }[];
  const restaurant = preview.restaurant as { name: string };
  return (
    <div className={`preview ${state === "active" ? "active" : "stale"}`}>
      <div className="preview-head">
        <div>
          <div className="k">Order preview</div>
          <h4>{restaurant.name}</h4>
        </div>
        <span className="badge">
          <ClockIcon size={13} /> {String(preview.eta_minutes)} min
        </span>
      </div>
      <div className="preview-body">
        {items.map((it) => (
          <div className="line" key={it.name}>
            <span>
              <span className="q">{it.quantity}×</span>
              {it.name}
            </span>
            <span>₹{it.line_total}</span>
          </div>
        ))}
        <div className="total">
          <span>Total</span>
          <span>₹{String(preview.total)}</span>
        </div>
        <div className="meta">
          <span className="badge">
            <PinIcon size={13} /> {String(preview.delivery_address)}
          </span>
        </div>
        {preview.requires_high_value_confirmation ? <p className="warn">Above ₹2,000: Genie will ask you once more.</p> : null}
        {preview.over_budget ? <p className="warn">Above your usual budget.</p> : null}
        <div className="actions">
          {state === "active" ? (
            <>
              <button onClick={onConfirm} disabled={busy}>
                Yes, place the order
              </button>
              <span className="small muted">or tell Genie what to change</span>
            </>
          ) : state === "placed" ? (
            <span className="done-note ok">✓ Ordered</span>
          ) : (
            <span className="done-note">Replaced by a newer preview</span>
          )}
        </div>
      </div>
    </div>
  );
}
