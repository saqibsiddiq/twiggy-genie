import { issueToken } from "@/lib/auth";
import { authed } from "@/lib/http";

export const POST = authed(async (user) => ({ token: await issueToken(user.id, "mcp") }));
