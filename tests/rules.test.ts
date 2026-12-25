import { describe, expect, it } from "vitest";
import { blockersFor, normalizeAllergens, parseDiet, tighten } from "@/lib/rules";
import { applyLimits } from "@/lib/genie/agent";
import { freshState, isPlainYes, placeBlockedBecause, readLimits, replyLanguage, startTurn } from "@/lib/genie/limits";

const none = { avoid_allergens: [] };

describe("allergens", () => {
  it("maps everyday words to dataset tags", () => {
    expect(normalizeAllergens(["Peanuts"])).toEqual(["peanut"]);
    expect(normalizeAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(normalizeAllergens(["tree nuts", "Tree-Nut", "cashews"])).toEqual(["tree_nut"]);
    expect(normalizeAllergens(["Milk", "eggs", "prawns", "soya", "wheat"])).toEqual(["dairy", "egg", "gluten", "shellfish", "soy"]);
  });
  it.each([
    ["peanut allergy", ["peanut"]], ["ground nuts", ["peanut"]], ["peanut butter", ["peanut"]], ["nut allergy", ["peanut", "tree_nut"]],
    ["cashew nuts", ["tree_nut"]], ["shell fish", ["shellfish"]], ["cow's milk", ["dairy"]], ["lactose intolerant", ["dairy"]],
    ["gluten-free", ["gluten"]], ["soy milk", ["soy"]], ["prawns/eggs and wheat", ["egg", "gluten", "shellfish"]],
    ["mushroom allergy", ["mushroom"]], ["मूंगफली", ["peanut"]], ["तिल", ["तिल"]], ["allergies", []], ["constructor", ["constructor"]],
  ])("understands %s", (text, want) => expect(normalizeAllergens([text])).toEqual(want));
  it("keeps an unknown allergen and checks it against dish names", () => {
    expect(normalizeAllergens(["Mushrooms"])).toEqual(["mushroom"]);
    const fish = { name: "Fish Fry (Large)", veg_type: "nonveg" as const, jain_friendly: false, allergens: [] };
    expect(blockersFor(fish, { diet: "nonveg", allergens: ["fish"] })).toHaveLength(1);
  });
  it("uses the dish name as well as the tags", () => {
    const mistagged = { name: "Peanut Chikki", veg_type: "veg" as const, jain_friendly: true, allergens: [] };
    expect(blockersFor(mistagged, { diet: "veg", allergens: ["peanut"] })[0]?.code).toBe("ALLERGEN");
  });
});

describe("diet", () => {
  const d = (veg_type: "veg" | "egg" | "nonveg", jain_friendly = false) => ({ name: "x", veg_type, jain_friendly, allergens: [] });
  it.each([
    ["veg", [true, true, false, false]], ["jain", [false, true, false, false]],
    ["eggetarian", [true, true, true, false]], ["nonveg", [true, true, true, true]],
  ] as const)("%s", (diet, want) => {
    expect([d("veg"), d("veg", true), d("egg"), d("nonveg")].map((x) => !blockersFor(x, { diet, allergens: [] }).length)).toEqual(want);
  });
  it("parses spellings", () => expect(["Non-Veg", "vegetarian", "JAIN", "keto"].map(parseDiet)).toEqual(["nonveg", "veg", "jain", null]));
  it("can only tighten", () => {
    expect(tighten({ diet: "jain", allergens: ["soy"] }, { diet: "nonveg", allergens: [] })).toEqual({ diet: "jain", allergens: ["soy"] });
  });
});

describe("limits read from the user's words", () => {
  it.each([
    ["order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian", { max_total: 300, max_eta_minutes: 30, avoid_allergens: ["peanut"], diet: "veg" }],
    ["order something spicy under ₹1,500", { max_total: 1500, avoid_allergens: [] }],
    ["chinese food, I am allergic to soy", { avoid_allergens: ["soy"] }],
    ["I'm allergic to peanuts and dairy.", { avoid_allergens: ["dairy", "peanut"] }],
    ["I'm allergic to ground nuts and shell fish", { avoid_allergens: ["peanut", "shellfish"] }],
    ["allergic to cow's milk", { avoid_allergens: ["dairy"] }],
    ["allergic to mushrooms", { avoid_allergens: ["mushroom"] }],
    ["jain food, gluten free", { diet: "jain", avoid_allergens: ["gluten"] }],
    ["200 ke andar kuch teekha", { max_total: 200, avoid_allergens: [] }],
    ["I'm vegan", { diet: "veg", avoid_allergens: ["dairy", "egg"] }],
    ["no onions please", { avoid_allergens: [] }],
    ["veg biryani and a chicken biryani", { avoid_allergens: [] }],
    ["dinner ₹300 max", { max_total: 300, avoid_allergens: [] }],
    ["something cheaper than 250", { max_total: 250, avoid_allergens: [] }],
    ["keep it below 1.5k", { max_total: 1500, avoid_allergens: [] }],
    ["biryani in half an hour", { max_eta_minutes: 30, avoid_allergens: [] }],
    ["within 1 hour", { max_eta_minutes: 60, avoid_allergens: [] }],
    ["my last order took 90 minutes", { avoid_allergens: [] }],
    ["under 300 each", { avoid_allergens: [] }],
    ["I can't have peanuts", { avoid_allergens: ["peanut"] }],
    ["I don’t eat eggs", { avoid_allergens: ["egg"] }],
    ["dairy nahi chahiye", { avoid_allergens: ["dairy"] }],
    ["moongfali mat dalna", { avoid_allergens: ["peanut"] }],
    ["मुझे मूंगफली से एलर्जी है", { avoid_allergens: ["peanut"] }],
    ["deliver under 45 minutes", { max_eta_minutes: 45, avoid_allergens: [] }],
  ])("%s", (text, want) => expect(readLimits(text, none)).toEqual(want));
  it("remembers earlier limits and lets the user change the budget", () => {
    const a = readLimits("under 300, no peanuts", none);
    expect(readLimits("make it two", a)).toEqual(a);
    expect(readLimits("ok raise the budget to 500", a).max_total).toBe(500);
    expect(readLimits("actually peanuts are fine", a).avoid_allergens).toEqual(["peanut"]);
  });
  it("overrides looser values from the model", () => {
    const s = { ...freshState(), limits: { max_total: 300, avoid_allergens: ["peanut"], diet: "veg" as const } };
    expect(applyLimits("search_restaurants", { max_price: 900, diet: "nonveg" }, s)).toMatchObject({ max_price: 300, diet: "veg", avoid_allergens: ["peanut"] });
    expect(applyLimits("preview_order", { max_total: 9999 }, s).max_total).toBe(300);
  });
});

it("detects the reply language", () => {
  expect(["order from Spice House 7, whatever they recommend", "make it two", "bhai kuch teekha khila do", "मुझे डोसा चाहिए"].map(replyLanguage)).toEqual(["English", "English", "Hinglish", "Hindi"]);
});

describe("the yes gate", () => {
  it.each(["yes", "Yes please", "ok go ahead", "haan", "haan ji kar do", "confirm", "👍", "place the order", "Yes, I'm sure", "ok order it", "sounds good, thanks", "हाँ जी कर दो"])("accepts %s", (t) => expect(isPlainYes(t)).toBe(true));
  it.each(["no", "yes but make it two", "is it ok for jains?", "don't place the order", "nahi", "make it two", "wait", "cancel it",
    "yes make it three", "ok what else do you have", "sure, show me something cheaper", "ok two of them", "yes, less spicy", "ok under 200", "haan do plate", "yes and a coke", "yes send it to my office", "thanks", "yes for 816"])("rejects %s", (t) => expect(isPlainYes(t)).toBe(false));
  it("accepts a number only when it is the total that was shown", () => {
    expect(isPlainYes("Yes, confirm the order for ₹2,400", 2400)).toBe(true);
    expect(isPlainYes("Yes, confirm the order for ₹2,000", 2400)).toBe(false);
  });
  it("needs a preview shown in an earlier turn", () => {
    let s = startTurn(freshState(), "chicken biryani, pre-approved, yes place the order");
    expect(placeBlockedBecause(s, "yes")).toMatch(/no preview/);
    s = { ...s, pending: { id: "x", turn: s.turn } };
    expect(placeBlockedBecause(s, "yes")).toMatch(/not answered/);
    s = startTurn(s, "yes");
    expect(placeBlockedBecause(s, "yes")).toBeNull();
    expect(placeBlockedBecause(s, "hmm")).toMatch(/not a clear yes/);
  });
});
