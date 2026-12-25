"use client";
import { useEffect, useState } from "react";
import { api, type Me } from "./api";
import { GenieArt } from "./art";
import { Icon, type IconName } from "./bits";
import type { Usual, View } from "./panel";

type Past = { id: string; title: string };
interface Props {
  me: Me; usual?: Usual; chatId: string; busy: boolean; open: boolean | null;
  onClose: () => void; onNew: () => void; onOpen: (id: string) => void; onView: (view: View) => void;
}

/** Every action in one place. Each opens a panel, so the chat stays as it was. Beside the chat on a wide screen, over it on a small one. */
export function Sidebar({ me, usual, chatId, busy, open, onClose, onNew, onOpen, onView }: Props) {
  const [past, setPast] = useState<Past[]>([]);
  useEffect(() => { if (!busy) api<{ chats: Past[] }>("/api/chats").then((r) => setPast(r.chats), () => {}); }, [busy, chatId]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && matchMedia("(max-width: 1023px)").matches) onClose(); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  });
  const row = "flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-left font-medium transition-colors [&>svg]:text-muted hover:[&>svg]:text-rani hover:bg-[#ebe5e0]";
  const item = (icon: IconName, label: string, act: () => void) => <button className={row} onClick={act}><Icon name={icon} />{label}</button>;
  return (
    <>
      {open && <button aria-label="Close menu" className="fixed inset-0 z-20 bg-ink/35 lg:hidden" onClick={onClose} />}
      <aside aria-label="Menu" className={`${open == null ? "max-xl:hidden" : open ? "" : "hidden"} slide-in flex w-64 shrink-0 flex-col border-r border-line bg-mist max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-30 max-lg:w-72 max-lg:shadow-2xl`}>
        <div className="flex items-center justify-between py-2.5 pr-2 pl-4">
          <p className="flex items-center gap-1.5 font-display text-2xl font-bold text-rani"><GenieArt className="size-8" />Genie</p>
          <button className="grid size-10 place-items-center rounded-xl hover:bg-[#ebe5e0]" aria-label="Hide menu" title="Hide menu" onClick={onClose}><Icon name="menu" /></button>
        </div>
        <nav aria-label="Actions" className="space-y-0.5 px-2 pt-1">
          <button className={`${row} mb-2 border border-line bg-white shadow-[0_1px_2px_rgb(31_27_25/.06)] hover:border-rani hover:bg-white!`} onClick={onNew}><Icon name="new" />New chat</button>
          {item("track", "Track my order", () => onView({ kind: "track" }))}
          {item("orders", "Past orders", () => onView({ kind: "orders" }))}
          {usual && item("usual", "Order my usual", () => onView({ kind: "usual" }))}
          {item("friends", "Invite friends", () => onView({ kind: "invite" }))}
          {item("apps", "Use in other AI apps", () => onView({ kind: "connect" }))}
        </nav>
        <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-2">
          {past.length > 0 && <h2 className="px-3 pb-1 text-sm font-medium text-muted">Your chats</h2>}
          {past.map((c) => <button key={c.id} title={c.title} aria-current={c.id === chatId || undefined} className="block min-h-9 w-full truncate rounded-xl px-3 text-left hover:bg-[#ebe5e0] aria-[current]:bg-blush aria-[current]:font-medium aria-[current]:text-rani" onClick={() => onOpen(c.id)}>{c.title}</button>)}
        </div>
        <nav aria-label="Account" className="space-y-0.5 border-t border-line p-2">
          {item("profile", me.email ? me.name : "Profile", () => onView({ kind: "profile" }))}
          {!me.email && item("save", "Save my account", () => onView({ kind: "save" }))}
          {item("logout", "Log out", () => onView({ kind: "logout" }))}
        </nav>
      </aside>
    </>
  );
}
