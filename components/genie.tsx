"use client";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, rupees, type Me } from "./api";
import { Dialog, VegMark } from "./bits";
import { Message } from "./messages";
import { ProfileFields, readProfile } from "./profile-fields";
import { useVoice } from "./voice";

type Cart = { restaurant: { name: string } | null; items: { dish_id: string; name: string; quantity: number; line_total: number; veg_type: string }[]; total: number; eta_minutes: number | null; added: { name: string; quantity: number; added_by: string }[] };

/** Suggestions follow the clock in India. */
function ideas(hour: number) {
  if (hour < 11) return ["A light breakfast under ₹250", "Something quick, within 25 minutes", "My usual"];
  if (hour < 16) return ["A filling lunch under ₹300", "Something healthy for lunch", "My usual"];
  if (hour < 19) return ["An evening snack under ₹200", "Kuch teekha khila do", "Something light for two"];
  return ["Something spicy under ₹300 in 40 minutes", "Dinner for two under ₹600", "Kuch halka, not spicy"];
}

export function Genie({ me, chatId, initial }: { me: Me; chatId: string; initial: UIMessage[] }) {
  const [id, setId] = useState(chatId);
  const [seed, setSeed] = useState(initial);
  const [dialog, setDialog] = useState<"profile" | "connect" | null>(null);
  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col px-4">
      <header className="flex flex-wrap items-center justify-between gap-2 py-3">
        <p className="font-display text-xl font-bold text-leaf">Genie <span className="font-medium text-muted">by Twiggy</span></p>
        <nav className="flex flex-wrap gap-2">
          <button className="btn-quiet" onClick={() => { setSeed([]); setId(crypto.randomUUID()); }}>New chat</button>
          <button className="btn-quiet" onClick={() => setDialog("connect")}>Use in Claude</button>
          <button className="btn-quiet" onClick={() => setDialog("profile")}>Profile</button>
          <button className="btn-quiet" onClick={() => api("/api/auth/logout", "POST").then(() => location.reload())}>Log out</button>
        </nav>
      </header>
      <Chat key={id} id={id} me={me} initial={seed} />
      {dialog === "profile" && <ProfileDialog me={me} onClose={() => setDialog(null)} />}
      {dialog === "connect" && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function Chat({ id, me, initial }: { id: string; me: Me; initial: UIMessage[] }) {
  const [text, setText] = useState("");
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
  const say = (t: string) => { if (t.trim() && !busy) { void chat.sendMessage({ text: t.trim() }); setText(""); } };
  const voice = useVoice(say);

  const toolsDone = chat.messages.reduce((n, m) => n + m.parts.filter((p) => "state" in p && p.state === "output-available").length, 0);
  useEffect(() => void refresh(), [refresh, toolsDone]);
  useEffect(() => { // friends in a group order change the cart from outside
    const t = setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat.messages, chat.status]);
  useEffect(() => setHour(new Date(Date.now() + 330 * 60_000).getUTCHours()), []);

  return (
    <div className="grid min-h-0 flex-1 gap-4 pb-4 max-md:grid-rows-[1fr_auto] md:grid-cols-[1fr_20rem]">
      <main className="flex min-h-0 flex-col rounded-2xl border border-line bg-white/60">
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {!chat.messages.length && (
            <div className="pt-8">
              <h1 className="font-display text-3xl font-bold text-balance">What are you hungry for, {me.name.split(" ")[0]}?</h1>
              <p className="mt-2 text-muted">Genie keeps to your {me.diet === "nonveg" ? "" : `${me.diet} `}profile{me.allergens.length ? ` and never adds ${me.allergens.map((a) => a.replace("_", " ")).join(", ")}` : ""}. English or Hinglish both work.</p>
              <div className="mt-5 flex min-h-10 flex-wrap gap-2">{hour != null && ideas(hour).map((t) => <button key={t} className="btn-quiet" onClick={() => say(t)}>{t}</button>)}</div>
            </div>
          )}
          {chat.messages.map((m, i) => <Message key={m.id} m={m} last={i === chat.messages.length - 1} busy={busy} onSay={say} />)}
          {busy && <p role="status" className="pulse text-muted">Genie is working</p>}
          {chat.error && <p role="alert" className="text-chilli">{chat.error.message.startsWith("{") ? "That did not go through. Please try again." : chat.error.message}</p>}
          <div ref={end} />
        </div>
        <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); say(text); }}>
          <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Something spicy under ₹300" aria-label="Message to Genie" maxLength={1000} />
          {voice.supported && <button type="button" className={`btn-quiet ${voice.listening ? "pulse border-chilli! text-chilli" : ""}`} onClick={voice.listen} aria-pressed={voice.listening}>{voice.listening ? "Listening" : "Speak"}</button>}
          {voice.speaks && <button type="button" className="btn-quiet" onClick={voice.toggleSpeaks}>Mute</button>}
          <button className="btn" disabled={busy || !text.trim()}>Send</button>
        </form>
      </main>
      <CartPanel cart={cart} busy={busy} onChange={refresh} onSay={say} />
    </div>
  );
}

