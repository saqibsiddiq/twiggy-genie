import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { OrderView } from "../commerce";
import type { replyLanguage } from "./limits";

/** Asks about the part of the request that comes from another restaurant. */
function offerNext(next: string, language: ReturnType<typeof replyLanguage>) {
  if (language === "Hindi") return ` अब अगला ऑर्डर: ${next}। क्या मैं इसे ढूँढूँ?`;
  if (language === "Hinglish") return ` Ab agla order: ${next}. Dhoondh doon?`;
  return ` Next up: ${next}. Shall I get that ready?`;
}

/**
 * The message after an order is placed. Code writes it from the order itself, not the model: if the model stalled at that
 * point, the user would see "please try again" about an order that went through. It also saves one model call per order.
 */
export function receipt(o: OrderView, language: ReturnType<typeof replyLanguage>, next?: string): string {
  if (next) return receipt(o, language) + offerNext(next, language);
  const items = o.items.map((i) => `${i.quantity} x ${i.name}`).join(", ");
  if (language === "Hindi") return `आपका ऑर्डर हो गया! ${o.restaurant.name} से ${items}, कुल ₹${o.total.toLocaleString("en-IN")}। लगभग ${o.eta_minutes} मिनट में पहुँच जाएगा।`;
  if (language === "Hinglish") return `Aapka order ho gaya! ${o.restaurant.name} se ${items}, total ₹${o.total.toLocaleString("en-IN")}. Lagbhag ${o.eta_minutes} minute mein pahunch jayega.`;
  return `Your order is placed! ${items} from ${o.restaurant.name}, ₹${o.total.toLocaleString("en-IN")} in total. It should arrive in about ${o.eta_minutes} minutes.`;
}

/** The second yes, above ₹2,000 or the usual budget. Written by code so the question and the amount are always there. */
export function askAgain(total: number, language: ReturnType<typeof replyLanguage>) {
  const sum = `₹${total.toLocaleString("en-IN")}`;
  if (language === "Hindi") return `कुल ${sum} है, जो बड़ा ऑर्डर है, इसलिए एक बार और पूछ रहा हूँ। क्या ${sum} का ऑर्डर कर दूँ?`;
  if (language === "Hinglish") return `Total ${sum} hai, yeh bada order hai, isliye ek baar aur pooch raha hoon. ${sum} ka order kar doon?`;
  return `That comes to ${sum}, which is a big order, so I’m checking once more. Shall I place it for ${sum}?`;
}

/** Nothing to search for, so there is nothing for a model to do. */
export function askWhat(language: ReturnType<typeof replyLanguage>) {
  if (language === "Hindi") return "ज़रूर! क्या खाने का मन है: कुछ तीखा, कुछ हल्का या कुछ मीठा?";
  if (language === "Hinglish") return "Zaroor! Kya khane ka mann hai: kuch teekha, kuch halka ya kuch meetha?";
  return "Happy to help! What are you in the mood for: something spicy, something light or something sweet?";
}

/** The same shape a model streams, so chat history and the UI treat it like any other reply. */
export function asModelStream(text: string) {
  const none = { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 };
  const parts: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "receipt" }, { type: "text-delta", id: "receipt", delta: text }, { type: "text-end", id: "receipt" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: none, outputTokens: { total: 0, text: 0, reasoning: 0 } } },
  ];
  return new ReadableStream<LanguageModelV4StreamPart>({ start(c) { for (const p of parts) c.enqueue(p); c.close(); } });
}
