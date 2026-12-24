"use client";
import { useEffect, useState } from "react";
import type { UIMessage } from "ai";
import type { OrderView } from "@/lib/commerce";
import { api, rupees } from "./api";
import { VegMark } from "./bits";

type ToolPart = { type: string; toolName: string; toolCallId: string; state: string; input?: any; output?: any; errorText?: string };

const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** Server messages are written for the model. These are for people; the full reply is in the expanded trace. */
const REFUSED: Record<string, string> = {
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
    case "get_past_orders": return "Looked at your past orders";
    default: return p.toolName;
  }
}
const label = (x: string) => x.toLowerCase().replaceAll("_", " ");

function Trace({ part }: { part: ToolPart }) {
  const running = part.state !== "output-available" && part.state !== "output-error";
  const refused = Boolean(part.output?.error) || part.state === "output-error";
  return (
    <details className="text-sm text-muted">
      <summary className="flex cursor-pointer list-none items-start gap-2 py-0.5 [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${running ? "pulse bg-turmeric" : refused ? "bg-chilli" : "bg-leaf"}`} />
        <span>{part.state === "output-error" ? "That step failed" : describe(part)}</span>
      </summary>
      <pre className="my-1 ml-4 max-h-56 overflow-auto rounded-lg bg-ink p-3 text-xs text-white">{part.toolName}({JSON.stringify(part.input, null, 1)})
{JSON.stringify(part.output, null, 1)}</pre>
    </details>
  );
}

function Preview({ o, live, onSay }: { o: any; live: boolean; onSay: (t: string) => void }) {
  return (
    <section aria-label="Order preview" className="my-2 max-w-md rounded-xl border border-line bg-white">
      <header className="border-b border-dashed border-line px-4 py-3">
        <h3 className="font-display font-semibold">{o.restaurant.name}</h3>
        <p className="text-sm text-muted">To {o.delivery_address}. About {o.eta_minutes} min.</p>
      </header>
      <ul className="space-y-2 px-4 py-3">
        {o.items.map((i: any) => (
          <li key={i.dish_id} className="flex gap-2"><VegMark type={i.veg_type} /><span className="flex-1">{i.quantity} × {i.name}</span><span className="tabular-nums">{rupees(i.line_total)}</span></li>
        ))}
      </ul>
      <div className="flex justify-between border-t border-dashed border-line px-4 py-3 font-semibold"><span>Total</span><span className="tabular-nums">{rupees(o.total)}</span></div>
      {o.warnings.map((w: string) => <p key={w} className="mx-4 mb-3 rounded-lg bg-turmeric/25 px-3 py-2 text-sm">{w.replace("the user's", "your").replace("the user should", "you should")}</p>)}
      {live && <div className="flex gap-2 px-4 pb-4"><button className="btn" onClick={() => onSay("Yes, place the order")}>Yes, order it</button><button className="btn-quiet" onClick={() => onSay("No, don't order that")}>Not this</button></div>}
    </section>
  );
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
function Tracker({ initial }: { initial: OrderView }) {
  const [o, setO] = useState(initial);
  const [error, setError] = useState("");
  useEffect(() => {
    const es = new EventSource(`/api/orders/${initial.order_id}/events`);
    es.onmessage = (e) => { const next = JSON.parse(e.data); setO(next); if (next.status === "DELIVERED" || next.status === "CANCELLED") es.close(); };
    return () => es.close();
  }, [initial.order_id]);
  const at = STEPS.indexOf(o.status);
  return (
    <section aria-label="Order status" className="my-2 max-w-md rounded-xl border border-line bg-white p-4">
      <div className="flex justify-between gap-2"><h3 className="font-display font-semibold">{o.restaurant.name}</h3><span className="text-sm text-muted">{o.order_id}</span></div>
      <p aria-live="polite" className="mt-1 text-lg font-semibold first-letter:uppercase">{label(o.status)}</p>
      {o.status !== "CANCELLED" && <div aria-hidden className="mt-3 flex gap-1">{STEPS.map((x, i) => <span key={x} className={`h-1.5 flex-1 rounded-full ${i < at || o.status === "DELIVERED" ? "bg-leaf" : i === at ? "pulse bg-leaf" : "bg-line"}`} />)}</div>}
      <p className="mt-2 text-sm text-muted">{rupees(o.total)}. Quoted {o.eta_minutes} min; the demo runs faster than real time.</p>
      {o.can_cancel && <button className="btn-quiet mt-3" onClick={() => api(`/api/orders/${o.order_id}/cancel`, "POST").then(setO, (e) => setError(e.message))}>Cancel order</button>}
      {error && <p role="alert" className="mt-2 text-sm text-chilli">{error}</p>}
    </section>
  );
}

const bold = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));

export function Message({ m, last, busy, onSay }: { m: UIMessage; last: boolean; busy: boolean; onSay: (t: string) => void }) {
  if (m.role === "user") {
    return <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-leaf px-4 py-2 whitespace-pre-wrap text-white">{m.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</p>;
  }
  const tools = m.parts.filter((p) => p.type === "dynamic-tool") as unknown as ToolPart[];
  const good = (name: string) => tools.filter((t) => t.toolName === name && t.state === "output-available" && !t.output?.error).at(-1);
  const preview = good("preview_order"), order = good("place_order") ?? good("track_order");
  return (
    <div className="max-w-[95%]">
      {tools.length > 0 && <div className="mb-1 border-l-2 border-line pl-3">{tools.map((t) => <Trace key={t.toolCallId} part={t} />)}</div>}
      {preview && <Preview o={preview.output} live={last && !busy} onSay={onSay} />}
      {order && <Tracker initial={order.output} />}
      {m.parts.map((p, i) => p.type === "text" && p.text.trim() ? <p key={i} className="my-1 whitespace-pre-wrap">{bold(p.text)}</p> : null)}
    </div>
  );
}
