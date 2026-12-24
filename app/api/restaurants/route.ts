import { z } from "zod";
import { searchRestaurants } from "@/lib/commerce";
import { authed } from "@/lib/http";

const n = z.coerce.number().optional();
const flag = z.enum(["true", "false"]).transform((v) => v === "true").optional();
const Query = z.object({
  query: z.string().max(200).optional(), cuisine: z.string().max(40).optional(), veg_only: flag, include_closed: flag,
  max_price: n, min_rating: n, max_eta_minutes: n, min_spice: n, max_spice: n,
  sort_by: z.enum(["relevance", "rating", "price", "eta"]).optional(), limit: z.coerce.number().int().min(1).max(20).optional(),
});
export const GET = authed((user, req) => searchRestaurants(user, Query.parse(Object.fromEntries(new URL(req.url).searchParams))));
