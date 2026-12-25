"use client";
import { useEffect, useRef, useState } from "react";
import type { OrderView } from "@/lib/commerce";
import type { Command } from "@/lib/onboard";
import { api, rupees, type ApiError, type Me } from "./api";
import { Icon } from "./bits";
import { CommandCard } from "./cards";
import { Preview, REFUSED, Tracker } from "./messages";

export type Usual = { dish_id: string; name: string; restaurant: string };
/** What a menu button opens. Commands are the same cards that typing in the chat brings up. */
export type View = Command | { kind: "track"; id?: string } | { kind: "orders" } | { kind: "usual" };
const TITLES: Record<View["kind"], string> = { track: "Track my order", orders: "Past orders", usual: "My usual", invite: "Invite friends", connect: "Use in other AI apps", profile: "Profile", save: "Save my account", login: "Log in", logout: "Log out", new: "New chat" };

/** Opens over the chat and leaves it exactly as it was: nothing here is sent to Genie or saved as a message. */
export function Panel({ view, me, usual, onView, onClose, onCart }: { view: View; me: Me; usual?: Usual; onView: (v: View) => void; onClose: () => void; onCart: () => void }) {
  const box = useRef<HTMLDialogElement>(null), outside = useRef(false);
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close(); }, []);
  useEffect(() => { (box.current!.querySelector<HTMLElement>("input") ?? box.current!).focus(); }, [view.kind]);
  return (
    <dialog ref={box} tabIndex={-1} aria-labelledby="panel-title" className="panel" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { outside.current = e.target === box.current; }} onClick={(e) => { if (outside.current && e.target === box.current) onClose(); }}>
      <div className="flex max-h-[inherit] flex-col">
        <header className="flex items-center justify-between gap-3 py-3 pr-3 pl-5">
          <h2 id="panel-title" className="font-display text-2xl font-bold">{TITLES[view.kind]}</h2>
          <button className="ibtn" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
        </header>
        <div className="panel-body min-h-0 overflow-y-auto px-5 pb-5">
          {view.kind === "track" ? <Track key={view.id} id={view.id} onBack={view.id ? () => onView({ kind: "orders" }) : undefined} />
            : view.kind === "orders" ? <Orders onPick={(id) => onView({ kind: "track", id })} />
            : view.kind === "usual" ? <OrderUsual usual={usual} onCart={onCart} onClose={onClose} />
            : <CommandCard key={view.kind} cmd={view} me={me} onCommand={onView} />}
        </div>
      </div>
    </dialog>
  );
}

type Recent = { order_id: string; restaurant: string; total: number; placed_at: string };
const recent = () => api<{ recent_orders: Recent[] }>("/api/orders").then((r) => r.recent_orders);
const Quiet = ({ children }: { children: React.ReactNode }) => <p role="status" className="text-muted">{children}</p>;
const NONE = "No orders yet. Your first one will show up here.";

function Track({ id, onBack }: { id?: string; onBack?: () => void }) {
  const [order, setOrder] = useState<OrderView | null>(null), [note, setNote] = useState("Finding your order");
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const which = id ?? (await recent())[0]?.order_id;
        const o = which ? await api<OrderView>(`/api/orders/${which}`) : null;
        if (!gone) { if (o) setOrder(o); else setNote(NONE); }
      } catch (e) { if (!gone) setNote((e as Error).message); }
    })();
    return () => { gone = true; };
  }, [id]);
  return (
    <>
      {order ? <><Tracker initial={order} fresh={false} /><ul className="mt-3 space-y-1">{order.items.map((i) => <li key={i.dish_id} className="flex justify-between gap-3"><span>{i.quantity} × {i.name}</span><span className="tabular-nums">{rupees(i.unit_price * i.quantity)}</span></li>)}</ul></> : <Quiet>{note}</Quiet>}
      {onBack && <button className="btn-quiet mt-4" onClick={onBack}>All past orders</button>}
    </>
  );
}

