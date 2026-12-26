export interface ToolPart {
  type: string;
  toolCallId: string;
  state: "input-streaming" | "input-available" | "output-available" | "output-error";
  input?: unknown;
  output?: Record<string, unknown> & { ok?: boolean };
  errorText?: string;
}

/**
 * What became of an order preview: still open, ordered, replaced by a newer preview, or made
 * invalid because the cart changed after it (the server refuses its confirmation id with CART_CHANGED).
 */
export type PreviewState = "active" | "placed" | "replaced" | "outdated";

export const isToolPart = (p: { type: string }) => p.type.startsWith("tool-");
export const okOutput = (p: ToolPart) => p.state === "output-available" && p.output?.ok !== false;

/** Walks every tool call in order: which orders were placed, and what became of each preview. */
export function trackChat(parts: ToolPart[]) {
  const orders: string[] = [];
  const previews = new Map<string, PreviewState>();
  let openPreview: string | null = null;
  let finished = 0;
  for (const p of parts) {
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
    } else if (p.type === "tool-add_to_cart" && openPreview) {
      previews.set(openPreview, "outdated");
      openPreview = null;
    }
  }
  return { orders, previews, finished };
}
