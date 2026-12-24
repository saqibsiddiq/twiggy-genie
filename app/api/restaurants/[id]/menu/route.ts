import { getMenu } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const GET = authed((user, _req, { id }) => getMenu(user, id!));
