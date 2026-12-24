"use client";
import { useEffect, useState } from "react";
import { api, rupees } from "./api";
import { VegMark } from "./bits";

type View = { host: string; restaurant: string; total: number; items: { name: string; quantity: number }[]; dishes: { dish_id: string; name: string; price: number; veg_type: string; spice_level: number; allergens: string[]; allowed: boolean }[] };

export function GroupOrder({ code }: { code: string }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  useEffect(() => {
    const load = () => api<View>(`/api/group/${code}`).then(setView, (e) => { setError(e.message); setView(null); });
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [code]);
  if (!view) return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="font-display text-2xl font-bold">{error ? "This link has ended" : "Opening the menu"}</h1><p className="mt-2 text-muted">{error}</p></main>;
  const add = (dish_id: string) => api<View>(`/api/group/${code}`, "POST", { name, dish_id }).then((v) => { setView(v); setError(""); }, (e) => setError(e.message));
  return (
    <main className="mx-auto max-w-xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold text-balance">{view.host} is ordering from {view.restaurant}</h1>
      <p className="mt-2 text-muted">Add what you want. {view.host} confirms and pays for the whole order.</p>
      <label className="mt-5 block text-sm font-medium">Your name<input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} /></label>
      {error && <p role="alert" className="mt-3 font-medium text-chilli">{error}</p>}
      <p className="sticky top-0 my-4 rounded-xl bg-mint px-4 py-3">{view.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}. <strong>{rupees(view.total)}</strong></p>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
        {view.dishes.filter((d) => d.allowed).map((d) => (
          <li key={d.dish_id} className="flex items-start gap-3 p-4">
            <VegMark type={d.veg_type} />
            <div className="flex-1"><p className="font-medium">{d.name}</p><p className="text-sm text-muted">{rupees(d.price)}. Spice {d.spice_level} of 5.{d.allergens.length ? ` Contains ${d.allergens.join(", ").replaceAll("_", " ")}.` : ""}</p></div>
            <button className="btn-quiet" disabled={!name.trim()} onClick={() => add(d.dish_id)}>Add</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
