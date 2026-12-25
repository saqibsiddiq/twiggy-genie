import { Profile, createEvalUser, issueToken } from "@/lib/auth";
import { caller, fail, guard, limitRate } from "@/lib/http";

/** Contract endpoint for the automated tests: a fresh, isolated user per call. */
export const POST = (req: Request) => guard(async () => {
  if (process.env.DISABLE_EVAL_TOKENS === "1") return fail("NOT_FOUND", "Eval tokens are turned off.");
  await limitRate("eval-token", caller(req), 200);
  const body = await req.json();
  const profile = Profile.parse({ ...body, city: body?.city ?? "Bengaluru" });
  return { token: await issueToken(await createEvalUser(profile), "eval") };
});
