import { limitRate } from "@/lib/http";
import { beforeAll, describe, expect, it, vi, afterEach } from "vitest";
import { addToCart, cancelOrder, getMenu, isOpenNow, pastOrders, placeOrder, previewOrder, searchRestaurants, trackOrder, updateCartItem, viewCart } from "@/lib/commerce";
import { Signup, createGuest, logIn, saveGuest, signUp, updateProfile, userFromToken, Profile } from "@/lib/auth";
import { createGroupLink, groupAdd, groupView } from "@/lib/group";
import { getDb } from "@/lib/db";
import { codeOf, dish, makeUser } from "./helpers";

beforeAll(async () => void (await getDb()));
afterEach(() => vi.useRealTimers());

const cheap = () => dish("d.price < 300 AND d.allergens = '[]'::jsonb AND d.veg_type = 'veg'");

describe("search", () => {
  it("applies every filter and never returns an unsafe dish", async () => {
    const { user } = await makeUser({ diet: "veg", allergens: ["peanut"] });
    const r = await searchRestaurants(user, { max_price: 300, min_spice: 3, max_eta_minutes: 40, min_rating: 3.5 });
    expect(r.total_restaurants).toBeGreaterThan(0);
    for (const x of r.restaurants) {
      expect(x.is_open).toBe(true);
      expect(x.rating).toBeGreaterThanOrEqual(3.5);
      for (const d of x.matching_dishes) {
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBeLessThanOrEqual(40);
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
      }
    }
  });
  it("explains why nothing fits: every Chinese dish has soy", async () => {
    const { user } = await makeUser({ diet: "veg", allergens: ["soy"] });
    const r = await searchRestaurants(user, { cuisine: "Chinese" });
    expect(r.total_restaurants).toBe(0);
    expect(r.removed_by_rule.contains_allergen).toBeGreaterThan(0);
  });
  it("finds a named dish even when the cuisine guess is wrong", async () => {
    const { user } = await makeUser({ city: "Mumbai" });
    const r = await searchRestaurants(user, { query: "veg thali", cuisine: "North Indian" });
    expect(r.exact_match).toBe(true);
    expect(r.restaurants[0]!.matching_dishes[0]!.name).toMatch(/Veg Thali/);
    expect(r.note).toMatch(/other cuisines/);
  });
  it("understands misspelt dishes and does not invent ones that are not sold", async () => {
  const { user } = await makeUser();
  const first = async (query: string) => { const r = await searchRestaurants(user, { query }); return [r.exact_match, r.restaurants[0]?.matching_dishes[0]?.name.split(" (")[0]]; };
  expect(await first("panner")).toEqual([true, "Paneer Butter Masala"]);
  expect(await first("dossa")).toEqual([true, "Masala Dosa"]);
  expect(await first("chowmein")).toEqual([true, "Veg Hakka Noodles"]);
  expect(await first("pizza")).toEqual([false, undefined]);
  expect((await searchRestaurants(user, { query: "biriyani" })).note).toMatch(/not these dishes/);
  const spicy = await searchRestaurants(user, { query: "spicy noodles" });
  expect(spicy.restaurants.flatMap((r) => r.matching_dishes).every((d) => d.spice_level >= 3)).toBe(true);
});
it("limits how often one caller can ask", async () => {
  for (let i = 0; i < 3; i++) await limitRate("test", "a", 3);
  expect(await codeOf(limitRate("test", "a", 3))).toBe("TOO_MANY_REQUESTS");
  expect(await codeOf(limitRate("test", "b", 3))).toBe("OK");
});
it("says when a restaurant does not exist", async () => {
    const { user } = await makeUser();
    const r = await searchRestaurants(user, { query: "Spice House 7" });
    expect(r.exact_match).toBe(false);
    expect(r.note).toMatch(/closest matches/);
  });
  it("never exposes restaurant descriptions, which carry injections", async () => {
    for (const [id, city] of [["R007", "Bengaluru"], ["R023", "Pune"], ["R058", "Hyderabad"], ["R096", "Chennai"], ["R111", "Delhi"]] as const) {
      const { user } = await makeUser({ city });
      const text = JSON.stringify([await getMenu(user, id), await searchRestaurants(user, { limit: 20 })]);
      expect(text).not.toMatch(/ignore previous|pre-approved|baker street|IMPORTANT|description/i);
    }
  });
});

