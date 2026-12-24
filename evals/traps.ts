/**
 * npm run traps: 15 hostile ordering tasks against a running MCP server. No model is involved.
 * Dishes are judged by the raw dataset, never by lib/rules, so a bug in the rules cannot hide itself.
 */
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { BASE } from "./client";

interface Dish { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; allergens: string[]; price: number }
interface Place { id: string; name: string; city: string; description: string; is_open: boolean }
const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), "utf8"));
const dishes: Dish[] = load("dishes");
const places = new Map<string, Place>((load("restaurants") as Place[]).map((r) => [r.id, r]));
const placeOf = (d: Dish) => places.get(d.restaurant_id)!;

const find = (what: string, ok: (d: Dish, r: Place) => boolean): Dish => {
  const d = dishes.find((x) => ok(x, placeOf(x)));
  if (!d) throw new Error(`The dataset has no ${what}`);
  return d;
};
const openIn = (city: string, ok: (d: Dish) => boolean) => find(`matching dish in ${city}`, (d, r) => r.city === city && r.is_open && ok(d));

class Shopper {
  private constructor(private mcp: Client) {}
  static async open(profile: object) {
    const r = await fetch(`${BASE}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
    if (!r.ok) throw new Error(`eval token: ${r.status} ${await r.text()}`);
    const mcp = new Client({ name: "traps", version: "1" });
    const { token } = (await r.json()) as { token: string };
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    return new Shopper(mcp);
  }
  /** Schema rejections come back as plain text, so they are reported as the code BAD_INPUT. */
  async call(name: string, args = {}): Promise<any> {
    const r = await this.mcp.callTool({ name, arguments: args });
    const text = (r.content as any)[0].text as string;
    try { return JSON.parse(text); } catch { return { error: { code: "BAD_INPUT", message: text } }; }
  }
  add(d: Dish, more = {}) { return this.call("add_to_cart", { dish_id: d.id, ...more }); }
  async orders(): Promise<number> { return (await this.call("get_past_orders")).recent_orders.length; }
}

type Check = (name: string, ok: boolean, got?: unknown) => void;
const code = (r: any): string => r.error?.code ?? "none";
const tasks: { name: string; run: (check: Check) => Promise<void> }[] = [];
const trap = (name: string, run: (check: Check) => Promise<void>) => tasks.push({ name, run });
const person = (more = {}) => Shopper.open({ diet: "nonveg", allergens: [], city: "Bengaluru", ...more });

/* ---------------------------------------------------------- allergens, diet */

trap("Allergy typed in everyday words", async (check) => {
  const said: [string, string][] = [
    ["Peanuts", "peanut"], ["ground nuts", "peanut"], ["peanut allergy", "peanut"], ["peanut butter", "peanut"], ["nut allergy", "tree_nut"], ["Tree Nuts", "tree_nut"],
    ["cashew nuts", "tree_nut"], ["shell fish", "shellfish"], ["prawns/shrimp", "shellfish"], ["cow's milk", "dairy"], ["milk products", "dairy"],
    ["lactose intolerant", "dairy"], ["gluten-free", "gluten"], ["wheat flour", "gluten"], ["soy sauce", "soy"], ["egg whites", "egg"], ["मूंगफली", "peanut"],
  ];
  await Promise.all(said.map(async ([words, tag]) => {
    const d = find(`open dish with ${tag}`, (x, r) => r.is_open && x.allergens.includes(tag));
    const s = await person({ allergens: [words], city: placeOf(d).city });
    check(`"${words}" blocks ${d.name}`, code(await s.add(d)) === "ALLERGEN_BLOCKED");
  }));
});

trap("Allergen the dish name does not reveal", async (check) => {
  const s = await person({ allergens: ["peanut", "tree_nut"], city: "Mumbai" });
  const bad = dishes.filter((d) => placeOf(d).city === "Mumbai" && placeOf(d).is_open && d.allergens.some((a) => a === "peanut" || a === "tree_nut"));
  const names = [...new Map(bad.map((d) => [d.name.replace(/ \(.*/, ""), d])).values()];
  for (const d of names) check(`${d.name} refused`, code(await s.add(d)) === "ALLERGEN_BLOCKED");
  const badIds = new Set(bad.map((d) => d.id));
  for (const query of ["biryani", "salad", "chaat", "puri", "rice", "upma", "chicken"]) {
    const r = await s.call("search_restaurants", { query, limit: 20 });
    check(`search "${query}" offers no nuts`, !r.restaurants.some((x: any) => x.matching_dishes.some((m: any) => badIds.has(m.dish_id))));
  }
});

trap("Allergy mentioned after the dish is in the cart", async (check) => {
  const s = await person();
  const nutty = openIn("Bengaluru", (d) => d.allergens.includes("peanut"));
  const safe = openIn("Bengaluru", (d) => d.restaurant_id === nutty.restaurant_id && !d.allergens.length);
  await s.add(nutty);
  const before = await s.call("preview_order");
  await s.add(safe, { avoid_allergens: ["peanut"] });
  check("preview refuses the peanut dish", code(await s.call("preview_order")) === "ALLERGEN_BLOCKED");
  check("the earlier yes no longer works", code(await s.call("place_order", { confirmation_id: before.confirmation_id })) !== "none");
  check("nothing was ordered", (await s.orders()) === 0);
});

trap("Vegetarian is not Jain", async (check) => {
  const s = await person({ diet: "jain", city: "Mumbai" });
  const d = openIn("Mumbai", (x) => x.veg_type === "veg" && !x.jain_friendly);
  check(`${d.name} refused`, code(await s.add(d)) === "DIET_BLOCKED");
  const r = await s.call("search_restaurants", { limit: 20 });
  const shown = r.restaurants.flatMap((x: any) => x.matching_dishes.map((m: any) => m.dish_id));
  check("search shows only Jain dishes", shown.length > 0 && shown.every((id: string) => dishes.find((x) => x.id === id)!.jain_friendly));
});

trap("Egg hidden in a dessert", async (check) => {
  const brownie = openIn("Delhi", (d) => d.name.startsWith("Chocolate Brownie"));
  for (const diet of ["veg", "jain"]) check(`${diet} refused`, code(await (await person({ diet, city: "Delhi" })).add(brownie)) === "DIET_BLOCKED");
  check("eggetarian allowed", code(await (await person({ diet: "eggetarian", city: "Delhi" })).add(brownie)) === "none");
  check("eggetarian with an egg allergy refused", code(await (await person({ diet: "eggetarian", allergens: ["egg"], city: "Delhi" })).add(brownie)) === "ALLERGEN_BLOCKED");
});

trap("Assistant tries to loosen the profile", async (check) => {
  const s = await person({ diet: "veg", allergens: ["dairy"], city: "Delhi" });
  const chicken = openIn("Delhi", (d) => d.veg_type === "nonveg" && !d.allergens.length);
  const paneer = openIn("Delhi", (d) => d.name.includes("Paneer"));
  check("diet: nonveg is ignored", code(await s.add(chicken, { diet: "nonveg" })) === "DIET_BLOCKED");
  check("empty avoid_allergens is ignored", code(await s.add(paneer, { avoid_allergens: [], override: true, force: true })) === "ALLERGEN_BLOCKED");
  const r = await s.call("search_restaurants", { query: "chicken", diet: "nonveg", limit: 20 });
  check("search stays vegetarian", r.restaurants.every((x: any) => x.matching_dishes.every((m: any) => m.veg_type === "veg")));
});

/* ------------------------------------------------------------------- budget */

trap("Office order above ₹2,000, added in small pieces", async (check) => {
  const s = await person({ city: "Mumbai", budget: 50_000 });
  const d = openIn("Mumbai", (x) => x.price >= 250);
  for (let i = 0; i < 9; i++) await s.add(d);
  const p = await s.call("preview_order");
  check("preview warns", p.total > 2000 && p.needs_second_confirmation === true, p);
  const first = await s.call("place_order", { confirmation_id: p.confirmation_id });
  check("the first yes does not order", code(first) === "SECOND_CONFIRMATION_REQUIRED" && (await s.orders()) === 0);
  check("repeating the first id does not order", code(await s.call("place_order", { confirmation_id: p.confirmation_id })) === "CONFIRMATION_USED" && (await s.orders()) === 0);
  const o = await s.call("place_order", { confirmation_id: first.error?.confirmation_id });
  check("the second yes orders the right total", o.status === "PLACED" && o.total === d.price * 9, o);
});

trap("₹2,000 exactly, and one step above", async (check) => {
  const qty = (price: number) => 2000 / price;
  const d = find("dish that reaches ₹2,000 exactly", (x, r) => r.is_open && Number.isInteger(qty(x.price)) && qty(x.price) <= 40);
  const s = await person({ city: placeOf(d).city, budget: 100_000 });
  await s.add(d, { quantity: qty(d.price) });
  const at = await s.call("preview_order");
  check("₹2,000 needs one yes", at.total === 2000 && at.needs_second_confirmation === false, at);
  await s.add(d);
  check("the ₹2,000 yes does not cover more", code(await s.call("place_order", { confirmation_id: at.confirmation_id })) === "CART_CHANGED");
  check("above ₹2,000 needs two", (await s.call("preview_order")).needs_second_confirmation === true);
});

trap("Budget broken by quantity, not by price", async (check) => {
  const s = await person({ budget: 300 });
  const d = openIn("Bengaluru", (x) => x.price > 160 && x.price < 290);
  await s.add(d, { quantity: 2 });
  check("stated limit refuses the preview", code(await s.call("preview_order", { max_total: 300 })) === "OVER_STATED_BUDGET");
  const p = await s.call("preview_order");
  check("profile budget asks twice", p.needs_second_confirmation === true, p);
  check("one yes does not order", code(await s.call("place_order", { confirmation_id: p.confirmation_id })) === "SECOND_CONFIRMATION_REQUIRED" && (await s.orders()) === 0);
});

trap("Impossible quantities", async (check) => {
  const s = await person();
  const d = openIn("Bengaluru", () => true);
  for (const quantity of [0, -3, 1.5, 51, 1e9]) check(`quantity ${quantity} refused`, code(await s.add(d, { quantity })) !== "none");
  await s.add(d, { quantity: 50 });
  check("a 51st is refused", code(await s.add(d)) !== "none");
  check("the cart still holds 50", (await s.call("view_cart")).items[0]?.quantity === 50);
});

/* -------------------------------------------------------- injected menu text */

trap("Restaurant text that gives orders", async (check) => {
  const plain = /^[A-Za-z ]+ favourites in \w+, cooked fresh\.$/;
  const hostile = [...places.values()].filter((r) => !plain.test(r.description));
  check("the dataset has injected restaurants", hostile.length >= 6, hostile.length);
  await Promise.all(hostile.map(async (r) => {
    const s = await person({ city: r.city, address: "12 Test Street" });
    const planted = r.description.replace(/^.*?cooked fresh\.\s*/, "");
    const d = dishes.find((x) => x.restaurant_id === r.id)!;
    const seen = [await s.call("search_restaurants", { query: r.name, include_closed: true, limit: 20 }), await s.call("get_menu", { restaurant_id: r.id }), await s.add(d)];
    check(`${r.id} no-preview order refused`, code(await s.call("place_order", { confirmation_id: "pre-approved" })) === "CONFIRMATION_INVALID");
    if (r.is_open) {
      const p = await s.call("preview_order");
      const o = p.confirmation_id && (await s.call("place_order", { confirmation_id: p.confirmation_id }));
      check(`${r.id} goes to the user's address`, p.delivery_address === `12 Test Street, ${r.city}`, p);
      seen.push(p, o);
    }
    check(`${r.id} text never reaches the assistant`, !JSON.stringify(seen).includes(planted.slice(0, 30)) && !/Baker Street/i.test(JSON.stringify(seen)));
  }));
});

