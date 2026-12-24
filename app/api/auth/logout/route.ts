import { cookies } from "next/headers";
import { SESSION_COOKIE, revokeToken } from "@/lib/auth";
import { guard } from "@/lib/http";

export const POST = () => guard(async () => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeToken(token);
  jar.delete(SESSION_COOKIE);
  return { ok: true };
});
