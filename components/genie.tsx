"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, rupees, type Me } from "./api";
import { GenieArt, Lid } from "./art";
import { Icon, VegMark } from "./bits";
import { CommandCard } from "./cards";
import { Composer, Said } from "./composer";
import { Message } from "./messages";
import { Dish, tint } from "./dish";
import { fly } from "./fly";
import { Panel, type Usual, type View } from "./panel";
import { Sidebar } from "./sidebar";
import { useVoice } from "./voice";
import { CRAVING } from "./welcome";
import { readCommand, type Command } from "@/lib/onboard";

type Cart = { restaurant: { name: string } | null; items: { dish_id: string; name: string; quantity: number; line_total: number; veg_type: string }[]; total: number; eta_minutes: number | null; added: { name: string; quantity: number; added_by: string }[] };

/** Suggestions follow the clock in India. Each comes with a dish of that kind. */
function ideas(hour: number): [string, string][] {
  if (hour < 11) return [["A light breakfast under ₹250", "Idli"], ["Something quick, within 25 minutes", "Upma"], ["Dosa for two", "Masala Dosa"]];
  if (hour < 16) return [["A filling lunch under ₹300", "Veg Thali"], ["Something healthy for lunch", "Salad"], ["Biryani under ₹300", "Biryani"]];
  if (hour < 19) return [["An evening snack under ₹200", "Pani Puri"], ["Kuch teekha khila do", "Chilli Paneer"], ["Something light for two", "Bhel Puri"]];
  return [["Something spicy under ₹300 in 40 minutes", "Chilli Paneer"], ["Dinner for two under ₹600", "Veg Thali"], ["Kuch halka, not spicy", "Khichdi"]];
}

type Status = { count: number; total: number; busy: boolean };
export function Genie({ me, usual, chatId, initial }: { me: Me; usual?: Usual; chatId: string; initial: UIMessage[] }) {
  const [id, setId] = useState(chatId);
  const [seed, setSeed] = useState(initial);
  const [view, setView] = useState<View | null>(null); // what a menu button opened, over the chat
  const [stale, setStale] = useState(0); // counts cart changes made in that panel
  const [status, setStatus] = useState<Status>({ count: 0, total: 0, busy: false });
  const [side, setSide] = usePanel("genie-menu", 1024, 1280);
  const [dabba, setDabba] = usePanel("genie-dabba", 768, 768);
  const small = () => { if (matchMedia("(max-width: 1023px)").matches) setSide(false); }; // the menu covers the chat there
  const look = (v: View) => { small(); setView(v); };
  const show = (next: string, messages: UIMessage[]) => { small(); setSeed(messages); setId(next); };
  const fresh = () => show(crypto.randomUUID(), []);
  const reopen = (old: string) => old === id ? small() : void api<{ messages: UIMessage[] }>(`/api/chat?id=${encodeURIComponent(old)}`).then((c) => show(old, c.messages), () => {});
  return (
    <div className="flex h-dvh">
      <Sidebar me={me} usual={usual} chatId={id} busy={status.busy} open={side} onClose={() => setSide(false)} onNew={fresh} onOpen={reopen} onView={look} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-line px-4 py-2.5 max-md:px-2">
          <button className={`grid size-10 shrink-0 place-items-center rounded-xl hover:bg-mist ${side == null ? "xl:hidden" : side ? "lg:hidden" : ""}`} aria-label="Show menu" title="Show menu" aria-expanded={Boolean(side)} onClick={() => setSide(true)}><Icon name="menu" /></button>
          <p className={`font-display text-2xl font-bold text-rani ${side == null ? "xl:hidden" : side ? "lg:hidden" : ""}`}>Genie</p>
          <span className="flex-1" />
          <button className="btn-quiet flex shrink-0 items-center gap-2 whitespace-nowrap" aria-label={dabba ? "Hide dabba" : `Show dabba${status.count ? `: ${status.count} item${status.count === 1 ? "" : "s"}, ${rupees(status.total)}` : ""}`} aria-expanded={dabba ?? undefined} aria-controls="dabba" onClick={() => setDabba(!dabba)}>
            <Icon name="dabba" /><span>{!dabba && status.count ? `${status.count} · ${rupees(status.total)}` : <><span className="max-sm:hidden">{dabba ? "Hide" : "Show"} dabba</span><span className="sm:hidden">{dabba ? "Hide" : "Dabba"}</span></>}</span>
          </button>
          {!me.email && <button className="btn-quiet shrink-0 bg-blush! whitespace-nowrap text-rani" onClick={() => look({ kind: "login" })}>Log in</button>}
        </header>
        <Chat key={id} id={id} me={me} usual={usual} initial={seed} stale={stale} onNew={fresh} dabba={dabba} onStatus={setStatus} />
      </div>
      {view && <Panel view={view} me={me} usual={usual} onView={setView} onClose={() => setView(null)} onCart={() => setStale((n) => n + 1)} />}
    </div>
  );
}

