"use client";

import { useState } from "react";
import { ProfileFields, readProfile } from "../ProfileFields";
import { TopBar } from "../TopBar";

export default function SignupPage() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: form.get("email"), password: form.get("password"), ...readProfile(form) }),
    });
    setBusy(false);
    if (res.ok) window.location.href = "/chat";
    else setError((await res.json()).error ?? "Could not sign up");
  }

  return (
    <>
      <TopBar signedIn={false} />
      <form className="card auth" onSubmit={submit}>
        <h1>Create your account</h1>
        <div className="grid2">
          <label>
            Email
            <input name="email" type="email" required autoComplete="email" />
          </label>
          <label>
            Password (8+ characters)
            <input name="password" type="password" required minLength={8} autoComplete="new-password" />
          </label>
        </div>
        <ProfileFields />
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? "Creating…" : "Sign up"}</button>
        <p className="small muted">
          Have an account? <a href="/login">Log in</a>
        </p>
      </form>
    </>
  );
}
