import { Profile, createEvalUser, issueToken, userFromToken } from "@/lib/auth";
import { RuleError, type User } from "@/lib/commerce";
import { getDb } from "@/lib/db";

export async function makeUser(p: object = {}): Promise<{ user: User; token: string }> {
  const token = await issueToken(await createEvalUser(Profile.parse({ diet: "nonveg", city: "Bengaluru", ...p })), "eval");
  return { token, user: (await userFromToken(token, ["eval"]))! };
}
export async function codeOf(p: Promise<unknown>) {
  try { await p; return "OK"; } catch (e) { if (e instanceof RuleError) return e.code; throw e; }
}
/** First dish matching a SQL condition, open and in Bengaluru unless stated otherwise. */
export async function dish(where: string, r = "r.is_open AND r.city = 'Bengaluru'") {
  const [d] = await (await getDb()).query(`SELECT d.* FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE ${r} AND ${where} ORDER BY d.id LIMIT 1`);
  return d as { id: string; price: number; restaurant_id: string; name: string };
}
