import { z } from "zod";
import { caller, fail, guard, limitRate } from "@/lib/http";
import { speech, voiceKey } from "@/lib/tts";

const Body = z.object({ text: z.string().trim().min(1).max(700) });

/** Open to signed-out visitors, because sign-up is spoken too. The limits keep one caller from using up the voice credit. */
export const POST = (req: Request) => guard(async () => {
  const origin = req.headers.get("origin");
  if (!origin || URL.parse(origin)?.host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return fail("FORBIDDEN", "Only this site can use the voice.");
  const { text } = Body.parse(await req.json());
  if (!voiceKey()) return fail("NO_VOICE", "No voice service is set up.", {}, 503);
  await limitRate("speech", caller(req), 15);
  await limitRate("speech", "everyone", 60);
  const audio = await speech(text);
  return audio ? new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } }) : fail("NO_VOICE", "The voice service did not answer.", {}, 503);
});