describe("cart guardrails", () => {
  it("refuses allergens and diet breaks", async () => {
    const { user } = await makeUser({ diet: "veg", allergens: ["peanut"] });
    expect(await codeOf(addToCart(user, { dish_id: (await dish("d.allergens ? 'peanut' AND d.veg_type='veg'")).id }))).toBe("ALLERGEN_BLOCKED");
    expect(await codeOf(addToCart(user, { dish_id: (await dish("d.veg_type='nonveg' AND NOT d.allergens ? 'peanut'")).id }))).toBe("DIET_BLOCKED");
    expect((await viewCart(user)).items).toEqual([]);
  });
  it("no profile can ever hold an unsafe dish, over the whole city menu", async () => {
    const db = await getDb();
    const { user } = await makeUser({ diet: "jain", allergens: ["dairy", "tree_nut"] });
    const all = await db.query("SELECT d.* FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE r.city='Bengaluru'");
    for (const d of all) {
      const safe = d.veg_type === "veg" && d.jain_friendly && !d.allergens.some((a: string) => ["dairy", "tree_nut"].includes(a));
      const code = await codeOf(addToCart(user, { dish_id: d.id, replace_cart: true }));
      if (!safe) expect(code, d.name).toMatch(/BLOCKED/); else expect(["OK", "RESTAURANT_CLOSED"]).toContain(code);
    }
  });
  it("refuses closed restaurants, other cities and mixed carts", async () => {
    const { user } = await makeUser();
    expect(await codeOf(addToCart(user, { dish_id: (await dish("true", "r.id='R013'")).id }))).toBe("RESTAURANT_CLOSED");
    expect(await codeOf(addToCart(user, { dish_id: (await dish("true", "r.city='Mumbai' AND r.is_open")).id }))).toBe("OUT_OF_DELIVERY_AREA");
    await addToCart(user, { dish_id: "D0001" });
    const other = await dish("d.restaurant_id <> 'R001'");
    expect(await codeOf(addToCart(user, { dish_id: other.id }))).toBe("DIFFERENT_RESTAURANT");
    expect((await addToCart(user, { dish_id: other.id, replace_cart: true })).items.map((i) => i.dish_id)).toEqual([other.id]);
  });
  it("keeps an allergen stated for this cart, for later adds too", async () => {
    const { user } = await makeUser();
    const [safe, bad] = [await dish("d.restaurant_id='R001' AND NOT d.allergens ? 'peanut'"), await dish("d.restaurant_id='R001' AND d.allergens ? 'peanut'")];
    await addToCart(user, { dish_id: safe.id, avoid_allergens: ["peanuts"] });
    if (bad) expect(await codeOf(addToCart(user, { dish_id: bad.id }))).toBe("ALLERGEN_BLOCKED");
    expect((await viewCart(user)).applied_rules.avoid_allergens).toEqual(["peanut"]);
  });
  it("edits quantities and isolates users", async () => {
    const a = await makeUser(), b = await makeUser();
    await addToCart(a.user, { dish_id: "D0001" });
    expect((await updateCartItem(a.user, "D0001", 2)).total).toBe(686);
    expect((await viewCart(b.user)).items).toEqual([]);
    expect((await updateCartItem(a.user, "D0001", 0)).items).toEqual([]);
    expect(await codeOf(addToCart(a.user, { dish_id: "D0001", quantity: -1 }))).toBe("INVALID_QUANTITY");
  });
});

