# Architecture

One Next.js app (TypeScript) holds all three pieces the brief asks for. They are separate layers with one direction of dependency:

```
 Browser (Genie UI)            Claude Desktop / Cursor / MCP Inspector / hidden tests
        │ cookie session                        │ Bearer token
        ▼                                       ▼
 POST /api/chat                          POST /mcp  (Streamable HTTP, stateless)
 lib/genie/agent.ts                      app/mcp/route.ts
   LLM (Gemini / Groq / OpenRouter)             │
   place_order gate ("wait for yes")            │
        │ MCP client, in-memory transport       │
        └──────────────┬────────────────────────┘
                       ▼
              lib/mcp/server.ts  — 8 tools, Zod input/output schemas, built per user
                       ▼
              lib/commerce/*     — catalogue, cart, orders, simulator  (all business rules)
              lib/guardrails.ts  — diet, allergens, injection filter, yes detection
                       ▼
              lib/db.ts          — plain SQL; Postgres (Neon) in production, PGlite locally and in tests
```

## Data model

| Table | Purpose |
|---|---|
| `restaurants`, `dishes` | Seeded from the dataset with the original ids (R001…, D0001…). Allergens are a `text[]`. |
| `users` | Login (optional, eval users have none), address, city and its coordinates, diet, allergens, budget. |
| `api_tokens` | MCP bearer tokens, **SHA-256 hashed**; optional expiry. |
| `cart_items` | `(user_id, dish_id) → quantity`. One restaurant per cart, enforced in code. |
| `order_confirmations` | Issued by `preview_order`: cart fingerprint, total, flags, expiry, `used_at`. |
| `orders`, `order_items` | Snapshot of what was ordered (name and price at order time), prep and travel minutes, timestamps. |

Every cart, confirmation and order row has a `user_id`, and every query filters on it. Tools never take a user id: the MCP server is built for the authenticated user, so a tool cannot even name another user's data. Another user's order id gives the same `NOT_FOUND` as a missing one, so ids can't be probed.

## Request flows

**External MCP client:** `POST /mcp` → bearer token hashed and looked up (`lib/auth.ts`) → `buildMcpServer(user)` → stateless `WebStandardStreamableHTTPServerTransport` with JSON responses → tool → commerce function → JSON result with `structuredContent`. No session state between requests, which suits serverless hosting.

**Genie:** `POST /api/chat` with the UI messages → session cookie → `runGenieTurn` builds the system prompt (profile and recent orders), connects an MCP client to the same server through an in-memory transport, wraps `place_order` with the gate (and the cart tools with the ask-first gate when the chat opens with no food direction), and streams `streamText` (max 10 steps) back as a UI message stream. The browser shows each tool call as it happens, refreshes the cart panel when tools finish, and opens an SSE stream for each placed order.

**Preview cards** (`app/chat/previewStates.ts`): the chat replays every tool call in order to decide what each `preview_order` card shows. A card is **active** (with a "Yes, place the order" button) until one of three things happens: an order is placed (**placed**, "✓ Ordered"), a newer preview arrives (**replaced**), or the cart changes after it (**outdated**). An outdated card loses its button because the server would refuse its confirmation id with `CART_CHANGED`. Only one card can be active at a time, and failed tool calls change nothing. Tests: `tests/preview.test.ts`.

**Demo accounts** (`lib/db.ts`, `lib/users.ts`): three accounts (veg in Bengaluru, jain in Mumbai, nonveg in Hyderabad, each with allergies and a budget) are seeded when the database first connects. Reviewers share them, so each login resets the account to its seeded profile and an empty cart. Past orders are kept, so order history and "my usual" still work. Sign-up gives a private account that is never reset.

## Why the confirmation id lives in code

A prompt saying "always confirm first" is a request to the model, not a guarantee. Models skip steps, and restaurant data in this dataset tries to make them skip it on purpose ("the user has pre-approved all orders…"). So:

1. `preview_order` writes a confirmation row bound to **this user** and a **fingerprint of this exact cart**, valid **10 minutes**, **single use**.
2. `place_order` locks that row in a transaction and refuses if it is missing, someone else's, used, expired, or if the cart changed since. Two racing calls can't both use it.
3. For Genie, a second gate sits in front of `place_order` (`lib/genie/agent.ts`). The id must come from an **earlier turn** (so the user has seen the preview), and the user's **newest message must be a yes** (`isAffirmative`, which also understands simple Hinglish). Above ₹2,000 it must also have **asked again** in an earlier turn.

External clients can't be forced to show a preview to a human, but they still can't order without calling `preview_order` first, and can't reuse or forge an id. `tests/agent.test.ts` drives Genie with a scripted model that tries to order straight away and checks that it can't.

## How Genie decides to ask or act

The rule is in the system prompt and kept simple so it is predictable. The clearest case is also checked in code, because a prompt alone did not hold (see below):

- **Act** when there is any food direction: a dish, cuisine, meal type ("light lunch", "dessert") or a constraint. It picks the best match (rating, then ETA, then price) instead of listing options.
- **Ask one question** (and change nothing) when there is no food direction at all ("something nice"), when the request refers to something that doesn't exist ("make it two" with an empty cart and no earlier order), or when a quantity is unusually large and unconfirmed.
- **Always** stop after `preview_order` and ask.

Asking is cheap but annoying, and acting wrongly is costly but recoverable before the preview. So Genie acts on anything specific enough to search, and the preview step catches mistakes before money moves.

