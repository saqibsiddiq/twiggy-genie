import { replyLanguage } from "./genie/limits";

type Voice = Pick<SpeechSynthesisVoice, "name" | "lang">;

/**
 * The fallback when the server has no voice to give. Setting only a language is not enough: a browser without that exact voice falls back to its default, often American.
 * Desktop Chrome has no Indian English voice but does have a Hindi one, which reads English with an Indian accent.
 */
export function pickVoice<V extends Voice>(voices: readonly V[], text: string): V | undefined {
  const order = replyLanguage(text) === "English" ? ["en-in", "hi-in"] : ["hi-in", "en-in"];
  const natural = (v: V) => /natural|neural|premium|enhanced|google|online/i.test(v.name) ? 1 : 0;
  for (const lang of order) {
    const [best] = voices.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith(lang)).sort((a, b) => natural(b) - natural(a));
    if (best) return best;
  }
}

/** What to say, one sentence at a time, because Chrome cuts long speech off. Amounts read as "2280 rupees". */
export function spoken(text: string): string[] {
  const rupees = replyLanguage(text) === "Hindi" ? "रुपये" : "rupees";
  return text.replace(/[*_#`]/g, "").replace(/₹\s?([\d,]*\d)/g, (_, n: string) => `${n.replaceAll(",", "")} ${rupees}`)
    .split(/(?<=[.!?।])\s+/).map((s) => s.trim()).filter(Boolean);
}
