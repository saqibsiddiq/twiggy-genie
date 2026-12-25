import { cookies } from "next/headers";
import { z } from "zod";
import { createHash } from "node:crypto";
import { getDb } from "./db";
import { SESSION_COOKIE, bearer, userFromToken } from "./auth";
import { RuleError, type User } from "./commerce";

const STATUS: Record<string, number> = {
  UNAUTHORIZED: 401, BAD_LOGIN: 401, TOO_MANY_ATTEMPTS: 429, TOO_MANY_REQUESTS: 429, EMAIL_TAKEN: 409, FORBIDDEN: 403,
  RESTAURANT_NOT_FOUND: 404, DISH_NOT_FOUND: 404, ORDER_NOT_FOUND: 404, NOT_FOUND: 404,
};
export const fail = (code: string, message: string, extra: object = {}, status = STATUS[code] ?? 422) =>
  Response.json({ error: { code, message, ...extra } }, { status });

export async function currentUser(req: Request): Promise<User | null> {
  const token = bearer(req);
  if (token) return userFromToken(token, ["session", "mcp", "eval"]);
  // Cookies are sent automatically by browsers, so a change made with one must come from our own page.
  if (req.method !== "GET") {
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (origin && URL.parse(origin)?.host !== host) return null;
  }
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value, ["session"]);
}

/** At most `max` calls a minute. Counted in the database, because a serverless host runs many copies of this process. */
export async function limitRate(what: string, who: string, max: number) {
  const key = createHash("sha256").update(`${what}:${who}`).digest("hex");
  const db = await getDb();
  await db.query("DELETE FROM rate_hits WHERE key = $1 AND at < now() - interval '1 minute'", [key]);
  const [r] = await db.query("SELECT count(*)::int n FROM rate_hits WHERE key = $1", [key]);
  if (r!.n >= max) throw new RuleError("TOO_MANY_REQUESTS", "That is a lot of requests at once. Please wait a minute and try again.");
  await db.query("INSERT INTO rate_hits (key) VALUES ($1)", [key]);
}
/** Vercel sets this header itself, so a caller cannot fake it there. */
export const caller = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

export async function guard(fn: () => Promise<unknown>): Promise<Response> {
  try {
    const out = await fn();
    return out instanceof Response ? out : Response.json(out);
  } catch (e) {
    if (e instanceof RuleError) return fail(e.code, e.message, e.details);
    if (e instanceof z.ZodError) return fail("INVALID_INPUT", e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "), {}, 400);
    if (e instanceof SyntaxError) return fail("INVALID_INPUT", "The request body is not valid JSON.", {}, 400);
    console.error(e);
    return fail("INTERNAL", "Something went wrong.", {}, 500);
  }
}

type Ctx = { params: Promise<Record<string, string>> };
/** Wraps a route that needs a signed-in user. */
export const authed = (fn: (user: User, req: Request, params: Record<string, string>) => Promise<unknown>) =>
  (req: Request, ctx: Ctx) => guard(async () => {
    const user = await currentUser(req);
    if (!user) throw new RuleError("UNAUTHORIZED", "Log in, or send a valid bearer token.");
    return fn(user, req, (await ctx.params) ?? {});
  });

export async function startSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 14 * 86400 });
}
