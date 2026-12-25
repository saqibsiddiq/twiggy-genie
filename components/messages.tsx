"use client";
import { Fragment, useEffect, useState } from "react";
import type { UIMessage } from "ai";
import type { OrderView } from "@/lib/commerce";
import { api, rupees } from "./api";
import { Petals, Ride } from "./art";
import { VegMark } from "./bits";
import { Said } from "./composer";
import { Dish, tint } from "./dish";

type ToolPart = { type: string; toolName: string; toolCallId: string; state: string; input?: any; output?: any; errorText?: string };

const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** Server messages are written for the model. These are for people; the full reply is in the expanded trace. */
export const REFUSED: Record<string, string> = {
  AWAITING_USER_YES: "Held the order until you say yes",
  SECOND_CONFIRMATION_REQUIRED: "Over ₹2,000 or your budget, so it needs a second yes",
  CART_CHANGED: "The cart changed after the preview, so nothing was ordered",
  CONFIRMATION_EXPIRED: "That preview expired, so nothing was ordered",
  ALLERGEN_BLOCKED: "Refused a dish that contains your allergen", DIET_BLOCKED: "Refused a dish that breaks your diet",
  OVER_STATED_BUDGET: "That came to more than your limit", TOO_SLOW: "That would arrive too late",
  RESTAURANT_CLOSED: "That restaurant is closed", DIFFERENT_RESTAURANT: "Your cart is from another restaurant",
  CANNOT_CANCEL: "Too late to cancel", CART_EMPTY: "The cart is empty", ORDER_NOT_FOUND: "No order found",
};
/** One plain sentence per tool call. */
function describe(p: ToolPart): string {
  const i = p.input ?? {}, o = p.output;
  if (o?.error) return REFUSED[o.error.code] ?? "That step was refused";
  const done = p.state === "output-available";
  switch (p.toolName) {
    case "search_restaurants": {
      const what = [i.query, i.cuisine, i.max_price && `up to ${rupees(i.max_price)}`, i.min_spice >= 3 && "spicy", i.max_eta_minutes && `within ${i.max_eta_minutes} min`].filter(Boolean).join(", ") || "everything nearby";
      return done ? `Searched ${what}: ${s(o.total_restaurants, "restaurant")}` : `Searching ${what}`;
    }
    case "get_menu": return done ? `Read the menu of ${o.restaurant.name}: ${o.dishes.filter((d: any) => d.allowed).length} of ${o.dishes.length} dishes suit you` : "Reading a menu";
    case "add_to_cart": { const it = o?.items?.find((x: any) => x.dish_id === String(i.dish_id).toUpperCase()); return done ? `Added ${it ? it.name : "a dish"} to the cart` : "Adding to the cart"; }
    case "update_cart": return done ? "Updated the cart" : "Updating the cart";
    case "view_cart": return "Checked the cart";
    case "preview_order": return done ? "Checked the order against your diet, allergies and budget" : "Preparing a preview";
    case "place_order": return done ? `Placed order ${o.order_id}` : "Placing the order";
    case "track_order": return done ? `Order is ${label(o.status)}` : "Checking the order";
    case "cancel_order": return done ? "Cancelled the order" : "Cancelling";
    case "save_for_next_order": return i.request ? `Saved for the next order: ${i.request}` : "Nothing left for later";
    case "get_past_orders": return "Looked at your past orders";
    default: return p.toolName;
  }
}
const label = (x: string) => x.toLowerCase().replaceAll("_", " ");

