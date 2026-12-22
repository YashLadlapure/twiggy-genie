"use client";

import { useState } from "react";
import { TopBar } from "../TopBar";

/** The public demo accounts listed in the README (created on first start, see lib/db.ts). */
const DEMOS = [
  { email: "veg@twiggy.test", label: "Veg · no peanuts · Bengaluru" },
  { email: "jain@twiggy.test", label: "Jain · no dairy · Mumbai" },
  { email: "nonveg@twiggy.test", label: "Non-veg · no shellfish · Hyderabad" },
];
const DEMO_PASSWORD = "twiggy-demo";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function login(email: unknown, password: unknown) {
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) {
      window.location.href = "/chat";
      return;
    }
    setBusy(false);
    setError((await res.json().catch(() => ({}))).error ?? "Could not log in");
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void login(form.get("email"), form.get("password"));
  }

  return (
    <>
      <TopBar signedIn={false} />
      <div className="auth-page">
        <form className="card auth" onSubmit={submit}>
          <h1>Welcome back</h1>
          <p className="sub">Log in to order with Genie.</p>
          <div className="demo-box">
            <p>
              <b>Just looking?</b> Jump in with a demo account:
            </p>
            <div className="demo-list">
              {DEMOS.map((d) => (
                <button key={d.email} type="button" disabled={busy} onClick={() => login(d.email, DEMO_PASSWORD)}>
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password
            <input name="password" type="password" required autoComplete="current-password" />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="lg" disabled={busy}>
            {busy ? "Logging in…" : "Log in"}
          </button>
          <p className="small muted" style={{ margin: 0, textAlign: "center" }}>
            New here? <a href="/signup">Create an account</a>
          </p>
        </form>
      </div>
    </>
  );
}
