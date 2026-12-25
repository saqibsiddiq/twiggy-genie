import { parseCity, CITIES } from "./geo";
import { normalizeAllergens, parseDiet, type Diet } from "./rules";

/**
 * Sign-up and profile changes happen in the chat, but no model takes part. This file reads the answers, so a password
 * never reaches a model, and nothing written in a menu can loosen someone's diet, allergies or address.
 */
export type Field = "name" | "diet" | "allergens" | "city" | "address" | "budget";
export interface Details { name: string; diet: Diet; allergens: string[]; city: string; address: string; budget: number | null }
type Read = { ok: Partial<Details>; note?: string } | { again: string };

export const DIET_NAMES: Record<Diet, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Vegetarian plus eggs", nonveg: "I eat everything" };
export const ALLERGEN_NAMES: Record<string, string> = { peanut: "Peanut", tree_nut: "Tree nuts", dairy: "Dairy", gluten: "Gluten", soy: "Soy", egg: "Egg", shellfish: "Shellfish" };
export const allergenName = (a: string) => ALLERGEN_NAMES[a] ?? a.replaceAll("_", " ");
export const CHOICES: Partial<Record<Field, string[]>> = {
  diet: Object.values(DIET_NAMES), city: Object.keys(CITIES), budget: ["₹300", "₹500", "₹800", "No budget"],
};

const NONE = /^(?:no|none|nope|nothing|nil|na|n\/a|nahi|nahin|skip|koi nahi|kuch nahi|not? any|i (?:have|got) (?:no|none)|(?:i have )?no (?:known )?(?:food )?allerg(?:y|ies)|i(?:['’]m| am) not allergic(?: to anything)?|(?:i )?(?:do not|don['’]?t) have any(?: allergies)?)[.!]*$/i;
const clean = /^[^\n\r<>{}]*$/;

