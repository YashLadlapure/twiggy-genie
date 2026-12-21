import { userFromRequestCookie } from "@/lib/auth";
import { CommerceError } from "@/lib/commerce/catalogue";
import { trackOrder } from "@/lib/commerce/orders";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Live order tracking over Server-Sent Events: pushes the order every time its status changes,
 * and closes when it is delivered or cancelled. The browser reconnects by itself if the
 * connection drops (EventSource does this), so a serverless time limit is not a problem.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await userFromRequestCookie(req);
  if (!user) return new Response("Not signed in", { status: 401 });
  const { id } = await ctx.params;

  try {
    await trackOrder(user, id);
  } catch (e) {
    if (e instanceof CommerceError) return new Response(e.message, { status: 404 });
    throw e;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let last = "";
      const deadline = Date.now() + 280_000;
      while (!req.signal.aborted && Date.now() < deadline) {
        const order = await trackOrder(user, id);
        if (order.status !== last) {
          last = order.status;
          controller.enqueue(encoder.encode(`event: status\ndata: ${JSON.stringify(order)}\n\n`));
        } else {
          controller.enqueue(encoder.encode(`: keep-alive\n\n`));
        }
        if (order.status === "DELIVERED" || order.status === "CANCELLED") break;
        await new Promise((r) => setTimeout(r, 2000));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
