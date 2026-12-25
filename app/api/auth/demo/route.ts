import { Guest, createGuest, issueToken } from "@/lib/auth";
import { caller, guard, limitRate, startSession } from "@/lib/http";

const SAMPLE = { name: "Guest", diet: "veg", allergens: ["peanut"], city: "Mumbai", address: "12 Hill Road, Bandra West", budget: 500 };
/** A private guest account, from the visitor's own answers or the sample profile. Nobody sees another guest's cart or orders. */
export const POST = (req: Request) => guard(async () => {
  await limitRate("signup", caller(req), 30);
  const body = await req.text();
  await startSession(await issueToken(await createGuest(Guest.parse(body ? JSON.parse(body) : SAMPLE)), "session"));
  return { ok: true };
});
