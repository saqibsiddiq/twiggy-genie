"use client";
import { useEffect, useRef, useState } from "react";
import { DIET_NAMES, allergenName, isEmail, readAnswer, type Details, type Field } from "@/lib/onboard";
import { api, rupees } from "./api";
import { GenieArt, Lid } from "./art";
import { Composer, Said } from "./composer";
import { Table } from "./dish";
import { Picker } from "./picker";
import { useVoice } from "./voice";

type Step = "start" | Field | "check" | "email" | "password" | "login-email" | "login-password";
type Line = { from: "genie" | "you"; text: string };
const ORDER: Field[] = ["name", "diet", "allergens", "city", "address", "budget"];
const ASK: Record<Exclude<Step, "start">, (d: Partial<Details>) => string> = {
  name: () => "What should I call you?",
  diet: (d) => `Good to meet you, ${d.name}! What do you eat?`,
  allergens: () => "Is there anything you’re allergic to? I’ll never let it into your dabba.",
  city: () => "Which city are you in?",
  address: (d) => `Where in ${d.city} should the food come?`,
  budget: () => "What do you usually spend on an order? Above that, I’ll ask you twice.",
  check: (d) => `Here’s what I’ll remember, ${d.name}. Tap anything to change it.`,
  email: () => "What’s your email? You’ll log in with it next time.",
  password: () => "Now choose a password, at least 8 characters. It’s hidden, and no AI ever sees it.",
  "login-email": () => "Welcome back! What’s your email?",
  "login-password": () => "And your password? It’s hidden, and no AI ever sees it.",
};
/** What the visitor asked for before we knew them. Genie answers it as soon as they are in. */
export const CRAVING = "genie-craving";

