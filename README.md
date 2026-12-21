# Twiggy Genie

Order food by chatting, from Twiggy's own web assistant (**Genie**) or from any MCP-capable assistant (Claude, Cursor, MCP Inspector).

> "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian."

Genie finds a dish that fits, builds the cart, shows a preview and orders only after the user says yes. Every safety rule (diet, allergens, closed restaurants, confirmation before ordering, the ₹2,000 check) is enforced **in server code**, so it holds for every client, not just for a well-behaved prompt.

- **Live app:** _add your deployed URL here_
- **MCP endpoint:** `<live-url>/mcp` (Streamable HTTP, bearer token)
- **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)
- **Eval results:** [evals/RESULTS.md](evals/RESULTS.md)

## What's in it

| Piece | Where | What it does |
|---|---|---|
| Twiggy Commerce API | `lib/commerce/*` | Restaurants, menus, carts, orders, ETA, order-status simulator. Seeded from the provided dataset (120 restaurants, 3,000 dishes, ids unchanged). |
| Twiggy MCP server | `lib/mcp/server.ts`, `app/mcp/route.ts` | 8 tools with typed input and output schemas, per-user bearer auth, stateless Streamable HTTP at `/mcp`. |
| Genie web app | `app/chat/*`, `lib/genie/*` | Streaming chat, visible tool-call trace, live cart panel, order preview card, live order tracking (SSE), voice in/out. Uses the same MCP server. |
| Guardrails | `lib/guardrails.ts`, `lib/commerce/*`, `lib/genie/agent.ts` | Diet, allergens, ₹2,000 re-confirmation, prompt-injection filter, confirmation-id rules, "wait for yes" gate. |
| Evals | `scripts/eval.ts`, `evals/` | Runs the sample intents end to end and reports success, violations, tool calls, latency and cost. |
| Tests | `tests/*` | 48 tests: guardrails, commerce rules, confirmation flow, lifecycle, MCP contract over HTTP, agent gate with a scripted model. |

## Requirements covered

| | Requirement | How |
|---|---|---|
| M1 | Auth and profile | Email + password sign-up/login (bcrypt, signed httpOnly session cookie). Profile: address, city, diet (veg, Jain, eggetarian, non-veg), allergens, default budget. Every cart and order has a `user_id`; every query filters by it. |
| M2 | Commerce API | Search by cuisine, text, diet (automatic), price, rating, spice and **ETA = prep time + distance-based travel time** (haversine at 25 km/h + 5 min handover). Order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` driven by a time-based simulator. Closed restaurants can't take orders. |
| M3 | MCP server | `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, each with Zod input and output schemas. `place_order` only succeeds with a valid, unexpired, unused confirmation id from `preview_order`, for the same user and the same cart. |
| M4 | Genie agent | Multi-turn edits ("make it two", "swap the paneer for something less spicy"), one clarifying question when the request is ambiguous, always a cart preview and a wait for "yes". |
| M5 | Guardrails in code | Allergen and diet checks on every add, preview and place; ₹2,000 second confirmation; restaurant text is filtered for injected instructions and can never change the address or skip confirmation. |
| M6 | Evals | `npm run eval`: see [evals/RESULTS.md](evals/RESULTS.md). |
| G1 | Streaming + tool trace | Replies stream; each tool call is shown with its input and output. |
| G2 | Preference memory | Genie sees the user's recent orders ("your usual from …?", "same as last time"). |
| G3 | Live tracking | Status changes are pushed to the chat over Server-Sent Events. |
| Bonus | Voice, Hinglish, time-of-day | Speak your order and hear replies (browser speech APIs); Genie replies in Hinglish when you write in it; suggestions change with the time of day. |

## Getting a token (for MCP clients and the automated tests)

**Test token (contract):**

```bash
curl -X POST <live-url>/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"tg_...","user_id":"...","profile":{...}}
```

