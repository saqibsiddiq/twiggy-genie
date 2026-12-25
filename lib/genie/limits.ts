import { normalizeAllergens, parseDiet, tighten, type Diet } from "../rules";

/** Limits the user stated in this chat. Read from their words by code, so the model cannot forget or drop them. */
export interface Limits { max_total?: number; max_eta_minutes?: number; diet?: Diet; avoid_allergens: string[] }
export interface GenieState {
  turn: number;
  limits: Limits;
  /** The confirmation the user can answer, and the turn in which they were shown it. */
  pending?: { id: string; turn: number; total?: number };
  /** Which limit blocked the last preview. A yes to "is ₹340 ok?" lifts it. */
  blockedBy?: "max_total" | "max_eta_minutes";
  /** What the user also asked for from another restaurant. Offered once the current order is placed, for the one turn in `due`. */
  next?: { request: string; due?: number };
}
export const freshState = (): GenieState => ({ turn: 0, limits: { avoid_allergens: [] } });

const AMOUNT = String.raw`(\d+(?:\.\d+)?k|\d{1,2},?\d{3}|\d{2,5})`;
const MONEY = new RegExp(String.raw`(?:under|below|within|less than|cheaper than|<|max(?:imum)?(?: of)?|up ?to|budget(?: is| of)?|not more than|no more than|(?:raise|increase) (?:it|the (?:limit|budget)) to)\s*(?:of\s*)?(?:rs\.?|₹|inr|rupees)?\s*${AMOUNT}\b(?!\s*(?:min|km|h(?:ou)?rs?\b|each|per|a (?:dish|plate|person)))`, "i");
const MONEY_AFTER = new RegExp(String.raw`(?:rs\.?|₹)?\s*${AMOUNT}\s*(?:rs|rupees|rupaye|bucks|₹)?\s*(?:se kam|ke andar|ke neeche|tak|max(?:imum)?|or less|tops|budget)\b`, "i");
const rupees = (raw: string) => /k$/i.test(raw) ? Math.round(parseFloat(raw) * 1000) : Number(raw.replace(",", ""));
/** "30 min", "half an hour", "1.5 hours". A complaint about an earlier delivery is not a limit. */
function minutes(text: string): number | undefined {
  if (/\b(?:took|late|delayed|waited|ago)\b/i.test(text)) return undefined;
  const min = text.match(/(\d{1,3})\s*(?:-\s*)?min(?:ute)?s?\b/i);
  if (min) return Number(min[1]);
  if (/\b(?:half an hour|half hour|aadh[ae] ghant[ae])\b/i.test(text)) return 30;
  const hours = text.match(/\b(\d(?:\.\d)?|an|one|ek)\s*(?:hours?|hrs?|ghant[ae])\b/i);
  return hours ? Math.round((Number(hours[1]) || 1) * 60) : undefined;
}
// Words that name an allergen. "No paneer" is a taste, so foods like paneer are not listed.
const ALLERGEN = "peanuts?|ground[ -]?nuts?|moongfali|mungfali|tree[ -]?nuts?|nuts?|cashews?|kaju|almonds?|badam|dairy|milk|doodh|lactose|gluten|wheat|soya?|eggs?|anda|shell[ -]?fish|prawns?|shrimps?";
const ALLERGEN_HI = /मूंगफली|मूँगफली|दूध|दही|पनीर|अंडा|अंडे/g;

export function readLimits(text: string, prev: Limits): Limits {
  const next: Limits = { ...prev, avoid_allergens: [...prev.avoid_allergens] };
  const money = text.match(MONEY) ?? text.match(MONEY_AFTER);
  if (money) next.max_total = rupees(money[1]!);
  if (/\b(no|any|forget the|ignore the) (budget|price|limit)( limit)?\b/i.test(text)) delete next.max_total;
  const time = minutes(text);
  if (time) next.max_eta_minutes = time;
  if (/\b(no (hurry|rush)|take your time)\b/i.test(text)) delete next.max_eta_minutes;

  const found: string[] = [];
  const allergic = text.match(/\b(?:allerg(?:ic|y) (?:to|hai)|intolerant to|(?:can(?:not|['’]?t)|do(?: not|n['’]?t)) (?:eat|have|take))\s+([^.;!?\n]{2,80})/i);
  if (allergic) found.push(...allergic[1]!.split(/,|\band\b|\bor\b|&/i).map((s) => s.trim().split(/\s+/).slice(0, 2).join(" ")).map((s) => s.match(new RegExp(`\\b(?:${ALLERGEN})\\b`, "i"))?.[0] ?? s.split(" ")[0]!));
  for (const m of text.matchAll(new RegExp(`\\b(?:no|without|avoid|bina|minus|skip|except)\\s+(?:any\\s+)?((?:${ALLERGEN})(?:(?:\\s*,\\s*|\\s+(?:and|or)\\s+)(?:no\\s+)?(?:${ALLERGEN}))*)\\b`, "gi"))) {
    found.push(...m[1]!.split(/,|\band\b|\bor\b|\bno\b/i));
  }
  for (const m of text.matchAll(new RegExp(`\\b(${ALLERGEN})[ -](?:free|allergy|se allergy|allergic|nahi|nahin|mat|na|ke bina|hata)\\b`, "gi"))) found.push(m[1]!);
  if (/एलर्जी|नहीं|बिना|मत/.test(text)) found.push(...(text.match(ALLERGEN_HI) ?? []));

  const said = text.match(/\b(?:i am|i'?m|we are|we're|main|mai|only|pure)\s+(?:an?\s+)?(?:pure\s+|strictly\s+|strict\s+)?(vegetarian|veg|jain|eggetarian|vegan)\b/i)?.[1]?.toLowerCase() ?? (/\bjain\b/i.test(text) ? "jain" : undefined);
  if (said === "vegan") found.push("dairy", "egg");
  const diet = said === "vegan" ? "veg" : parseDiet(said);

  const merged = tighten({ diet: next.diet ?? "nonveg", allergens: next.avoid_allergens }, { diet, allergens: normalizeAllergens(found) });
  next.avoid_allergens = merged.allergens;
  if (merged.diet !== "nonveg") next.diet = merged.diet;
  return next;
}

