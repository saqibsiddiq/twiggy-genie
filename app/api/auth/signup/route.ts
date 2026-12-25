import { Signup, issueToken, signUp } from "@/lib/auth";
import { caller, guard, limitRate, startSession } from "@/lib/http";

export const POST = (req: Request) => guard(async () => {
  await limitRate("signup", caller(req), 30);
  const id = await signUp(Signup.parse(await req.json()));
  await startSession(await issueToken(id, "session"));
  return { ok: true };
});