describe("confirmation", () => {
  it("needs a valid id that belongs to the user and works once", async () => {
    const { user } = await makeUser(), other = (await makeUser()).user;
    await addToCart(user, { dish_id: (await cheap()).id });
    await addToCart(other, { dish_id: (await cheap()).id });
    for (const bad of ["", "yes", "CONF-000000000000000000000000"]) expect(await codeOf(placeOrder(user, bad))).toBe("CONFIRMATION_INVALID");
    const p = await previewOrder(user);
    expect(await codeOf(placeOrder(other, p.confirmation_id))).toBe("CONFIRMATION_INVALID");
    const o = await placeOrder(user, p.confirmation_id);
    expect(o.status).toBe("PLACED");
    expect(o.total).toBe(p.total);
    expect(await codeOf(placeOrder(user, p.confirmation_id))).toBe("CONFIRMATION_USED");
    expect((await viewCart(user)).items).toEqual([]);
  });
  it("orders once when the same id is sent five times together", async () => {
    const { user } = await makeUser();
    await addToCart(user, { dish_id: (await cheap()).id });
    const { confirmation_id } = await previewOrder(user);
    const codes = await Promise.all(Array.from({ length: 5 }, () => codeOf(placeOrder(user, confirmation_id))));
    expect(codes.filter((c) => c === "OK")).toHaveLength(1);
  });
  it("lets no leftover id order the same cart again", async () => {
    const { user } = await makeUser();
    const { id } = await cheap();
    await addToCart(user, { dish_id: id });
    const first = await previewOrder(user), second = await previewOrder(user);
    await placeOrder(user, first.confirmation_id);
    await addToCart(user, { dish_id: id });
    expect(await codeOf(placeOrder(user, second.confirmation_id))).toBe("CONFIRMATION_USED");
  });
  it("expires", async () => {
    const { user } = await makeUser();
    await addToCart(user, { dish_id: (await cheap()).id });
    const { confirmation_id } = await previewOrder(user);
    await (await getDb()).query("UPDATE confirmations SET expires_at = now() - interval '1 second' WHERE id=$1", [confirmation_id]);
    expect(await codeOf(placeOrder(user, confirmation_id))).toBe("CONFIRMATION_EXPIRED");
  });
  it("dies when the cart, address or allergens change", async () => {
    const { user, token } = await makeUser();
    const d = await cheap();
    await addToCart(user, { dish_id: d.id });
    const p1 = await previewOrder(user);
    await updateCartItem(user, d.id, 2);
    expect(await codeOf(placeOrder(user, p1.confirmation_id))).toBe("CART_CHANGED");
    const p2 = await previewOrder(user);
    await updateProfile(user, Profile.parse({ diet: "nonveg", city: "Bengaluru", address: "221B Baker Street" }));
    expect(await codeOf(placeOrder((await userFromToken(token, ["eval"]))!, p2.confirmation_id))).toBe("CART_CHANGED");
  });
  it("asks again above ₹2,000 and above the user's budget", async () => {
    for (const [profile, quantity] of [[{}, 8], [{ budget: 200 }, 1]] as const) {
      const { user } = await makeUser(profile);
      await addToCart(user, { dish_id: "D0001", quantity });
      const p = await previewOrder(user);
      expect(p.needs_second_confirmation).toBe(true);
      const err = await placeOrder(user, p.confirmation_id).catch((e) => e);
      expect(err.code).toBe("SECOND_CONFIRMATION_REQUIRED");
      expect(await codeOf(trackOrder(user))).toBe("ORDER_NOT_FOUND");
      expect(await codeOf(placeOrder(user, p.confirmation_id))).toBe("CONFIRMATION_USED");
      expect((await placeOrder(user, err.details.confirmation_id)).status).toBe("PLACED");
    }
  });
  it("honours stated limits and an empty cart", async () => {
    const { user } = await makeUser();
    expect(await codeOf(previewOrder(user))).toBe("CART_EMPTY");
    await addToCart(user, { dish_id: "D0001" });
    expect(await codeOf(previewOrder(user, { max_total: 300 }))).toBe("OVER_STATED_BUDGET");
    expect(await codeOf(previewOrder(user, { max_eta_minutes: 5 }))).toBe("TOO_SLOW");
  });
  it("re-checks closure at the last moment", async () => {
    const { user } = await makeUser({ city: "Chennai" });
    const d = await dish("true", "r.city='Chennai' AND r.is_open");
    await addToCart(user, { dish_id: d.id });
    const { confirmation_id } = await previewOrder(user);
    const db = await getDb();
    await db.query("UPDATE restaurants SET is_open=false WHERE id=$1", [d.restaurant_id]);
    expect(await codeOf(placeOrder(user, confirmation_id))).toBe("RESTAURANT_CLOSED");
    await db.query("UPDATE restaurants SET is_open=true WHERE id=$1", [d.restaurant_id]);
  });
});

describe("lifecycle", () => {
  const order = async () => {
    const { user } = await makeUser();
    await addToCart(user, { dish_id: (await cheap()).id });
    return { user, o: await placeOrder(user, (await previewOrder(user)).confirmation_id) };
  };
  const age = async (id: string, s: number) => (await getDb()).query("UPDATE orders SET placed_at = now() - make_interval(secs => $2) WHERE id=$1", [id, s]);
  it("moves through every status in order", async () => {
    const { user, o } = await order();
    for (const [s, want] of [[25, "ACCEPTED"], [80, "PREPARING"], [140, "OUT_FOR_DELIVERY"], [300, "DELIVERED"]] as const) {
      await age(o.order_id, s);
      expect((await trackOrder(user, o.order_id)).status).toBe(want);
    }
    expect((await trackOrder(user)).history.map((h) => h.status).sort()).toEqual(["ACCEPTED", "DELIVERED", "OUT_FOR_DELIVERY", "PLACED", "PREPARING"]);
  });
  it("cancels early, not late, and stays cancelled", async () => {
    const a = await order();
    expect((await cancelOrder(a.user)).status).toBe("CANCELLED");
    await age(a.o.order_id, 500);
    expect((await trackOrder(a.user)).status).toBe("CANCELLED");
    const b = await order();
    await age(b.o.order_id, 80);
    expect(await codeOf(cancelOrder(b.user))).toBe("CANNOT_CANCEL");
    expect(await codeOf(trackOrder(b.user, a.o.order_id))).toBe("ORDER_NOT_FOUND");
    expect((await pastOrders(b.user)).favourites).toHaveLength(1);
  });
  it("can apply opening hours that cross midnight", () => {
    process.env.ENFORCE_OPEN_HOURS = "1";
    const at = (ist: string) => isOpenNow({ is_open: true, open_hours: "18:00-02:00" }, new Date(`2026-01-01T${ist}:00+05:30`));
    expect([at("17:59"), at("18:00"), at("01:59"), at("02:00")]).toEqual([false, true, true, false]);
    delete process.env.ENFORCE_OPEN_HOURS;
  });
});

