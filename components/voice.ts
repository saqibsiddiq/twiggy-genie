"use client";
import { useEffect, useRef, useState } from "react";

/** Speech in and out with the browser's own Web Speech API. Indian English also copes well with Hinglish. */
export function useVoice(onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaks, setSpeaks] = useState(false);
  const rec = useRef<any>(null);
  const cb = useRef(onText);
  useEffect(() => { cb.current = onText; });
  useEffect(() => {
    const Ctor = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-IN"; r.interimResults = false;
    r.onresult = (e: any) => cb.current(e.results[0][0].transcript);
    r.onend = r.onerror = () => setListening(false);
    rec.current = r;
    setSupported(true);
    return () => r.abort();
  }, []);
  return {
    supported, listening, speaks,
    toggleSpeaks: () => { if (speaks) speechSynthesis.cancel(); setSpeaks(!speaks); },
    listen: () => {
      if (listening) return rec.current?.stop();
      speechSynthesis.cancel(); // do not let the microphone hear Genie
      rec.current?.start(); setListening(true); setSpeaks(true);
    },
    speak: (text: string) => {
      if (!speaks) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/[*_#`]/g, "").replace(/₹/g, "rupees "));
      u.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
      speechSynthesis.speak(u);
    },
  };
}
