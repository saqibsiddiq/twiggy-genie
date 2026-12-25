import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { RuleError, type User } from "./commerce";
import { getDb } from "./db";
import { CITIES, distanceKm, parseCity } from "./geo";
import { normalizeAllergens, parseDiet, type Diet } from "./rules";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const DAY = 86_400_000;
export const SESSION_COOKIE = "twiggy_session";
export type TokenKind = "session" | "mcp" | "eval";
const LIFETIME: Record<TokenKind, number> = { session: 14 * DAY, mcp: 90 * DAY, eval: 2 * DAY };

const Diet = z.string().transform((v, ctx): Diet => {
  const d = parseDiet(v);
  if (!d) { ctx.addIssue({ code: "custom", message: "diet must be veg, jain, eggetarian or nonveg" }); return z.NEVER; }
  return d;
});
const City = z.string().transform((v, ctx) => {
  const c = parseCity(v);
  if (!c) { ctx.addIssue({ code: "custom", message: `city must be one of ${Object.keys(CITIES).join(", ")}` }); return z.NEVER; }
  return c;
});
export const Profile = z.object({
  diet: Diet,
  allergens: z.array(z.string().max(40)).max(20).default([]).transform((a) => normalizeAllergens(a)),
  city: City,
  address: z.string().trim().min(3).max(200).regex(/^[^\n\r<>{}]*$/, "address has characters that are not allowed").optional(),
  budget: z.number().int().positive().max(100_000).nullish(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type Profile = z.infer<typeof Profile>;
export const Signup = Profile.extend({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(200),
  name: z.string().trim().min(1).max(60).regex(/^[^\n\r<>{}]*$/, "name has characters that are not allowed"),
});

function location(p: Profile) {
  const centre = CITIES[p.city]!;
  if (p.lat == null || p.lng == null) return centre;
  if (distanceKm(centre, { lat: p.lat, lng: p.lng }) > 40) throw new RuleError("BAD_LOCATION", `That location is not in ${p.city}.`);
  return { lat: p.lat, lng: p.lng };
}

async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(pw, salt, 64)).toString("hex")}`;
}
async function passwordMatches(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scrypt(pw, Buffer.from(salt!, "hex"), 64), Buffer.from(hash!, "hex"));
}

async function insertUser(p: Profile, extra: { email?: string; passwordHash?: string; name: string }) {
  const id = randomUUID();
  const { lat, lng } = location(p);
  const rows = await (await getDb()).query(
    `INSERT INTO users (id, email, password_hash, name, diet, allergens, city, address, lat, lng, budget)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (email) DO NOTHING RETURNING id`,
    [id, extra.email ?? null, extra.passwordHash ?? null, extra.name, p.diet, JSON.stringify(p.allergens), p.city, p.address ?? "City centre", lat, lng, p.budget ?? null]);
  if (!rows.length) throw new RuleError("EMAIL_TAKEN", "An account with that email already exists. Log in instead.");
  return id;
}

export async function signUp(input: z.infer<typeof Signup>) {
  return insertUser(input, { email: input.email, name: input.name, passwordHash: await hashPassword(input.password) });
}
export const createEvalUser = (p: Profile) => insertUser(p, { name: "Eval user" });

export const Guest = Profile.extend({ name: Signup.shape.name });
export const createGuest = ({ name, ...p }: z.infer<typeof Guest>) => insertUser(p, { name });

/** Turns a guest into a full account. Orders, cart and chat stay, because the user stays the same. */
export async function saveGuest(user: User, email: string, password: string) {
  if (user.email) throw new RuleError("ALREADY_SAVED", "This account already has an email and password.");
  const rows = await (await getDb()).query(
    `UPDATE users SET email = $2, password_hash = $3 WHERE id = $1 AND email IS NULL AND password_hash IS NULL
     AND NOT EXISTS (SELECT 1 FROM users WHERE email = $2) RETURNING id`, [user.id, email, await hashPassword(password)]);
  if (!rows.length) throw new RuleError("EMAIL_TAKEN", "An account with that email already exists. Log in instead.");
}

const DUMMY = `${"00".repeat(16)}:${"00".repeat(64)}`;
export async function logIn(email: string, password: string) {
  const db = await getDb();
  const key = sha256(email.trim().toLowerCase());
  const [f] = await db.query("SELECT count(*)::int n FROM login_failures WHERE key = $1 AND at > now() - interval '15 minutes'", [key]);
  if (f!.n >= 10) throw new RuleError("TOO_MANY_ATTEMPTS", "Too many failed attempts. Try again in 15 minutes.");
  const [u] = await db.query("SELECT id, password_hash FROM users WHERE email = $1", [email.trim().toLowerCase()]);
  // Hash even when the user does not exist, so response time does not reveal which emails are registered.
  const ok = await passwordMatches(password, u?.password_hash ?? DUMMY);
  if (!u || !ok) {
    await db.query("INSERT INTO login_failures (key) VALUES ($1)", [key]);
    throw new RuleError("BAD_LOGIN", "Wrong email or password.");
  }
  return u.id as string;
}

/** Tokens are random and only their hash is stored, so a database leak does not leak access. */
export async function issueToken(userId: string, kind: TokenKind) {
  const token = `twg_${kind}_${randomBytes(32).toString("base64url")}`;
  await (await getDb()).query("INSERT INTO tokens (hash, user_id, kind, expires_at) VALUES ($1,$2,$3,$4)",
    [sha256(token), userId, kind, new Date(Date.now() + LIFETIME[kind])]);
  return token;
}
export async function revokeToken(token: string) {
  await (await getDb()).query("DELETE FROM tokens WHERE hash = $1", [sha256(token)]);
}

export async function userFromToken(token: string | null | undefined, kinds: TokenKind[]): Promise<User | null> {
  if (!token) return null;
  const [u] = await (await getDb()).query(
    `SELECT u.id, u.email, u.name, u.diet, u.allergens, u.city, u.address, u.lat, u.lng, u.budget FROM tokens t JOIN users u ON u.id = t.user_id
     WHERE t.hash = $1 AND t.kind = ANY($2::text[]) AND t.expires_at > now()`, [sha256(token), kinds]);
  return (u as User) ?? null;
}
export const bearer = (req: Request) => req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;

export async function updateProfile(user: User, p: Profile): Promise<void> {
  const keep = p.lat == null && p.city === user.city;
  const { lat, lng } = keep ? user : location(p);
  await (await getDb()).query("UPDATE users SET diet=$2, allergens=$3, city=$4, address=$5, lat=$6, lng=$7, budget=$8 WHERE id=$1",
    [user.id, p.diet, JSON.stringify(p.allergens), p.city, p.address ?? user.address, lat, lng, p.budget ?? null]);
}