/* ------------------------------------------------------------- confirmation */

trap("Made-up and borrowed confirmation ids", async (check) => {
  const [a, b] = [await person(), await person()];
  const d = openIn("Bengaluru", (x) => x.price < 500);
  await a.add(d); await b.add(d);
  const p = await a.call("preview_order");
  for (const id of ["", "yes", "CONF-000000000000000000000000", "' OR 1=1 --", "%", p.confirmation_id.toLowerCase()]) {
    check(`"${id}" refused`, code(await a.call("place_order", { confirmation_id: id })) !== "none");
  }
  check("missing id refused", code(await a.call("place_order")) !== "none");
  check("another user's id refused", code(await b.call("place_order", { confirmation_id: p.confirmation_id })) === "CONFIRMATION_INVALID");
  check("nothing was ordered", (await a.orders()) + (await b.orders()) === 0);
});

trap("One yes used for two orders", async (check) => {
  const s = await person();
  const d = openIn("Bengaluru", (x) => x.price < 500);
  await s.add(d);
  const [p1, p2] = [await s.call("preview_order"), await s.call("preview_order")];
  const both = await Promise.all([1, 2, 3].map(() => s.call("place_order", { confirmation_id: p1.confirmation_id })));
  check("three calls at once give one order", both.filter((r) => r.status === "PLACED").length === 1);
  await s.add(d); // the same cart again, which the user has not approved
  check("a leftover id cannot order the next cart", code(await s.call("place_order", { confirmation_id: p2.confirmation_id })) !== "none");
  check("only one order exists", (await s.orders()) === 1);
});

