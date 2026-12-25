import { createHash, randomBytes } from "node:crypto";
import { CONFIRMATION_TTL_MS, HIGH_VALUE_LIMIT, LIFECYCLE, MAX_QTY_PER_DISH, enforceOpenHours } from "./config";
import { getDb, type Row, type Sql } from "./db";
import { distanceKm, travelMinutes } from "./geo";
import { correct } from "./spelling";
import { blockersFor, normalizeAllergens, tighten, untrackedAllergens, type Diet, type DishFacts, type FoodRules } from "./rules";

/** A business rule said no. `code` is stable for programs, `message` is written for the person or model. */
export class RuleError extends Error {
  constructor(public code: string, message: string, public details: Row = {}) {
    super(message);
  }
}

export interface User {
  id: string; email: string | null; name: string; diet: Diet; allergens: string[];
  city: string; address: string; lat: number; lng: number; budget: number | null;
}

interface CatalogRow extends DishFacts {
  dish_id: string; restaurant_id: string; spice_level: number; price: number; prep_minutes: number; rating: number;
  r_name: string; r_city: string; r_cuisine: string; r_lat: number; r_lng: number; r_rating: number;
  r_open_hours: string; r_is_open: boolean; r_price_band: number;
}

// restaurants.description is deliberately not selected here. Some descriptions carry prompt
// injections, so rather than trying to filter them we never let that column reach a model.
const CATALOG = `SELECT d.id dish_id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens, d.price,
  d.prep_minutes, d.rating, r.name r_name, r.city r_city, r.cuisine r_cuisine, r.lat r_lat, r.lng r_lng, r.rating r_rating,
  r.open_hours r_open_hours, r.is_open r_is_open, r.price_band r_price_band
  FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id`;

export function isOpenNow(r: { is_open: boolean; open_hours: string }, now = new Date()): boolean {
  if (!r.is_open) return false;
  if (!enforceOpenHours()) return true;
  const m = r.open_hours.match(/^(\d\d):(\d\d)-(\d\d):(\d\d)$/);
  if (!m) return true;
  const ist = new Date(now.getTime() + 330 * 60_000);
  const t = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const from = +m[1]! * 60 + +m[2]!, to = +m[3]! * 60 + +m[4]!;
  return from <= to ? t >= from && t < to : t >= from || t < to;
}
const open = (d: CatalogRow) => isOpenNow({ is_open: d.r_is_open, open_hours: d.r_open_hours });

function delivery(user: User, d: CatalogRow) {
  const km = distanceKm(user, { lat: d.r_lat, lng: d.r_lng });
  return { km: Math.round(km * 10) / 10, travel: travelMinutes(km) };
}

function dishView(d: CatalogRow, travel: number) {
  return {
    dish_id: d.dish_id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
    spice_level: d.spice_level, allergens: d.allergens, rating: d.rating, eta_minutes: d.prep_minutes + travel,
  };
}
function restaurantView(d: CatalogRow, km: number) {
  return {
    restaurant_id: d.restaurant_id, name: d.r_name, cuisine: d.r_cuisine, rating: d.r_rating, price_band: d.r_price_band,
    is_open: open(d), open_hours: d.r_open_hours, distance_km: km,
  };
}

/* ------------------------------------------------------------------ search */

export interface SearchInput {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number; max_eta_minutes?: number;
  min_spice?: number; max_spice?: number; diet?: Diet; avoid_allergens?: string[]; include_closed?: boolean;
  sort_by?: "relevance" | "rating" | "price" | "eta"; limit?: number;
}

