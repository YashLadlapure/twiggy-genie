"use client";

import { usePathname } from "next/navigation";
import { SparkIcon } from "./Icons";

export function Logo() {
  return (
    <a className="logo" href="/">
      <span className="logo-mark">
        <SparkIcon size={18} />
      </span>
      Twiggy <span>Genie</span>
    </a>
  );
}

export function TopBar({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }
  const link = (href: string, label: string, short = label) => (
    <a href={href} className={path === href ? "active" : ""}>
      <span className="hide-sm">{label}</span>
      <span className="show-sm">{short}</span>
    </a>
  );
  return (
    <header className="topbar">
      <Logo />
      <nav className="nav">
        {signedIn ? (
          <>
            {link("/chat", "Order")}
            {link("/profile", "Profile & MCP", "Profile")}
            <button className="ghost" onClick={logout}>
              Log out
            </button>
          </>
        ) : (
          <>
            {link("/login", "Log in")}
            <a className="btn" href="/signup" style={{ color: "#fff", padding: "0.5rem 1rem" }}>
              Sign up
            </a>
          </>
        )}
      </nav>
    </header>
  );
}
