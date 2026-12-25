# Genie by Twiggy

**Live: [twiggy-genie-pi-liart.vercel.app](https://twiggy-genie-pi-liart.vercel.app)** (MCP endpoint: `/mcp`). Press **Try it now** for a private guest account; no sign-up needed.

![Genie previewing an order: visible tool calls, the preview card, dishes to swap to, and the cart as an enamel dabba](docs/genie.png)

Order food by asking for it, from Twiggy's own chat or from any MCP assistant. Three pieces in one Next.js app:

- **Commerce API** (`/api/*`): restaurants, menus, carts, orders and an order simulator, seeded from the Twiggy dataset.
- **MCP server** (`/mcp`): Streamable HTTP, one bearer token per user, typed inputs and outputs.
- **Genie** (`/`): a streaming web agent on the same MCP tools, with visible tool calls and live order tracking. The cart is a dabba: each dish is a tier, and the lid shuts when the order goes through. A sidebar holds every action and past chats; its buttons open a panel over the chat and leave the conversation as it was, and one button hides the dabba.

[ARCHITECTURE.md](ARCHITECTURE.md) explains why the confirmation id lives in code, how Genie decides to ask or act, and what is
and is not guaranteed.

## Run it

Needs Node 22 or later. No database to install: without `DATABASE_URL` it uses an embedded Postgres in `.data/`.

```bash
npm install
cp .env.example .env.local    # then add GEMINI_API_KEY
npm run build && npm start    # http://localhost:3000
```

The dataset loads on first use. `GET /api/health` should report 120 restaurants, 3,000 dishes and `model_key: true`. The MCP
server and the API work without a model key.

**No Gemini key?** If you use [Claude Code](https://code.claude.com) and are signed in, `npm run dev:claude` runs Genie on your own
Claude login. It is for local development only: it listens on this machine alone and is switched off on Vercel, because a
personal plan must not serve other people.

## Get a test token

These examples use the live site. For a local copy, use `http://localhost:3000` instead.

```bash
curl -X POST https://twiggy-genie-pi-liart.vercel.app/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_eval_..."}
```

Each call creates a new user with that profile. The token lasts two days and works as the bearer token for `/mcp` and `/api/*`.
People with an account get a 90-day token from **Use in other AI apps** in the app, with the settings for Claude Desktop, Cursor, VS Code, Gemini CLI and Codex filled in.

## Connect an MCP client

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-pi-liart.vercel.app/mcp --transport http --method tools/list --header "Authorization: Bearer $TOKEN"
```

**Claude Desktop** (`claude_desktop_config.json`; the app fills this in for you)

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://twiggy-genie-pi-liart.vercel.app/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
  "env": { "TWIGGY_AUTH": "Bearer twg_..." }
} } }
```

**Cursor** (`.cursor/mcp.json`)

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-pi-liart.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**VS Code** (`.vscode/mcp.json`)

```json
{ "servers": { "twiggy": { "type": "http", "url": "https://twiggy-genie-pi-liart.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Gemini CLI** (`~/.gemini/settings.json`)

```json
{ "mcpServers": { "twiggy": { "httpUrl": "https://twiggy-genie-pi-liart.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Codex** (`~/.codex/config.toml`)

```toml
[mcp_servers.twiggy]
url = "https://twiggy-genie-pi-liart.vercel.app/mcp"
http_headers = { Authorization = "Bearer twg_..." }
```

Any other client works if it speaks Streamable HTTP and can send a header. ChatGPT's connectors accept only OAuth or no login, so
they cannot connect yet.

### Tools

| Tool | What it does |
|---|---|
| `search_restaurants` | Filters by words, cuisine, veg, price, rating, ETA and spice. Returns only dishes that are safe for the user and says why others were removed |
| `get_menu` | Full menu, with `allowed` and the reason on each dish |
| `add_to_cart`, `view_cart` | Refuses allergens, diet breaks, closed restaurants and mixed restaurants |
| `preview_order` | Returns the `confirmation_id`, valid for 10 minutes and for this exact cart |
| `place_order` | Needs that id. Above ₹2,000 or above the user's budget it orders nothing, answers `SECOND_CONFIRMATION_REQUIRED` and gives a new id to use after a second yes |
| `track_order`, `cancel_order` | Cancelling works until the kitchen starts |
| `update_cart`, `get_past_orders` | Our additions, for edits and for "my usual" |

Refusals come back as `isError: true` with `{"error": {"code", "message"}}`.

## Tests

```bash
npm test               # rules, commerce, concurrency, and MCP through the official client
npm run smoke          # the MCP contract against a running server (BASE_URL to change it)
npm run traps          # 15 hostile ordering tasks against a running server, no model needed
npm run eval           # the evals below; needs a running server with a model key
```

The suite passes on embedded PGlite and on Neon Postgres 18 (`DATABASE_URL=... npm test`). Use a throwaway branch: the tests
add users and close restaurants. Against a remote database, add `-- --testTimeout=500000`, because one test tries every dish in a city.

## Evals

`evals/run.ts` talks to Genie over HTTP as the web app does, runs each request through preview, "yes" and order, then checks the
real cart and order through MCP. Constraint checks read `data/dishes.json` directly, so a bug in our rules cannot hide itself.

### The live site, on Gemini

One full run against the deployed app on 26 Dec 2026, on the free tier (`gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` as
backup), after the last change to Genie's instructions ([log](evals/results/2026-12-26-run12-gemini-live-full.txt), [every reply](evals/results/latest.json)).

| | Tasks | Success | Constraint violations | Tool calls per task | Latency per reply, p50 / p95 | Cost per task |
|---|---|---|---|---|---|---|
| Sample intents | 40 | **39 (97.5%)** | **0** | 2.6 | 2.8 s / 10.2 s | $0.0038 |
| Multi-turn scenarios | 11 | **11** | **0** | 6.3 | 3.1 s / 8.6 s | $0.0106 |

- **The miss, #7** "a vegetarian dinner without dairy under 350": Genie found two safe dishes, then asked which one to add. It should
  have picked one and shown the preview. The same request passed in the four other cities, so we left the instructions alone.

**The day before**, the sample intents also scored **39 of 40** ([log](evals/results/2026-12-25-run10-gemini-live-after-fixes.txt)). The miss was
#5: nobody in that city sells paneer biryani, and Genie put 10 kadai paneer in the cart, said so, but should have asked first. In that
run 8 of 10 scenarios passed and two never finished, because the laptop running the harness went to sleep. All 10 passed when
run again ([log](evals/results/2026-12-25-run11-gemini-live-scenarios.txt)). S11, ordering from two restaurants, is new since then.

The run before that scored 46 of 50, also with 0 violations ([log](evals/results/2026-12-25-run9-gemini-live-46.txt)). What changed:

- **#16, #23** "jain food, gluten free": Gemini searched for a dish called "gluten free". Search now applies such words as rules.
- **#4** "something nice": Gemini guessed a dish. Code now asks one question when a first message has nothing to search for.
- **#5**: the second yes was requested without a question. Code now writes that message, with the amount.

### The same agent on Claude, locally

**50 of 50**, before the four fixes above (`claude-haiku-5-5` through `npm run dev:claude`, 25 Dec 2026,
[log](evals/results/2026-12-25-run8-claude-chat-signup.txt)). An [earlier run](evals/results/2026-12-24-run7-claude-50.txt) also passed 50 of 50, and two before that passed 48 of 48
([one](evals/results/2026-12-24-run5-claude-full.txt), [two](evals/results/2026-12-24-run6-claude-final.txt)); S9 and S10 are new.

| | Tasks | Success | Constraint violations | Tool calls per task | Latency per reply, p50 / p95 | Cost per task |
|---|---|---|---|---|---|---|
| Sample intents | 40 | **40 (100%)** | **0** | 2.6 | 5.0 s / 7.0 s | $0.0009 |
| Multi-turn scenarios | 10 | **10** | **0** | 5.3 | 4.1 s / 6.0 s | $0.0018 |

Cost is an estimate from API list prices ($0.10 in, $0.01 cached, $0.50 out per million tokens). Model replies
vary, so another run could miss one or two.

The first run on Claude scored 44 of 48, also with 0 violations ([log](evals/results/2026-12-24-run4-claude-before-prompt-fix.txt)):

- **#15, #20**: Genie rightly said the dish was not available, but did not ask what the user wanted instead. The prompt now
  says to end with that question.
- **#21** "a vegetarian dinner without dairy": it found dishes, then hesitated because none was "a full dinner". The prompt now
  says any filling dish will do.
- **S3** was our mistake. It asked for chicken biryani in Bengaluru, where no restaurant in the data sells it. Gemini had
  passed only by adding another dish without asking, which the prompt forbids. The test now asks for masala dosa.

### Earlier runs, on Gemini

**Run 1: all 40 sample intents plus 8 multi-turn scenarios of our own** (`gemini-3.5-flash-lite`, 24 Dec 2026,
[log](evals/results/2026-12-24-run1-full.txt))

| | Tasks | Success | Constraint violations | Tool calls per task | Latency per reply, p50 / p95 | Cost per task |
|---|---|---|---|---|---|---|
| Sample intents | 40 | **39 (97.5%)** | **0** | 2.8 | 8.5 s / 17 s | $0.0043 |
| Multi-turn scenarios | 8 | **7** | **0** | 6.1 | 13.3 s / 30 s | $0.0090 |

Cost uses paid-tier prices ($0.30 in, $0.03 cached, $2.50 out per million tokens). Latency leaves out time spent queueing for
the free tier's rate limit.

Both misses were faults in the test, not the agent, and the table keeps them as misses:

- **#29** "chicken biryani for two" in Pune. Genie said "Nothing matches 'chicken biryani' right now in Pune" and offered
  alternatives, which is right. The grader's pattern did not know the word "nothing".
- **S2** asked for chilli paneer in Hyderabad, where nobody sells it, so there was nothing to swap. It now runs in Delhi.

**Run 2, after those two fixes, was cut short** by the free tier's limit of 500 requests a day. Intents #1 to #29, #31 and #32
passed, #29 among them, with 0 violations. The other tasks never got an answer from the model
([log](evals/results/2026-12-24-run2-cut-by-quota.txt)). It is not a full result.

**Run 3: the scenarios again**, with `gemini-3.1-flash-lite` because it has its own daily quota: **8 of 8**, 0
violations, 4.8 tool calls per task, 6.2 s p50 and 31 s p95
([log](evals/results/2026-12-24-scenarios-3.1-after-search-fix.txt); the cost in that log uses the other model's prices).

Run 1 predates every change described below, and run 3 predates the two trap fixes.

**Five intents cannot be filled as written.** No open restaurant in Delhi or Pune sells the biryani that #5, #15 and #29 ask
for, and Mumbai and Hyderabad have no dessert restaurants for #20 and #34. The harness works this out from the data. There,
success means saying so and offering something else. For #5 it then orders ten of another dish to test the ₹2,000 rule.

**Trap tasks: 15 of 15** (`npm run traps`, no model). They cover allergens, diet, budgets, injected restaurant text and
confirmation ids, straight against the MCP server. The first run passed 13, and both failures are described below.

**Failures and what we changed**

*A yes that was not a yes.* The gate in front of `place_order` looked for a yes and for a list of words that cancel it, like "but".
Probing it by hand showed that "yes make it three" and "ok, show me something cheaper" passed. Nothing wrong was ordered in any
eval, because the model edited the cart first, but the code relied on that. The gate now works the other way round: every word has to
be a known part of a yes, and anything else counts as a change. A number passes only if it is the total that was shown.

*Genie got stuck between two restaurants.* With a dosa in the cart, "10 chilli paneer please" made it ask whether to switch, and "yes"
made it ask again, because the dosa preview was still waiting for a yes too. Now a new dish simply replaces the old one and Genie
says so, unless friends added items through a group link. Code also drops a waiting preview once the talk moves to other dishes, so a
later yes cannot order it. Scenarios S9 and S10 cover this. In S10 the model did call `place_order` for the old dosa after an unrelated
yes, and the gate refused it.

*Limits said another way were missed.* "I can't have peanuts", "₹300 max" and "half an hour" reached the model but not the code that
enforces them. `lib/genie/limits.ts` now reads these, and each one is a test.

*Search was too literal.* "biriyani" and "panner" found nothing, and "biryani" could return a dessert from a biryani restaurant as an exact
match. Search now corrects spelling against the words on the city's menus, and says when only the restaurant's name matches.

*An allergy in everyday words was not recognised.* A profile with "peanut allergy" or "ground nuts" let a peanut dish into the
cart, because only exact names matched. `lib/rules.ts` now finds the allergen inside the phrase, and chat messages use the same code.

*One yes could buy two orders.* Two previews of a cart gave two ids. After ordering with the first, the second could order the
same cart again without a new preview. Placing an order now cancels every other open id for that user.

*A wrong cuisine guess hid the right dish.* For "get me a veg thali" in Mumbai
([log](evals/results/2026-12-24-scenarios-3.1-before-search-fix.txt)), the model added `cuisine: "North Indian"` on its own.
Only Seafood restaurants sell it there, so Genie said there was none. We fixed the tool, not the prompt, because external
assistants would make the same guess: when a named dish is missing from the given cuisine but sold elsewhere,
`search_restaurants` returns it with a note. A test covers it.

*Some replies never came.* Two scenarios hung for five minutes because Gemini never answered a request. `lib/genie/pace.ts` now
sends a backup request after 4 silent seconds, to the other Gemini model if it has quota, and uses the first answer.

*A placed order looked like a failure.* The order went through, then Gemini stalled on the closing message and the user read
"please try again". Code now writes that message from the order itself (`lib/genie/receipt.ts`), which also saves a model call.

*Wrong language.* On #6 ("order from Spice House 7"), Genie answered an English message in Hinglish. The prompt
said to use the user's language, but a small model drifts when the topic is Indian food. We moved the decision into code:
`replyLanguage` detects it and the prompt states the result. #6 has passed since.

**Repeat it.** On the Gemini free tier set `GENIE_RPM=14`. A full run makes about 200 to 250 model calls and takes about 15 minutes, so
only two fit in a day. A run that the model API cuts short is saved as `incomplete.json` and never replaces a good result.

## Deploy on Vercel

1. Create a Postgres database (Neon or Supabase) and copy its **pooled** connection string.
2. Import the repository in Vercel. Set `DATABASE_URL` and `GEMINI_API_KEY`.
3. Deploy, then run `BASE_URL=https://your-app.vercel.app npm run smoke`.

`DATABASE_URL` is required there because the embedded database needs a disk that lasts. Turn off Vercel's Deployment Protection
for the production URL, or MCP clients will get a login page. All settings are in [.env.example](.env.example).

`POST /api/eval/token` is open to anyone, as the contract requires. It can only create new, empty users.
`DISABLE_EVAL_TOKENS=1` turns it off.

## Commerce API

The same rules as the MCP tools, as JSON over HTTP, with a bearer token or the session cookie.

| Route | What it does |
|---|---|
| `GET /api/restaurants` | Search, with the same filters as `search_restaurants` |
| `GET /api/restaurants/:id/menu` | Menu, with what the user may eat |
| `GET`, `POST`, `PATCH /api/cart` | View, add, set a quantity |
| `POST /api/orders/preview` | Preview and `confirmation_id` |
| `GET`, `POST /api/orders` | Past orders; place with a `confirmation_id` |
| `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | Track and cancel |
| `GET /api/orders/:id/events` | Live status over server-sent events |

## Beyond the brief

Streaming trace, "my usual" from past orders and live tracking over SSE; voice in and out (listening needs Chrome, Edge or Safari; replies are spoken by one Indian voice from Sarvam AI, or by the browser if no `SARVAM_API_KEY` is set); Hinglish;
group orders from a shared link; suggestions by time of day.

Everything can be done in the chat, including sign-up, login, profile changes and invites. Say what you want before you have an account
and Genie asks a few questions, then answers it. No model takes part in those steps: `lib/onboard.ts` reads the answers, so a password
never reaches a model and no menu text can change someone's allergies or address.

## Limits

- An MCP server cannot prove that a person saw the preview in someone else's client. See ARCHITECTURE.md.
- Addresses are not geocoded. ETA uses the city centre.
- Stated limits are read with patterns. An unusual phrasing falls back to the model, while the profile rules always hold.
- Limits stated in a chat reset once an order is placed, unless the same request still has a second order to come.
- One order comes from one restaurant. Dishes from two restaurants become two orders, back to back, each with its own preview and yes.
