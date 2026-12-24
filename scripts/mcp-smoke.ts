/** npm run smoke: checks a running server through the official MCP client. BASE_URL picks the server. */
import { Session, BASE } from "../evals/client";

const s = await Session.open({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
let failed = 0;
const check = (name: string, ok: boolean, got?: unknown) => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(got)}`}`); };

const anon = await fetch(`${BASE}/mcp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
check("no token gives 401", anon.status === 401, anon.status);
const menu = await s.tool("get_menu", { restaurant_id: "R001" });
check("get_menu R001 has 25 dishes", menu.dishes?.length === 25, menu);
const banned = await s.tool("search_restaurants", { query: "lemon rice" });
check("search hides peanut dishes", !JSON.stringify(banned.restaurants).includes("Lemon Rice"), banned);
check("place_order needs a real id", (await s.tool("place_order", { confirmation_id: "yes" })).error?.code === "CONFIRMATION_INVALID");
await s.tool("add_to_cart", { dish_id: "D0001" });
const p = await s.tool("preview_order");
check("preview returns a confirmation id", Boolean(p.confirmation_id), p);
const o = await s.tool("place_order", { confirmation_id: p.confirmation_id });
check("order placed", o.status === "PLACED", o);
check("same id cannot order twice", (await s.tool("place_order", { confirmation_id: p.confirmation_id })).error?.code === "CONFIRMATION_USED");
check("track", (await s.tool("track_order")).order_id === o.order_id);
check("cancel", (await s.tool("cancel_order")).status === "CANCELLED");
await s.close();
console.log(failed ? `${failed} failed` : "All good");
process.exit(failed ? 1 : 0);