function Trace({ part }: { part: ToolPart }) {
  const running = part.state !== "output-available" && part.state !== "output-error";
  const kept = part.output?.removed_by_rule?.contains_allergen;
  const refused = Boolean(part.output?.error) || part.state === "output-error";
  return (
    <details className="text-sm text-muted">
      <summary className="flex cursor-pointer list-none items-start gap-2 py-0.5 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${running ? "pulse bg-turmeric" : refused ? "bg-chilli" : "bg-leaf"}`} />
        <span>{part.state === "output-error" ? "That step failed" : describe(part)}{kept > 0 && ". "}{kept > 0 && <strong className="font-semibold text-ink">Kept {s(kept, "dish").replace("dishs", "dishes")} with your allergens away</strong>}</span>
      </summary>
      <pre className="my-1 ml-4 max-h-56 overflow-auto rounded-lg bg-ink p-3 text-xs text-white">{part.toolName}({JSON.stringify(part.input, null, 1)})
{JSON.stringify(part.output, null, 1)}</pre>
    </details>
  );
}

/** Live while Genie works, then one line that opens. Refusals always stay visible. */
function Steps({ tools, running }: { tools: ToolPart[]; running: boolean }) {
  const refused = tools.filter((t) => t.output?.error || t.state === "output-error");
  const all = tools.map((t) => <Trace key={t.toolCallId} part={t} />);
  if (running || refused.length === tools.length) return <div className="mb-2">{all}</div>;
  const looked = tools.filter((t) => t.toolName === "search_restaurants" && t.output?.restaurants);
  const kept = Math.max(0, ...looked.map((t) => t.output.removed_by_rule?.contains_allergen ?? 0));
  return (
    <div className="mb-2">
      <details className="group text-sm text-muted">
        <summary className="flex cursor-pointer list-none items-start gap-2 [&::-webkit-details-marker]:hidden">
          <svg aria-hidden viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0 text-leaf"><circle cx="8" cy="8" r="8" fill="currentColor" /><path d="m4.500 8.200 2.300 2.300 4.700-4.800" fill="none" stroke="#fff" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>{kept > 0 ? <span>Kept {kept} {kept === 1 ? "dish" : "dishes"} with your allergens away</span> : <span>{describe(tools.at(-1)!)}</span>}{" "}
          <span className="whitespace-nowrap text-rani underline"><span className="group-open:hidden">See {s(tools.length, "step")}</span><span className="hidden group-open:inline">Hide steps</span></span></span>
        </summary>
        <div className="mt-1">{all}</div>
      </details>
      {refused.map((t) => <Trace key={`r${t.toolCallId}`} part={t} />)}
    </div>
  );
}

export function Preview({ o, live, changed, busy, onYes, onNo, onAgain }: { o: any; live: boolean; changed: boolean; busy?: boolean; onYes: () => void; onNo: () => void; onAgain: () => void }) {
  return (
    <section aria-label="Order preview" className="card rise my-3 max-w-md overflow-hidden">
      <header className="px-4 pt-4">
        <h3 className="font-display text-xl font-bold">{o.restaurant.name}</h3>
        <p className="text-sm text-muted">To {o.delivery_address}. About {o.eta_minutes} min.</p>
      </header>
      <ul className="space-y-2 px-4 py-3">
        {o.items.map((i: any) => (
          <li key={i.dish_id} className="flex items-center gap-3"><Dish name={i.name} className="plate size-16" /><span className="flex-1"><span className="flex gap-2 leading-snug font-medium"><VegMark type={i.veg_type} />{i.name}</span><span className="text-sm text-muted">{i.quantity} × {rupees(i.unit_price)}</span></span><span className="tabular-nums">{rupees(i.line_total)}</span></li>
        ))}
      </ul>
      <div className="flex justify-between mx-4 border-t border-line py-3 font-display text-xl font-bold"><span>Total</span><span className="tabular-nums">{rupees(o.total)}</span></div>
      {o.warnings.map((w: string) => <p key={w} className="mx-4 mb-3 rounded-lg bg-turmeric/15 px-3 py-2 text-sm">{w.replace("the user's", "your").replace("the user should", "you should")}</p>)}
      {live && changed && <div className="px-4 pb-4"><p className="mb-2 text-sm">You changed the dabba after this, so it needs a fresh check.</p><button className="btn" onClick={onAgain}>Check again</button></div>}
      {live && !changed && <div className="flex gap-2 px-4 pb-4"><button className="btn" disabled={busy} onClick={onYes}>Yes, order it</button><button className="btn-quiet" onClick={onNo}>Not this</button></div>}
    </section>
  );
}

