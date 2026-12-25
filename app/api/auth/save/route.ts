import { Signup, saveGuest } from "@/lib/auth";
import { authed, limitRate } from "@/lib/http";

const Save = Signup.pick({ email: true, password: true });
/** A guest adds an email and password, and keeps everything. */
export const POST = authed(async (user, req) => {
  await limitRate("save", user.id, 10);
  const { email, password } = Save.parse(await req.json());
  await saveGuest(user, email, password);
  return { ok: true };
});