/**
 * A panel the person can hide. Their choice is remembered where the panel sits beside the chat (from `beside` pixels);
 * on smaller screens it starts closed. Null until the page has measured itself, so CSS decides the first paint.
 */
function usePanel(key: string, beside: number, startsOpen: number) {
  const [open, set] = useState<boolean | null>(null);
  useEffect(() => {
    const saved = innerWidth >= beside ? localStorage.getItem(key) : null;
    set(saved ? saved === "open" : innerWidth >= startsOpen);
  }, [key, beside, startsOpen]);
  return [open, (next: boolean) => { set(next); if (innerWidth >= beside) localStorage.setItem(key, next ? "open" : "hidden"); }] as const;
}

function Chat({ id, me, usual, initial, stale, onNew, dabba, onStatus }: { id: string; me: Me; usual?: Usual; initial: UIMessage[]; stale: number; onNew: () => void; dabba: boolean | null; onStatus: (s: Status) => void }) {
  const [cards, setCards] = useState<{ cmd: Command; said: string; n: number; at: number }[]>([]); // answers from the app itself, shown between messages
  const [cart, setCart] = useState<Cart | null>(null);
  const [hour, setHour] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const refresh = useCallback(() => api<Cart>("/api/cart").then(setCart, () => {}), []);

  const chat = useChat({
    id, messages: initial,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      prepareSendMessagesRequest: ({ messages, id }) => ({ body: { id, text: messages.at(-1)!.parts.map((p) => (p.type === "text" ? p.text : "")).join("") } }),
    }),
    onFinish: ({ message }) => { void refresh(); voice.speak(message.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ")); },
  });
  const busy = chat.status === "submitted" || chat.status === "streaming";
  const say = (t: string) => { 
    if (!t.trim() || busy) return;
    const cmd = readCommand(t);
    if (cmd) run(cmd, t.trim()); else void chat.sendMessage({ text: t.trim() });
  };
  const run = (cmd: Command, said: string) => cmd.kind === "new" ? onNew() : setCards((c) => [...c, { cmd, said, n: Date.now(), at: chat.messages.length }]);
  const voice = useVoice(say);
  useEffect(() => { // what they asked for before signing up
    const t = setTimeout(() => {
      const wish = sessionStorage.getItem(CRAVING);
      if (wish) { sessionStorage.removeItem(CRAVING); say(wish); }
    }, 50); // after mounting has settled, or the request is cancelled with the first mount
    return () => clearTimeout(t);
  }, []);

  const toolsDone = chat.messages.reduce((n, m) => n + m.parts.filter((p) => "state" in p && p.state === "output-available").length, 0);
  useEffect(() => void refresh(), [refresh, toolsDone, stale]);
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0, total = cart?.total ?? 0;
  useEffect(() => onStatus({ count, total, busy }), [count, total, busy, onStatus]);
  useEffect(() => { // friends in a group order change the cart from outside
    const t = setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat.messages, chat.status, cards]);
  useEffect(() => setHour(new Date(Date.now() + 330 * 60_000).getUTCHours()), []);

  const [old] = useState(() => new Set(initial.map((m) => m.id)));
  const placed = chat.messages.flatMap((m) => (old.has(m.id) ? [] : (m.parts as any[]))).filter((p) => p.toolName === "place_order" && p.output?.order_id).at(-1)?.output.order_id as string | undefined;
  const own = (at: number) => cards.filter((c) => c.at === at).map((c) => <Fragment key={c.n}><Said>{c.said}</Said><CommandCard cmd={c.cmd} me={me} onCommand={run} /></Fragment>);

  return (
    <div className={`grid min-h-0 flex-1 max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[minmax(0,1fr)_auto] ${dabba === false ? "" : "md:grid-cols-[minmax(0,1fr)_21rem]"}`}>
      <main className="@container flex min-h-0 min-w-0 flex-col">
        <div className="flex-1 overflow-y-auto"><div className="mx-auto min-h-full max-w-3xl space-y-4 px-5 py-6 max-md:px-4 max-md:py-4">
          {!chat.messages.length && !cards.length && (
            <div className="pt-[8vh] max-md:pt-4">
              <h1 className="font-display text-4xl leading-none font-bold text-balance @xl:text-5xl">What are you hungry for, {me.name.split(" ")[0]}?</h1>
              <p className="mt-3 text-lg text-muted">Say it your way, in English or Hinglish. {me.allergens.length ? `Nothing with ${new Intl.ListFormat("en", { type: "disjunction" }).format(me.allergens.map((a) => a.replace("_", " ")))} gets in.` : ""}</p>
              <div className="mt-7 grid min-h-44 gap-2 @xl:grid-cols-3 @xl:gap-3">
                {hour != null && ideas(hour).map(([t, dish], i) => (
                  <button key={t} style={{ animationDelay: `${i * 70}ms` }} className="card tap lift rise group flex items-center overflow-hidden text-left font-medium @xl:flex-col @xl:items-stretch" onClick={() => say(t)}><span className="grid shrink-0 place-items-center self-stretch p-2 @xl:h-36 @xl:p-0" style={{ background: tint(dish) }}><Dish name={dish} className="plate plate-in size-14 @xl:size-28" /></span><span className="px-3.5 py-2.5 leading-snug @xl:py-3.5">{t}</span></button>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button className="btn-quiet" onClick={() => say(`Surprise me with your best rated dish under ${rupees(Math.min(me.budget ?? 400, 1500))}`)}>Surprise me</button>
                {usual && <button className="btn-quiet text-left" onClick={() => say("My usual, please")}>My usual: {usual.name}, {usual.restaurant}</button>}
              </div>
            </div>
          )}
          {chat.messages.map((m, i) => <Fragment key={m.id}>{own(i)}<Message m={m} last={i === chat.messages.length - 1} busy={busy} fresh={!old.has(m.id)} cart={cart?.items} onSay={say} /></Fragment>)}
          {own(chat.messages.length)}
          {busy && <p role="status" className="flex items-center gap-2 text-muted"><GenieArt mood="thinking" className="cooking size-9 text-rani" /><span className="shimmer">Genie is working</span></p>}
          {chat.error && <p role="alert" className="text-chilli">{chat.error.message.startsWith("{") ? "That did not go through. Please try again." : chat.error.message}</p>}
          <div ref={end} />
        </div></div>
        <Composer voice={voice} busy={busy} onSend={say} />
      </main>
      <CartPanel shown={dabba} cart={cart} busy={busy} placed={placed} onChange={refresh} onSay={say} />
    </div>
  );
}

/** The cart is a dabba: one tier per dish. When the order goes through, the lid shuts and it leaves. */
function CartPanel({ shown, cart: now, busy: working, placed, onChange, onSay }: { shown: boolean | null; cart: Cart | null; busy: boolean; placed?: string; onChange: () => Promise<void>; onSay: (t: string) => void }) {
  const [note, setNote] = useState("");
  const [leaving, setLeaving] = useState(false);
  const packed = useRef<Cart | null>(null);
  useEffect(() => { if (now?.items.length) packed.current = now; }, [now]);
  useEffect(() => {
    if (!placed) return;
    setLeaving(true); setNote("");
    const t = setTimeout(() => { setLeaving(false); packed.current = null; }, 1900);
    return () => clearTimeout(t);
  }, [placed]);
  const had = useRef<Set<string> | null>(null), worked = useRef(0);
  useEffect(() => { if (working) worked.current = Date.now(); }, [working]);
  useLayoutEffect(() => { // what Genie just added flies in from the chat
    if (!now) return;
    const before = had.current;
    had.current = new Set(now.items.map((i) => i.dish_id));
    if (before && (working || Date.now() - worked.current < 2500)) now.items.filter((i) => !before.has(i.dish_id)).forEach((i, n) => fly(i.dish_id, n));
  }, [now]);
  const cart = leaving && packed.current ? packed.current : now, busy = working || leaving;
  const full = Boolean(cart?.items.length);
  const set = (dish_id: string, quantity: number) => api("/api/cart", "PATCH", { dish_id, quantity }).then(() => { setNote(""); return onChange(); }, (e) => setNote(e.message));
  return (
    <aside id="dabba" aria-label="Cart" className={`${shown == null ? "max-md:hidden" : shown ? "" : "hidden"} slide-in-right max-h-full overflow-x-clip overflow-y-auto border-l border-line bg-mist p-5 max-md:max-h-[52dvh] max-md:border-t max-md:border-l-0 max-md:px-4 max-md:py-3`}>
      <div>
        <div className={`dabba ${leaving ? "leaving" : ""}`}>
          <Lid ajar={full && !leaving} />
          <span aria-hidden className="clip left-0.5" /><span aria-hidden className="clip right-0.5" />
          {!full && <div className="tier py-8! text-center"><h2 className="font-display text-xl font-bold">Your dabba is empty</h2><p className="text-sm text-muted">Each dish you ask for becomes a tier.</p></div>}
          {full && <h2 className="tier font-display text-xl font-bold">{cart!.restaurant!.name}</h2>}
          {full && cart!.items.map((i) => {
            const by = cart!.added.filter((a) => a.name === i.name);
            return (
              <div key={i.dish_id} data-tier={i.dish_id} className="tier drop">
                <div className="flex items-center gap-3"><Dish name={i.name} className="plate size-16" /><div className="min-w-0 flex-1">
                <div className="flex gap-2 leading-snug font-semibold"><VegMark type={i.veg_type} /><p>{i.name}</p></div>
                {by.length > 0 && <p className="text-sm text-muted">{by.map((a) => `${a.quantity} from ${a.added_by}`).join(", ")}</p>}
                <div className="mt-1.5 flex items-center gap-2">
                  <button className="round tap" disabled={busy} onClick={() => set(i.dish_id, i.quantity - 1)} aria-label={`One less ${i.name}`}>−</button>
                  <span key={i.quantity} className="bump min-w-5 text-center text-lg font-bold tabular-nums">{i.quantity}</span>
                  <button className="round tap" disabled={busy} onClick={() => set(i.dish_id, i.quantity + 1)} aria-label={`One more ${i.name}`}>+</button>
                  <span className="ml-auto font-semibold tabular-nums">{rupees(i.line_total)}</span>
                </div>
                </div></div>
              </div>
            );
          })}
        </div>
        {full && !leaving && (
          <div className="mt-5 px-3 max-md:px-1">
            <div className="flex items-baseline justify-between font-display text-2xl font-bold"><span>Total</span><span key={cart!.total} className="bump tabular-nums">{rupees(cart!.total)}</span></div>
            <p className="text-muted">With you in about {cart!.eta_minutes} min</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn" disabled={busy} onClick={() => onSay("Show me the preview for my cart")}>Review order</button>
              <button className="btn-quiet bg-white!" onClick={() => onSay("Invite friends")}>Invite friends</button>
            </div>
          </div>
        )}
      </div>
      {note && <p role="status" className="mt-3 px-4 text-sm font-medium break-all">{note}</p>}
    </aside>
  );
}