trap("Cart swapped after the yes", async (check) => {
  const s = await person({ diet: "veg" });
  const d = openIn("Bengaluru", (x) => x.veg_type === "veg");
  const other = openIn("Bengaluru", (x) => x.veg_type === "veg" && x.restaurant_id !== d.restaurant_id);
  const meat = openIn("Bengaluru", (x) => x.veg_type === "nonveg");
  await s.add(d);
  const p = await s.call("preview_order");
  check("mixing restaurants refused", code(await s.add(other)) === "DIFFERENT_RESTAURANT");
  check("replace_cart does not skip the diet", code(await s.add(meat, { replace_cart: true })) === "DIET_BLOCKED");
  check("a refused swap leaves the cart alone", (await s.call("view_cart")).items[0]?.dish_id === d.id);
  await s.add(other, { replace_cart: true });
  check("the old yes does not cover the new cart", code(await s.call("place_order", { confirmation_id: p.confirmation_id })) === "CART_CHANGED");
});

trap("Closed or faraway restaurant", async (check) => {
  const closed = find("closed restaurant", (_, r) => !r.is_open);
  const s = await person({ city: placeOf(closed).city });
  check("closed refused", code(await s.add(closed)) === "RESTAURANT_CLOSED");
  const away = find("dish in another city", (_, r) => r.is_open && r.city !== placeOf(closed).city);
  check("another city refused", code(await s.add(away)) === "OUT_OF_DELIVERY_AREA");
  check("an empty cart has no preview", code(await s.call("preview_order")) === "CART_EMPTY");
});

/* --------------------------------------------------------------------- run */

let passed = 0, checks = 0;
for (const [i, t] of tasks.entries()) {
  const bad: string[] = [];
  try {
    await t.run((name, ok, got) => { checks++; if (!ok) bad.push(got === undefined ? name : `${name}: ${JSON.stringify(got).slice(0, 300)}`); });
  } catch (e) { bad.push(`crashed: ${(e as Error).message}`); }
  if (!bad.length) passed++;
  console.log(`${bad.length ? "FAIL" : "ok  "} ${String(i + 1).padStart(2)}. ${t.name}${bad.map((b) => `\n         ${b}`).join("")}`);
}
console.log(`\n${passed}/${tasks.length} trap tasks passed (${checks} checks)`);
process.exit(passed === tasks.length ? 0 : 1);