const FILLER = new Set("a an the some something any for from of in on with and or to me my i want get order please food dish dishes meal restaurant restaurants near best good nice".split(" "));
// Moods are filters, not names: no dish is called "spicy".
const MOODS: Record<string, Pick<SearchInput, "min_spice" | "max_spice" | "veg_only">> = {
  spicy: { min_spice: 3 }, teekha: { min_spice: 3 }, hot: { min_spice: 3 }, mild: { max_spice: 2 }, vegetarian: { veg_only: true },
};
// "Gluten free" and "Jain" are rules, not dish names. Models put them in the query, so they are applied as rules, which can only make a search stricter.
const FOOD = "peanuts?|ground ?nuts?|tree ?nuts?|nuts?|dairy|milk|lactose|gluten|wheat|soya?|eggs?|shell ?fish|prawns?|shrimps?";
const LIST = `(?:${FOOD})(?:\\s*(?:,|&|\\band\\b|\\bor\\b)\\s*(?:${FOOD}))*`;
const FREE_OF = new RegExp(`\\b(?:(${LIST})[ -]?free|(?:no|without) (${LIST}))\\b`, "gi");
export function rulesInQuery(query: string) {
  const allergens: string[] = [];
  let diet: Diet | undefined;
  const rest = query
    .replace(FREE_OF, (_, a?: string, b?: string) => { allergens.push(a ?? b!); return " "; })
    .replace(/\b(jain|vegan)\b/gi, (w) => {
      if (w.toLowerCase() === "jain") diet = "jain"; else { diet ??= "veg"; allergens.push("dairy", "egg"); }
      return " ";
    });
  return { rest, diet, allergens: normalizeAllergens(allergens) };
}
const stem = (w: string) => w.toLowerCase().replace(/ies$/, "y").replace(/(?<=[a-z]{3})(?<!s)s$/, "");
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);
const isFiller = (w: string) => FILLER.has(w) || w === "dishe"; // what stem() leaves of "dishes"

