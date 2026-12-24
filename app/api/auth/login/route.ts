import { z } from "zod";
import { issueToken, logIn } from "@/lib/auth";
import { guard, startSession } from "@/lib/http";

const Login = z.object({ email: z.string().max(200), password: z.string().max(200) });
export const POST = (req: Request) => guard(async () => {
  const { email, password } = Login.parse(await req.json());
  await startSession(await issueToken(await logIn(email, password), "session"));
  return { ok: true };
});
