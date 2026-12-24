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

const LANES = 3;
const ms = (name: string, fallback: number) => Number(process.env[name]) || fallback;
const free = (not?: string) => models().filter((m) => m !== not && (outUntil.get(m) ?? 0) <= Date.now());

/**
 * The fetch behind every model request. Measured on 24 Dec 2026: good replies start within 3 seconds, but some requests
 * are never answered and at busy times a third fail with a 503. So when one is silent for 4 seconds, or fails that way,
 * a backup goes out, to the other model if it has quota. The first good answer wins. A slow one is not thrown away.
 *
 * Quotas are handled here, per request, so a turn that is halfway through its tool calls carries on with the next model.
 */
export const pacedFetch: typeof fetch = (input, init) => new Promise((resolve, reject) => {
  const asked = typeof input === "string" ? input.match(inUrl)?.[0] : undefined;
  const lanes: AbortController[] = [];
  let running = 0, done = false, last: string | undefined;
  let backup: ReturnType<typeof setTimeout>, deadline: ReturnType<typeof setTimeout>;

  const finish = (settle: () => void, winner?: AbortController) => {
    if (done) return;
    done = true;
    clearTimeout(backup); clearTimeout(deadline);
    for (const l of lanes) if (l !== winner) l.abort();
    settle(); // from here on, streamText's chunk timeout watches the stream
  };

  const start = async () => {
    const lane = new AbortController();
    lanes.push(lane); running++;
    let failure: () => void, more = true; // more: is another request worth sending?
    try {
      const res = await send(lane);
      if (done) return;
      if (res.status !== 503 && res.status !== 429) return finish(() => resolve(res), lane);
      if (res.status === 503) console.error(`genie: ${last} is busy (request ${lanes.length} of ${LANES})`);
      else more = false;
      failure = () => resolve(res);
    } catch (e) {
      if (done) return;
      failure = () => reject(e);
      if (init?.signal?.aborted) return finish(failure);
      if (e instanceof QuotaError) more = false;
    } finally { running--; }
    if (more && lanes.length < LANES) void start();
    else if (!running) finish(failure); // otherwise an earlier request may still answer
  };

  /** One request, moved along to the next model for as long as quotas are spent. */
  const send = async (lane: AbortController): Promise<Response> => {
    for (;;) {
      const model = asked && ([...free(last), ...free()].sort((a, b) => slotWait(a) - slotWait(b))[0] ?? asked);
      clearTimeout(deadline); // a queued request has not failed. watch() starts the deadline again when it goes out
      await slot(model);
      lane.signal.throwIfAborted();
      last = model;
      watch();
      const res = await fetch(model ? (input as string).replace(inUrl, model) : input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, lane.signal]) : lane.signal });
      const store = waiting.getStore();
      if (res.status !== 429 || !model) { if (store && model && !done && res.ok) store.model = model; return res; }

      const { until, daily } = await quotaError(res);
      outUntil.set(model, until);
      const next = free()[0];
      console.error(`genie: ${model} is out of its ${daily ? "daily" : "per-minute"} quota, ${next ? `switching to ${next}` : "and no other model is left"}`);
      if (next) continue; // each model is marked as out before the next is tried, so this ends
      if (daily) throw new QuotaError(); // retrying cannot help today
      return res; // a short limit: the AI SDK waits and tries again
    }
  };

  /** Timers run from the moment a request goes out, so waiting for a slot does not count as silence. */
  const watch = () => {
    if (done) return;
    clearTimeout(backup); clearTimeout(deadline);
    backup = setTimeout(() => { if (lanes.length < LANES) { console.error(`genie: ${last ?? "the model"} is silent, sending a backup request`); void start(); } }, ms("GENIE_BACKUP_MS", 4_000));
    deadline = setTimeout(() => finish(() => reject(new Error("The model did not answer in time."))), ms("GENIE_FIRST_BYTE_MS", 20_000));
  };
  init?.signal?.addEventListener("abort", () => finish(() => reject(init.signal!.reason)), { once: true });
  void start();
});

export class QuotaError extends Error {
  constructor() { super("Every model is out of its daily quota."); }
}

/**
 * Optional pacing for keys with a small per-minute quota (GENIE_RPM). A request waits only when that many went to the
 * same model in the last minute, and goes to another model first if that one has room. Waiting beats failing with a 429,
 * because failed calls use up quota as well.
 */
const sent = new Map<string, number[]>();
function slotWait(model: string) {
  const rpm = Number(process.env.GENIE_RPM), now = Date.now();
  const times = (sent.get(model) ?? []).filter((t) => t > now - 60_000);
  sent.set(model, times);
  return !(rpm > 0) || times.length < rpm ? 0 : Math.max(0, times[times.length - rpm]! + 60_000 - now);
}
async function slot(model = "") {
  if (!(Number(process.env.GENIE_RPM) > 0)) return;
  const wait = slotWait(model);
  sent.get(model)!.push(Date.now() + wait);
  if (!wait) return;
  const store = waiting.getStore();
  if (store) store.ms += wait;
  console.error(`genie: waiting ${Math.ceil(wait / 1000)}s for the per-minute limit`);
  await new Promise((r) => setTimeout(r, wait));
}
