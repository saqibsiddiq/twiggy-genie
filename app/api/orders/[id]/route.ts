import { trackOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const GET = authed((user, _req, { id }) => trackOrder(user, id));