type Pick = { dish_id: string; name: string; price: number; veg_type: string; spice_level: number; eta_minutes: number; restaurant: string };
const base = (name: string) => name.replace(/ \(.*/, "");
/** Different dishes first, because five sizes of the same one is not a choice. */
function variety(restaurants: any[], chosen: { dish_id: string; name: string }[]): Pick[] {
  const all: Pick[] = restaurants.flatMap((r) => r.matching_dishes.map((d: any) => ({ ...d, restaurant: r.name }))).filter((d) => !chosen.some((c) => c.dish_id === d.dish_id));
  const seen = new Set(chosen.map((c) => base(c.name)));
  const first = all.filter((d) => !seen.has(base(d.name)) && seen.add(base(d.name)));
  return [...first, ...all.filter((d) => !first.includes(d))].slice(0, Math.max(4, Math.min(first.length, 8)));
}
/** Other dishes from the same search. They already passed the diet and allergy rules on the server. */
function Picks({ picks, instead, onSay }: { picks: Pick[]; instead: boolean; onSay: (t: string) => void }) {
  return (
    <section aria-label={instead ? "Other dishes that fit" : "Dishes that fit"} className="my-3">
      <h3 className="mb-2 font-display text-lg font-bold">{instead ? "Or swap it for" : "These fit"}</h3>
      <div className="rail">
        {picks.map((p, i) => (
          <button key={p.dish_id} style={{ animationDelay: `${i * 60}ms` }} className="card tap lift rise group flex flex-col overflow-hidden text-left" onClick={() => onSay(`Get me ${p.name} from ${p.restaurant}${instead ? " instead" : ""}`)}>
            <span className="mb-2.5 grid h-28 place-items-center" style={{ background: tint(p.name) }}><Dish name={p.name} className="plate size-22" /></span>
            <span className="flex gap-2 px-3 leading-snug font-semibold"><VegMark type={p.veg_type} />{p.name}</span>
            <span className="mt-0.5 mb-2 px-3 text-sm text-muted">{p.restaurant}</span>
            <span className="mt-auto flex items-center justify-between gap-2 px-3 pb-3 text-sm"><strong className="text-base">{rupees(p.price)}</strong><span>{p.eta_minutes} min</span><Heat level={p.spice_level} /></span>
          </button>
        ))}
      </div>
    </section>
  );
}
export function Heat({ level }: { level: number }) {
  return <span role="img" aria-label={`Spice ${level} of 5`} className="flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <span key={n} className={`h-3 w-1.5 rounded-full ${n <= level ? "bg-chilli" : "bg-line"}`} />)}</span>;
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const NEWS: Record<string, string> = { PLACED: "Order placed", ACCEPTED: "The kitchen said yes", PREPARING: "Cooking now", OUT_FOR_DELIVERY: "On the road to you", DELIVERED: "Delivered. Enjoy!", CANCELLED: "Cancelled" };
export function Tracker({ initial, fresh }: { initial: OrderView; fresh: boolean }) {
  const [o, setO] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    const es = new EventSource(`/api/orders/${initial.order_id}/events`);
    es.onmessage = (e) => { const next = JSON.parse(e.data); setO(next); if (next.status === "DELIVERED" || next.status === "CANCELLED") es.close(); };
    return () => es.close();
  }, [initial.order_id]);
  const at = STEPS.indexOf(o.status);
  return (
    <section aria-label="Order status" className="card rise relative my-3 max-w-md overflow-hidden">
      <Ride at={at} cancelled={o.status === "CANCELLED"} />
      <div className="p-4">
      <p aria-live="polite" className="font-display text-2xl leading-tight font-bold">{NEWS[o.status] ?? label(o.status)}</p>
      <div className="flex justify-between gap-2 text-sm text-muted"><h3>{o.restaurant.name}</h3><span>{o.order_id}</span></div>
      {o.status !== "CANCELLED" && <div aria-hidden className="mt-3 flex gap-1">{STEPS.map((x, i) => <span key={x} className={`h-1.5 flex-1 rounded-full ${i < at || o.status === "DELIVERED" ? "bg-rani" : i === at ? "pulse bg-rani" : "bg-line"}`} />)}</div>}
      <p className="mt-2 text-sm text-muted">{rupees(o.total)}. Quoted {o.eta_minutes} min; the demo runs faster than real time.</p>
      {o.can_cancel && <button className="btn-quiet mt-3" onClick={() => api(`/api/orders/${o.order_id}/cancel`, "POST").then(setO, (e) => setError(e.message))}>Cancel order</button>}
      {error && <p role="alert" className="mt-2 text-sm text-chilli">{error}</p>}
      </div>
      {fresh && <Petals />}
    </section>
  );
}

