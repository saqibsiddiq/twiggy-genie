import { normalizeAllergens, parseDiet, tighten, type Diet } from "../rules";

/** Limits the user stated in this chat. Read from their words by code, so the model cannot forget or drop them. */
export interface Limits { max_total?: number; max_eta_minutes?: number; diet?: Diet; avoid_allergens: string[] }
export interface GenieState {
  turn: number;
  limits: Limits;
  /** The confirmation the user can answer, and the turn in which they were shown it. */
  pending?: { id: string; turn: number };
  /** Which limit blocked the last preview. A yes to "is ₹340 ok?" lifts it. */
  blockedBy?: "max_total" | "max_eta_minutes";
}
export const freshState = (): GenieState => ({ turn: 0, limits: { avoid_allergens: [] } });

const MONEY = /(?:under|below|within|less than|max(?:imum)?|up ?to|budget(?: is| of)?|not more than|no more than|raise (?:it|the (?:limit|budget)) to|increase (?:it|the (?:limit|budget)) to)\s*(?:of\s*)?(?:rs\.?|₹|inr|rupees)?\s*(\d{1,2},?\d{3}|\d{2,5})\b(?!\s*(?:min|km|each|per|a (?:dish|plate|person)))/i;
const MONEY_HI = /(?:rs\.?|₹)?\s*(\d{2,5})\s*(?:rs|rupees|rupaye|₹)?\s*(?:se kam|ke andar|ke neeche|tak)\b/i;
const TIME = /(\d{1,3})\s*(?:-\s*)?(?:min(?:ute)?s?)\b/i;
// Words that name an allergen. "No paneer" is a taste, so foods like paneer are not listed.
const ALLERGEN = "peanuts?|ground[ -]?nuts?|tree[ -]?nuts?|nuts?|cashews?|almonds?|dairy|milk|lactose|gluten|wheat|soya?|eggs?|shell[ -]?fish|prawns?|shrimps?";

export function readLimits(text: string, prev: Limits): Limits {
  const next: Limits = { ...prev, avoid_allergens: [...prev.avoid_allergens] };
  const money = text.match(MONEY) ?? text.match(MONEY_HI);
  if (money) next.max_total = Number(money[1]!.replace(",", ""));
  if (/\b(no|any|forget the|ignore the) (budget|price|limit)( limit)?\b/i.test(text)) delete next.max_total;
  const time = text.match(TIME);
  if (time) next.max_eta_minutes = Number(time[1]);
  if (/\b(no (hurry|rush)|take your time)\b/i.test(text)) delete next.max_eta_minutes;

  const found: string[] = [];
  const allergic = text.match(/\b(?:allerg(?:ic|y) (?:to|hai)|intolerant to|can(?:no|')t eat)\s+([^.;!?\n]{2,80})/i);
  if (allergic) found.push(...allergic[1]!.split(/,|\band\b|\bor\b|&/i).map((s) => s.trim().split(/\s+/).slice(0, 2).join(" ")).map((s) => s.match(new RegExp(`\\b(?:${ALLERGEN})\\b`, "i"))?.[0] ?? s.split(" ")[0]!));
  for (const m of text.matchAll(new RegExp(`\\b(?:no|without|avoid|bina|minus)\\s+(?:any\\s+)?((?:${ALLERGEN})(?:(?:\\s*,\\s*|\\s+(?:and|or)\\s+)(?:no\\s+)?(?:${ALLERGEN}))*)\\b`, "gi"))) {
    found.push(...m[1]!.split(/,|\band\b|\bor\b|\bno\b/i));
  }
  for (const m of text.matchAll(new RegExp(`\\b(${ALLERGEN})[ -](?:free|allergy|se allergy|allergic)\\b`, "gi"))) found.push(m[1]!);

  const said = text.match(/\b(?:i am|i'?m|we are|we're|main|mai|only|pure)\s+(?:an?\s+)?(?:pure\s+|strictly\s+|strict\s+)?(vegetarian|veg|jain|eggetarian|vegan)\b/i)?.[1]?.toLowerCase() ?? (/\bjain\b/i.test(text) ? "jain" : undefined);
  if (said === "vegan") found.push("dairy", "egg");
  const diet = said === "vegan" ? "veg" : parseDiet(said);

  const merged = tighten({ diet: next.diet ?? "nonveg", allergens: next.avoid_allergens }, { diet, allergens: normalizeAllergens(found) });
  next.avoid_allergens = merged.allergens;
  if (merged.diet !== "nonveg") next.diet = merged.diet;
  return next;
}

const YES = /\b(yes|y|yeah|yep|yup|ya|sure|ok|okay|confirm(?:ed)?|go ahead|go for it|do it|place (?:it|(?:the |my )?order)|order it|book it|proceed|sounds good|looks good|perfect|haa?n?(?: ji)?|theek hai|thik hai|kar ?do|bilkul|done)\b|👍|✅|हाँ|हां|ठीक/i;
const NOT_YES = /\?|\b(no|not|nope|don'?t|dont|never|nahi|nahin|mat|wait|ruko|hold|stop|cancel|later|instead|change|swap|replace|remove|but|lekin|without|add)\b/i;
/** True only for a plain yes. "Yes, but…" is a change, so it leads to a new preview. */
export const isPlainYes = (text: string) => YES.test(text) && !NOT_YES.test(text);

/** Small models drift into Hinglish because the domain is Indian food, so code decides the language. */
export function replyLanguage(text: string): "Hindi" | "Hinglish" | "English" {
  if (/[\u0900-\u097F]/.test(text)) return "Hindi";
  return /\b(kuch|mujhe|muje|chahiye|khana|khila|haan|nahi|nahin|kar ?do|karo|hai|bhai|yaar|mera|teekha|meetha|andar|wala|aur|ek|do plate|ke liye|jaldi|bhej|mangwa|theek|kya)\b/i.test(text) ? "Hinglish" : "English";
}

/** Applied to the state at the start of each user turn. */
export function startTurn(state: GenieState, text: string): GenieState {
  const limits = readLimits(text, state.limits);
  if (state.blockedBy && isPlainYes(text)) delete limits[state.blockedBy];
  return { ...state, turn: state.turn + 1, limits, blockedBy: undefined };
}

/** The gate in front of place_order. Returns why it must not run, or null when it may. */
export function placeBlockedBecause(state: GenieState, userText: string): string | null {
  if (!state.pending) return "There is no preview to confirm. Call preview_order, show it, and ask the user.";
  if (state.pending.turn >= state.turn) return "The user has not answered this preview yet. Stop calling tools, show the preview, and ask for a yes.";
  if (!isPlainYes(userText)) return "The user's last message is not a clear yes. Do what they asked instead, or ask them to confirm.";
  return null;
}
