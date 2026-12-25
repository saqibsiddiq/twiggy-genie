/** Pure food-safety rules. No I/O: everything that decides "may this user eat this?" is here. */

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export const TRACKED_ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;

export interface DishFacts {
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
}
export interface FoodRules {
  diet: Diet;
  allergens: string[];
}
export interface Blocker {
  code: "ALLERGEN" | "DIET";
  reason: string;
}

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg", vegetarian: "veg", pureveg: "veg",
  jain: "jain",
  eggetarian: "eggetarian", egg: "eggetarian", eggitarian: "eggetarian", ovovegetarian: "eggetarian",
  nonveg: "nonveg", nonvegetarian: "nonveg", any: "nonveg", omnivore: "nonveg",
};

export function parseDiet(input: unknown): Diet | null {
  if (typeof input !== "string") return null;
  return DIET_ALIASES[input.toLowerCase().replace(/[^a-z]/g, "")] ?? null;
}

const ALLERGEN_ALIASES: Record<string, string[]> = {
  peanut: ["peanut"], groundnut: ["peanut"], ground_nut: ["peanut"], peanut_butter: ["peanut"], moongfali: ["peanut"], mungfali: ["peanut"], "मूंगफली": ["peanut"], "मूँगफली": ["peanut"],
  nut: ["peanut", "tree_nut"],
  tree_nut: ["tree_nut"], treenut: ["tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"], walnut: ["tree_nut"],
  pistachio: ["tree_nut"], kaju: ["tree_nut"], badam: ["tree_nut"], hazelnut: ["tree_nut"], pecan: ["tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], doodh: ["dairy"], lactose: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], butter: ["dairy"],
  ghee: ["dairy"], curd: ["dairy"], cream: ["dairy"], casein: ["dairy"], whey: ["dairy"], yogurt: ["dairy"], yoghurt: ["dairy"], dahi: ["dairy"], "दूध": ["dairy"], "दही": ["dairy"], "पनीर": ["dairy"],
  soy_milk: ["soy"], almond_milk: ["tree_nut"], almond_butter: ["tree_nut"], coconut_milk: ["coconut"],
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  egg: ["egg"], anda: ["egg"], "अंडा": ["egg"], "अंडे": ["egg"],
  shellfish: ["shellfish"], shell_fish: ["shellfish"], sea_food: ["shellfish", "fish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"],
  crustacean: ["shellfish"], seafood: ["shellfish", "fish"],
};

// Words people put around the allergen itself: "peanut allergy", "gluten-free", "lactose intolerant".
const ALLERGY_FILLER = new Set("allergy allergic allergie intolerant intolerance free sensitive sensitivity severe mild product item to of no any all the a an my i am have".split(" "));

const singular = (w: string) => w.replace(/(?<!s)s$/, "");
function known(key: string): string[] | undefined {
  for (const c of [key, key.replace(/ies$/, "y"), key.replace(/es$/, ""), key.replace(/s$/, "")]) {
    if (Object.hasOwn(ALLERGEN_ALIASES, c)) return ALLERGEN_ALIASES[c];
  }
}

/** Maps what a person typed to dataset tags: "peanut allergy" gives peanut. Unknown ones are kept, never silently dropped. */
export function normalizeAllergen(raw: string): string[] {
  return raw.toLowerCase().split(/[,/;&+]|\b(?:and|or)\b/).flatMap((part) => {
    const words = part.replace(/['’]s\b/g, "").split(/[^\p{L}\p{M}]+/u).filter(Boolean);
    const found: { key: string; tags: string[] }[] = [];
    for (let i = 0; i < words.length; ) {
      // Two words first, so "peanut butter" means peanut and not dairy.
      const size = [2, 1].find((n) => i + n <= words.length && known(words.slice(i, i + n).join("_")));
      if (size) { const key = words.slice(i, i + size).join("_"); found.push({ key, tags: known(key)! }); }
      i += size ?? 1;
    }
    // In "cashew nuts" the general word adds nothing to the specific one.
    const specific = found.filter((f) => singular(f.key) !== "nut");
    if (found.length) return (specific.length ? specific : found).flatMap((f) => f.tags);
    const rest = words.map(singular).filter((w) => !ALLERGY_FILLER.has(w)).join("_").slice(0, 40);
    return rest ? [rest] : [];
  });
}
export const normalizeAllergens = (list: readonly string[]) => [...new Set(list.flatMap(normalizeAllergen))].sort();

export const untrackedAllergens = (list: string[]) =>
  list.filter((a) => !(TRACKED_ALLERGENS as readonly string[]).includes(a));

export function dietAllows(diet: Diet, dish: DishFacts): boolean {
  switch (diet) {
    case "nonveg": return true;
    case "eggetarian": return dish.veg_type !== "nonveg";
    case "veg": return dish.veg_type === "veg";
    case "jain": return dish.veg_type === "veg" && dish.jain_friendly;
  }
}

/** Every reason this dish is off limits. An empty array means it is allowed. */
export function blockersFor(dish: DishFacts, rules: FoodRules): Blocker[] {
  const out: Blocker[] = [];
  const tags = new Set(normalizeAllergens(dish.allergens));
  const words = normalizeAllergens(dish.name.split(/[^A-Za-z]+/).filter(Boolean));
  for (const a of rules.allergens) {
    // The name is a second line of defence: it catches untracked allergens and mis-tagged dishes.
    if (tags.has(a) || words.includes(a)) out.push({ code: "ALLERGEN", reason: `contains ${a.replace("_", " ")}` });
  }
  if (!dietAllows(rules.diet, dish)) {
    const why = dish.veg_type === "veg" ? "not Jain-friendly" : dish.veg_type === "egg" ? "contains egg" : "non-vegetarian";
    out.push({ code: "DIET", reason: `${why}, but the diet is ${rules.diet}` });
  }
  return out;
}

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** Combines rules so that the result is at least as strict as each input. It can only ever tighten. */
export function tighten(base: FoodRules, extra: { diet?: Diet | null; allergens?: string[] }): FoodRules {
  return {
    diet: extra.diet && STRICTNESS[extra.diet] > STRICTNESS[base.diet] ? extra.diet : base.diet,
    allergens: [...new Set([...base.allergens, ...(extra.allergens ?? [])])].sort(),
  };
}
