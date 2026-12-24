import { previewOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const POST = authed((user) => previewOrder(user));
