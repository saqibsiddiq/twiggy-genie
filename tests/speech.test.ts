import { expect, it } from "vitest";
import { pickVoice, spoken } from "@/lib/speech";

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
