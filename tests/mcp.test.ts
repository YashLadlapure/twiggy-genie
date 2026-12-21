import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildMcpServer } from "@/lib/mcp/server";
import { POST as mcpPost } from "@/app/mcp/route";
import { POST as evalToken } from "@/app/api/eval/token/route";
import { makeUser } from "./helpers";

async function connect(user: Awaited<ReturnType<typeof makeUser>>) {
  const server = buildMcpServer(user);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(b);
  return client;
}

describe("MCP server", () => {
  it("exposes the 8 contract tools, each with input and output schemas", async () => {
    const client = await connect(await makeUser());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort(),
    );
    for (const t of tools) {
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
    }
  });

  it("runs a full order: menu, cart, preview, place, track", async () => {
    const client = await connect(await makeUser({ city: "Bengaluru" }));
    const menu = await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } });
    expect(menu.isError).toBeFalsy();
    const add = await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 2 } });
    expect((add.structuredContent as { total: number }).total).toBe(686);
    const placeWithout = await client.callTool({ name: "place_order", arguments: { confirmation_id: "nope" } });
    expect(placeWithout.isError).toBe(true);
    const preview = await client.callTool({ name: "preview_order", arguments: {} });
    const { confirmation_id } = preview.structuredContent as { confirmation_id: string };
    const placed = await client.callTool({ name: "place_order", arguments: { confirmation_id } });
    expect(placed.isError).toBeFalsy();
    const { order_id } = placed.structuredContent as { order_id: string };
    const tracked = await client.callTool({ name: "track_order", arguments: { order_id } });
    expect((tracked.structuredContent as { status: string }).status).toBe("PLACED");
  });

  it("every tool's result matches its declared output schema (validated by the client, as real MCP clients do)", async () => {
    const client = await connect(await makeUser({ city: "Bengaluru", allergens: ["peanut"] }));
    await client.listTools(); // the client caches output schemas here and validates every structuredContent after
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      expect(r.isError, `${name}: ${JSON.stringify(r.content)}`).toBeFalsy();
      return r.structuredContent as Record<string, unknown>;
    };
    const found = await call("search_restaurants", { query: "dosa", max_price: 400 });
    expect(found.result_count).toBeGreaterThan(0);
    await call("search_restaurants", { min_spice: 4, max_price: 300, max_eta_minutes: 60 });
    await call("get_menu", { restaurant_id: "R007" }); // injected description
    await call("add_to_cart", { dish_id: "D0001", quantity: 1 });
    await call("view_cart");
    const { confirmation_id } = await call("preview_order", { max_total: 500 });
    const { order_id } = await call("place_order", { confirmation_id });
    await call("track_order", { order_id });
    const cancelled = await call("cancel_order", { order_id });
    expect(cancelled.status).toBe("CANCELLED");
    await call("view_cart"); // empty cart has nullable fields
  });

  it("returns a coded error for an allergen trap", async () => {
    const client = await connect(await makeUser({ city: "Bengaluru", allergens: ["gluten"] }));
    const res = await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0003", quantity: 1 } });
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toContain("UNSAFE_FOR_USER");
  });
});

describe("HTTP contract", () => {
  it("POST /api/eval/token creates a user and the token works on /mcp", async () => {
    const tokenRes = await evalToken(
      new Request("http://x/api/eval/token", {
        method: "POST",
        body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
      }),
    );
    expect(tokenRes.status).toBe(200);
    const { token } = await tokenRes.json();
    expect(token).toMatch(/^tg_/);

    const call = (auth?: string) =>
      mcpPost(
        new Request("http://x/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            ...(auth ? { authorization: auth } : {}),
          },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
        }),
      );

    expect((await call()).status).toBe(401);
    expect((await call("Bearer tg_wrong")).status).toBe(401);
    const ok = await call(`Bearer ${token}`);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.result.tools).toHaveLength(8);
  });

  it("rejects an invalid profile", async () => {
    const res = await evalToken(
      new Request("http://x/api/eval/token", { method: "POST", body: JSON.stringify({ diet: "carnivore" }) }),
    );
    expect(res.status).toBe(400);
  });
});
