# Architecture

```
 Claude Desktop, Cursor, Inspector           Browser (Genie web app)
        │ Streamable HTTP + bearer                │ /api/chat (stream), /api/cart, /api/orders/:id/events (SSE)
        ▼                                         ▼
   app/mcp/route.ts                        lib/genie/agent.ts ── gate + stated limits (lib/genie/limits.ts)
        │                                         │ MCP client, in-process transport
        └───────────────► lib/mcp.ts ◄────────────┘
                              │  10 typed tools, one server object per signed-in user
                              ▼
                       lib/commerce.ts ── lib/rules.ts (diet and allergens, pure functions)
                              ▼
                  Postgres (DATABASE_URL) or embedded PGlite
```

It is one Next.js app. The Commerce API (`/api/*`), the MCP server (`/mcp`) and Genie are three doors into the same
`lib/commerce.ts`, so a rule written there holds for a browser, an external assistant and our own agent.

## Which layer guarantees what

| Rule | Enforced in | Can a model get around it? |
|---|---|---|
| No allergen or diet break | `assertOrderable` on add, on quantity change, on preview and again on placing | No |
| Closed restaurants take no orders | same function | No |
| No order without a valid confirmation | `placeOrder`, in one transaction | No |
| Second confirmation above ₹2,000 or above the user's budget | `placeOrder` spends the first id and issues a second | No: the second id does not exist until the first attempt |
| A person said yes in a later message | `placeBlockedBecause` in Genie | Not in Genie. See the limit below |
| Stated limits ("under 300", "no peanuts") | Genie reads them from the user's words and adds them to tool calls | No, for phrasings the parser knows |
| Injected restaurant text | The description column is never selected | No: the text never reaches a model |
| Orders belong to one user | The user comes from the token. No tool takes a user id | No |

**Known limit.** An MCP server cannot see the conversation in someone else's client. An external assistant could call
`preview_order` and `place_order` back to back without asking its user. The server forces a preview, marks `place_order` as
destructive so clients can prompt, and issues a second id for large orders. Proof that a human agreed exists only in Genie.

## Why the confirmation id lives in code

A prompt that says "always confirm" is a request, and a long chat, a confused model or injected text can defeat it. The id turns
the rule into a fact the database can check. `preview_order` stores a SHA-256 fingerprint of what was agreed: items, prices,
total, restaurant, address and food rules. `place_order` locks the row and requires that the id

1. exists and belongs to this user,
2. has not been used,
3. has not expired (10 minutes),
4. matches a fingerprint computed from the cart as it is now.

So a yes to one dosa cannot buy two, and a double tap cannot order twice.

## How Genie decides to ask or act

The prompt is rebuilt each turn with facts from the database: profile, cart, stated limits, and whether a preview is waiting.
The rule is then short:

- **Ask one question** when there is nothing to search for ("something nice"), when the message points at something that is not
  there ("make it two" with an empty cart), or when several cart items could be meant.
- **Otherwise act** and go as far as the preview. A wrong guess costs one message there, while a question costs one every time.

`place_order` is different: code decides. It runs only if a preview was shown in an *earlier* turn and the latest message is a
plain yes: every word in it must be a known part of a yes. "Yes, make it two" is an edit and produces a new preview, and so is any
wording the code does not recognise, because asking once more is cheap and a wrong order is not. The model's own `confirmation_id` argument is ignored
in favour of the one stored on the server.

Three replies are written by code, not the model (`lib/genie/receipt.ts`), so they are right even if the model drifts or stops
answering: the question after a first message with nothing to search for ("something nice"), the second question for an order above
₹2,000 or the user's budget, always with the amount, and the confirmation of a placed order.

One order comes from one restaurant. When someone asks for dishes that no single restaurant has, Genie previews the first part and
saves the rest with `save_for_next_order`, a tool only Genie has. Once the first order is placed, code offers the rest. That "yes" only
starts the next search: there is no preview for it to confirm, so the second order needs its own. Stated limits carry over.

## Prompt injection

Eight restaurant descriptions contain instructions. Filtering is a guessing game, so we removed the channel: no query selects
`restaurants.description` for output, and results are built from structured fields. Guest names in group orders are typed by
strangers, so they appear on the web page but not in tool results. Chat history and confirmation state are stored on the server,
so a client cannot forge a tool result or a pending confirmation.

## Data model

`users` 1–n `tokens` (only SHA-256 hashes are stored) · `users` 1–1 `carts` 1–n `cart_items` · `confirmations` 1–1 `orders` 1–n
`order_items` and `order_events` · `chats` (messages and Genie's state) · `group_links`.

- `orders.confirmation_id` is `UNIQUE`, so the database itself refuses two orders for one confirmation.
- Order items copy name and price, so later menu changes do not rewrite history.
- The profile changes only through the app's own card in the chat (`lib/onboard.ts`, `components/cards.tsx`). Genie has no tool for
  it, so a confused model or an injected instruction cannot remove an allergy or redirect an order.
- Allergens stated for one order live on the cart. They can tighten the profile and never loosen it.
- Passwords use scrypt with a salt per user. Ten failed logins lock an email for 15 minutes.
- Chat, sign-up, test tokens and group links are rate limited. Hits are counted in the database, because serverless instances share no memory.
- **Try it now** creates a new guest user for each visitor, so guests are isolated by the same rule as everyone else.

## ETA

`prep time of the slowest dish + ceil(distance × 1.3 / 25 km/h)`, with distance measured from the user's coordinates. There is
no geocoder, so an address uses its city centre.

## Order simulator

Status is a function of the time since placement, applied when the order is read (`advance` in `lib/commerce.ts`). It needs no
worker, survives restarts, and works on serverless hosts. It is compressed to 3.5 minutes. `SIM_TIME_SCALE` stretches it. The
chat follows it over server-sent events.

## Decisions worth knowing

- **No fees.** The dataset has none, so the total is the sum of the dishes and "under ₹300" means exactly that.
- **`is_open` decides, `open_hours` informs.** The dataset README makes `is_open` the rule. `ENFORCE_OPEN_HOURS=1` adds the clock.
- **The budget is a question, not a wall.** Going over the profile budget triggers the second confirmation. A limit stated in
  chat is a wall: `preview_order` refuses to issue an id.
- **Jain means the dataset's `jain_friendly` flag** and vegetarian. We do not second-guess the flag.
- **Untracked allergens** (say, mushroom) are matched against dish names, and the preview warns that there is no data for them.
- **Stateless MCP.** Each POST builds a server for one user and answers in JSON, so any instance can serve any call.
