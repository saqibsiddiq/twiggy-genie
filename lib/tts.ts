import { replyLanguage } from "./genie/limits";
import { spoken } from "./speech";

/** One voice for everyone. Browsers ship different voices, and many have no Indian one. */
const SPEAKER = "priya";
export const voiceKey = () => process.env.SARVAM_API_KEY;

/** Genie's words as MP3, or null when the service cannot answer. The browser then falls back to a voice of its own. */
export async function speech(text: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const key = voiceKey();
  if (!key) return null;
  try {
    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-subscription-key": key },
      body: JSON.stringify({
        text: spoken(text).join(" "), language_code: replyLanguage(text) === "English" ? "en-IN" : "hi-IN",
        model: "bulbul:v3", speaker: SPEAKER, output_audio_codec: "mp3", enable_preprocessing: true,
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) { console.error(`speech: Sarvam answered ${res.status}`); return null; } // 402 is out of credit, 403 a bad key
    const { audios } = (await res.json()) as { audios?: string[] };
    return audios?.[0] ? new Uint8Array(Buffer.from(audios[0], "base64")) : null;
  } catch (e) {
    console.error("speech:", e instanceof Error ? e.name : e);
    return null;
  }
}