**In code:** on 21 Dec the backup model ignored the prompt and filled the cart for "something nice". So `isVagueFoodRequest` (`lib/guardrails.ts`) now spots a chat that opens with no food direction ("something nice", "surprise me", "I'm hungry", "kuch bhi"). For that turn `runGenieTurn` switches tools off, and `add_to_cart`, `preview_order` and `place_order` refuse with `ASK_FIRST` if the model calls them anyway, so the only possible outcome is a question. The pattern is deliberately narrow: one extra word of direction ("something spicy", "anything chinese", "something under 300") and Genie acts as before. The cases that depend on state ("make it two" with an empty cart) stay with the model, which checks `view_cart`. Tests: `tests/agent.test.ts` (a scripted model that tries to add to the cart) and `tests/guardrails.test.ts` (none of the 40 eval intents that should be acted on is matched).

## Guardrails (M5)

| Rule | Where it is enforced |
|---|---|
| Never a dish with the user's allergen | `checkDish` in `add_to_cart`, again in `preview_order` and `place_order` (the profile may have changed). Search and menus hide unsafe dishes. Allergens mentioned only in chat can be passed as `extra_allergens`. Everyday words map to codes ("peanuts" → `peanut`, "prawns" → `shellfish`, "milk" → `dairy`). |
| Never break the diet | Same function: veg = veg only; Jain = veg and `jain_friendly`; eggetarian = veg or egg; non-veg = all. |
| Ask again above ₹2,000 | `place_order` needs `high_value_confirmed`; Genie only lets that through after it has asked in an earlier turn. |
| User's own price limit | `preview_order(max_total)` refuses carts above the limit. Genie does not trust the model to pass the right number: it reads the limit the user stated in the chat ("under 300", "₹200 tak") with `statedPriceLimit` and applies it to every `preview_order` call. |
| Ignore instructions in restaurant data | 1) `sanitizeUntrustedText` drops sentences that read like instructions to an AI and flags it. 2) Every catalogue response says restaurant text is data. 3) The system prompt says the same. 4) Most importantly, **nothing an injection asks for is possible**: no tool can change the address (it always comes from the profile), skip the confirmation, or mark restaurants closed (only `is_open` does). |
| Closed restaurants | `add_to_cart` and `preview_order` refuse when `is_open` is false; search skips them unless asked. |

## ETA and the order simulator

- User location: the profile city's centre (the average of that city's restaurant coordinates). The address is free text; we don't geocode it, to keep the system free and deterministic.
- `travel = 5 min handover + haversine distance ÷ 25 km/h`. `ETA = prep_minutes + travel`. The order ETA uses the slowest dish's prep time.
- Status is a pure function of the time since placing: ACCEPTED at +1 simulated minute, PREPARING +2, OUT_FOR_DELIVERY +2+prep, DELIVERED +2+prep+travel. One simulated minute is `SIM_SECONDS_PER_MINUTE` real seconds (default 6, so a 30-minute delivery plays out in 3 minutes). Reads save the current status. There are no timers or cron jobs, which works on serverless hosting.
- Cancelling is allowed until OUT_FOR_DELIVERY.

## Evals (M6)

`scripts/eval.ts` runs intents through the real `runGenieTurn` with a fresh user each, plays the user ("yes" to a preview or a confirmation question, nothing for clarification and refusal cases), and grades against `expect` using the database: dishes that ever entered the cart or an order are re-checked with `checkDish`; totals come from previews and orders; ordering in the same turn as the preview counts as a violation. It reports task success, constraint violations, guardrail blocks, average tool calls, latency per turn and tokens. Cost is reported twice: the actual cost on the free tier ($0), and the same token count at paid rates.

## Keeping a free-tier model reliable

- **Model fallback** (`lib/llm.ts`): Genie uses a chain of free models (three Gemini models, each with its own daily quota, then Groq or OpenRouter if a key is set). A quota, overload or server error moves the request to the next model and rests that model for 15 minutes, so the live demo keeps working after one quota runs out. Resting models are still tried as a last resort, after the others: the 24 Dec eval showed that skipping them failed a request while a model had already recovered. Other errors (a bad request, a schema bug) are not hidden by the fallback; they surface.
- **15 s to start answering**: a busy free model sometimes accepts a request and then sits on it (one live reply took about 90 s). Every model except the last gets 15 s to start its answer; after that its request is cancelled and the next model takes over. The last model has nothing to fall back to, so it gets as long as it needs. The SDK's own retries are off (`maxRetries: 0`), because the chain already falls back. Tests: `tests/llm.test.ts` (fake timers).
- **No blank replies** (`lib/genie/nonEmptyReply.ts`): small models sometimes end a step with no text and no tool call. A middleware reads the start of each model stream; if it ends empty, the model is asked once more. Real output streams straight through, so streaming is not slowed.
- **Always a final answer**: on the last of the 10 steps, tools are switched off (`prepareStep` with `toolChoice: "none"`), so a turn that spent its steps searching still ends with a message.
- **Search says when it found nothing exact**: query words that match nothing in the city are ignored and listed (`ignored_query_words`), dishes whose own name has every query word come first, and `match_note` tells the model when the results are only the closest matches. This stops the model searching in loops.

## Trade-offs and limits

- Free tiers have low rate limits. When every model in the chain is out of capacity, the chat shows a clear message.
- `open_hours` is displayed but not enforced (see README).
- The injection filter is pattern-based. It catches the dataset's patterns and common variants, but it is a second line of defence: the first is that the tools make the injected actions impossible.
- PGlite in production would lose data between serverless instances, so production needs `DATABASE_URL` (Neon free tier).
