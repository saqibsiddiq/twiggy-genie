"use client";
import { useEffect, useRef, useState } from "react";
import { pickVoice, spoken } from "@/lib/speech";

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser's site settings, then tap the microphone again.",
  "service-not-allowed": "This browser does not allow speech recognition here. Chrome, Edge and Safari do.",
  "audio-capture": "No microphone was found.", network: "Speech recognition needs an internet connection.",
};
/** How long a person may pause to think before the words are sent. */
export const PAUSE_MS = 4000;
const NOTHING_SAID_MS = 15_000;
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

function browserSpeak(text: string) {
  if (!window.speechSynthesis) return;
  const voice = pickVoice(speechSynthesis.getVoices(), text);
  for (const sentence of spoken(text)) {
    const u = new SpeechSynthesisUtterance(sentence);
    u.lang = voice?.lang.replace("_", "-") ?? "en-IN";
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }
}

/**
 * Speech in uses the browser's Web Speech API. Speech out is made on the server, so Genie has the same Indian voice everywhere;
 * the browser's own voice only steps in when the server has none to give.
 * Browsers stop listening at the first short pause, so this starts them again and decides by itself when the person is done.
 */
export function useVoice(onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const [heard, setHeard] = useState(""); // the words so far, shown while the person is still talking
  const [speaks, setSpeaks] = useState(false);
  const rec = useRef<any>(null);
  const on = useRef(false); // the person still has the floor, whatever the browser thinks
  const words = useRef({ before: "", now: "" }); // from earlier rounds, and from the current one
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const player = useRef<HTMLAudioElement>(null);
  const said = useRef(0); // counts replies and interruptions, so a late one stays quiet
  const cb = useRef(onText);
  useEffect(() => { cb.current = onText; });

  const all = () => `${words.current.before} ${words.current.now}`.trim();
  const close = () => { on.current = false; clearTimeout(timer.current); setListening(false); setHeard(""); };
  const finish = () => {
    if (!on.current) return;
    const text = all();
    close();
    rec.current?.stop();
    if (text) cb.current(text); else setProblem("I did not hear anything. Tap the microphone and try again.");
  };
  const quiet = () => { said.current++; player.current?.pause(); window.speechSynthesis?.cancel(); };
  const wait = (ms: number) => { clearTimeout(timer.current); timer.current = setTimeout(finish, ms); };

  useEffect(() => { window.speechSynthesis?.getVoices(); }, []); // Chrome loads its voices only after the first request

  useEffect(() => {
    const Ctor = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-IN"; r.interimResults = true;
    r.continuous = !/Android/i.test(navigator.userAgent); // Android repeats words in this mode; restarting covers it there
    r.onresult = (e: any) => {
      if (!on.current) return;
      words.current.now = [...e.results].map((x: any) => x[0].transcript.trim()).join(" ").trim();
      setHeard(all());
      if (all()) wait(PAUSE_MS);
    };
    r.onend = () => {
      if (!on.current) return;
      words.current = { before: all(), now: "" };
      setTimeout(() => { if (on.current) try { r.start(); } catch { /* it is already running */ } }, 150);
    };
    r.onerror = (e: any) => { if (on.current && PROBLEMS[e.error]) { close(); setProblem(PROBLEMS[e.error]!); } }; // a silence is not a problem
    rec.current = r;
    setSupported(true);
    return () => { on.current = false; clearTimeout(timer.current); r.abort(); quiet(); };
  }, []);

  return {
    supported, listening, speaks, problem, heard, finish,
    cancel: () => { close(); rec.current?.abort(); },
    toggleSpeaks: () => { if (speaks) quiet(); setSpeaks(!speaks); },
    listen: () => {
      if (on.current) return finish();
      quiet(); // do not let the microphone hear Genie
      player.current ??= new Audio();
      player.current.src = SILENCE; // phones only play sound later if this player was started by a tap
      void player.current.play().catch(() => {});
      words.current = { before: "", now: "" };
      setProblem(""); setHeard(""); setListening(true); setSpeaks(true);
      on.current = true;
      wait(NOTHING_SAID_MS);
      try { rec.current?.start(); } catch { /* it is still closing the last round, and onend starts it again */ }
    },
    speak: async (text: string) => {
      if (!speaks || !text.trim()) return;
      quiet();
      const mine = said.current;
      try {
        const res = await fetch("/api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text.slice(0, 700) }) });
        if (!res.ok) throw new Error("no voice");
        const url = URL.createObjectURL(await res.blob());
        if (mine !== said.current) return URL.revokeObjectURL(url);
        const p = (player.current ??= new Audio());
        p.src = url;
        p.onended = () => URL.revokeObjectURL(url);
        await p.play();
      } catch {
        if (mine === said.current) browserSpeak(text);
      }
    },
  };
}
