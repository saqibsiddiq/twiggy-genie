import { z } from "zod";
import { pastOrders, placeOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const GET = authed((user) => pastOrders(user, 10));
export const POST = authed(async (user, req) => placeOrder(user, z.object({ confirmation_id: z.string() }).parse(await req.json()).confirmation_id));
