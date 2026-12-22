import { redirect } from "next/navigation";
import { currentUser } from "./session";
import { TopBar } from "./TopBar";
import { ClockIcon, LeafIcon, ListIcon, MicIcon, PlugIcon, ShieldIcon, SparkIcon } from "./Icons";

const TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

const FEATURES = [
  {
    icon: <ShieldIcon />,
    title: "Safety rules in code",
    text: "Your diet and allergies are checked on every add, preview and order, so no prompt can slip a peanut into your cart.",
  },
  {
    icon: <ListIcon />,
    title: "Preview, then yes",
    text: "Nothing is ordered until you see the cart preview and say yes. Above ₹2,000, Genie asks once more.",
  },
  {
    icon: <ClockIcon />,
    title: "Real delivery times",
    text: "ETA is prep time plus distance from the restaurant to you, so “in 30 minutes” means something.",
  },
  {
    icon: <PlugIcon />,
    title: "Works in any AI assistant",
    text: "The same eight ordering tools are open to Claude, Cursor or any MCP client with your personal token.",
  },
  {
    icon: <MicIcon />,
    title: "Speak or type, any way",
    text: "Talk to Genie, hear the replies, or write in Hinglish. “Kuch spicy, 300 tak” works too.",
  },
  {
    icon: <LeafIcon />,
    title: "Remembers your usual",
    text: "Genie sees your recent orders, so “same as last time” just works.",
  },
];

export default async function Home() {
  if (await currentUser()) redirect("/chat");
  return (
    <div className="landing">
      <TopBar signedIn={false} />
      <div className="hero-wrap">
        <main className="hero">
          <div>
            <span className="pill">
              <SparkIcon size={14} /> 6 cities · 120 restaurants · 3,000 dishes
            </span>
            <h1>
              Say what you&apos;re craving. <em>Genie</em> handles the rest.
            </h1>
            <p className="lead">
              Tell Genie what you feel like, your budget and how soon. It finds a dish that fits your diet and
              allergies, builds the cart, shows you a preview and orders only after you say yes.
            </p>
            <div className="cta">
              <a className="btn lg" href="/signup">
                Start ordering
              </a>
              <a className="btn secondary lg" href="/login">
                Try a demo account
              </a>
            </div>
            <div className="trust">
              <span>
                <b>0</b> allergen or diet slips in 40 eval runs
              </span>
              <span>
                <b>67 / 67</b> live safety checks pass
              </span>
            </div>
          </div>

          <div className="mock" aria-label="Example conversation with Genie">
            <div className="mock-head">
              <span className="logo-mark" style={{ width: 28, height: 28, borderRadius: 9 }}>
                <SparkIcon size={15} />
              </span>
              Genie
              <span className="live">
                <span className="dot" /> online
              </span>
            </div>
            <div className="mock-body">
              <div className="b u">Something spicy under ₹300 in 30 min. No peanuts, I&apos;m veg.</div>
              <div className="t">
                <span>Searching restaurants</span>
                <span>Updating the cart</span>
                <span>Preparing a preview</span>
              </div>
              <div className="b a">Found one that fits: Paneer Tikka from Spice Route, 24 min away. Shall I place it?</div>
              <div className="r">
                <div className="row">
                  <span>1 × Paneer Tikka</span>
                  <span>₹279</span>
                </div>
                <div className="row tot">
                  <span>Total</span>
                  <span>₹279</span>
                </div>
                <span className="go">Yes, place the order</span>
              </div>
              <div className="guard">✓ 3 dishes with peanuts were hidden for your safety</div>
            </div>
          </div>
        </main>
      </div>

      <section className="section">
        <div className="section-head">
          <span className="eyebrow">How it works</span>
          <h2>From craving to doorstep in three messages</h2>
        </div>
        <div className="steps-row">
          <div className="step-card">
            <div className="n">1</div>
            <h3>Ask in your own words</h3>
            <p>Dish, mood, budget, time, people. Genie asks one short question only when it really needs to.</p>
          </div>
          <div className="step-card">
            <div className="n">2</div>
            <h3>Check the preview</h3>
            <p>See the items, total, delivery time and address. Change anything: “make it two”, “less spicy”.</p>
          </div>
          <div className="step-card">
            <div className="n">3</div>
            <h3>Say yes, watch it arrive</h3>
            <p>The order goes in and live tracking follows it from the kitchen to your door.</p>
          </div>
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <span className="eyebrow">Built to be trusted</span>
          <h2>An assistant that can&apos;t order the wrong thing</h2>
          <p>Every rule lives on the server, so it holds for Genie and for every outside AI assistant alike.</p>
        </div>
        <div className="features">
          {FEATURES.map((f) => (
            <div className="feature" key={f.title}>
              <div className="ic">{f.icon}</div>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="mcp-band">
          <div>
            <span className="eyebrow">For developers</span>
            <h2>Order from Claude, Cursor or your own agent</h2>
            <p>
              Twiggy runs an MCP server with typed tools and a bearer token per user. Orders need a confirmation id
              from a preview, so no client can skip the yes.
            </p>
            <div className="tools">
              {TOOLS.map((t) => (
                <code key={t}>{t}</code>
              ))}
            </div>
          </div>
          <pre>{`{
  "mcpServers": {
    "twiggy": {
      "url": "https://<this-site>/mcp",
      "headers": {
        "Authorization": "Bearer <your token>"
      }
    }
  }
}`}</pre>
        </div>
      </section>

      <footer className="footer">
        <span>Twiggy Genie · a demo food-ordering assistant</span>
        <span>Orders are simulated. No real food is delivered.</span>
      </footer>
    </div>
  );
}