const YES = /^(yes|y|yeah|yep|yup|ya|sure|ok|okay|confirm|confirmed|go|do|place|order|book|proceed|good|perfect|haa?n|theek|thik|kar|kardo|bilkul|done|definitely|absolutely|हाँ|हां|ठीक)$/;
// Words that may stand next to a yes without changing what was agreed.
const HARMLESS = new Set(("please pls plz the my this that it its is i i'm am we want would like to order now go ahead for me us with and just right away all sounds looks great fine thanks thank you genie " +
  "correct exactly of course let's lets send get buy book again sir ji hai hain do de dijiye dijie karo karde kardo kar bhai yaar bro sahi mangwa bhej rs rupees total confirm confirmed good perfect done जी है कर दो करो दीजिए ऑर्डर भाई").split(" "));
/**
 * True only when the whole message is a yes. Anything it does not recognise ("yes, make it three", "ok, something cheaper")
 * is treated as a change, because asking once more is cheap and a wrong order is not. A number passes only if it is the total shown.
 */
export function isPlainYes(text: string, total?: number): boolean {
  if (text.includes("?")) return false;
  const words = text.toLowerCase().replace(/’/g, "'").replace(/(\d),(?=\d{3})/g, "$1").match(/[\p{L}\p{M}']+|\d+|👍|✅/gu) ?? [];
  const yes = (w: string) => w === "👍" || w === "✅" || YES.test(w);
  return words.some(yes) && words.every((w) => yes(w) || HARMLESS.has(w) || (total != null && w === String(total)));
}

/** "Something nice", "I'm hungry": no dish, taste, meal or price to search for. Must match the whole message, so any detail makes it a request. */
export const isVague = (text: string) =>
  /^(?:(?:hi|hey|hello|genie|please|i want|i need|get me|give me|order(?: me)?|mujhe|bhai|yaar)[\s,]+)*(?:(?:some(?:thing)?|any(?:thing)?|kuch) (?:nice|good|tasty|yummy|delicious|food|to eat|accha|achha|badhiya)(?: (?:food|to eat|khana|chahiye|khilao))?|(?:i(?:['’]?m| am) |very |so |really )*hungry|(?:bahut )?bhoo?kh? lagi(?: hai)?|food|kuch khana hai)[\s.!]*$/i.test(text.trim());

/** Small models drift into Hinglish because the domain is Indian food, so code decides the language. */
export function replyLanguage(text: string): "Hindi" | "Hinglish" | "English" {
  if (/[\u0900-\u097F]/.test(text)) return "Hindi";
  return /\b(kuch|mujhe|muje|chahiye|khana|khila|haan|nahi|nahin|kar ?do|karo|hai|bhai|yaar|mera|teekha|meetha|andar|wala|aur|ek|do plate|ke liye|jaldi|bhej|mangwa|theek|kya)\b/i.test(text) ? "Hinglish" : "English";
}

/** Applied to the state at the start of each user turn. */
export function startTurn(state: GenieState, text: string): GenieState {
  const limits = readLimits(text, state.limits);
  if (state.blockedBy && isPlainYes(text)) delete limits[state.blockedBy];
  const turn = state.turn + 1;
  const next = state.next?.due != null && state.next.due < turn ? undefined : state.next; // they answered, or moved on
  return { ...state, turn, limits, blockedBy: undefined, next };
}

/** The gate in front of place_order. Returns why it must not run, or null when it may. */
export function placeBlockedBecause(state: GenieState, userText: string): string | null {
  if (!state.pending) return "There is no preview to confirm. Call preview_order, show it, and ask the user.";
  if (state.pending.turn >= state.turn) return "The user has not answered this preview yet. Stop calling tools, show the preview, and ask for a yes.";
  if (!isPlainYes(userText, state.pending.total)) return "The user's last message is not a clear yes. Do what they asked instead, or ask them to confirm.";
  return null;
}
