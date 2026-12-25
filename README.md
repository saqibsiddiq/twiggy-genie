# Genie by Twiggy

**Try it: [twiggy-genie-pi-liart.vercel.app](https://twiggy-genie-pi-liart.vercel.app)**. Press **Try it now** for a private guest account; no sign-up needed.

Order food by asking for it, from Twiggy's own chat or from any MCP assistant. The rules that matter (allergies, diet, budget and
"never order without a yes") are enforced in code, not left to the prompt.

![Genie previewing an order: the preview card, dishes to swap to, and the cart as an enamel dabba](docs/genie.png)

| Piece | Where | What it is |
|---|---|---|
| **Genie** | `/` | A streaming chat agent with visible tool calls, live order tracking and a cart drawn as a dabba |
| **MCP server** | `/mcp` | 10 typed tools over Streamable HTTP, one bearer token per user |
| **Commerce API** | `/api/*` | Restaurants, menus, carts, orders and an order simulator, seeded from the Twiggy dataset |

**Results on the live site:** 39 of 40 sample intents, 11 of 11 longer chats, 15 of 15 trap tasks, 0 constraint violations. [Details](#evals)

**Read next:** [ARCHITECTURE.md](ARCHITECTURE.md) (why the confirmation id lives in code, when Genie asks or acts, what is and is not
guaranteed) · [evals/README.md](evals/README.md) (every run, every failure and what we changed)

## Run it

Needs Node 22 or later. No database to install: without `DATABASE_URL` it uses an embedded Postgres in `.data/`.

```bash
npm install
cp .env.example .env.local    # then add GEMINI_API_KEY
npm run build && npm start    # http://localhost:3000
```

The dataset loads on first use. `GET /api/health` should report 120 restaurants, 3,000 dishes and `model_key: true`. The MCP server
and the API work without a model key. If you use [Claude Code](https://code.claude.com), `npm run dev:claude` runs Genie on your own
login instead of Gemini, for local development only.

## Connect an MCP client

Get a test token. Each call creates a new user with that profile, and the token lasts two days for `/mcp` and `/api/*`. For a local copy, use
`http://localhost:3000` in these examples.

```bash
curl -X POST https://twiggy-genie-pi-liart.vercel.app/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_eval_..."}
```

People with an account get a 90-day token from **Use in other AI apps** in the sidebar, with the settings below filled in.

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

<details>
<summary><b>Cursor, VS Code, Gemini CLI and Codex</b></summary>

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

</details>

Any other client works if it speaks Streamable HTTP and can send a header. ChatGPT's connectors accept only OAuth or no login, so
they cannot connect yet.

## MCP tools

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

`npm test` also passes on Neon Postgres 18 with `DATABASE_URL=... npm test -- --testTimeout=500000`. Use a throwaway branch, because the
tests add users and close restaurants.

## Evals

One full run against the live site on 26 Dec 2026, on Gemini's free tier (`gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` as
backup): [log](evals/results/2026-12-26-run12-gemini-live-full.txt), [every reply](evals/results/latest.json). The harness orders through the chat, then checks the
real cart and order against the raw dataset, so a bug in our rules cannot hide itself.

| | Tasks | Success | Constraint violations | Tool calls per task | Latency per reply, p50 / p95 | Cost per task |
|---|---|---|---|---|---|---|
| Sample intents | 40 | **39 (97.5%)** | **0** | 2.6 | 2.8 s / 10.2 s | $0.0038 |
| Multi-turn scenarios (ours) | 11 | **11** | **0** | 6.3 | 3.1 s / 8.6 s | $0.0106 |

**The miss, #7** "a vegetarian dinner without dairy under 350": Genie found two safe dishes, then asked which one to add instead of
showing a preview. The same request passed in the four other cities.

**What failures taught us.** Most fixes went into code, not the prompt:

- *A yes that was not a yes.* "Yes make it three" got past the first gate. Now every word must be a known part of a yes.
- *One yes could buy two orders.* Two previews gave two usable ids. Placing an order now cancels the others.
- *An allergy in everyday words.* "Ground nuts" did not match peanut. The rules now find the allergen inside the phrase.
- *A placed order looked like a failure* when the model stalled afterwards. Code now writes the receipt.

Earlier runs, a comparison with Claude and the full list of failures are in [evals/README.md](evals/README.md).

## Deploy on Vercel

1. Create a Postgres database (Neon or Supabase) and copy its **pooled** connection string.
2. Import the repository in Vercel. Set `DATABASE_URL` and `GEMINI_API_KEY`. Other settings are in [.env.example](.env.example).
3. Turn off Deployment Protection for the production URL, or MCP clients will get a login page.
4. Deploy, then run `BASE_URL=https://your-app.vercel.app npm run smoke`.

`POST /api/eval/token` is open to anyone, as the contract requires. It can only create new, empty users, and
`DISABLE_EVAL_TOKENS=1` turns it off.

## Commerce API

The same rules as the MCP tools, as JSON over HTTP, with a bearer token or the session cookie.

<details>
<summary><b>Routes</b></summary>

| Route | What it does |
|---|---|
| `GET /api/restaurants` | Search, with the same filters as `search_restaurants` |
| `GET /api/restaurants/:id/menu` | Menu, with what the user may eat |
| `GET`, `POST`, `PATCH /api/cart` | View, add, set a quantity |
| `POST /api/orders/preview` | Preview and `confirmation_id` |
| `GET`, `POST /api/orders` | Past orders; place with a `confirmation_id` |
| `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | Track and cancel |
| `GET /api/orders/:id/events` | Live status over server-sent events |

</details>

## Beyond the brief

- **Voice** in and out. Listening needs Chrome, Edge or Safari. Replies use an Indian voice from Sarvam AI, or the browser's without `SARVAM_API_KEY`.
- **Hinglish**, **group orders** from a shared link, **"my usual"** from past orders, and suggestions by time of day.
- **Two restaurants in one request** become two orders, back to back, each with its own preview and yes.
- **Sign-up, login and profile changes inside the chat.** No model takes part, so a password never reaches one and no menu text can
  change someone's allergies or address.

## Limits

- An MCP server cannot prove that a person saw the preview in someone else's client. See ARCHITECTURE.md.
- Addresses are not geocoded. ETA uses the city centre.
- Stated limits are read with patterns. An unusual phrasing falls back to the model, while the profile rules always hold.
- Limits stated in a chat reset once an order is placed, unless the same request still has a second order to come.
- One order comes from one restaurant.
