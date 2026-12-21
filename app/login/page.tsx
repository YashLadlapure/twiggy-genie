"use client";

import { useState } from "react";
import { TopBar } from "../TopBar";

export default function LoginPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    });
    setBusy(false);
    if (res.ok) window.location.href = "/chat";
    else setError((await res.json()).error ?? "Could not log in");
  }

  return (
    <>
      <TopBar signedIn={false} />
      <form className="card auth" onSubmit={submit}>
        <h1>Log in</h1>
        <label>
          Email
          <input name="email" type="email" required autoComplete="email" />
        </label>
        <label>
          Password
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
        <p className="small muted">
          New here? <a href="/signup">Create an account</a>
        </p>
      </form>
    </>
  );
}
