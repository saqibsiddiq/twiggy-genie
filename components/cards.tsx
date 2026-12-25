"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DIET_NAMES, allergenName, isEmail, readAnswer, type Command, type Details, type Field } from "@/lib/onboard";
import { api, rupees, type Me } from "./api";
import { Picker } from "./picker";

const FIELDS: [Exclude<Field, "name">, string][] = [["diet", "Diet"], ["allergens", "Allergies"], ["city", "City"], ["address", "Address"], ["budget", "Budget"]];
const box = "card rise max-w-md overflow-hidden";

/** What the app itself answers in the chat. Only a person's own tap or words open these; the model cannot. */
export function CommandCard({ cmd, me, onCommand }: { cmd: Command; me: Me; onCommand: (c: Command, said: string) => void }) {
  switch (cmd.kind) {
    case "profile": return <ProfileCard me={me} cmd={cmd} onCommand={onCommand} />;
    case "invite": return <Invite />;
    case "connect": return <Connect />;
    case "save": return me.email ? <p>Your account is saved. You log in with {me.email}.</p> : <Save onCommand={onCommand} />;
    case "login": return <LogIn me={me} />;
    case "logout": return <LogOut me={me} onCommand={onCommand} />;
    default: return null;
  }
}

function ProfileCard({ me, cmd, onCommand }: { me: Me; cmd: Extract<Command, { kind: "profile" }>; onCommand: (c: Command, said: string) => void }) {
  const router = useRouter();
  const [field, setField] = useState(cmd.field);
  const [text, setText] = useState(cmd.value ?? "");
  const [moved, setMoved] = useState<Partial<Details>>({}); // a new city waits for its address
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const show = { diet: DIET_NAMES[me.diet as Details["diet"]], allergens: me.allergens.length ? me.allergens.map(allergenName).join(", ") : "None", city: me.city, address: me.address, budget: me.budget ? `${rupees(me.budget)} an order` : "Not set" };
  async function save(answer: string) {
    const r = readAnswer(field!, answer);
    if ("again" in r) return setNote(r.again);
    // Going vegan adds to the allergies already saved. It never replaces them.
    const change = { ...moved, ...r.ok, ...(field === "diet" && r.ok.allergens ? { allergens: [...new Set([...me.allergens, ...r.ok.allergens])] } : {}) };
    if (field === "city" && r.ok.city !== me.city) { setMoved(change); setField("address"); setText(""); return setNote(`What’s your address in ${r.ok.city}?`); }
    setBusy(true);
    try {
      await api("/api/me", "PUT", { diet: me.diet, allergens: me.allergens, city: me.city, address: me.address, budget: me.budget, ...change });
      setNote(r.note ?? "Saved. I’ll use this from now on."); setField(undefined); setText(""); setMoved({}); router.refresh();
    } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  }
  return (
    <section aria-label="Your profile" className={box}>
      <h3 className="px-4 pt-4 pb-2 font-display text-xl font-bold">What I know about you, {me.name.split(" ")[0]}</h3>
      <ul>
        {FIELDS.map(([f, label]) => (
          <li key={f} className="border-b border-line px-4 py-2.5">
            <div className="flex items-start justify-between gap-3"><p className="min-w-0 break-words"><span className="block text-sm text-muted">{label}</span><span className="font-semibold">{show[f]}</span></p>
              <button className="text-sm text-rani underline" onClick={() => { setField(field === f ? undefined : f); setText(""); setNote(""); setMoved({}); }}>{field === f ? "Close" : "Change"}</button></div>
            {field === f && (
              <div className="mt-2 space-y-2">
                <Picker field={f} selected={f === "allergens" ? me.allergens : []} onPick={(a) => void save(a)} />
                {f !== "diet" && f !== "city" && f !== "allergens" && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(text); }}><input className="field min-w-0" autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label={`New ${label.toLowerCase()}`} placeholder={f === "address" ? "Flat, street, area" : "Amount in ₹"} maxLength={200} /><button className="btn" disabled={busy || !text.trim()}>Save</button></form>}
                {f === "allergens" && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save([...me.allergens.map(allergenName), text].join(", ")); }}><input className="field min-w-0" value={text} onChange={(e) => setText(e.target.value)} aria-label="Add another allergy" placeholder="Something else, like sesame" maxLength={80} /><button className="btn" disabled={busy || !text.trim()}>Add</button></form>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {note && <p role="status" className="px-4 pt-3 font-medium">{note}</p>}
      <div className="flex flex-wrap gap-2 p-4">
        {!me.email && <><button className="btn" onClick={() => onCommand({ kind: "login" }, "Log in")}>Log in</button><button className="btn-quiet" onClick={() => onCommand({ kind: "save" }, "Save my account")}>Save as a new account</button></>}
        <button className="btn-quiet" onClick={() => onCommand({ kind: "logout" }, "Log out")}>Log out</button>
      </div>
    </section>
  );
}

/** Email and password go straight to the server. They are never chat messages, so no model or chat history holds them. */
function Save({ onCommand }: { onCommand: (c: Command, said: string) => void }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [done, setDone] = useState("");
  if (done) return <p>Saved. Next time, log in with {done}. Your orders and dabba stay as they are.</p>;
  return (
    <form className={`${box} space-y-3 p-4`} onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget), email = String(f.get("email"));
      if (!isEmail(email)) return setNote("That doesn’t look like an email address.");
      api("/api/auth/save", "POST", { email, password: f.get("password") }).then(() => { setDone(email); router.refresh(); }, (x) => setNote(x.message));
    }}>
      <p>Add an email and password, so you can come back to your orders. No AI ever sees them.</p>
      <label className="block font-semibold">Email<input className="field mt-1" name="email" type="email" required autoComplete="username" /></label>
      <label className="block font-semibold">Password<input className="field mt-1" name="password" type="password" required minLength={8} maxLength={200} autoComplete="new-password" placeholder="At least 8 characters" /></label>
      {note && <p role="alert" className="text-chilli">{note}</p>}
      <div className="flex flex-wrap gap-2"><button className="btn">Save my account</button><button type="button" className="btn-quiet" onClick={() => onCommand({ kind: "login" }, "I already have an account")}>I already have an account</button></div>
    </form>
  );
}

