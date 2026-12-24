import { createGroupLink } from "@/lib/group";
import { authed } from "@/lib/http";

export const POST = authed((user) => createGroupLink(user));
