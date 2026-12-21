import { redirect } from "next/navigation";
import { currentUser } from "./session";
import { TopBar } from "./TopBar";

export default async function Home() {
  if (await currentUser()) redirect("/chat");
  return (
    <>
      <TopBar signedIn={false} />
      <main className="hero">
        <span className="pill">Twiggy · 6 cities · 120 restaurants</span>
        <h1>Order food by just saying what you want.</h1>
        <p className="muted">
          &ldquo;Something spicy under ₹300 in 30 minutes, no peanuts, I&apos;m vegetarian.&rdquo; Genie finds it,
          builds the cart, shows you a preview and orders only after you say yes. It never adds anything your diet or
          allergies rule out.
        </p>
        <p className="muted">
          The same ordering tools are available to Claude, Cursor or any MCP client at <code>/mcp</code>.
        </p>
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <a href="/signup">
            <button>Create an account</button>
          </a>
          <a href="/login">
            <button className="secondary">Log in</button>
          </a>
        </div>
      </main>
    </>
  );
}
