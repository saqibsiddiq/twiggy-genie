import { z } from "zod";
import { addToCart, cartContributors, updateCartItem, viewCart } from "@/lib/commerce";
import { authed } from "@/lib/http";

const Add = z.object({ dish_id: z.string(), quantity: z.number().int().default(1), replace_cart: z.boolean().optional() });
const Update = z.object({ dish_id: z.string(), quantity: z.number().int() });

export const GET = authed(async (user) => ({ ...(await viewCart(user)), added: await cartContributors(user) }));
export const POST = authed(async (user, req) => addToCart(user, Add.parse(await req.json())));
export const PATCH = authed(async (user, req) => {
  const { dish_id, quantity } = Update.parse(await req.json());
  return updateCartItem(user, dish_id, quantity);
});