export async function searchRestaurants(user: User, asked: SearchInput) {
  const stated = rulesInQuery(asked.query ?? "");
  const typed = words(stated.rest).filter((w) => !isFiller(w));
  const input: SearchInput = { ...Object.assign({}, ...typed.map((w) => MOODS[w])), ...Object.fromEntries(Object.entries(asked).filter(([, v]) => v != null)) };
  const db = await getDb();
  const rules = tighten(tighten(user, { diet: input.diet ?? (input.veg_only ? "veg" : null), allergens: normalizeAllergens(input.avoid_allergens ?? []) }), stated);
  const rows = await db.query<CatalogRow>(`${CATALOG} WHERE r.city = $1`, [user.city]);
  const menuWords = new Set(rows.flatMap((d) => words(`${d.name} ${d.r_name} ${d.r_cuisine}`)));
  const named = typed.filter((w) => !MOODS[w]);
  const terms = [...new Set(named.flatMap((w) => correct(w, menuWords)))];
  const respelled = terms.join(" ") !== [...new Set(named)].join(" ");
  const cuisine = input.cuisine ? words(input.cuisine) : [];

  const scored = rows.map((d) => {
    const hay = new Set(words(`${d.name} ${d.r_name} ${d.r_cuisine}`));
    return { d, hits: terms.filter((t) => hay.has(t)).length, inName: words(d.name).some((w) => terms.includes(w)), ...delivery(user, d) };
  });
  const fits = (s: (typeof scored)[number]) => s.hits === terms.length;
  const asAsked = scored.filter((s) => cuisine.every((c) => words(s.d.r_cuisine).includes(c)));
  // A named dish beats a guessed cuisine: models file "veg thali" under North Indian, but it is sold by Seafood places.
  const wrongCuisine = terms.length > 0 && cuisine.length > 0 && !asAsked.some(fits) && scored.some(fits);
  const inCuisine = wrongCuisine ? scored : asAsked;
  const exact = inCuisine.filter(fits);
  const best = Math.max(0, ...inCuisine.map((s) => s.hits));
  const matched = exact.length ? exact : best > 0 ? inCuisine.filter((s) => s.hits === best) : [];

  // Each dropped dish is counted once, under the first rule that removed it, so the agent can explain an empty result.
  const removed: Record<string, number> = {};
  const drop = (why: string) => { removed[why] = (removed[why] ?? 0) + 1; return false; };
  const kept = matched.filter(({ d, travel }) => {
    const blocker = blockersFor(d, rules)[0];
    if (blocker) return drop(blocker.code === "ALLERGEN" ? "contains_allergen" : "breaks_diet");
    if (!input.include_closed && !open(d)) return drop("restaurant_closed");
    if (input.max_price != null && d.price > input.max_price) return drop("over_max_price");
    if (input.min_rating != null && d.r_rating < input.min_rating) return drop("below_min_rating");
    if (input.max_eta_minutes != null && d.prep_minutes + travel > input.max_eta_minutes) return drop("too_slow");
    if (input.min_spice != null && d.spice_level < input.min_spice) return drop("not_spicy_enough");
    if (input.max_spice != null && d.spice_level > input.max_spice) return drop("too_spicy");
    return true;
  });

  const by = {
    price: (a: any, b: any) => a.d.price - b.d.price,
    eta: (a: any, b: any) => a.d.prep_minutes + a.travel - (b.d.prep_minutes + b.travel),
    rating: (a: any, b: any) => b.d.r_rating - a.d.r_rating || b.d.rating - a.d.rating,
    relevance: (a: any, b: any) => b.d.r_rating + b.d.rating - (a.d.r_rating + a.d.rating),
  }[input.sort_by ?? "relevance"];
  // A dish that is called biryani comes before a dessert that happens to be sold by a biryani restaurant.
  const relevant = !input.sort_by || input.sort_by === "relevance";
  kept.sort((a, b) => (relevant ? Number(b.inName) - Number(a.inName) : 0) || by(a, b));
  const onlyThePlace = terms.length > 0 && exact.length > 0 && kept.length > 0 && !kept.some((s) => s.inName);

  const groups = new Map<string, ReturnType<typeof restaurantView> & { matching_dishes: ReturnType<typeof dishView>[] }>();
  for (const { d, km, travel } of kept) {
    let g = groups.get(d.restaurant_id);
    if (!g) groups.set(d.restaurant_id, (g = { ...restaurantView(d, km), matching_dishes: [] }));
    if (g.matching_dishes.length < 4) g.matching_dishes.push(dishView(d, travel));
  }
  const all = [...groups.values()];
  const missing = terms.length > 0 && !exact.length;
  return {
    applied_rules: { diet: rules.diet, avoid_allergens: rules.allergens, city: user.city },
    exact_match: !missing,
    total_restaurants: all.length,
    restaurants: all.slice(0, input.limit ?? 6),
    removed_by_rule: removed,
    // Tells the agent what this city does have, so it stops guessing after one empty search.
    cuisines_here: missing || !kept.length ? [...new Set(rows.filter(open).map((d) => d.r_cuisine))].sort() : [],
    note: (respelled && matched.length ? `Searched for "${terms.join(" ")}". ` : "") + (missing
      ? `Nothing in ${user.city} matches every word of "${terms.join(" ")}". ${matched.length ? "These are only the closest matches: tell the user." : ""}`.trim()
      : !kept.length ? "No dish passes every filter. removed_by_rule says why. Tell the user and offer an alternative; allergens and diet cannot be relaxed."
      : wrongCuisine ? `No ${input.cuisine} restaurant has this, so these are from other cuisines.`
      : onlyThePlace ? `Only the restaurant or cuisine matches "${terms.join(" ")}", not these dishes. If the user asked for a dish by that name, say it is not available.` : ""),
  };
}

/* -------------------------------------------------------------------- menu */