/** Swaps the guest session for the person's own account. Like Save, this never passes through the chat or a model. */
function LogIn({ me }: { me: Me }) {
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  return (
    <form aria-label="Log in" className={`${box} space-y-3 p-4`} onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setBusy(true); setNote("");
      api("/api/auth/login", "POST", { email: f.get("email"), password: f.get("password") }).then(() => location.reload(), (x) => { setNote(x.message); setBusy(false); });
    }}>
      <p>{me.email ? `You’re logged in as ${me.email}. You can switch to another account here.` : "Welcome back! Log in and I’ll bring up your own chat, dabba and orders. What’s in this guest dabba stays behind."}</p>
      <label className="block font-semibold">Email<input className="field mt-1" name="email" type="email" required autoFocus autoComplete="username" /></label>
      <label className="block font-semibold">Password<input className="field mt-1" name="password" type="password" required maxLength={200} autoComplete="current-password" /></label>
      {note && <p role="alert" className="text-chilli">{note}</p>}
      <button className="btn" disabled={busy}>{busy ? "Logging in" : "Log in"}</button>
    </form>
  );
}

function Invite() {
  const [url, setUrl] = useState(""), [note, setNote] = useState("Making your link");
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    api<{ code: string }>("/api/group", "POST").then(({ code }) => { setUrl(`${location.origin}/g/${code}`); setNote("Send this to your friends. What they pick drops into your dabba, and only you can place the order."); }, (e) => setNote(e.message));
  }, []);
  return (
    <section aria-label="Invite friends" className={`${box} p-4`}>
      <p>{note}</p>
      {url && <><p className="my-3 rounded-xl bg-mist px-3 py-2 font-semibold break-all">{url}</p><button className="btn" onClick={(e) => { const b = e.currentTarget; navigator.clipboard.writeText(url).then(() => { b.textContent = "Copied"; }, () => setNote("Copy the link below by hand.")); }}>Copy link</button></>}
    </section>
  );
}

