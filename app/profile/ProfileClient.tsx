"use client";

import { useState } from "react";
import type { User } from "@/lib/users";
import { ProfileFields, readProfile } from "../ProfileFields";

export function ProfileClient({ user, origin }: { user: User; origin: string }) {
  const [saved, setSaved] = useState("");
  const [token, setToken] = useState("");

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = await fetch("/api/me", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(readProfile(new FormData(e.currentTarget))),
    });
    setSaved(res.ok ? "Saved." : (await res.json()).error);
  }

  async function newToken() {
    const res = await fetch("/api/tokens", { method: "POST" });
    setToken((await res.json()).token);
  }

  const mcpUrl = `${origin}/mcp`;
  const cursorConfig = JSON.stringify(
    { mcpServers: { twiggy: { url: mcpUrl, headers: { Authorization: `Bearer ${token || "<your token>"}` } } } },
    null,
    2,
  );

  return (
    <main style={{ maxWidth: 900, margin: "2rem auto", padding: "0 1.25rem", display: "grid", gap: "1.25rem" }}>
      <form className="card" onSubmit={save} style={{ display: "grid", gap: "0.9rem" }}>
        <h2 style={{ margin: 0 }}>Your profile</h2>
        <p className="small muted">
          Genie and every MCP client follow these rules. Dishes that break your diet or contain your allergens can never
          be added to your cart.
        </p>
        <ProfileFields initial={user} />
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
          <button>Save profile</button>
          <span className="small muted">{saved}</span>
        </div>
      </form>

      <section className="card" style={{ display: "grid", gap: "0.75rem" }}>
        <h2 style={{ margin: 0 }}>Order from Claude, Cursor or any MCP client</h2>
        <p className="small muted">
          Twiggy&apos;s MCP server is at <code>{mcpUrl}</code> (Streamable HTTP). It needs a bearer token tied to your
          account. A token is shown once; create a new one any time.
        </p>
        <div>
          <button className="secondary" onClick={newToken} type="button">
            Create MCP token
          </button>
        </div>
        {token && (
          <>
            <p className="small">Your token (copy it now):</p>
            <pre>{token}</pre>
          </>
        )}
        <p className="small">Cursor (<code>~/.cursor/mcp.json</code>):</p>
        <pre>{cursorConfig}</pre>
        <p className="small">MCP Inspector:</p>
        <pre>{`npx @modelcontextprotocol/inspector\n# Transport: Streamable HTTP, URL: ${mcpUrl}\n# Header: Authorization: Bearer <your token>`}</pre>
        <p className="small">Claude Desktop (via the mcp-remote bridge, in claude_desktop_config.json):</p>
        <pre>
          {JSON.stringify(
            {
              mcpServers: {
                twiggy: {
                  command: "npx",
                  // The header goes through an env var: on Windows, spaces in args can be split by the shell.
                  args: ["mcp-remote", mcpUrl, "--header", "Authorization:${AUTH_HEADER}"],
                  env: { AUTH_HEADER: `Bearer ${token || "<your token>"}` },
                },
              },
            },
            null,
            2,
          )}
        </pre>
      </section>
    </main>
  );
}
