"use client";
import { useState } from "react";
import { GenieArt } from "./art";
import { Icon } from "./bits";
import { calm } from "./fly";
import { PAUSE_MS, type useVoice } from "./voice";

/** The one place to type. For a password it hides the text and turns the microphone off. */
export function Composer({ voice, busy, onSend, kind = "text", placeholder = "What would you like?" }: { voice: ReturnType<typeof useVoice>; busy: boolean; onSend: (t: string) => void; kind?: "text" | "email" | "password" | "new-password"; placeholder?: string }) {
  const [text, setText] = useState("");
  const secret = kind.endsWith("password");
  return (
    <>
      {voice.problem && <p role="alert" className="px-4 pb-2 text-sm text-chilli">{voice.problem}</p>}
      {voice.listening && (
        <div className="relative rise mx-auto mb-2 flex w-[calc(100%-2rem)] max-w-3xl items-center gap-3 overflow-hidden rounded-3xl bg-rani px-5 py-3 max-md:w-[calc(100%-1rem)] text-white">
          <GenieArt mood="listening" className="size-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p aria-live="polite" className="font-display text-2xl leading-tight font-bold break-words">{voice.heard || "I’m listening"}</p>
            <p className="text-sm">{voice.heard ? "Take your time. I’ll send this when you stop, or tap the tick." : "Take your time and say what you’d like."}</p>
          </div>
          <button type="button" className="text-sm font-medium underline" onClick={voice.cancel}>Cancel</button>
          {voice.heard && <span aria-hidden key={voice.heard} className="drain absolute inset-x-0 bottom-0 h-1 origin-left bg-white/80" style={{ animationDuration: `${PAUSE_MS}ms` }} />}
        </div>
      )}
      <form className="mx-auto mb-4 flex w-[calc(100%-2rem)] max-w-3xl items-center gap-1 rounded-full border border-[#d3ccc6] bg-white p-1.5 shadow-[0_12px_32px_-16px_rgb(31_27_25/.4)] transition-[border-color,box-shadow] focus-within:border-rani focus-within:shadow-[0_0_0_4px_var(--color-blush),0_12px_32px_-16px_rgb(31_27_25/.4)] max-md:mb-2 max-md:w-[calc(100%-1rem)]" onSubmit={(e) => { e.preventDefault(); if (busy || !text.trim()) return; onSend(secret ? text : text.trim()); setText(""); if (!calm()) e.currentTarget.querySelector("[aria-label=Send] svg")?.animate([{ transform: "none" }, { transform: "translateY(-26px)", opacity: 0, offset: 0.5 }, { transform: "translateY(26px)", opacity: 0, offset: 0.51 }, { transform: "none", opacity: 1 }], { duration: 420, easing: "ease-in-out" }); }}>
        <input key={kind} className="min-h-11 min-w-0 flex-1 bg-transparent px-4 text-[1.0625rem] outline-none!" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={kind === "text" ? "Message to Genie" : placeholder} autoFocus={kind !== "text"}
          type={secret ? "password" : kind} autoComplete={kind === "text" ? "off" : kind === "password" ? "current-password" : kind === "email" ? "username" : kind} maxLength={secret ? 200 : 1000} />
        {voice.speaks && !voice.listening && <button type="button" className="ibtn" onClick={voice.toggleSpeaks} aria-label="Mute" title="Stop reading replies aloud"><Icon name="sound" /></button>}
        {voice.supported && !secret && kind !== "email" && <button type="button" className={`ibtn ${voice.listening ? "ibtn-main ring-out" : ""}`} disabled={busy} onClick={voice.listen} aria-label={voice.listening ? "Done" : "Speak"} title={voice.listening ? "Done" : "Speak"}><Icon name={voice.listening ? "tick" : "mic"} /></button>}
        {!voice.listening && <button className="ibtn ibtn-main" disabled={busy || !text.trim()} aria-label="Send" title="Send"><Icon name="send" /></button>}
      </form>
    </>
  );
}

export const Said = ({ children }: { children: React.ReactNode }) => <p className="said ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-blush px-4 py-2 break-words whitespace-pre-wrap">{children}</p>;
