"use client";
import { useState } from "react";
import { GenieArt } from "./art";
import { PAUSE_MS, type useVoice } from "./voice";

/** The one place to type. For a password it hides the text and turns the microphone off. */
export function Composer({ voice, busy, onSend, kind = "text", placeholder = "What would you like?" }: { voice: ReturnType<typeof useVoice>; busy: boolean; onSend: (t: string) => void; kind?: "text" | "email" | "password" | "new-password"; placeholder?: string }) {
  const [text, setText] = useState("");
  const secret = kind.endsWith("password");
  return (
    <>
      {voice.problem && <p role="alert" className="px-4 pb-2 text-sm text-chilli">{voice.problem}</p>}
      {voice.listening && (
        <div className="relative mx-auto flex w-full max-w-3xl items-center gap-3 overflow-hidden rounded-t-2xl bg-rani px-5 py-3 text-white">
          <GenieArt mood="listening" className="size-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p aria-live="polite" className="font-display text-2xl leading-tight font-bold break-words">{voice.heard || "I’m listening"}</p>
            <p className="text-sm">{voice.heard ? "Take your time. I’ll send this when you stop, or press Done." : "Take your time and say what you’d like."}</p>
          </div>
          <button type="button" className="text-sm font-medium underline" onClick={voice.cancel}>Cancel</button>
          {voice.heard && <span aria-hidden key={voice.heard} className="drain absolute inset-x-0 bottom-0 h-1 origin-left bg-white/80" style={{ animationDuration: `${PAUSE_MS}ms` }} />}
        </div>
      )}
      <form className="mx-auto mb-4 flex w-[calc(100%-2rem)] max-w-3xl items-center gap-1.5 rounded-2xl border border-[#d3ccc6] bg-white p-1.5 shadow-[0_10px_30px_-18px_rgb(31_27_25/.45)] focus-within:border-rani max-md:mb-2 max-md:w-[calc(100%-1rem)]" onSubmit={(e) => { e.preventDefault(); if (busy || !text.trim()) return; onSend(secret ? text : text.trim()); setText(""); }}>
        <input key={kind} className="min-h-11 min-w-0 flex-1 bg-transparent px-3 text-[1.0625rem] outline-none" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={kind === "text" ? "Message to Genie" : placeholder} autoFocus={kind !== "text"}
          type={secret ? "password" : kind} autoComplete={kind === "text" ? "off" : kind === "password" ? "current-password" : kind === "email" ? "username" : kind} maxLength={secret ? 200 : 1000} />
        {voice.supported && !secret && kind !== "email" && <button type="button" className={`btn-quiet ${voice.listening ? "bg-blush! text-rani" : ""}`} disabled={busy} onClick={voice.listen} aria-pressed={voice.listening}>{voice.listening ? "Done" : "Speak"}</button>}
        {voice.speaks && !voice.listening && <button type="button" className="btn-quiet" onClick={voice.toggleSpeaks}>Mute</button>}
        <button className="btn" disabled={busy || !text.trim()}>Send</button>
      </form>
    </>
  );
}

export const Said = ({ children }: { children: React.ReactNode }) => <p className="rise ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-blush px-4 py-2 break-words whitespace-pre-wrap">{children}</p>;