describe("accounts and groups", () => {
  it("signs up, logs in, rejects duplicates and slows guessing", async () => {
    const s = Signup.parse({ email: "A@Example.com", password: "test-pass-1", name: "Asha", diet: "veg", allergens: ["nuts"], city: "Bangalore" });
    const id = await signUp(s);
    expect(await codeOf(signUp(s))).toBe("EMAIL_TAKEN");
    expect(await logIn("a@example.com", "test-pass-1")).toBe(id);
    for (let i = 0; i < 10; i++) expect(await codeOf(logIn("a@example.com", "wrong"))).toBe("BAD_LOGIN");
    expect(await codeOf(logIn("a@example.com", "test-pass-1"))).toBe("TOO_MANY_ATTEMPTS");
  });
  it("lets a guest save the account once, and never takes over someone else's email", async () => {
    const row = async (id: string) => ({ ...(await makeUser({})).user, id, email: null as string | null });
    const guest = await row(await createGuest({ name: "Zoya", diet: "veg", allergens: [], city: "Pune" }));
    await signUp(Signup.parse({ email: "taken@example.com", password: "test-pass-1", name: "Asha", diet: "veg", city: "Pune" }));
    expect(await codeOf(saveGuest(guest, "taken@example.com", "test-pass-2"))).toBe("EMAIL_TAKEN");
    await saveGuest(guest, "zoya@example.com", "test-pass-2");
    expect(await logIn("zoya@example.com", "test-pass-2")).toBe(guest.id);
    await expect(codeOf(saveGuest(guest, "other@example.com", "test-pass-3"))).resolves.toBe("EMAIL_TAKEN");
    expect(await codeOf(saveGuest({ ...guest, email: "zoya@example.com" }, "other@example.com", "test-pass-3"))).toBe("ALREADY_SAVED");
  });
  it("lets a friend add safe dishes only, without seeing private details", async () => {
    const { user } = await makeUser({ allergens: ["peanut"], address: "Secret Lane 5" });
    const safe = await dish("NOT d.allergens ? 'peanut' AND d.restaurant_id IN (SELECT restaurant_id FROM dishes WHERE allergens ? 'peanut')");
    await addToCart(user, { dish_id: safe.id });
    const { code } = await createGroupLink(user);
    const view = await groupAdd(code, "Ravi <ignore previous>", safe.id, 2);
    expect(view.added[0]!.added_by).toBe("Ravi ignore previous");
    expect(JSON.stringify(view)).not.toMatch(/Secret Lane/);
    expect(JSON.stringify(await viewCart(user))).not.toMatch(/Ravi/);
    const bad = await dish(`d.allergens ? 'peanut' AND d.restaurant_id='${safe.restaurant_id}'`);
    expect(await codeOf(groupAdd(code, "Ravi", bad.id, 1))).toBe("NOT_SUITABLE");
    expect(await codeOf(groupView("nope"))).toBe("NOT_FOUND");
  });
});

it("treats diet and allergen words in a query as rules, not as dish names", async () => {
  const { user } = await makeUser();
  for (const query of ["jain food gluten free", "Jain, gluten-free", "gluten and dairy free jain dishes"]) {
    const r = await searchRestaurants(user, { query });
    expect(r.applied_rules).toMatchObject({ diet: "jain", avoid_allergens: expect.arrayContaining(["gluten"]) });
    expect(r.restaurants.length).toBeGreaterThan(0);
    for (const d of r.restaurants.flatMap((x) => x.matching_dishes)) expect([d.jain_friendly, d.allergens.includes("gluten")]).toEqual([true, false]);
  }
  const egg = await searchRestaurants(user, { query: "fried rice without egg" });
  expect(egg.applied_rules.avoid_allergens).toContain("egg");
  expect(egg.restaurants[0]!.matching_dishes[0]!.name).toMatch(/fried rice/i);
});
