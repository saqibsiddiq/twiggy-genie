# Genie by Twiggy

Order food by asking for it, from Twiggy's own chat or from any MCP assistant. Three pieces in one Next.js app:

- **Commerce API** (`/api/*`): restaurants, menus, carts, orders and an order simulator, seeded from the Twiggy dataset.
- **MCP server** (`/mcp`): Streamable HTTP, one bearer token per user, typed inputs and outputs.
- **Genie** (`/`): a streaming web agent on the same MCP tools, with visible tool calls, a live cart and order tracking.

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

## Get a test token

```bash
curl -X POST http://localhost:3000/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_eval_..."}
```

Each call creates a new user with that profile. The token lasts two days and works as the bearer token for `/mcp` and `/api/*`.
People with an account get a 90-day token from **Use in Claude** in the app.

## Connect an MCP client

**MCP Inspector**

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --method tools/list --header "Authorization: Bearer $TOKEN"
```

**Claude Desktop** (`claude_desktop_config.json`; the app fills this in for you)

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization:${TWIGGY_AUTH}"],
  "env": { "TWIGGY_AUTH": "Bearer twg_..." }
} } }
```

**Cursor** (`.cursor/mcp.json`)

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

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

The suite passes on embedded PGlite. An earlier version of it also passed on a real Postgres server
(`DATABASE_URL=... npm test`); the newest tests have not been run there.

## Evals

`evals/run.ts` talks to Genie over HTTP as the web app does, runs each request through preview, "yes" and order, then checks the
real cart and order through MCP. Constraint checks read `data/dishes.json` directly, so a bug in our rules cannot hide itself.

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

Run 1 is the only full run of the intents. It predates every change described below, and run 3 predates the two trap fixes, so repeat
`npm run eval` for a number on the final code.

**Five intents cannot be filled as written.** No open restaurant in Delhi or Pune sells the biryani that #5, #15 and #29 ask
for, and Mumbai and Hyderabad have no dessert restaurants for #20 and #34. The harness works this out from the data. There,
success means saying so and offering something else. For #5 it then orders ten of another dish to test the ₹2,000 rule.

**Trap tasks: 15 of 15** (`npm run traps`, no model). They cover allergens, diet, budgets, injected restaurant text and
confirmation ids, straight against the MCP server. The first run passed 13, and both failures are described below.

**Failures and what we changed**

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
gives up on a silent request after 20 seconds and sends it again, up to three times.

*Wrong language.* On #6 ("order from Spice House 7"), Genie answered an English message in Hinglish. The prompt
said to use the user's language, but a small model drifts when the topic is Indian food. We moved the decision into code:
`replyLanguage` detects it and the prompt states the result. #6 has passed since.

**Repeat it.** On the free tier set `GENIE_RPM=14`. A full run makes about 200 to 250 model calls and takes about 15 minutes, so
only two fit in a day. A run that the model API cuts short is saved as `incomplete.json` and never replaces a good result.

## Deploy on Vercel

1. Create a Postgres database (Neon or Supabase) and copy its **pooled** connection string.
2. Import the repository in Vercel. Set `DATABASE_URL` and `GEMINI_API_KEY`.
3. Deploy, then run `BASE_URL=https://your-app.vercel.app npm run smoke`.

`DATABASE_URL` is required there because the embedded database needs a disk that lasts. Turn off Vercel's Deployment Protection
for the production URL, or MCP clients will get a login page. All settings are in [.env.example](.env.example).

`POST /api/eval/token` is open to anyone, as the contract requires. It can only create new, empty users.
`DISABLE_EVAL_TOKENS=1` turns it off.

## Beyond the brief

Streaming trace, "my usual" from past orders and live tracking over SSE; voice in and out (Chrome, Edge and Safari); Hinglish;
group orders from a shared link; suggestions by time of day.

## Limits

- An MCP server cannot prove that a person saw the preview in someone else's client. See ARCHITECTURE.md.
- Addresses are not geocoded. ETA uses the city centre.
- Stated limits are read with patterns. An unusual phrasing falls back to the model, while the profile rules always hold.
- Limits stated in a chat reset once an order is placed.