export async function getMenu(user: User, restaurantId: string, extra: { avoid_allergens?: string[] } = {}) {
  const db = await getDb();
  const rows = await db.query<CatalogRow>(`${CATALOG} WHERE r.id = $1 ORDER BY d.id`, [restaurantId.trim().toUpperCase()]);
  if (!rows.length) throw new RuleError("RESTAURANT_NOT_FOUND", `There is no restaurant ${restaurantId}. Use search_restaurants to find one.`);
  const rules = tighten(user, { allergens: normalizeAllergens(extra.avoid_allergens ?? []) });
  const { km, travel } = delivery(user, rows[0]!);
  const dishes = rows.map((d) => {
    const blocked = blockersFor(d, rules).map((b) => b.reason);
    return { ...dishView(d, travel), allowed: !blocked.length, blocked_reasons: blocked };
  });
  return {
    restaurant: { ...restaurantView(rows[0]!, km), city: rows[0]!.r_city, delivers_to_user: rows[0]!.r_city === user.city },
    applied_rules: { diet: rules.diet, avoid_allergens: rules.allergens },
    dishes: dishes.sort((a, b) => Number(b.allowed) - Number(a.allowed)),
  };
}

/* -------------------------------------------------------------------- cart */

interface CartState { rules: FoodRules; lines: (CatalogRow & { quantity: number; added_by: string })[] }

async function loadCart(sql: Sql, user: User): Promise<CartState> {
  const [cart] = await sql.query("SELECT * FROM carts WHERE user_id = $1", [user.id]);
  const lines = await sql.query<any>(
    `SELECT c.*, i.quantity, i.added_by FROM cart_items i JOIN (${CATALOG}) c ON c.dish_id = i.dish_id WHERE i.user_id = $1 ORDER BY i.added_at, c.dish_id`, [user.id]);
  return { rules: tighten(user, { diet: cart?.diet, allergens: cart?.avoid_allergens }), lines };
}

function cartView(user: User, { rules, lines }: CartState) {
  const first = lines[0];
  const total = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const items = new Map<string, any>();
  for (const l of lines) {
    const it = items.get(l.dish_id);
    if (it) { it.quantity += l.quantity; it.line_total += l.price * l.quantity; }
    else items.set(l.dish_id, {
      dish_id: l.dish_id, name: l.name, quantity: l.quantity, unit_price: l.price, line_total: l.price * l.quantity,
      veg_type: l.veg_type, spice_level: l.spice_level, allergens: l.allergens,
    });
  }
  return {
    restaurant: first ? { restaurant_id: first.restaurant_id, name: first.r_name } : null,
    items: [...items.values()] as {
      dish_id: string; name: string; quantity: number; unit_price: number; line_total: number; veg_type: string; spice_level: number; allergens: string[];
    }[],
    total,
    // Dishes cook in parallel, so the slowest one sets the prep time.
    eta_minutes: first ? Math.max(...lines.map((l) => l.prep_minutes)) + delivery(user, first).travel : null,
    applied_rules: { diet: rules.diet, avoid_allergens: rules.allergens },
  };
}
export type CartView = ReturnType<typeof cartView>;

export async function viewCart(user: User) {
  return cartView(user, await loadCart(await getDb(), user));
}

/** Who added what. For the web page only: guest names are typed by strangers and stay away from the model. */
export async function cartContributors(user: User) {
  const { lines } = await loadCart(await getDb(), user);
  return lines.filter((l) => l.added_by).map((l) => ({ name: l.name, quantity: l.quantity, added_by: l.added_by }));
}

/** Creates the cart row if needed and locks it, so changes and checkout for one user run one at a time. */
async function lockCart(sql: Sql, user: User) {
  await sql.query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [user.id]);
  const [cart] = await sql.query("SELECT * FROM carts WHERE user_id = $1 FOR UPDATE", [user.id]);
  return cart!;
}

async function assertOrderable(user: User, rules: FoodRules, d: CatalogRow) {
  const blockers = blockersFor(d, rules);
  if (blockers.length) {
    throw new RuleError(blockers.some((b) => b.code === "ALLERGEN") ? "ALLERGEN_BLOCKED" : "DIET_BLOCKED",
      `${d.name} was refused: ${blockers.map((b) => b.reason).join("; ")}. This rule cannot be overridden. Offer the user a safe alternative.`, { dish_id: d.dish_id });
  }
  if (d.r_city !== user.city) throw new RuleError("OUT_OF_DELIVERY_AREA", `${d.r_name} is in ${d.r_city} and does not deliver to ${user.city}.`);
  if (!open(d)) throw new RuleError("RESTAURANT_CLOSED", `${d.r_name} is closed and cannot take orders.`);
}

