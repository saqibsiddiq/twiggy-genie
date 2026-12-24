import { cancelOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const POST = authed((user, _req, { id }) => cancelOrder(user, id));