/** Each word fades in as it arrives. A word that is already on screen keeps its place, so it never plays twice. */
const words = (t: string) => t.split(/(\s+)/).map((w, i) => (w.trim() ? <span key={i} className="word">{w}</span> : w));
const bold = (t: string, fresh: boolean) => t.split(/\*\*(.+?)\*\*/g).map((x, i) => { const inner = fresh ? words(x) : x; return i % 2 ? <strong key={i}>{inner}</strong> : <Fragment key={i}>{inner}</Fragment>; });

type InCart = { dish_id: string; quantity: number };
const same = (a: InCart[], b: InCart[]) => a.length === b.length && a.every((x) => b.some((y) => y.dish_id === x.dish_id && y.quantity === x.quantity));

export function Message({ m, last, busy, fresh, cart, onSay }: { m: UIMessage; last: boolean; busy: boolean; fresh: boolean; cart?: InCart[]; onSay: (t: string) => void }) {
  if (m.role === "user") {
    return <Said>{m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</Said>;
  }
  const tools = m.parts.filter((p) => p.type === "dynamic-tool") as unknown as ToolPart[];
  const good = (name: string) => tools.filter((t) => t.toolName === name && t.state === "output-available" && !t.output?.error).at(-1);
  const preview = good("preview_order"), order = good("place_order") ?? good("track_order");
  const live = last && !busy;
  const chosen = new Set<string>((preview?.output.items ?? []).map((i: any) => i.dish_id));
  const picks = live && !order && !good("save_for_next_order")?.input?.request && chosen.size < 2 ? variety(good("search_restaurants")?.output.restaurants ?? [], preview?.output.items ?? []) : [];
  const again = tools.find((t) => t.toolName === "place_order" && t.output?.error?.code === "SECOND_CONFIRMATION_REQUIRED");
  return (
    <div className="max-w-[95%]">
      {tools.length > 0 && <Steps tools={tools} running={last && busy} />}
      {preview && <Preview o={preview.output} live={live} changed={Boolean(cart && !same(cart, preview.output.items))} onYes={() => onSay("Yes, place the order")} onNo={() => onSay("No, don't order that")} onAgain={() => onSay("Show me the preview for my cart")} />}
      {order && <Tracker initial={order.output} fresh={fresh && Boolean(good("place_order"))} />}
      {m.parts.map((p, i) => p.type === "text" && p.text.trim() ? <p key={i} className="my-1 whitespace-pre-wrap">{bold(p.text, fresh)}</p> : null)}
      {picks.length > 0 && <Picks picks={picks} instead={Boolean(preview)} onSay={onSay} />}
      {order?.output.next_order && live && <button className="btn mt-2" onClick={() => onSay("Yes, do the next order")}>Yes, do the next order</button>}
      {again && last && !busy && (
        <div className="mt-2 flex gap-2">
          <button className="btn" onClick={() => onSay("Yes, place the order")}>Yes, order for {rupees(again.output.error.total)}</button>
          <button className="btn-quiet" onClick={() => onSay("No, don't order that")}>Not this</button>
        </div>
      )}
    </div>
  );
}
