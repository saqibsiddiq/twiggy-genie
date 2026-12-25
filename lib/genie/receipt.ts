import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type { OrderView } from "../commerce";
import type { replyLanguage } from "./limits";

/**
 * The message after an order is placed. Code writes it from the order itself, not the model: if the model stalled at that
 * point, the user would see "please try again" about an order that went through. It also saves one model call per order.
 */
export function receipt(o: OrderView, language: ReturnType<typeof replyLanguage>) {
  const items = o.items.map((i) => `${i.quantity} x ${i.name}`).join(", ");
  if (language === "Hindi") return `आपका ऑर्डर हो गया! ${o.restaurant.name} से ${items}, कुल ₹${o.total.toLocaleString("en-IN")}। लगभग ${o.eta_minutes} मिनट में पहुँच जाएगा।`;
  if (language === "Hinglish") return `Aapka order ho gaya! ${o.restaurant.name} se ${items}, total ₹${o.total.toLocaleString("en-IN")}. Lagbhag ${o.eta_minutes} minute mein pahunch jayega.`;
  return `Your order is placed! ${items} from ${o.restaurant.name}, ₹${o.total.toLocaleString("en-IN")} in total. It should arrive in about ${o.eta_minutes} minutes.`;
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
