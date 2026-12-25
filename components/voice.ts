"use client";
import { useEffect, useRef, useState } from "react";
import { pickVoice, spoken } from "@/lib/speech";

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser's site settings, then press Speak again.",
  "service-not-allowed": "This browser does not allow speech recognition here. Chrome, Edge and Safari do.",
  "audio-capture": "No microphone was found.", network: "Speech recognition needs an internet connection.",
};
/** How long a person may pause to think before the words are sent. */
export const PAUSE_MS = 4000;
const NOTHING_SAID_MS = 15_000;

/**
 * Speech in and out with the browser's own Web Speech API. Indian English also copes well with Hinglish.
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
  const cb = useRef(onText);
  useEffect(() => { cb.current = onText; });

  const all = () => `${words.current.before} ${words.current.now}`.trim();
  const close = () => { on.current = false; clearTimeout(timer.current); setListening(false); setHeard(""); };
  const finish = () => {
    if (!on.current) return;
    const text = all();
    close();
    rec.current?.stop();
    if (text) cb.current(text); else setProblem("I did not hear anything. Press Speak and try again.");
  };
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
    return () => { on.current = false; clearTimeout(timer.current); r.abort(); };
  }, []);

  return {
    supported, listening, speaks, problem, heard, finish,
    cancel: () => { close(); rec.current?.abort(); },
    toggleSpeaks: () => { if (speaks) speechSynthesis.cancel(); setSpeaks(!speaks); },
    listen: () => {
      if (on.current) return finish();
      speechSynthesis.cancel(); // do not let the microphone hear Genie
      words.current = { before: "", now: "" };
      setProblem(""); setHeard(""); setListening(true); setSpeaks(true);
      on.current = true;
      wait(NOTHING_SAID_MS);
      try { rec.current?.start(); } catch { /* it is still closing the last round, and onend starts it again */ }
    },
    speak: (text: string) => {
      if (!speaks) return;
      speechSynthesis.cancel();
      const voice = pickVoice(speechSynthesis.getVoices(), text);
      for (const sentence of spoken(text)) {
        const u = new SpeechSynthesisUtterance(sentence);
        u.lang = voice?.lang.replace("_", "-") ?? "en-IN";
        if (voice) u.voice = voice;
        speechSynthesis.speak(u);
      }
    },
  };
}