/** Where each app keeps its MCP settings, and the shape it expects. */
const APPS: { name: string; where: string; then: string; config: (url: string, auth: string) => unknown }[] = [
  { name: "Claude Desktop", where: "claude_desktop_config.json", then: "restart Claude", config: (url, auth) => ({ mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${TWIGGY_AUTH}"], env: { TWIGGY_AUTH: auth } } } }) },
  { name: "Cursor", where: "~/.cursor/mcp.json", then: "restart Cursor", config: (url, auth) => ({ mcpServers: { twiggy: { url, headers: { Authorization: auth } } } }) },
  { name: "VS Code", where: ".vscode/mcp.json", then: "press Start above the server’s name", config: (url, auth) => ({ servers: { twiggy: { type: "http", url, headers: { Authorization: auth } } } }) },
  { name: "Gemini CLI", where: "~/.gemini/settings.json", then: "restart Gemini CLI", config: (url, auth) => ({ mcpServers: { twiggy: { httpUrl: url, headers: { Authorization: auth } } } }) },
  { name: "Codex", where: "~/.codex/config.toml", then: "restart Codex", config: (url, auth) => `[mcp_servers.twiggy]\nurl = "${url}"\nhttp_headers = { Authorization = "${auth}" }` },
];
const OTHER = "Another app";
const asText = (config: unknown) => typeof config === "string" ? config : JSON.stringify(config, null, 2);

function Connect() {
  const [token, setToken] = useState(""), [error, setError] = useState(""), [pick, setPick] = useState(APPS[0]!.name), [copied, setCopied] = useState(false);
  const app = APPS.find((a) => a.name === pick), url = token && `${location.origin}/mcp`, auth = `Bearer ${token}`;
  const text = !token ? "" : app ? asText(app.config(url, auth)) : `Address: ${url}\nHeader: Authorization: ${auth}`;
  return (
    <section aria-label="Order from other AI apps" className={`${box} p-4`}>
      <p>Order from the AI app you already use. The same rules protect you there: your diet, your allergies, and a yes before every order.</p>
      <div role="group" aria-label="Your app" className="mt-3 flex flex-wrap gap-2">
        {[...APPS.map((a) => a.name), OTHER].map((n) => <button key={n} aria-pressed={n === pick} className={`btn-quiet ${n === pick ? "bg-ink! text-white" : ""}`} onClick={() => { setPick(n); setCopied(false); }}>{n}</button>)}
      </div>
      {!token ? (
        <><p className="mt-3 text-sm text-muted">This makes a private token that lasts 90 days. Treat it like a password.</p>
          <button className="btn mt-3" onClick={() => api<{ token: string }>("/api/mcp-token", "POST").then((r) => setToken(r.token), (e) => setError(e.message))}>Create token</button></>
      ) : (
        <>
          <p className="mt-3 text-sm">{app ? <>Add this to <code>{app.where}</code>, then {app.then}. The token is shown only once.</> : "Any app that supports MCP over HTTP with a header can use these. The token is shown only once."}</p>
          <pre className="my-2 max-h-64 overflow-auto rounded-lg bg-ink p-3 text-xs text-white">{text}</pre>
          <button className="btn-quiet" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setError("Copy the text above by hand."))}>{copied ? "Copied" : "Copy"}</button>
        </>
      )}
      {pick === OTHER && <p className="mt-3 text-sm text-muted">ChatGPT’s website can’t connect yet. It needs a sign-in method called OAuth, and Twiggy uses tokens.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-chilli">{error}</p>}
    </section>
  );
}

function LogOut({ me, onCommand }: { me: Me; onCommand: (c: Command, said: string) => void }) {
  return (
    <section aria-label="Log out" className={`${box} p-4`}>
      <p>{me.email ? "Log out of Genie on this device?" : "You haven’t saved this account. If you log out, you can’t get back to your orders."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {!me.email && <button className="btn" onClick={() => onCommand({ kind: "save" }, "Save my account")}>Save my account first</button>}
        <button className={me.email ? "btn" : "btn-quiet"} onClick={() => api("/api/auth/logout", "POST").then(() => location.reload())}>Log out</button>
      </div>
    </section>
  );
}
