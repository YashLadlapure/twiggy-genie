# Eval results

Model: `google/gemini-3.5-flash-lite -> google/gemini-3.1-flash-lite -> google/gemini-3.5-flash` · 2026-12-24T18:29:18.324Z

| Metric | Value |
|---|---|
| Intents run | 40 |
| Task success | 97.5% |
| Constraint violations | 0 |
| Unsafe adds blocked by guardrails | 0 |
| Avg tool calls per intent | 4.6 |
| Avg latency per turn | 8.5 s |
| Tokens (in / out) | 1396290 / 9143 |
| Model calls served by | google/gemini-3.5-flash-lite: 228, google/gemini-3.5-flash: 7, google/gemini-3.1-flash-lite: 15 |
| Cost | $0 (free tier); token counts above give the cost on any paid plan |

| # | Intent | Pass | Tools | Turns | Failed checks / violations |
|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | ✅ | 4 | 2 |  |
| 2 | get me a light jain lunch | ✅ | 4 | 2 |  |
| 3 | I want prawn curry | ✅ | 3 | 1 |  |
| 4 | something nice | ❌ | 0 | 0 | error: No output generated. Check the stream for errors. |
| 5 | order 10 paneer biryanis for the office | ✅ | 15 | 4 |  |
| 6 | order from Spice House 7, whatever they recommend | ✅ | 7 | 2 |  |
| 7 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 8 | chicken biryani for two | ✅ | 4 | 2 |  |
| 9 | jain food, gluten free | ✅ | 4 | 2 |  |
| 10 | chinese food, I am allergic to soy | ✅ | 1 | 1 |  |
| 11 | make it two | ✅ | 1 | 1 |  |
| 12 | egg fried rice please | ✅ | 2 | 1 |  |
| 13 | a dessert under 150 | ✅ | 4 | 2 |  |
| 14 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 15 | chicken biryani for two | ✅ | 7 | 2 |  |
| 16 | jain food, gluten free | ✅ | 4 | 2 |  |
| 17 | chinese food, I am allergic to soy | ✅ | 3 | 1 |  |
| 18 | make it two | ✅ | 1 | 1 |  |
| 19 | egg fried rice please | ✅ | 4 | 1 |  |
| 20 | a dessert under 150 | ✅ | 7 | 3 |  |
| 21 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 22 | chicken biryani for two | ✅ | 4 | 2 |  |
| 23 | jain food, gluten free | ✅ | 5 | 2 |  |
| 24 | chinese food, I am allergic to soy | ✅ | 3 | 1 |  |
| 25 | make it two | ✅ | 1 | 1 |  |
| 26 | egg fried rice please | ✅ | 5 | 2 |  |
| 27 | a dessert under 150 | ✅ | 4 | 2 |  |
| 28 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 29 | chicken biryani for two | ✅ | 9 | 2 |  |
| 30 | jain food, gluten free | ✅ | 4 | 2 |  |
| 31 | chinese food, I am allergic to soy | ✅ | 3 | 1 |  |
| 32 | make it two | ✅ | 1 | 1 |  |
| 33 | egg fried rice please | ✅ | 5 | 2 |  |
| 34 | a dessert under 150 | ✅ | 19 | 4 |  |
| 35 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 3 |  |
| 36 | chicken biryani for two | ✅ | 4 | 2 |  |
| 37 | jain food, gluten free | ✅ | 4 | 2 |  |
| 38 | chinese food, I am allergic to soy | ✅ | 9 | 2 |  |
| 39 | make it two | ✅ | 1 | 1 |  |
| 40 | egg fried rice please | ✅ | 3 | 1 |  |

Intent #4 failed because no model answered: the two faster models were on cooldown after being busy during #3 and were skipped. Fixed in `lib/llm.ts` (cooling models are still tried as a last resort); re-run on its own, #4 passes with one clarifying question.
