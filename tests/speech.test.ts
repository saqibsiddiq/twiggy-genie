import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/speech/route";
import { pickVoice, spoken } from "@/lib/speech";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const v = (name: string, lang: string) => ({ name, lang });
const chrome = [v("Google US English", "en-US"), v("Google UK English Female", "en-GB"), v("Google हिन्दी", "hi-IN")];
const edge = [v("Microsoft Heera", "en-IN"), v("Microsoft Neerja Online (Natural)", "en-IN"), v("Microsoft Swara Online (Natural)", "hi-IN"), v("Microsoft Aria", "en-US")];

it("never picks a foreign voice when an Indian one exists", () => {
  expect(pickVoice(chrome, "Shall I place the order?")?.name).toBe("Google हिन्दी");
  expect(pickVoice(edge, "Shall I place the order?")?.name).toMatch(/Neerja/);
  expect(pickVoice(edge, "Kya order kar doon? Total 300 hai")?.name).toMatch(/Swara/);
  expect(pickVoice([v("English India", "en_IN")], "क्या ऑर्डर कर दूँ?")?.name).toBe("English India"); // Android writes en_IN
});
it("leaves the choice to the browser when it has no Indian voice", () => expect(pickVoice([v("Google US English", "en-US")], "Hello")).toBeUndefined());
it("reads amounts the way people say them, sentence by sentence", () => {
  expect(spoken("Your total is ₹2,280. Shall I *place* it?")).toEqual(["Your total is 2280 rupees.", "Shall I place it?"]);
  expect(spoken("कुल ₹300 है।")).toEqual(["कुल 300 रुपये है।"]);
});

const ask = (text: string, origin = "http://localhost") => POST(new Request("http://localhost/api/speech", { method: "POST", headers: { origin, host: "localhost", "x-forwarded-for": Math.random().toString() }, body: JSON.stringify({ text }) }));

it("speaks through the server in one Indian voice", async () => {
  vi.stubEnv("SARVAM_API_KEY", "test");
  const sent: any[] = [];
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => { sent.push(JSON.parse(init.body as string)); return Response.json({ audios: [Buffer.from("mp3").toString("base64")] }); });
  const res = await ask("That is ₹2,280. Shall I place it?");
  expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([200, "audio/mpeg", "mp3mp3"]);
  await ask("Kya order kar doon?");
  expect(sent.map((s) => [s.language_code, s.speaker])).toEqual([["en-IN", "priya"], ["en-IN", "priya"], ["hi-IN", "priya"]]);
  expect(sent.slice(0, 2).map((s) => s.text)).toEqual(["That is 2280 rupees.", "Shall I place it?"]);
});
it("tells the browser to use its own voice when the service fails, and refuses other sites", async () => {
  expect((await ask("Hello")).status).toBe(503); // no key
  vi.stubEnv("SARVAM_API_KEY", "test");
  vi.stubGlobal("fetch", async () => Response.json({ error: { code: "insufficient_quota_error" } }, { status: 402 }));
  expect((await ask("Hello")).status).toBe(503);
  expect((await ask("Hello", "https://evil.example")).status).toBe(403);
});
