import { randomBytes } from "node:crypto";
import { RuleError, addToCart, getMenu, viewCart, cartContributors, type User } from "./commerce";
import { getDb } from "./db";

/** The host shares a link; friends add dishes to the host's cart. Only the host can preview and pay. */
export async function createGroupLink(user: User) {
  const cart = await viewCart(user);
  if (!cart.restaurant) throw new RuleError("CART_EMPTY", "Add one dish first, so friends know which restaurant you are ordering from.");
  const code = randomBytes(9).toString("base64url");
  await (await getDb()).query("INSERT INTO group_links VALUES ($1,$2,$3, now() + interval '3 hours')", [code, user.id, cart.restaurant.restaurant_id]);
  return { code };
}

async function resolve(code: string) {
  const [row] = await (await getDb()).query(
    `SELECT u.id, u.email, u.name, u.diet, u.allergens, u.city, u.address, u.lat, u.lng, u.budget, g.restaurant_id FROM group_links g JOIN users u ON u.id = g.user_id
     WHERE g.code = $1 AND g.expires_at > now()`, [code]);
  if (!row) throw new RuleError("NOT_FOUND", "This group link has expired. Ask your friend for a new one.");
  const { restaurant_id, ...host } = row;
  const cart = await viewCart(host as User);
  if (cart.restaurant?.restaurant_id !== restaurant_id) throw new RuleError("NOT_FOUND", "This group order is finished, or the host switched restaurant.");
  return { host: host as User, restaurantId: restaurant_id as string, cart };
}

/** What a friend may see: no address, email, diet or allergens of the host. */
export async function groupView(code: string) {
  const { host, restaurantId, cart } = await resolve(code);
  const menu = await getMenu(host, restaurantId, { avoid_allergens: cart.applied_rules.avoid_allergens });
  return {
    host: host.name.split(" ")[0], restaurant: menu.restaurant.name,
    dishes: menu.dishes.map(({ dish_id, name, price, veg_type, spice_level, allergens, allowed }) => ({ dish_id, name, price, veg_type, spice_level, allergens, allowed })),
    items: cart.items.map((i) => ({ name: i.name, quantity: i.quantity })), added: await cartContributors(host), total: cart.total,
  };
}

export async function groupAdd(code: string, guest: string, dishId: string, quantity: number) {
  const { host, restaurantId } = await resolve(code);
  const added_by = guest.replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 20);
  if (!added_by) throw new RuleError("INVALID_INPUT", "Enter your name first.");
  const menu = await getMenu(host, restaurantId);
  if (!menu.dishes.some((d) => d.dish_id === dishId)) throw new RuleError("DISH_NOT_FOUND", "That dish is not on this menu.");
  try {
    await addToCart(host, { dish_id: dishId, quantity, added_by });
  } catch (e) {
    // The original message names the host's allergy or diet, which is private.
    if (e instanceof RuleError && /BLOCKED/.test(e.code)) throw new RuleError("NOT_SUITABLE", "That dish does not suit everyone in this group order.");
    throw e;
  }
  return groupView(code);
}