function CartPanel({ cart, busy, onChange, onSay }: { cart: Cart | null; busy: boolean; onChange: () => Promise<void>; onSay: (t: string) => void }) {
  const [note, setNote] = useState("");
  const set = (dish_id: string, quantity: number) => api("/api/cart", "PATCH", { dish_id, quantity }).then(() => { setNote(""); return onChange(); }, (e) => setNote(e.message));
  async function share() {
    try {
      const { code } = await api<{ code: string }>("/api/group", "POST");
      const url = `${location.origin}/g/${code}`;
      await navigator.clipboard.writeText(url).then(() => setNote(`Link copied: ${url}`), () => setNote(url));
    } catch (e) { setNote((e as Error).message); }
  }
  return (
    <aside aria-label="Cart" className="flex max-h-full flex-col self-start overflow-y-auto rounded-2xl border border-line bg-white p-4 max-md:max-h-56 max-md:self-stretch">
      <h2 className="font-display text-lg font-semibold">{cart?.restaurant ? cart.restaurant.name : "Your cart"}</h2>
      {!cart?.items.length ? <p className="mt-1 text-sm text-muted">Empty. Ask Genie for something and it shows up here.</p> : (
        <>
          <ul className="mt-3 space-y-3">
            {cart.items.map((i) => {
              const by = cart.added.filter((a) => a.name === i.name);
              return (
                <li key={i.dish_id} className="flex gap-2">
                  <VegMark type={i.veg_type} />
                  <div className="min-w-0 flex-1">
                    <p>{i.name}</p>
                    {by.length > 0 && <p className="text-xs text-muted">{by.map((a) => `${a.quantity} from ${a.added_by}`).join(", ")}</p>}
                    <div className="mt-1 flex items-center gap-2 text-sm">
                      <button className="btn-quiet px-2! py-0!" disabled={busy} onClick={() => set(i.dish_id, i.quantity - 1)} aria-label={`One less ${i.name}`}>−</button>
                      <span className="tabular-nums">{i.quantity}</span>
                      <button className="btn-quiet px-2! py-0!" disabled={busy} onClick={() => set(i.dish_id, i.quantity + 1)} aria-label={`One more ${i.name}`}>+</button>
                    </div>
                  </div>
                  <span className="tabular-nums">{rupees(i.line_total)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex justify-between border-t border-dashed border-line pt-3 font-semibold"><span>Total</span><span className="tabular-nums">{rupees(cart.total)}</span></div>
          <p className="text-sm text-muted">About {cart.eta_minutes} min</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn" disabled={busy} onClick={() => onSay("Show me the preview for my cart")}>Review order</button>
            <button className="btn-quiet" onClick={share}>Invite friends</button>
          </div>
        </>
      )}
      {note && <p role="status" className="mt-3 text-sm break-all text-muted">{note}</p>}
    </aside>
  );
}

function ProfileDialog({ me, onClose }: { me: Me; onClose: () => void }) {
  const [error, setError] = useState("");
  return (
    <Dialog title="Your profile" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); api("/api/me", "PUT", readProfile(new FormData(e.currentTarget))).then(() => location.reload(), (x) => setError(x.message)); }}>
        <ProfileFields me={me} />
        {error && <p role="alert" className="text-sm text-chilli">{error}</p>}
        <button className="btn">Save profile</button>
      </form>
    </Dialog>
  );
}

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const config = token && JSON.stringify({ mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", `${location.origin}/mcp`, "--header", "Authorization:${TWIGGY_AUTH}"], env: { TWIGGY_AUTH: `Bearer ${token}` } } } }, null, 2);
  return (
    <Dialog title="Order from Claude" onClose={onClose}>
      <p className="text-muted">Claude Desktop and other MCP apps can order for you with the same rules. This creates a token that lasts 90 days. Treat it like a password.</p>
      {!token ? <button className="btn mt-4" onClick={() => api<{ token: string }>("/api/mcp-token", "POST").then((r) => setToken(r.token), (e) => setError(e.message))}>Create token</button> : (
        <>
          <p className="mt-4 text-sm">Paste this into <code>claude_desktop_config.json</code>, then restart Claude. It is shown only once.</p>
          <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-ink p-3 text-xs text-white">{config}</pre>
          <button className="btn-quiet mt-2" onClick={() => navigator.clipboard.writeText(config)}>Copy</button>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-chilli">{error}</p>}
    </Dialog>
  );
}
