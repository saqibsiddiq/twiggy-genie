import { Signup, issueToken, signUp } from "@/lib/auth";
import { guard, startSession } from "@/lib/http";

export const POST = (req: Request) => guard(async () => {
  const id = await signUp(Signup.parse(await req.json()));
  await startSession(await issueToken(id, "session"));
  return { ok: true };
});