Each call creates a fresh user with that profile and an empty cart. `diet` is one of `veg`, `jain`, `eggetarian`, `nonveg`; `city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune (default Bengaluru); `budget` defaults to 500.

**Personal token:** sign in, open **Profile & MCP**, click **Create MCP token**. The page also shows ready-to-paste configs.

Use it as `Authorization: Bearer <token>` on `POST /mcp`.

### Connecting a real MCP client

- **MCP Inspector:** `npx @modelcontextprotocol/inspector` → Transport *Streamable HTTP*, URL `<live-url>/mcp`, header `Authorization: Bearer <token>`.
- **Cursor** (`~/.cursor/mcp.json`):
  ```json
  { "mcpServers": { "twiggy": { "url": "<live-url>/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
  ```
- **Claude Desktop** (`claude_desktop_config.json`, through the `mcp-remote` bridge):
  ```json
  { "mcpServers": { "twiggy": {
      "command": "npx",
      "args": ["mcp-remote", "<live-url>/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <token>" } } } }
  ```

A quick contract check from a shell: `bash scripts/smoke-mcp.sh <live-url>`.

## Tool reference

| Tool | Input | Notes |
|---|---|---|
| `search_restaurants` | `query`, `cuisine`, `min_rating`, `max_price`, `max_eta_minutes`, `min_spice`, `max_spice`, `extra_allergens`, `include_closed`, `sort_by`, `limit` | Searches the user's city. Dishes the user can't eat are removed and counted in `excluded_for_your_safety`. |
| `get_menu` | `restaurant_id`, `extra_allergens` | `dishes` (safe for this user) and `not_suitable_for_you` (with the reason). |
| `add_to_cart` | `dish_id`, `quantity`, `mode` (`add`/`set`), `replace_cart`, `extra_allergens` | `set` with quantity 0 removes a dish. One restaurant per cart. |
| `view_cart` | – | Items, total, ETA, budget flags. |
| `preview_order` | `max_total` (optional) | Returns `confirmation_id` (10 min, single use, tied to this exact cart). Orders nothing. |
| `place_order` | `confirmation_id`, `high_value_confirmed`, `over_budget_confirmed` | Fails without a valid id, if the cart changed, or above ₹2,000 / budget without the flag. |
| `track_order` | `order_id` | Status, history, minutes remaining. |
| `cancel_order` | `order_id` | Allowed until the order is out for delivery. |

Errors come back as MCP tool errors (`isError: true`) with a JSON body `{"error":{"code":"UNSAFE_FOR_USER","message":"..."}}`. Codes: `NOT_FOUND`, `UNSAFE_FOR_USER`, `RESTAURANT_CLOSED`, `OUT_OF_AREA`, `DIFFERENT_RESTAURANT`, `BAD_QUANTITY`, `EMPTY_CART`, `OVER_REQUESTED_BUDGET`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_USED`, `CONFIRMATION_EXPIRED`, `CART_CHANGED`, `HIGH_VALUE_CONFIRMATION_REQUIRED`, `BUDGET_CONFIRMATION_REQUIRED`, `CANNOT_CANCEL`.

## Run it locally

Needs Node 20+.

```bash
npm install
cp .env.example .env.local   # then set AUTH_SECRET and one LLM key (see below)
npm run dev                  # http://localhost:3000
```

With no `DATABASE_URL`, the app uses an embedded Postgres (PGlite) in `.data/`, so no database install is needed. The catalogue is seeded automatically on first start.

**Free LLM keys (set one):**
- Gemini: `GOOGLE_GENERATIVE_AI_API_KEY` from <https://aistudio.google.com/apikey> (default model `gemini-2.5-flash`)
- Groq: `GROQ_API_KEY` from <https://console.groq.com/keys>
- OpenRouter: `OPENROUTER_API_KEY` (free models)

`LLM_MODEL` overrides the model id.

```bash
npm test          # 48 tests, no API key needed (in-memory database, scripted model for agent tests)
npm run eval      # sample intents end to end with the real LLM
npm run typecheck
```

## Deploy (all free tiers)

1. **Database:** create a free Postgres on [Neon](https://neon.tech) and copy the pooled connection string.
2. **Hosting:** import the GitHub repo on [Vercel](https://vercel.com) (Hobby plan). Set these environment variables:
   - `DATABASE_URL`: the Neon connection string
   - `AUTH_SECRET`: a long random string
   - `GOOGLE_GENERATIVE_AI_API_KEY` (or another LLM key)
   - `SIM_SECONDS_PER_MINUTE`: `6` (optional)
3. Deploy. The schema and catalogue are created on the first request; there is no migration step.

## Evals

`npm run eval` runs the intents from `data/intents.json` through Genie with the real model, the real MCP tools and a fresh user per intent. It plays the user (it says yes to a preview or a confirmation question) and grades each run against the intent's `expect` block, using the database and tool outputs rather than the model's wording. Full transcripts are in `evals/results.json`; the summary is in [evals/RESULTS.md](evals/RESULTS.md).

_Results: see evals/RESULTS.md (filled in by the latest run)._

## Design decisions

- **Plain SQL, no ORM.** Every query is visible in `lib/commerce/*`.
- **The MCP server is the only path to the commerce layer for AI clients.** Genie connects to the same server in-process; external clients use HTTP.
- **Stateless MCP over HTTP:** a server is built per request for the token's user, so no session can be lost on serverless hosting and no tool can reach another user's data.
- **Order status is a function of time,** worked out on every read, so the simulator needs no background job.
- **`is_open` decides whether a restaurant takes orders.** `open_hours` is shown but not enforced, so results don't depend on the time of day a test runs.
- **Delivery is within the user's city.** A dish from another city is refused with `OUT_OF_AREA`.
