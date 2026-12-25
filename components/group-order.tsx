"use client";
import { useEffect, useState } from "react";
import { api, rupees } from "./api";
import { Dish, Table } from "./dish";
import { VegMark } from "./bits";
import { Heat } from "./messages";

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
  if (!view) return <main className="mx-auto max-w-xl px-5 py-16"><h1 className="font-display text-2xl font-bold">{error ? "This link has ended" : "Opening the menu"}</h1><p className="mt-2">{error}</p></main>;
  const add = (dish_id: string) => api<View>(`/api/group/${code}`, "POST", { name, dish_id }).then((v) => { setView(v); setError(""); }, (e) => setError(e.message));
  return (
    <main className="mx-auto max-w-xl px-5 py-8">
      <Table className="h-44 rounded-3xl [&>*]:w-40! [&>*]:top-2! [&>*]:bottom-auto! [&>*:nth-child(1)]:left-[-4%]! [&>*:nth-child(2)]:left-[27%]! [&>*:nth-child(3)]:left-[58%]! [&>*:nth-child(n+4)]:hidden" />
      <h1 className="mt-5 font-display text-4xl leading-none font-extrabold text-balance">{view.host} is ordering from {view.restaurant}</h1>
      <p className="mt-2 text-lg">Add what you want. {view.host} confirms and pays for the whole order.</p>
      <label className="mt-5 block text-sm font-medium">Your name<input className="field mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="Enter it to start adding" /></label>
      {error && <p role="alert" className="mt-3 font-medium text-chilli">{error}</p>}
      <p className="sticky top-2 z-10 my-4 rounded-2xl bg-ink px-4 py-3 text-white">{view.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}. <strong>{rupees(view.total)}</strong></p>
      <ul className="card divide-y divide-line">
        {view.dishes.filter((d) => d.allowed).map((d) => (
          <li key={d.dish_id} className="flex items-center gap-3 p-4">
            <Dish name={d.name} className="size-16" />
            <div className="flex-1"><p className="flex gap-2 font-medium"><VegMark type={d.veg_type} />{d.name}</p><p className="text-sm text-muted">{rupees(d.price)}.{d.allergens.length ? ` Contains ${d.allergens.join(", ").replaceAll("_", " ")}.` : ""}</p><Heat level={d.spice_level} /></div>
            <button className="btn-quiet" disabled={!name.trim()} onClick={() => add(d.dish_id)}>Add</button>
          </li>
        ))}
      </ul>
    </main>
  );
}