/** Sign-up and login as a conversation. Every answer is read by lib/onboard.ts, not by a model. */
export function Welcome() {
  const [step, setStep] = useState<Step>("start");
  const [lines, setLines] = useState<Line[]>([{ from: "genie", text: "Hi, I’m Genie. Tell me what you’re hungry for, or start with one of these." }]);
  const [d, setD] = useState<Partial<Details>>({});
  const [email, setEmail] = useState("");
  const [fixing, setFixing] = useState(false); // changing one answer from the summary
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const voice = useVoice((t) => answer(t));
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [lines, step]);

  const add = (...more: Line[]) => setLines((l) => [...l, ...more]);
  const genie = (text: string) => { add({ from: "genie", text }); voice.speak(text); };
  const go = (next: Step, details = d, lead = "") => { setStep(next); genie(lead + (next === "start" ? "What would you like to do?" : ASK[next](details))); };

  async function enter(path: string, body?: unknown, retry: Step = "start") {
    setBusy(true);
    try { await api(path, "POST", body); location.reload(); } catch (e) {
      setBusy(false);
      const why = (e as Error).message;
      if (retry === "start") genie(why);
      else go(retry, d, `${why} `);
    }
  }
  const choose = (said: string, act: () => void) => { add({ from: "you", text: said }); act(); };

  function answer(raw: string) {
    if (busy) return;
    const t = raw.trim();
    const secret = step === "password" || step === "login-password";
    add({ from: "you", text: secret ? "••••••••" : t });
    if (!secret && step !== "start" && step !== "name" && step !== "address" && /^(?:back|go back|start over|cancel)$/i.test(t)) return step === "email" ? go("check") : go("start");
    switch (step) {
      case "start":
        if (/^(?:log ?in|sign ?in|i have an account|i already have an account)\b/i.test(t)) return go("login-email");
        if (/^(?:hi|hey|hello|namaste|yes|start|sign ?up|i['’]?m new|new here|create (?:an )?account)\b[ !.]*$/i.test(t)) return go("name");
        sessionStorage.setItem(CRAVING, t);
        return go("name", d, "I’m on it. A few quick questions first, so I only pick food that’s safe for you. ");
      case "check":
        if (/^(?:yes|yeah|ok|okay|looks good|correct|haan|skip|order|let['’]?s order)\b/i.test(t)) return void enter("/api/auth/demo", d);
        if (/\b(?:save|account|password|email)\b/i.test(t)) return go("email");
        return genie("Tap a line above to change it, or press “Start ordering”.");
      case "email":
      case "login-email":
        if (!isEmail(t)) return genie("That doesn’t look like an email address. Could you check it?");
        setEmail(t);
        return go(step === "email" ? "password" : "login-password");
      case "password":
        if (raw.length < 8) return genie("That’s a bit short. It needs at least 8 characters.");
        return void enter("/api/auth/signup", { ...d, email, password: raw }, "email");
      case "login-password": return void enter("/api/auth/login", { email, password: raw }, "login-email");
      default: {
        const r = readAnswer(step, t);
        if ("again" in r) return genie(r.again);
        // Being vegan also rules out dairy and egg, so later answers add to those.
        const vegan = step === "allergens" && !fixing ? (d.allergens ?? []) : [];
        const next = { ...d, ...r.ok, ...(step === "allergens" ? { allergens: [...new Set([...vegan, ...r.ok.allergens!])] } : {}) };
        setD(next);
        const lead = r.note ? `${r.note} ` : "";
        if (fixing && step !== "city") { setFixing(false); return go("check", next, lead); }
        go(ORDER[ORDER.indexOf(step) + 1] ?? "check", next, lead);
      }
    }
  }

  const field = ORDER.find((f) => f === step);
  const show = (f: Field) => f === "diet" ? DIET_NAMES[d.diet!] : f === "allergens" ? (d.allergens!.length ? `Never ${d.allergens!.map(allergenName).join(", ")}` : "No allergies") : f === "budget" ? (d.budget ? `${rupees(d.budget)} an order` : "No budget") : d[f];
  return (
    <div className="grid h-dvh max-md:grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_minmax(23rem,38%)]">
      <main className="flex min-h-0 flex-col">
        <p className="flex items-center gap-1.5 px-5 py-2.5 font-display text-2xl font-bold text-rani max-md:px-3"><GenieArt mood={busy ? "thinking" : "idle"} className="size-8" />Genie</p>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto"><div className="mx-auto max-w-3xl space-y-4 px-5 py-4 max-md:px-4">
            {step === "start" && <Table className="mb-5 h-44 rounded-3xl md:hidden [&>*]:w-44! [&>*]:top-3! [&>*]:bottom-auto! [&>*:nth-child(1)]:left-[-10%]! [&>*:nth-child(2)]:left-[34%]! [&>*:nth-child(3)]:left-[76%]! [&>*:nth-child(n+4)]:hidden" />}
            <h1 className={`font-display leading-none font-bold text-balance ${step === "start" ? "text-6xl max-md:text-4xl md:pt-[9vh]" : "text-3xl"}`}>Ask for dinner the way you’d ask a friend.</h1>
            <div aria-live="polite" className="space-y-3">
              {lines.map((l, i) => l.from === "you" ? <Said key={i}>{l.text}</Said> : <p key={i} className="rise max-w-[90%] text-lg">{l.text}</p>)}
            </div>
            {!busy && step === "start" && (
              <div className="rise">
                <div className="flex flex-wrap gap-2">
                  <button className="btn" onClick={() => choose("Try it now", () => void enter("/api/auth/demo"))}>Try it now, no account needed</button>
                  <button className="btn-quiet" onClick={() => choose("I’m new here", () => go("name"))}>I’m new, set me up</button>
                  <button className="btn-quiet" onClick={() => choose("I have an account", () => go("login-email"))}>I have an account</button>
                </div>
                <p className="mt-3 max-w-lg text-sm text-muted">“Try it now” uses a sample person in Mumbai: vegetarian, peanut allergy, ₹500 budget. This is a demo, so no real food is delivered.</p>
              </div>
            )}
            {!busy && field && <Picker key={`${field}${lines.length}`} field={field} selected={field === "allergens" ? d.allergens : []} onPick={answer} />}
            {!busy && step === "check" && (
              <div className="rise max-w-md">
                <ul className="card overflow-hidden">
                  {ORDER.map((f) => <li key={f} className="border-b border-line last:border-0"><button className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-mist" onClick={() => choose(`Change ${f === "allergens" ? "allergies" : f}`, () => { setFixing(true); go(f); })}><span className="min-w-0 font-semibold break-words">{show(f)}</span><span className="text-sm text-rani underline">Change</span></button></li>)}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className="btn" onClick={() => choose("Start ordering", () => void enter("/api/auth/demo", d))}>Start ordering</button>
                  <button className="btn-quiet" onClick={() => choose("Save it with a password", () => go("email"))}>Save it with a password</button>
                </div>
              </div>
            )}
            {!busy && /email|password/.test(step) && <button className="text-sm text-rani underline" onClick={() => choose("Go back", () => go(step === "email" || step === "password" ? "check" : "start"))}>Go back</button>}
            {busy && <p role="status" className="pulse text-muted">One moment</p>}
            <div ref={end} />
          </div></div>
          <Composer voice={voice} busy={busy} onSend={answer} placeholder={step === "start" ? "Something spicy under ₹300" : step.includes("password") ? "Password" : step.includes("email") ? "Email" : "Type your answer"}
            kind={step === "password" ? "new-password" : step === "login-password" ? "password" : step.includes("email") ? "email" : "text"} />
        </div>
      </main>
      <Learned d={d} show={show} />
    </div>
  );
}

/** Each answer becomes a tier, which is also how the cart works a minute later. */
function Learned({ d, show }: { d: Partial<Details>; show: (f: Field) => React.ReactNode }) {
  const known = ORDER.filter((f) => d[f] !== undefined);
  if (!known.length) return <Table className="max-md:hidden" />;
  return (
    <aside aria-hidden className="overflow-y-auto border-l border-line bg-mist px-8 pt-20 max-md:hidden">
      <div className="dabba mx-auto max-w-sm">
        <Lid ajar />
        <span className="clip left-0.5" /><span className="clip right-0.5" />
        {known.map((f) => <div key={f} className="tier drop truncate font-medium">{show(f)}</div>)}
      </div>
    </aside>
  );
}
