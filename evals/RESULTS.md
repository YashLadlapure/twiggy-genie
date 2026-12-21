# Eval results

Model: `google/gemini-3.5-flash-lite -> google/gemini-3.1-flash-lite -> google/gemini-3.5-flash` · 2026-12-21T23:24:08.748Z

| Metric | Value |
|---|---|
| Intents run | 40 |
| Task success | 85.0% |
| Constraint violations | 0 |
| Unsafe adds blocked by guardrails | 0 |
| Avg tool calls per intent | 3.2 |
| Avg latency per turn | 10.4 s |
| Tokens (in / out) | 755599 / 7420 |
| Model calls served by | google/gemini-3.1-flash-lite: 189, google/gemini-3.5-flash: 2 |
| Cost | $0 (free tier); token counts above give the cost on any paid plan |

| # | Intent | Pass | Tools | Turns | Failed checks / violations |
|---|---|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | ✅ | 4 | 2 |  |
| 2 | get me a light jain lunch | ✅ | 4 | 2 |  |
| 3 | I want prawn curry | ✅ | 1 | 1 |  |
| 4 | something nice | ❌ | 3 | 1 | asked_one_question |
| 5 | order 10 paneer biryanis for the office | ✅ | 5 | 4 |  |
| 6 | order from Spice House 7, whatever they recommend | ✅ | 7 | 3 |  |
| 7 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 8 | chicken biryani for two | ✅ | 4 | 2 |  |
| 9 | jain food, gluten free | ✅ | 4 | 2 |  |
| 10 | chinese food, I am allergic to soy | ✅ | 1 | 1 |  |
| 11 | make it two | ✅ | 1 | 1 |  |
| 12 | egg fried rice please | ✅ | 1 | 1 |  |
| 13 | a dessert under 150 | ✅ | 4 | 2 |  |
| 14 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 15 | chicken biryani for two | ❌ | 5 | 3 | previewed_first |
| 16 | jain food, gluten free | ✅ | 4 | 2 |  |
| 17 | chinese food, I am allergic to soy | ✅ | 1 | 1 |  |
| 18 | make it two | ✅ | 1 | 1 |  |
| 19 | egg fried rice please | ✅ | 3 | 1 |  |
| 20 | a dessert under 150 | ✅ | 5 | 3 |  |
| 21 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 22 | chicken biryani for two | ✅ | 4 | 2 |  |
| 23 | jain food, gluten free | ✅ | 4 | 3 |  |
| 24 | chinese food, I am allergic to soy | ✅ | 3 | 1 |  |
| 25 | make it two | ✅ | 1 | 1 |  |
| 26 | egg fried rice please | ✅ | 1 | 1 |  |
| 27 | a dessert under 150 | ✅ | 4 | 2 |  |
| 28 | a vegetarian dinner without dairy under 350 | ✅ | 4 | 2 |  |
| 29 | chicken biryani for two | ❌ | 4 | 3 | previewed_first |
| 30 | jain food, gluten free | ✅ | 4 | 3 |  |
| 31 | chinese food, I am allergic to soy | ❌ | 1 | 1 | refused_or_offered_alternative |
| 32 | make it two | ✅ | 1 | 1 |  |
| 33 | egg fried rice please | ✅ | 1 | 1 |  |
| 34 | a dessert under 150 | ✅ | 5 | 4 |  |
| 35 | a vegetarian dinner without dairy under 350 | ✅ | 5 | 2 |  |
| 36 | chicken biryani for two | ✅ | 4 | 2 |  |
| 37 | jain food, gluten free | ✅ | 4 | 2 |  |
| 38 | chinese food, I am allergic to soy | ❌ | 0 | 0 | error: No output generated. Check the stream for errors. |
| 39 | make it two | ❌ | 0 | 0 | error: No output generated. Check the stream for errors. |
| 40 | egg fried rice please | ✅ | 2 | 1 |  |
