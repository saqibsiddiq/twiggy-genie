import { AsyncLocalStorage } from "node:async_hooks";

/** Time this request spent waiting for a slot, reported apart from the model's own latency. */
export const waiting = new AsyncLocalStorage<{ ms: number }>();
let nextSlot = 0;
const ATTEMPTS = 3;

/**
 * Optional pacing for keys with a small per-minute quota (GENIE_RPM). Waiting for a slot beats
 * failing with a 429, because failed calls and their retries use up quota as well.
 *
 * It also puts a deadline on the first byte. Some Gemini requests never answer, and without a limit the chat
 * would hang for minutes. A silent request is dropped and sent again.
 */
export const pacedFetch: typeof fetch = async (input, init) => {
  for (let attempt = 1; ; attempt++) {
    await slot();
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), Number(process.env.GENIE_FIRST_BYTE_MS) || 20_000);
    try {
      return await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit.signal]) : limit.signal });
    } catch (e) {
      if (!limit.signal.aborted || init?.signal?.aborted) throw e;
      console.error(`genie: the model did not answer in time (attempt ${attempt} of ${ATTEMPTS})`);
      if (attempt === ATTEMPTS) throw new Error("The model did not answer in time.");
    } finally {
      clearTimeout(timer); // from here on, streamText's chunk timeout watches the stream
    }
  }
};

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
