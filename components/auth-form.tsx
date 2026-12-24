"use client";
import { useState } from "react";
import { api } from "./api";
import { ProfileFields, readProfile } from "./profile-fields";

export function AuthForm() {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      const login = { email: f.get("email"), password: f.get("password") };
      await api(`/api/auth/${mode}`, "POST", mode === "login" ? login : { ...login, name: f.get("name"), ...readProfile(f) });
      location.reload();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl items-center gap-10 px-5 py-10 md:grid-cols-2">
      <div>
        <p className="font-display text-lg font-semibold text-leaf">Genie by Twiggy</p>
        <h1 className="mt-3 font-display text-4xl font-bold leading-tight text-balance md:text-5xl">Ask for dinner the way you’d ask a friend.</h1>
        <p className="mt-4 max-w-md text-lg text-muted">“Something spicy under ₹300, here in 30 minutes, no peanuts.” Genie finds it, checks it against your diet and allergies, and orders only after you say yes.</p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6">
        <h2 className="font-display text-xl font-semibold">{mode === "signup" ? "Create your account" : "Log in"}</h2>
        {mode === "signup" && <label className="text-sm font-medium">Name<input name="name" required maxLength={60} className="field mt-1" autoComplete="name" /></label>}
        <label className="text-sm font-medium">Email<input name="email" type="email" required className="field mt-1" autoComplete="email" /></label>
        <label className="text-sm font-medium">Password<input name="password" type="password" required minLength={mode === "signup" ? 8 : 1} className="field mt-1" autoComplete={mode === "signup" ? "new-password" : "current-password"} /></label>
        {mode === "signup" && <ProfileFields />}
        {error && <p role="alert" className="text-sm font-medium text-chilli">{error}</p>}
        <button className="btn" disabled={busy}>{mode === "signup" ? "Create account" : "Log in"}</button>
        <button type="button" className="text-sm text-leaf underline" onClick={() => { setMode(mode === "signup" ? "login" : "signup"); setError(""); }}>
          {mode === "signup" ? "I already have an account" : "Create an account instead"}
        </button>
      </form>
    </main>
  );
}
