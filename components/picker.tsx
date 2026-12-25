"use client";
import { useState } from "react";
import { ALLERGEN_NAMES, CHOICES, allergenName, type Field } from "@/lib/onboard";

/** Tappable answers for one question. Allergies allow several, so they need a Done. */
export function Picker({ field, selected = [], onPick }: { field: Field; selected?: string[]; onPick: (answer: string) => void }) {
  const [on, setOn] = useState(selected);
  if (field !== "allergens") return <div className="flex flex-wrap gap-2">{CHOICES[field]?.map((c) => <button key={c} type="button" className="btn-quiet" onClick={() => onPick(c)}>{c}</button>)}</div>;
  const all = [...new Set([...Object.keys(ALLERGEN_NAMES), ...selected])];
  return (
    <div className="flex flex-wrap gap-2">
      {all.map((a) => (
        <button key={a} type="button" aria-pressed={on.includes(a)} className={`btn-quiet capitalize ${on.includes(a) ? "bg-ink! text-white" : ""}`} onClick={() => setOn(on.includes(a) ? on.filter((x) => x !== a) : [...on, a])}>{allergenName(a)}</button>
      ))}
      <button type="button" className="btn" onClick={() => onPick(on.length ? on.map(allergenName).join(", ") : "None")}>{on.length ? "Done" : "No allergies"}</button>
    </div>
  );
}
