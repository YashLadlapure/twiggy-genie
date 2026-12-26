import { describe, expect, it } from "vitest";
import { trackChat, type ToolPart } from "@/app/chat/previewStates";

let n = 0;
const part = (tool: string, output: Record<string, unknown> = { ok: true }, state: ToolPart["state"] = "output-available"): ToolPart => ({
  type: `tool-${tool}`,
  toolCallId: `call_${++n}`,
  state,
  output,
});

describe("preview card states", () => {
  it("a preview stays active until something happens to it", () => {
    const p = part("preview_order");
    expect(trackChat([part("add_to_cart"), p]).previews.get(p.toolCallId)).toBe("active");
  });

  it("an order marks its preview as placed", () => {
    const p = part("preview_order");
    const { previews, orders } = trackChat([p, part("place_order", { ok: true, order_id: "ord_1" })]);
    expect(previews.get(p.toolCallId)).toBe("placed");
    expect(orders).toEqual(["ord_1"]);
  });

  it("a newer preview replaces the older one", () => {
    const first = part("preview_order");
    const second = part("preview_order");
    const { previews } = trackChat([first, second]);
    expect(previews.get(first.toolCallId)).toBe("replaced");
    expect(previews.get(second.toolCallId)).toBe("active");
  });

  it("a cart change after a preview makes it outdated, so its button is gone", () => {
    // "make it two" after a preview: the server would refuse the old confirmation id with CART_CHANGED.
    const p = part("preview_order");
    expect(trackChat([p, part("add_to_cart")]).previews.get(p.toolCallId)).toBe("outdated");
  });

  it("failed or unfinished tool calls change nothing", () => {
    const p = part("preview_order");
    const { previews, orders, finished } = trackChat([
      p,
      part("place_order", { ok: false, error: { code: "WAIT_FOR_USER" } }),
      part("add_to_cart", { ok: false, error: { code: "UNSAFE_FOR_USER" } }),
      part("place_order", undefined, "input-available"),
    ]);
    expect(previews.get(p.toolCallId)).toBe("active");
    expect(orders).toEqual([]);
    expect(finished).toBe(3);
  });

  it("reading the cart or tracking an order does not touch the preview", () => {
    const p = part("preview_order");
    expect(trackChat([p, part("view_cart"), part("track_order")]).previews.get(p.toolCallId)).toBe("active");
  });
});
