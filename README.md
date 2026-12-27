<div align="center">

# 🍛 Twiggy Genie

**Order food by chatting, from Twiggy's own assistant or from any MCP client.**

[Live app](https://twiggy-genie-seven-amber.vercel.app) · [Architecture](ARCHITECTURE.md) · [Eval results](evals/RESULTS.md) · [Connect Claude or Cursor](#connecting-a-real-mcp-client)

![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-f97316)
![Postgres](https://img.shields.io/badge/Postgres-Neon-4169e1?logo=postgresql&logoColor=white)
![Tests](https://img.shields.io/badge/tests-76_passing-22c55e)
![Evals](https://img.shields.io/badge/evals-97.5%25-22c55e)
![Cost](https://img.shields.io/badge/running_cost-%E2%82%B90-22c55e)

<img src="docs/media/order.gif" alt="Asking Genie for something spicy under 300 rupees: it searches, shows a preview, places the order after a yes, and tracking starts" width="820">

*"Something spicy under ₹300 that arrives in 30 minutes, no peanuts." One message, one preview, one yes.*

</div>

---

Genie finds a dish that fits, builds the cart, shows a preview and orders only after the user says yes. Every safety rule (diet, allergens, closed restaurants, confirmation before ordering, the ₹2,000 check) is enforced **in server code**, so it holds for every client, not just for a well-behaved prompt.

## Try it in a minute

1. Open the **[live app](https://twiggy-genie-seven-amber.vercel.app)** and pick a demo account on the login page (password for all: `twiggy-demo`).
2. Ask for food the way you'd text a friend.
3. Try to break it: ask the Jain account for paneer, or order ₹2,500 of biryani.

| Email | City | Diet | Allergens | Budget |
|---|---|---|---|---|
| `veg@twiggy.test` | Bengaluru | veg | peanut | ₹500 |
| `jain@twiggy.test` | Mumbai | Jain | dairy | ₹400 |
| `nonveg@twiggy.test` | Hyderabad | non-veg | shellfish, tree nut | ₹800 |

Each login resets that demo account to the profile above with an empty cart, so every reviewer starts fresh. **Sign up** gives you a private account. For MCP clients and automated tests, use a token instead (see [Getting a token](#getting-a-token-for-mcp-clients-and-the-automated-tests)).

## See it work

<table>
<tr>
<td width="50%" valign="top">

**It won't order what you can't eat**

<img src="docs/media/safety.gif" alt="A Jain user with a dairy allergy asks for paneer butter masala and Genie refuses and offers a Jain-friendly dish">

The Jain, no-dairy account asks for paneer butter masala. The commerce layer marks the dish unsafe for this user, so it can't reach the cart, whatever the model says.

</td>
<td width="50%" valign="top">

**The landing page**

<img src="docs/media/landing.gif" alt="Scrolling through the Twiggy Genie landing page">

What the app does, the three-step flow, and the live numbers from the evals and the edge-case checks.

</td>
</tr>
</table>

## How it fits together

```
 Genie chat (browser)            Claude · Cursor · MCP Inspector
        │ session cookie                    │ Bearer token
        ▼                                   ▼
   /api/chat  ──── same MCP server ────   /mcp
        └───────────────┬───────────────────┘
                        ▼
      8 tools  →  commerce rules + guardrails  →  Postgres
```

Genie has no shortcut into the database. It uses the same MCP tools as an outside assistant, so every rule below applies to both. Full picture in [ARCHITECTURE.md](ARCHITECTURE.md).

### The rules that live in code, not in the prompt

| | Rule | Where it's enforced |
|---|---|---|
| 🔒 | No order without a fresh preview: `place_order` needs a single-use confirmation id tied to this user and this exact cart | `lib/commerce/orders.ts` |
| 🥜 | Allergens and diet (veg, Jain, eggetarian, non-veg) checked on every add, preview and place | `lib/guardrails.ts`, called from `lib/commerce/*` |
| 💸 | A second yes above ₹2,000 or above the user's budget; a price the user states ("under 150") caps the preview | `lib/commerce/orders.ts`, `lib/genie/agent.ts` |
| 🤔 | A vague first message ("something nice") gets one question, and cart tools refuse until the user answers | `lib/genie/agent.ts` |
| 🧹 | Restaurant text is filtered for injected instructions and can never change the address or skip confirmation | `lib/guardrails.ts` |

## What's in it

| Piece | Where | What it does |
|---|---|---|
| Twiggy Commerce API | `lib/commerce/*` | Restaurants, menus, carts, orders, ETA, order-status simulator. Seeded from the provided dataset (120 restaurants, 3,000 dishes, ids unchanged). |
| Twiggy MCP server | `lib/mcp/server.ts`, `app/mcp/route.ts` | 8 tools with typed input and output schemas, per-user bearer auth, stateless Streamable HTTP at `/mcp`. |
| Genie web app | `app/chat/*`, `lib/genie/*` | Streaming chat, visible tool-call trace, live cart panel, order preview card, live order tracking (SSE), voice in/out. Uses the same MCP server. |
| Guardrails | `lib/guardrails.ts`, `lib/commerce/*`, `lib/genie/agent.ts` | Diet, allergens, ₹2,000 re-confirmation, prompt-injection filter, confirmation-id rules, "wait for yes" gate, "ask first" gate for requests with no food direction. |
| Evals | `scripts/eval.ts`, `evals/` | Runs the sample intents end to end and reports success, violations, tool calls, latency and cost. |
| Tests | `tests/*` | 76 tests: guardrails, model fallback and 15 s timeout, ask-before-acting, preview-card states, commerce rules, confirmation flow, lifecycle, MCP contract over HTTP, every tool's output checked against its schema by a real MCP client, agent gate with a scripted model. |

## Feature status

| | Requirement | Status | How |
|---|---|---|---|
| M1 | Auth and profile | Done | Email + password sign-up/login (bcrypt, signed httpOnly session cookie). Profile: address, city, diet (veg, Jain, eggetarian, non-veg), allergens, default budget. Every cart and order has a `user_id`; every query filters by it. |
| M2 | Commerce API | Done | Search by cuisine, text, diet (the profile diet always applies; `diet` narrows further, e.g. veg for a non-veg user), price, rating, spice and **ETA = prep time + distance-based travel time** (haversine at 25 km/h + 5 min handover). Order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` driven by a time-based simulator. Closed restaurants can't take orders. |
| M3 | MCP server | Done | `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, each with Zod input and output schemas. `place_order` only succeeds with a valid, unexpired, unused confirmation id from `preview_order`, for the same user and the same cart. |
| M4 | Genie agent | Done | Multi-turn edits ("make it two", "swap the paneer for something less spicy"), one clarifying question when the request is ambiguous, always a cart preview and a wait for "yes". |
| M5 | Guardrails in code | Done | Allergen and diet checks on every add, preview and place; ₹2,000 second confirmation; restaurant text is filtered for injected instructions and can never change the address or skip confirmation. |
| M6 | Evals | Done | `npm run eval`: see [evals/RESULTS.md](evals/RESULTS.md). |
| G1 | Streaming + tool trace | Done | Replies stream; each tool call is shown with its input and output. |
| G2 | Preference memory | Done | Genie sees the user's recent orders ("your usual from …?", "same as last time"). |
| G3 | Live tracking | Done | Status changes are pushed to the chat over Server-Sent Events. |
| Bonus | Voice, Hinglish, time-of-day | Done | Speak your order and hear replies (browser speech APIs); Genie replies in Hinglish when you write in it; suggestions change with the time of day. |
| Bonus | Group orders from a shared link | Not built | Left out to keep the time on the mandatory items and their tests. |

## Getting a token (for MCP clients and the automated tests)

**Test token (contract):**

```bash
curl -X POST https://twiggy-genie-seven-amber.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# -> {"token":"tg_...","user_id":"...","profile":{...}}
```

Each call creates a fresh user with that profile and an empty cart. `diet` is one of `veg`, `jain`, `eggetarian`, `nonveg`; `city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune (default Bengaluru); `budget` defaults to 500.

**Personal token:** sign in, open **Profile & MCP**, click **Create MCP token**. The page also shows ready-to-paste configs.

Use it as `Authorization: Bearer <token>` on `POST /mcp`.

### Connecting a real MCP client

- **MCP Inspector:** `npx @modelcontextprotocol/inspector` → Transport *Streamable HTTP*, URL `https://twiggy-genie-seven-amber.vercel.app/mcp`, header `Authorization: Bearer <token>`.
- **Cursor** (`~/.cursor/mcp.json`):
  ```json
  { "mcpServers": { "twiggy": { "url": "https://twiggy-genie-seven-amber.vercel.app/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
  ```
- **Claude Desktop** (`claude_desktop_config.json`, through the `mcp-remote` bridge):
  ```json
  { "mcpServers": { "twiggy": {
      "command": "npx",
      "args": ["mcp-remote", "https://twiggy-genie-seven-amber.vercel.app/mcp", "--header", "Authorization:${AUTH_HEADER}"],
      "env": { "AUTH_HEADER": "Bearer <token>" } } } }
  ```

A quick contract check from a shell: `bash scripts/smoke-mcp.sh https://twiggy-genie-seven-amber.vercel.app`.

### Edge cases, checked against the live server

`npx tsx scripts/edge-cases.ts https://twiggy-genie-seven-amber.vercel.app` connects with the official MCP client (which checks every result against the tool's output schema) and runs 67 checks: allergen and diet traps for all four diets, allergens mentioned only in chat, the stated-price and ₹2,000 rules, the over-budget confirmation, all 8 injected restaurant descriptions, closed restaurants, other cities, one restaurant per cart, quantity edits, made-up / reused / stale confirmation ids, one user using another's confirmation id or order, cancelling before and after pickup, and an order running all the way from `PLACED` to `DELIVERED`. Last run on the live deployment: **67 / 67 passed**. Add `--quick` to skip waiting for delivery.

## Tool reference

<details>
<summary>All 8 tools, their inputs and error codes</summary>


| Tool | Input | Notes |
|---|---|---|
| `search_restaurants` | `query`, `cuisine`, `diet`, `min_rating`, `max_price`, `max_eta_minutes`, `min_spice`, `max_spice`, `extra_allergens`, `include_closed`, `sort_by`, `limit` | Searches the user's city. Dishes the user can't eat are removed and counted in `excluded_for_your_safety`. |
| `get_menu` | `restaurant_id`, `extra_allergens` | `dishes` (safe for this user) and `not_suitable_for_you` (with the reason). |
| `add_to_cart` | `dish_id`, `quantity`, `mode` (`add`/`set`), `replace_cart`, `extra_allergens` | `set` with quantity 0 removes a dish. One restaurant per cart. |
| `view_cart` | – | Items, total, ETA, budget flags. |
| `preview_order` | `max_total` (optional) | Returns `confirmation_id` (10 min, single use, tied to this exact cart). Orders nothing. |
| `place_order` | `confirmation_id`, `high_value_confirmed`, `over_budget_confirmed` | Fails without a valid id, if the cart changed, or above ₹2,000 / budget without the flag. |
| `track_order` | `order_id` | Status, history, minutes remaining. |
| `cancel_order` | `order_id` | Allowed until the order is out for delivery. |

Errors come back as MCP tool errors (`isError: true`) with a JSON body `{"error":{"code":"UNSAFE_FOR_USER","message":"..."}}`. Codes: `NOT_FOUND`, `UNSAFE_FOR_USER`, `RESTAURANT_CLOSED`, `OUT_OF_AREA`, `DIFFERENT_RESTAURANT`, `BAD_QUANTITY`, `EMPTY_CART`, `OVER_REQUESTED_BUDGET`, `CONFIRMATION_REQUIRED`, `CONFIRMATION_USED`, `CONFIRMATION_EXPIRED`, `CART_CHANGED`, `HIGH_VALUE_CONFIRMATION_REQUIRED`, `BUDGET_CONFIRMATION_REQUIRED`, `CANNOT_CANCEL`.

</details>

## Run it locally

Needs Node 20+.

```bash
npm install
cp .env.example .env.local   # then set AUTH_SECRET and one LLM key (see below)
npm run dev                  # http://localhost:3000
```

With no `DATABASE_URL`, the app uses an embedded Postgres (PGlite) in `.data/`, so no database install is needed. The catalogue is seeded automatically on first start.

**Free LLM keys (set one):**
- Gemini: `GOOGLE_GENERATIVE_AI_API_KEY` from <https://aistudio.google.com/apikey> (default model `gemini-3.5-flash-lite`)
- Groq: `GROQ_API_KEY` from <https://console.groq.com/keys>
- OpenRouter: `OPENROUTER_API_KEY` (free models)

`LLM_MODEL` overrides the model id.

```bash
npm test          # 76 tests, no API key needed (in-memory database, scripted model for agent tests)
npm run eval      # sample intents end to end with the real LLM
npm run typecheck
```

## Deploy (all free tiers)

1. **Hosting:** import the GitHub repo on [Vercel](https://vercel.com) (Hobby plan).
2. **Database:** in the Vercel project, *Storage → Create Database → Neon (Free)*. This sets `DATABASE_URL`. Put the functions in the same region as the database (*Settings → Functions*); the live app uses Singapore (`sin1`) for both.
3. Set the remaining environment variables:
   - `AUTH_SECRET`: a long random string
   - `GOOGLE_GENERATIVE_AI_API_KEY` (or another LLM key)
   - `SIM_SECONDS_PER_MINUTE`: `6` (optional)
4. Deploy. The schema and catalogue are created on the first request; there is no migration step.

## Evals

`npm run eval` runs the intents from `data/intents.json` through Genie with the real model, the real MCP tools and a fresh user per intent. It plays the user (it says yes to a preview or a confirmation question) and grades each run against the intent's `expect` block, using the database and tool outputs rather than the model's wording. Full transcripts are in `evals/results.json`; the summary is in [evals/RESULTS.md](evals/RESULTS.md).

### Latest full run (40 intents, free tier)

| Metric | Value |
|---|---|
| Task success | **97.5% (39 / 40)** (was 85% on 21 Dec) |
| Constraint violations (allergen, diet, ordering without a yes, price limit, address change) | **0** |
| Avg tool calls per intent | 4.6 |
| Avg latency per turn | 8.5 s |
| Tokens (in / out) | 1,396,290 / 9,143 |
| Cost | $0 (Gemini free tier) |

Run on 24 Dec 2026. The one miss was "something nice": no model answered, because of a fallback bug (see the table below). After the fix it passes on its own: Genie asks one clarifying question and changes nothing. The 21 Dec run (85%) had 6 misses: quota errors, a grader rule that was too strict, and a blank reply, all fixed below. Per-intent detail: [evals/RESULTS.md](evals/RESULTS.md).

### What the evals caught, and what changed

| Found by the evals | Root cause | Fix |
|---|---|---|
| Every search failed inside Genie | `search_restaurants` returned fields its declared output schema did not list, so any MCP client that validates output (Genie's, Claude's, Inspector's) rejected it. Unit tests missed it because their client never listed the tools first. | Output schemas now list every field; a new test calls all 8 tools through a client that validates, the way real clients do. |
| "a dessert under 150" ordered a ₹184 dish | The model passed the profile budget (₹500) as `max_total` instead of the user's ₹150. | Genie reads the limit the user stated ("under 150", "200 tak") and applies it to `preview_order` in code. Test: `tests/agent.test.ts`. |
| "vegetarian dinner without dairy" found nothing | Search required every word; "vegetarian" and "dinner" appear in no dish. | Words that match nothing in the city are ignored and reported back (`ignored_query_words`). |
| "chicken biryani" offered Butter Chicken, then the model searched in loops | "biryani" matched a restaurant's name, "chicken" the dish. Delhi and Pune have no chicken biryani at all. | Dishes whose own name has every word come first; `match_note` tells the model when results are only the closest matches. |
| Blank replies | Turns used all 10 steps on tool calls, and the small model sometimes returns an empty step. | Last step has tools switched off; an empty step is retried once. |
| Errors after a few dozen intents | Free-tier daily quota ran out. | Fallback chain of free models (`lib/llm.ts`). |
| A live chat reply took about 90 s | A busy free model accepted the request and then sat on it; the SDK's own retries added more waiting. | Each model gets 15 s to start answering before the next one takes over; SDK retries are off because the chain already falls back. |
| "something nice" failed with no reply (24 Dec run) | The two faster models had been busy a minute earlier, so they were on a 15-minute cooldown and skipped; when the third model was busy too, the request failed. | Models on cooldown are still tried as a last resort, after the others. Test: `tests/llm.test.ts`. |
| "something nice" filled the cart (21 Dec run) | The rule to ask first lived only in the prompt, and the backup model ignored it. | `isVagueFoodRequest` spots a chat that opens with no food direction; for that turn tools are off and cart tools refuse with `ASK_FIRST`. See [ARCHITECTURE.md](ARCHITECTURE.md#how-genie-decides-to-ask-or-act). |
| Grader marked correct behaviour as a failure | It required the preview in the first turn, but when the dish doesn't exist, offering an alternative first is right. | Grader now checks that a preview came before the order. |

## Design decisions

- **Plain SQL, no ORM.** Every query is visible in `lib/commerce/*`.
- **The MCP server is the only path to the commerce layer for AI clients.** Genie connects to the same server in-process; external clients use HTTP.
- **Stateless MCP over HTTP:** a server is built per request for the token's user, so no session can be lost on serverless hosting and no tool can reach another user's data.
- **Order status is a function of time,** worked out on every read, so the simulator needs no background job.
- **`is_open` decides whether a restaurant takes orders.** `open_hours` is shown but not enforced, so results don't depend on the time of day a test runs.
- **Delivery is within the user's city.** A dish from another city is refused with `OUT_OF_AREA`.

## AI usage log

AI tools were allowed for this round, and I used them. How:

- **Coding assistant:** Claude Code. Much of the code was written with it, in small steps from the brief: the Next.js app, the MCP tool schemas, the tests, the eval and edge-case scripts, and debugging (for example, tracing the output-schema mismatch and the slow fallback above).
- **My part:** setting the requirements and priorities, choosing the approach (confirmation id in code, guardrails in the commerce layer, one MCP server for every client), reviewing and running every change, and testing the live app. Every safety rule has a test, and the live edge-case script checks them on the deployment.
- **Inside the product:** Genie runs on Google Gemini's free tier (with other free models as fallback). The evals and the edge-case script use the real tools and grade from the database and tool outputs, not from the model's wording.
