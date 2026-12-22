"use client";

import { useState } from "react";
import type { User } from "@/lib/users";
import { ProfileFields, readProfile } from "../ProfileFields";

type Client = "cursor" | "claude" | "inspector";

function CodeBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-block">
      <pre>{text}</pre>
      <button
        type="button"
        className="copy"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function ProfileClient({ user, origin }: { user: User; origin: string }) {
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState("");
  const [client, setClient] = useState<Client>("cursor");

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/me", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(readProfile(new FormData(e.currentTarget))),
    });
    setSaving(false);
    setSaved(res.ok ? "Saved" : ((await res.json().catch(() => ({}))).error ?? "Could not save"));
  }

  async function newToken() {
    const res = await fetch("/api/tokens", { method: "POST" });
    setToken((await res.json()).token);
  }

  const mcpUrl = `${origin}/mcp`;
  const bearer = `Bearer ${token || "<your token>"}`;
  const configs: Record<Client, { label: string; hint: string; text: string }> = {
    cursor: {
      label: "Cursor",
      hint: "Add to ~/.cursor/mcp.json",
      text: JSON.stringify({ mcpServers: { twiggy: { url: mcpUrl, headers: { Authorization: bearer } } } }, null, 2),
    },
    claude: {
      label: "Claude Desktop",
      hint: "Add to claude_desktop_config.json (uses the mcp-remote bridge)",
      text: JSON.stringify(
        {
          mcpServers: {
            twiggy: {
              command: "npx",
              // The header goes through an env var: on Windows, spaces in args can be split by the shell.
              args: ["mcp-remote", mcpUrl, "--header", "Authorization:${AUTH_HEADER}"],
              env: { AUTH_HEADER: bearer },
            },
          },
        },
        null,
        2,
      ),
    },
    inspector: {
      label: "MCP Inspector",
      hint: "Run, then pick Streamable HTTP",
      text: `npx @modelcontextprotocol/inspector\n# Transport: Streamable HTTP\n# URL: ${mcpUrl}\n# Header: Authorization: ${bearer}`,
    },
  };

  return (
    <main className="page">
      <div className="page-head">
        <h1>Profile &amp; MCP</h1>
        <p>Your food rules, and how to order from other AI assistants.</p>
      </div>
      <div className="profile-grid">
        <form className="card stack" onSubmit={save} onChange={() => setSaved("")}>
          <div>
            <h2>Your profile</h2>
            <p className="small muted" style={{ margin: "0.35rem 0 0" }}>
              Genie and every MCP client follow these. Dishes that break your diet or contain your allergens can never
              be added to your cart.
            </p>
          </div>
          <ProfileFields initial={user} />
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
            <button disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
            {saved && <span className={saved === "Saved" ? "success small" : "error"}>{saved}</span>}
          </div>
        </form>

        <section className="card stack">
          <div>
            <h2>Order from any AI assistant</h2>
            <p className="small muted" style={{ margin: "0.35rem 0 0" }}>
              Twiggy&apos;s MCP server is at <code>{mcpUrl}</code>. It needs a token tied to your account, shown once.
              Create a new one any time.
            </p>
          </div>
          <div>
            <button className="secondary" onClick={newToken} type="button">
              {token ? "Create another token" : "Create MCP token"}
            </button>
          </div>
          {token && (
            <div className="token-box">
              <p className="small">
                <b>Your token.</b> Copy it now: it won&apos;t be shown again. The configs below already include it.
              </p>
              <CodeBlock text={token} />
            </div>
          )}
          <div className="tabs" role="tablist">
            {(Object.keys(configs) as Client[]).map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={client === c}
                className={client === c ? "on" : ""}
                onClick={() => setClient(c)}
              >
                {configs[c].label}
              </button>
            ))}
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {configs[client].hint}
          </p>
          <CodeBlock text={configs[client].text} />
        </section>
      </div>
    </main>
  );
}
