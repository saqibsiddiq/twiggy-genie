"use client";
import type { Me } from "./api";

const ALLERGENS = [["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"], ["soy", "Soy"], ["egg", "Egg"], ["shellfish", "Shellfish"]] as const;
const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export function readProfile(f: FormData) {
  const other = String(f.get("other") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    diet: f.get("diet"), city: f.get("city"), address: f.get("address"),
    allergens: [...f.getAll("allergens").map(String), ...other], budget: f.get("budget") ? Number(f.get("budget")) : null,
  };
}

export function ProfileFields({ me }: { me?: Me }) {
  const known = ALLERGENS.map(([v]) => v as string);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-medium">Diet
          <select name="diet" className="field mt-1" defaultValue={me?.diet ?? "veg"}>
            <option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option>
          </select>
        </label>
        <label className="text-sm font-medium">City
          <select name="city" className="field mt-1" defaultValue={me?.city ?? "Bengaluru"}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Allergies</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {ALLERGENS.map(([v, label]) => (
            <label key={v} className="cursor-pointer rounded-full border border-line px-3 py-1 text-sm has-checked:border-chilli has-checked:bg-chilli has-checked:text-white has-focus-visible:outline-2">
              <input type="checkbox" name="allergens" value={v} defaultChecked={me?.allergens.includes(v)} className="sr-only" />{label}
            </label>
          ))}
        </div>
        <input name="other" className="field mt-2" placeholder="Others, separated by commas" aria-label="Other allergies" defaultValue={me?.allergens.filter((a) => !known.includes(a)).join(", ")} />
      </fieldset>
      <label className="text-sm font-medium">Delivery address
        <input name="address" required minLength={3} maxLength={200} className="field mt-1" placeholder="Flat, street, area" defaultValue={me?.address} autoComplete="street-address" />
      </label>
      <label className="text-sm font-medium">Usual budget per order, in ₹ (optional)
        <input name="budget" type="number" min={1} max={100000} className="field mt-1" placeholder="500" defaultValue={me?.budget ?? ""} />
      </label>
    </>
  );
}
