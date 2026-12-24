import { AsyncLocalStorage } from "node:async_hooks";

/** Per chat turn: time spent waiting for a slot, reported apart from the model's own latency, and the model that answered. */
export const waiting = new AsyncLocalStorage<{ ms: number; model?: string }>();

/** Models in order of preference. Gemini counts its free quota per model, so the next one takes over when one runs out. */
export const models = () => (process.env.GENIE_MODEL || "gemini-3.5-flash-lite,gemini-3.1-flash-lite").split(",").map((m) => m.trim()).filter(Boolean);
/** When each model that reported a spent quota can be used again. */
const outUntil = new Map<string, number>();
const inUrl = /(?<=\/models\/)[^/:]+(?=:)/;

/** Reads Gemini's 429, which says how long to wait and whether the daily quota is the one that ran out. */
async function quotaError(res: Response) {
  const body = await res.clone().text().catch(() => "");
  const seconds = Number(body.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/)?.[1] ?? 60);
  return { until: Date.now() + seconds * 1000, daily: /PerDay/i.test(body) };
}

let nextSlot = 0;
const ATTEMPTS = 3;

/**
 * Optional pacing for keys with a small per-minute quota (GENIE_RPM). Waiting for a slot beats
 * failing with a 429, because failed calls and their retries use up quota as well.
 *
 * It also puts a deadline on the first byte. Some Gemini requests never answer, and without a limit the chat
 * would hang for minutes. A silent request is dropped and sent again.
 *
 * Quotas are handled here, per request, so a turn that is halfway through its tool calls carries on with the next model.
 */
export const pacedFetch: typeof fetch = async (input, init) => {
  const asked = typeof input === "string" ? input.match(inUrl)?.[0] : undefined;
  for (let attempt = 1; ; attempt++) {
    const model = asked && (models().find((m) => (outUntil.get(m) ?? 0) <= Date.now()) ?? asked);
    await slot();
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), Number(process.env.GENIE_FIRST_BYTE_MS) || 20_000);
    try {
      const res = await fetch(model ? (input as string).replace(inUrl, model) : input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit.signal]) : limit.signal });
      const store = waiting.getStore();
      if (store && model) store.model = model;
      if (res.status !== 429 || !model) return res;

      const { until, daily } = await quotaError(res);
      outUntil.set(model, until);
      const next = models().find((m) => (outUntil.get(m) ?? 0) <= Date.now());
      console.error(`genie: ${model} is out of its ${daily ? "daily" : "per-minute"} quota, ${next ? `switching to ${next}` : "and no other model is left"}`);
      if (next) { attempt--; continue; } // each model is marked as out before the next is tried, so this ends
      if (daily) throw new QuotaError(); // retrying cannot help today
      return res; // a short limit: the AI SDK waits and tries again
    } catch (e) {
      if (!limit.signal.aborted || init?.signal?.aborted) throw e;
      console.error(`genie: the model did not answer in time (attempt ${attempt} of ${ATTEMPTS})`);
      if (attempt === ATTEMPTS) throw new Error("The model did not answer in time.");
    } finally {
      clearTimeout(timer); // from here on, streamText's chunk timeout watches the stream
    }
  }
};

export class QuotaError extends Error {
  constructor() { super("Every model is out of its daily quota."); }
}

async function slot() {
  const rpm = Number(process.env.GENIE_RPM);
  if (rpm > 0) {
    const now = Date.now(), wait = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + 60_000 / rpm;
    const store = waiting.getStore();
    if (store) store.ms += wait;
    if (wait) await new Promise((r) => setTimeout(r, wait));
  }
}
