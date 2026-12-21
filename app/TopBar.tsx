"use client";

export function TopBar({ signedIn }: { signedIn: boolean }) {
  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }
  return (
    <header className="topbar">
      <a className="logo" href="/">
        Twiggy <span>Genie</span>
      </a>
      <nav className="nav">
        {signedIn ? (
          <>
            <a href="/chat">Chat</a>
            <a href="/profile">Profile &amp; MCP</a>
            <button className="ghost" onClick={logout}>
              Log out
            </button>
          </>
        ) : (
          <>
            <a href="/login">Log in</a>
            <a href="/signup">Sign up</a>
          </>
        )}
      </nav>
    </header>
  );
}
