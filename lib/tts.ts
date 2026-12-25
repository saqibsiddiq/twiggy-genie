import { replyLanguage } from "./genie/limits";
import { spoken } from "./speech";

/** One voice for everyone. Browsers ship different voices, and many have no Indian one. */
const SPEAKER = "priya";
export const voiceKey = () => process.env.SARVAM_API_KEY;

async function say(text: string, language_code: string, key: string) {
  const res = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-subscription-key": key },
    body: JSON.stringify({ text, language_code, model: "bulbul:v3", speaker: SPEAKER, output_audio_codec: "mp3", enable_preprocessing: true }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`Sarvam answered ${res.status}`); // 402 is out of credit, 403 a bad key
  const { audios } = (await res.json()) as { audios?: string[] };
  if (!audios?.[0]) throw new Error("Sarvam sent no audio");
  return Buffer.from(audios[0], "base64");
}

/**
 * Genie's words as MP3, or null when the service cannot answer. The browser then falls back to a voice of its own.
 * Making speech takes about half as long as hearing it, so sentences are made side by side. MP3 is a run of
 * independent frames, so the parts can simply be joined.
 */
export async function speech(text: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const key = voiceKey();
  if (!key) return null;
  const language = replyLanguage(text) === "English" ? "en-IN" : "hi-IN";
  try {
    return new Uint8Array(Buffer.concat(await Promise.all(spoken(text).slice(0, 8).map((s) => say(s, language, key)))));
  } catch (e) {
    console.error("speech:", e instanceof Error ? e.message : e);
    return null;
  }
}