function readDiet(t: string): Read {
  const named = Object.entries(DIET_NAMES).find(([, n]) => n.toLowerCase() === t.toLowerCase())?.[0] as Diet | undefined;
  const exact = named ?? parseDiet(t);
  if (exact) return { ok: { diet: exact } };
  const s = t.toLowerCase().replace(/’/g, "'");
  if (/\bvegan\b/.test(s)) return { ok: { diet: "veg", allergens: ["dairy", "egg"] }, note: "Vegan: I’ll keep out meat, dairy and egg." };
  if (/\bjain\b/.test(s)) return { ok: { diet: "jain" } };
  const noMeat = /\b(?:no|not|don'?t|never|without|nahi|nahin)\b[^,.]*\b(?:meat|chicken|fish|mutton|non[ -]?veg)\b/.test(s) || /\b(?:meat|chicken|fish|mutton|non[ -]?veg)\s+(?:nahi|nahin|mat)\b/.test(s);
  const noEgg = /\b(?:no|not|don'?t|never|without|nahi|nahin)\b[^,.]*\b(?:eggs?|anda)\b/.test(s) || /\b(?:eggs?|anda)\s+(?:nahi|nahin|mat)\b/.test(s);
  if (/\b(?:except|but not)\b/.test(s)) return { again: "I don’t want to guess that one. Which of these is closest?" };
  const veg = noMeat || (/\bveg(?:etarian)?\b/.test(s) && !/\bnon[ -]?veg/.test(s));
  if (veg) return { ok: { diet: /\b(?:eggs?|anda|eggetarian)\b/.test(s) && !noEgg ? "eggetarian" : "veg" } };
  if (!noEgg && /\b(?:non[ -]?veg(?:etarian)?|everything|anything|sab kuch|chicken|meat|fish|mutton)\b/.test(s)) return { ok: { diet: "nonveg" } };
  return { again: "I didn’t catch that. Which of these is you?" };
}

export function readAnswer(field: Field, raw: string): Read {
  const t = raw.trim().replace(/\s+/g, " ");
  switch (field) {
    case "name": {
      const name = t.replace(/^(?:hi|hey|hello)[,!. ]+/i, "").replace(/^(?:my name is|i am|i['’]?m|it['’]?s|this is|call me|mera naam)\s+/i, "").replace(/\s+hai$/i, "").replace(/[.!]+$/, "").trim();
      return name && name.length <= 60 && clean.test(name) ? { ok: { name } } : { again: "What should I call you? A first name is enough." };
    }
    case "diet": return readDiet(t);
    case "allergens": {
      if (NONE.test(t)) return { ok: { allergens: [] } };
      const allergens = normalizeAllergens([t]);
      // A long leftover phrase means the sentence was not understood. Guessing about an allergy is not safe.
      if (!allergens.length || allergens.length > 20 || allergens.some((a) => a.split("_").length > 2)) return { again: "I want to get this exactly right. Tap them below, or type just the foods, like “peanut, milk”. If you have none, say “none”." };
      return { ok: { allergens } };
    }
    case "city": {
      const words = t.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/);
      const city = parseCity(t) ?? words.map((w) => parseCity(w)).find(Boolean);
      return city ? { ok: { city } } : { again: `I only deliver in ${Object.keys(CITIES).join(", ")} for now. Which one?` };
    }
    case "address": return t.length >= 3 && t.length <= 200 && clean.test(t) ? { ok: { address: t } } : { again: "I need a little more, like the flat, street and area." };
    case "budget": {
      if (NONE.test(t) || /\bno (?:budget|limit)\b/i.test(t)) return { ok: { budget: null } };
      const m = t.replace(/(\d),(?=\d{3})/g, "$1").match(/(\d+(?:\.\d+)?)\s*(k)?\b/i);
      const budget = m ? Math.round(Number(m[1]) * (m[2] ? 1000 : 1)) : 0;
      return budget >= 1 && budget <= 100_000 ? { ok: { budget } } : { again: "A number in rupees is perfect, like 500. Or say “no budget”." };
    }
  }
}
export const isEmail = (t: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t.trim());

export type Command = { kind: "profile"; field?: Field; value?: string } | { kind: "invite" | "connect" | "save" | "login" | "logout" | "new" };
/** Things the app does itself. The whole message has to be the request, so "biryani, and log out" still goes to Genie. */
export function readCommand(text: string): Command | null {
  const t = text.trim().replace(/[.!?]+$/, "").replace(/^(?:please|pls|can you|could you|i want to|i need to|i['’]d like to)\s+/i, "").replace(/\s+please$/i, "");
  if (/^(?:log|sign) ?(?:me )?out$/i.test(t)) return { kind: "logout" };
  if (/^(?:(?:log|sign) ?(?:me )?in(?: to my account)?|(?:switch|use) (?:my )?(?:other )?account|i(?: already)? have an account)$/i.test(t)) return { kind: "login" };
  if (/^(?:new chat|start (?:over|again)|clear (?:the )?chat)$/i.test(t)) return { kind: "new" };
  if (/^(?:invite (?:my )?friends?|(?:start a )?group order|share (?:my |the )?(?:cart|dabba))$/i.test(t)) return { kind: "invite" };
  if (/^(?:(?:use|order from) (?:this |genie |twiggy )?(?:in |with |from )?(?:claude|chat ?gpt|gemini|cursor|vs ?code|(?:other|another|my) (?:ai )?(?:apps?|assistants?))|connect (?:to )?(?:claude|chat ?gpt|gemini|cursor|vs ?code|(?:other|another|my) (?:ai )?(?:apps?|assistants?))|mcp token)$/i.test(t)) return { kind: "connect" };
  if (/^(?:save my (?:account|profile|details)|create (?:an|my) account|sign ?up)$/i.test(t)) return { kind: "save" };
  if (/^(?:(?:show|open|edit|change|update|see) )?(?:me )?my (?:profile|details|account)$|^profile$|^what do you know about me$/i.test(t)) return { kind: "profile" };
  const m = t.match(/^(?:change|update|edit|set|correct) (?:my |the )?(?:delivery |food |usual )?(diet|allerg(?:y|ies|ens?)|city|address|location|budget)(?: (?:to|as|:) (.+))?$/i);
  if (m) {
    const word = m[1]!.toLowerCase();
    const field: Field = word.startsWith("allerg") ? "allergens" : word === "location" ? "address" : (word as Field);
    return { kind: "profile", field, value: m[2] };
  }
  if (/^(?:add|remove|delete) .{1,60} (?:to|from) (?:my )?allerg(?:y|ies)(?: list)?$/i.test(t)) return { kind: "profile", field: "allergens" };
  return null;
}
