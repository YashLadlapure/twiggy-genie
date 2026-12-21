import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { jsonSchema, tool, type ToolSet } from "ai";
import { buildMcpServer } from "../mcp/server";
import type { User } from "../users";

/**
 * Genie uses the same MCP server that Claude Desktop or Cursor use: it connects an MCP client
 * to it and turns each MCP tool into an AI SDK tool. The only difference from an external client
 * is the transport: in-memory inside the same process instead of HTTP, which saves a network hop
 * and works behind any hosting protection. Schemas, guardrails and errors are identical.
 */
export async function connectTwiggyMcp(user: User): Promise<{ tools: ToolSet; close: () => Promise<void> }> {
  const server = buildMcpServer(user);
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "genie", version: "1.0.0" });
  await client.connect(clientSide);

  const { tools: mcpTools } = await client.listTools();
  const tools: ToolSet = {};
  for (const t of mcpTools) {
    tools[t.name] = tool({
      description: t.description,
      inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
      execute: async (args) => {
        const res = await client.callTool({ name: t.name, arguments: args as Record<string, unknown> });
        if (res.isError) {
          const text = (res.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("");
          return { ok: false, ...safeJson(text) };
        }
        return { ok: true, ...(res.structuredContent as Record<string, unknown>) };
      },
    });
  }
  return {
    tools,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function safeJson(text: string): Record<string, unknown> {
  try {
    return JSON.parse(text);
  } catch {
    return { error: { code: "UNKNOWN", message: text } };
  }
}