function Orders({ onPick }: { onPick: (id: string) => void }) {
  const [list, setList] = useState<Recent[] | null>(null), [note, setNote] = useState("Finding your orders");
  useEffect(() => { recent().then(setList, (e) => setNote(e.message)); }, []);
  if (!list?.length) return <Quiet>{list ? NONE : note}</Quiet>;
  return (
    <ul className="-mx-2">
      {list.map((o) => (
        <li key={o.order_id}><button className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-mist" onClick={() => onPick(o.order_id)}>
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{o.restaurant}</span><span className="text-sm text-muted">{new Date(o.placed_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></span>
          <span className="font-semibold tabular-nums">{rupees(o.total)}</span>
        </button></li>
      ))}
    </ul>
  );
}

type Check = { confirmation_id: string; total: number };
/** Same rules as the chat: the server previews, waits for a yes, and asks for a second one on a large order. */
function OrderUsual({ usual, onCart, onClose }: { usual?: Usual; onCart: () => void; onClose: () => void }) {
  const [preview, setPreview] = useState<(Check & Record<string, unknown>) | null>(null);
  const [second, setSecond] = useState<Check | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [other, setOther] = useState(""); // the dabba is from another restaurant
  const [note, setNote] = useState("Checking your usual"), [busy, setBusy] = useState(false), [stale, setStale] = useState(false);
  const fail = (e: ApiError) => { setNote((e.code && REFUSED[e.code]) || e.message); setPreview(null); setSecond(null); setStale(true); };
  async function check(replace = false) {
    setBusy(true); setStale(false); setOther(""); setNote("Checking your usual");
    try {
      const cart = await api<{ restaurant: { name: string } | null; items: { dish_id: string }[] }>("/api/cart");
      if (!cart.items.some((i) => i.dish_id === usual!.dish_id)) {
        if (cart.items.length && cart.restaurant?.name !== usual!.restaurant && !replace) { setOther(cart.restaurant!.name); return; }
        await api("/api/cart", "POST", { dish_id: usual!.dish_id, replace_cart: replace });
        onCart();
      }
      setPreview(await api("/api/orders/preview", "POST")); setNote("");
    } catch (e) { fail(e as ApiError); } finally { setBusy(false); }
  }
  async function place(id: string) {
    if (busy) return;
    setBusy(true);
    try { setOrder(await api<OrderView>("/api/orders", "POST", { confirmation_id: id })); onCart(); }
    catch (e) {
      const x = e as ApiError;
      if (x.code === "SECOND_CONFIRMATION_REQUIRED") setSecond(x.details as unknown as Check); else fail(x);
    } finally { setBusy(false); }
  }
  const asked = useRef(false);
  useEffect(() => { if (usual && !asked.current) { asked.current = true; void check(); } }, []);

  if (!usual) return <Quiet>Order something once, and it will be ready here next time.</Quiet>;
  if (order) return <Tracker initial={order} fresh />;
  if (other) return (
    <><p>Your dabba has dishes from {other}. One order comes from one restaurant, so {usual.name} from {usual.restaurant} would replace them.</p>
      <div className="mt-4 flex flex-wrap gap-2"><button className="btn" onClick={() => check(true)}>Replace them</button><button className="btn-quiet" onClick={onClose}>Keep my dabba</button></div></>
  );
  if (second) return (
    <><p role="alert">This comes to {rupees(second.total)}, which is over ₹2,000 or your budget. Shall I still order it?</p>
      <div className="mt-4 flex flex-wrap gap-2"><button className="btn" disabled={busy} onClick={() => place(second.confirmation_id)}>Yes, order for {rupees(second.total)}</button><button className="btn-quiet" onClick={onClose}>Not this</button></div></>
  );
  if (preview) return <Preview o={preview} live changed={false} busy={busy} onYes={() => place(preview.confirmation_id)} onNo={onClose} onAgain={() => check()} />;
  return <><Quiet>{note}</Quiet>{stale && <button className="btn mt-4" onClick={() => check()}>Check again</button>}</>;
}