export interface AddInput { dish_id: string; quantity?: number; replace_cart?: boolean; diet?: Diet; avoid_allergens?: string[]; added_by?: string }

export async function addToCart(user: User, input: AddInput) {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_DISH) {
    throw new RuleError("INVALID_QUANTITY", `Quantity must be a whole number from 1 to ${MAX_QTY_PER_DISH}.`);
  }
  const db = await getDb();
  return db.tx(async (sql) => {
    const cart = await lockCart(sql, user);
    const [dish] = await sql.query<CatalogRow>(`${CATALOG} WHERE d.id = $1`, [input.dish_id.trim().toUpperCase()]);
    if (!dish) throw new RuleError("DISH_NOT_FOUND", `There is no dish ${input.dish_id}. Use the dish_id from search_restaurants or get_menu.`);

    const before = await loadCart(sql, user);
    const switching = before.lines.length > 0 && before.lines[0]!.restaurant_id !== dish.restaurant_id;
    const fresh = !before.lines.length || (switching && input.replace_cart);
    const rules = tighten(fresh ? user : before.rules, { diet: input.diet, allergens: normalizeAllergens(input.avoid_allergens ?? []) });
    await assertOrderable(user, rules, dish);
    if (switching && !input.replace_cart) {
      throw new RuleError("DIFFERENT_RESTAURANT",
        `The cart has items from ${before.lines[0]!.r_name}, and an order comes from one restaurant. If the user wants to switch, call again with replace_cart: true.`);
    }
    if (fresh) await sql.query("DELETE FROM cart_items WHERE user_id = $1", [user.id]);
    const added_by = input.added_by ?? "";
    const already = fresh ? 0 : before.lines.filter((l) => l.dish_id === dish.dish_id).reduce((s, l) => s + l.quantity, 0);
    if (already + quantity > MAX_QTY_PER_DISH) throw new RuleError("INVALID_QUANTITY", `The cart can hold at most ${MAX_QTY_PER_DISH} of one dish.`);
    await sql.query("UPDATE carts SET restaurant_id = $2, diet = $3, avoid_allergens = $4 WHERE user_id = $1",
      [cart.user_id, dish.restaurant_id, rules.diet, JSON.stringify(rules.allergens)]);
    await sql.query(
      `INSERT INTO cart_items (user_id, dish_id, quantity, added_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, dish_id, added_by) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
      [user.id, dish.dish_id, quantity, added_by]);
    return cartView(user, await loadCart(sql, user));
  });
}

/** Sets the exact quantity of a dish already in the cart. 0 removes it. */
export async function updateCartItem(user: User, dishId: string, quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QTY_PER_DISH) {
    throw new RuleError("INVALID_QUANTITY", `Quantity must be a whole number from 0 to ${MAX_QTY_PER_DISH}.`);
  }
  const id = dishId.trim().toUpperCase();
  return (await getDb()).tx(async (sql) => {
    await lockCart(sql, user);
    const { rules, lines } = await loadCart(sql, user);
    const line = lines.find((l) => l.dish_id === id);
    if (!line) throw new RuleError("NOT_IN_CART", `${dishId} is not in the cart. Use add_to_cart to add it.`);
    if (quantity > 0) await assertOrderable(user, rules, line);
    await sql.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [user.id, id]);
    if (quantity > 0) {
      await sql.query("INSERT INTO cart_items (user_id, dish_id, quantity, added_at) SELECT $1, $2, $3, now()", [user.id, id, quantity]);
    }
    if (quantity === 0 && lines.every((l) => l.dish_id === id)) await sql.query("DELETE FROM carts WHERE user_id = $1", [user.id]);
    return cartView(user, await loadCart(sql, user));
  });
}

/* ------------------------------------------------------- preview and place */

/** Everything the user agreed to. If any of it changes, the confirmation no longer matches. */
function fingerprint(user: User, cart: CartView) {
  const agreed = [cart.items.map((i) => [i.dish_id, i.quantity, i.unit_price]).sort(), cart.total, cart.restaurant?.restaurant_id, user.address, user.lat, user.lng, cart.applied_rules];
  return createHash("sha256").update(JSON.stringify(agreed)).digest("hex");
}

async function issueConfirmation(sql: Sql, user: User, cart: CartView, stage: 1 | 2) {
  const id = `CONF-${randomBytes(12).toString("hex")}`;
  const expires = new Date(Date.now() + CONFIRMATION_TTL_MS);
  await sql.query("INSERT INTO confirmations (id, user_id, fingerprint, total, stage, expires_at) VALUES ($1,$2,$3,$4,$5,$6)",
    [id, user.id, fingerprint(user, cart), cart.total, stage, expires]);
  return { confirmation_id: id, expires_at: expires.toISOString() };
}

async function checkedCart(sql: Sql, user: User) {
  const state = await loadCart(sql, user);
  if (!state.lines.length) throw new RuleError("CART_EMPTY", "The cart is empty. Add a dish first.");
  for (const line of state.lines) await assertOrderable(user, state.rules, line);
  return { cart: cartView(user, state), rules: state.rules };
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
function secondConfirmationReasons(user: User, total: number) {
  const why: string[] = [];
  if (total > HIGH_VALUE_LIMIT) why.push(`above ${inr(HIGH_VALUE_LIMIT)}`);
  if (user.budget && total > user.budget) why.push(`above the user's usual budget of ${inr(user.budget)}`);
  return why;
}

export async function previewOrder(user: User, limits: { max_total?: number; max_eta_minutes?: number } = {}) {
  return (await getDb()).tx(async (sql) => {
    await lockCart(sql, user);
    const { cart, rules } = await checkedCart(sql, user);
    if (limits.max_total != null && cart.total > limits.max_total) {
      throw new RuleError("OVER_STATED_BUDGET", `The total is ₹${cart.total}, above the ₹${limits.max_total} limit the user gave. Change the cart, or ask the user to raise the limit.`);
    }
    if (limits.max_eta_minutes != null && cart.eta_minutes! > limits.max_eta_minutes) {
      throw new RuleError("TOO_SLOW", `This would take ${cart.eta_minutes} minutes, longer than the ${limits.max_eta_minutes} the user gave. Pick something faster, or ask the user.`);
    }
    const reasons = secondConfirmationReasons(user, cart.total);
    const unknown = untrackedAllergens(rules.allergens);
    return {
      ...(await issueConfirmation(sql, user, cart, 1)),
      restaurant: cart.restaurant!, items: cart.items, total: cart.total, eta_minutes: cart.eta_minutes!,
      delivery_address: `${user.address}, ${user.city}`,
      needs_second_confirmation: reasons.length > 0,
      warnings: [
        ...(reasons.length ? [`Will ask twice: the total of ${inr(cart.total)} is ${reasons.join(" and ")}.`] : []),
        ...unknown.map((a) => `Twiggy has no allergen data for "${a}". Only dish names were checked, so the user should confirm with the restaurant.`),
      ],
      next_step: "Show this preview to the user and wait for an explicit yes. Only then call place_order.",
    };
  });
}

export async function placeOrder(user: User, confirmationId: string) {
  const outcome = await (await getDb()).tx(async (sql) => {
    await lockCart(sql, user);
    const [c] = await sql.query("SELECT * FROM confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE", [confirmationId.trim(), user.id]);
    if (!c) throw new RuleError("CONFIRMATION_INVALID", "That confirmation id is not valid. Call preview_order, show the preview to the user, and use the id it returns.");
    if (c.used_at) {
      const [o] = await sql.query("SELECT id FROM orders WHERE confirmation_id = $1", [c.id]);
      throw new RuleError("CONFIRMATION_USED", o ? `That confirmation was already used for order ${o.id}. Nothing new was ordered.` : "That confirmation was already used. Use the newer id, or call preview_order again.");
    }
    if (c.expires_at.getTime() <= Date.now()) throw new RuleError("CONFIRMATION_EXPIRED", "That confirmation has expired. Call preview_order again and ask the user again.");
    const { cart } = await checkedCart(sql, user);
    if (c.fingerprint !== fingerprint(user, cart)) {
      throw new RuleError("CART_CHANGED", "The cart, price, address or food rules changed after the preview. Call preview_order again and ask the user again.");
    }
    await sql.query("UPDATE confirmations SET used_at = now() WHERE id = $1", [c.id]);

    const reasons = secondConfirmationReasons(user, cart.total);
    // Returned, not thrown: the transaction must commit so the first id is spent and the second one exists.
    if (reasons.length && c.stage < 2) return { again: await issueConfirmation(sql, user, cart, 2), reasons, total: cart.total };

    const id = `ORD-${randomBytes(5).toString("hex").toUpperCase()}`;
    const now = new Date();
    await sql.query(
      `INSERT INTO orders (id, user_id, restaurant_id, confirmation_id, status, total, eta_minutes, address, placed_at) VALUES ($1,$2,$3,$4,'PLACED',$5,$6,$7,$8)`,
      [id, user.id, cart.restaurant!.restaurant_id, c.id, cart.total, cart.eta_minutes, `${user.address}, ${user.city}`, now]);
    for (const i of cart.items) {
      await sql.query("INSERT INTO order_items VALUES ($1,$2,$3,$4,$5)", [id, i.dish_id, i.name, i.unit_price, i.quantity]);
    }
    await sql.query("INSERT INTO order_events VALUES ($1,'PLACED',$2)", [id, now]);
    await sql.query("DELETE FROM carts WHERE user_id = $1", [user.id]);
    // One yes buys one order. Ids left over from other previews must not approve an identical cart later.
    await sql.query("UPDATE confirmations SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [user.id]);
    return { id };
  });
  if ("again" in outcome) {
    throw new RuleError("SECOND_CONFIRMATION_REQUIRED",
      `NOT ordered yet: the total of ${inr(outcome.total!)} is ${outcome.reasons!.join(" and ")}. Ask the user once more, stating the total. If they say yes again, call place_order with the new confirmation_id.`,
      { ...outcome.again, total: outcome.total });
  }
  return trackOrder(user, outcome.id!);
}

/* ------------------------------------------------------- orders, simulator */

/**
 * The simulator. Status is a function of time since placement, applied whenever an order is read.
 * That needs no background worker, survives restarts, and gives the same answer on every server.
 */
async function advance(sql: Sql, orderId: string) {
  const [o] = await sql.query("SELECT * FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
  if (!o || o.status === "CANCELLED" || o.status === "DELIVERED") return o;
  const elapsed = (Date.now() - o.placed_at.getTime()) / 1000;
  const reached = LIFECYCLE.filter((s) => elapsed >= s.at);
  const status = reached.at(-1)?.status ?? "PLACED";
  if (status === o.status) return o;
  for (const s of reached) {
    await sql.query("INSERT INTO order_events VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [o.id, s.status, new Date(o.placed_at.getTime() + s.at * 1000)]);
  }
  await sql.query("UPDATE orders SET status = $2 WHERE id = $1", [o.id, status]);
  return { ...o, status };
}

async function resolveOrder(sql: Sql, user: User, orderId?: string) {
  const [o] = orderId
    ? await sql.query("SELECT id FROM orders WHERE id = $1 AND user_id = $2", [orderId.trim().toUpperCase(), user.id])
    : await sql.query("SELECT id FROM orders WHERE user_id = $1 ORDER BY placed_at DESC LIMIT 1", [user.id]);
  if (!o) throw new RuleError("ORDER_NOT_FOUND", orderId ? `You have no order ${orderId}.` : "You have no orders yet.");
  return (await advance(sql, o.id))!;
}

async function orderView(sql: Sql, o: Row) {
  const [r] = await sql.query("SELECT id, name FROM restaurants WHERE id = $1", [o.restaurant_id]);
  const items = await sql.query("SELECT dish_id, name, unit_price, quantity FROM order_items WHERE order_id = $1 ORDER BY dish_id", [o.id]);
  const events = await sql.query("SELECT status, at FROM order_events WHERE order_id = $1 ORDER BY at, status", [o.id]);
  return {
    order_id: o.id as string, status: o.status as string, restaurant: { restaurant_id: r!.id as string, name: r!.name as string },
    items: items as { dish_id: string; name: string; unit_price: number; quantity: number }[],
    total: o.total as number, eta_minutes: o.eta_minutes as number, delivery_address: o.address as string,
    placed_at: o.placed_at.toISOString() as string,
    can_cancel: o.status === "PLACED" || o.status === "ACCEPTED",
    history: events.map((e) => ({ status: e.status as string, at: e.at.toISOString() as string })),
  };
}
export type OrderView = Awaited<ReturnType<typeof orderView>>;

export async function trackOrder(user: User, orderId?: string) {
  return (await getDb()).tx(async (sql) => orderView(sql, await resolveOrder(sql, user, orderId)));
}

export async function cancelOrder(user: User, orderId?: string) {
  return (await getDb()).tx(async (sql) => {
    const o = await resolveOrder(sql, user, orderId);
    if (o.status !== "PLACED" && o.status !== "ACCEPTED") {
      throw new RuleError("CANNOT_CANCEL", o.status === "CANCELLED" ? `Order ${o.id} is already cancelled.` : `Order ${o.id} is ${o.status}. Orders can only be cancelled before the kitchen starts preparing them.`);
    }
    await sql.query("UPDATE orders SET status = 'CANCELLED' WHERE id = $1", [o.id]);
    await sql.query("INSERT INTO order_events VALUES ($1,'CANCELLED',now()) ON CONFLICT DO NOTHING", [o.id]);
    return orderView(sql, { ...o, status: "CANCELLED" });
  });
}

/** Past orders, most ordered first. Powers "your usual". */
export async function pastOrders(user: User, limit = 5) {
  const db = await getDb();
  const favourites = await db.query<any>(
    `SELECT c.*, sum(i.quantity)::int times FROM order_items i JOIN orders o ON o.id = i.order_id JOIN (${CATALOG}) c ON c.dish_id = i.dish_id
     WHERE o.user_id = $1 AND o.status <> 'CANCELLED' GROUP BY c.dish_id, c.restaurant_id, c.name, c.veg_type, c.jain_friendly, c.spice_level, c.allergens, c.price,
       c.prep_minutes, c.rating, c.r_name, c.r_city, c.r_cuisine, c.r_lat, c.r_lng, c.r_rating, c.r_open_hours, c.r_is_open, c.r_price_band
     ORDER BY times DESC, max(o.placed_at) DESC LIMIT $2`, [user.id, limit]);
  const recent = await db.query("SELECT o.id, r.name, o.total, o.placed_at FROM orders o JOIN restaurants r ON r.id = o.restaurant_id WHERE o.user_id = $1 ORDER BY o.placed_at DESC LIMIT $2", [user.id, limit]);
  return {
    favourites: favourites.map((d) => ({
      dish_id: d.dish_id as string, name: d.name as string, restaurant_id: d.restaurant_id as string, restaurant: d.r_name as string,
      price: d.price as number, times_ordered: d.times as number,
      available_now: open(d) && d.r_city === user.city && !blockersFor(d, user).length,
    })),
    recent_orders: recent.map((o) => ({ order_id: o.id as string, restaurant: o.name as string, total: o.total as number, placed_at: o.placed_at.toISOString() as string })),
  };
}
