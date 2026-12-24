import { createServer } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { QuotaError, pacedFetch, waiting } from "@/lib/genie/pace";

let hits = 0, silent = 0, url = "";
const server = createServer((_req, res) => { if (++hits > silent) res.end("hello"); }); // the first `silent` requests never get an answer
beforeAll(async () => {
  process.env.GENIE_FIRST_BYTE_MS = "150"; process.env.GENIE_BACKUP_MS = "50";
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://localhost:${(server.address() as { port: number }).port}`;
});
afterAll(() => { delete process.env.GENIE_FIRST_BYTE_MS; delete process.env.GENIE_BACKUP_MS; server.closeAllConnections(); server.close(); });

it("sends a backup when the first request is silent", async () => {
  hits = 0; silent = 1;
  expect(await (await pacedFetch(url)).text()).toBe("hello");
  expect(hits).toBe(2);
});
it("gives up with an error instead of hanging", async () => {
  hits = 0; silent = 99;
  await expect(pacedFetch(url)).rejects.toThrow(/did not answer/);
  expect(hits).toBe(3);
});
it("keeps a slow request alive while the backup runs", async () => {
  let n = 0;
  const slow = createServer((_req, res) => { const first = ++n === 1; setTimeout(() => res.end(first ? "first" : "backup"), first ? 80 : 400); });
  await new Promise<void>((r) => slow.listen(0, r));
  expect(await (await pacedFetch(`http://localhost:${(slow.address() as { port: number }).port}`)).text()).toBe("first");
  expect(n).toBe(2);
  slow.closeAllConnections(); slow.close();
});
describe("the per-minute limit", () => {
  /** A fresh copy each time, because the module remembers the last minute's requests. */
  const fresh = async (rpm: string) => { process.env.GENIE_RPM = rpm; vi.resetModules(); return import("@/lib/genie/pace"); };
  afterEach(() => { delete process.env.GENIE_RPM; });

  it("makes a request wait only when the minute is really used up, and drops it if cancelled", async () => {
    const pace = await fresh("3");
    hits = 0; silent = 0;
    const turn = { ms: 0 }, cancel = new AbortController();
    await pace.waiting.run(turn, async () => { for (let i = 0; i < 3; i++) await pace.pacedFetch(url); });
    expect(turn.ms).toBe(0);
    const fourth = pace.waiting.run(turn, () => pace.pacedFetch(url, { signal: cancel.signal }));
    expect(turn.ms).toBeGreaterThan(50_000);
    cancel.abort();
    await expect(fourth).rejects.toThrow();
    expect(hits).toBe(3);
  });
  it("does not give up while a backup is queued", async () => {
    const pace = await fresh("1");
    hits = 0; silent = 99;
    const cancel = new AbortController();
    let settled = false;
    const p = pace.pacedFetch(url, { signal: cancel.signal }).catch(() => {}).finally(() => { settled = true; });
    await new Promise((r) => setTimeout(r, 400)); // well past the 150 ms deadline
    expect(settled).toBe(false);
    cancel.abort(); await p;
  });
});
it("does not retry when the caller cancels", async () => {
  hits = 0; silent = 99;
  await expect(pacedFetch(url, { signal: AbortSignal.timeout(50) })).rejects.toThrow();
  expect(hits).toBeLessThanOrEqual(2); // the backup may have gone out, but nothing after the cancel
});

describe("spent quotas", () => {
  const asked: string[] = [];
  const spent: Record<string, "PerDay" | "PerMinute" | "Busy"> = {};
  let gemini = "", n = 0;
  const fake = createServer((req, res) => {
    const model = req.url!.match(/models\/([^:]+):/)![1]!;
    asked.push(model.replace(/-\d+$/, ""));
    const why = spent[model.replace(/-\d+$/, "")];
    if (!why) return res.end("hello");
    if (why === "Busy") { res.statusCode = 503; return res.end("busy"); }
    res.statusCode = 429;
    res.end(JSON.stringify({ error: { code: 429, details: [{ quotaId: `GenerateRequests${why}PerProject` }, { retryDelay: why === "PerDay" ? "63051s" : "0.2s" }] } }, null, 2));
  });
  beforeAll(async () => { await new Promise<void>((r) => fake.listen(0, r)); });
  afterAll(() => { delete process.env.GENIE_MODEL; fake.close(); });
  beforeEach(() => {
    asked.length = 0; delete spent.first; delete spent.second;
    process.env.GENIE_MODEL = `first-${++n}, second-${n}`; // new names, because spent models are remembered
    gemini = `http://localhost:${(fake.address() as { port: number }).port}/v1beta/models/first-${n}:streamGenerateContent?alt=sse`;
  });

  it("moves to the next model, says which one answered, and stays there", async () => {
    spent.first = "PerDay";
    const turn: { ms: number; model?: string } = { ms: 0 };
    expect(await (await waiting.run(turn, () => pacedFetch(gemini))).text()).toBe("hello");
    expect(turn.model).toBe(`second-${n}`);
    await pacedFetch(gemini);
    expect(asked).toEqual(["first", "second", "second"]);
  });
  it("stops at once when every daily quota is spent", async () => {
    spent.first = spent.second = "PerDay";
    await expect(pacedFetch(gemini)).rejects.toThrow(QuotaError);
    expect(asked).toEqual(["first", "second"]);
  });
  it("returns to the first model when a short limit has passed", async () => {
    spent.first = "PerMinute";
    await pacedFetch(gemini);
    delete spent.first;
    await new Promise((r) => setTimeout(r, 250));
    await pacedFetch(gemini);
    expect(asked).toEqual(["first", "second", "first"]);
  });
  it("hands a short limit on every model back to the SDK, which waits and retries", async () => {
    spent.first = spent.second = "PerMinute";
    expect((await pacedFetch(gemini)).status).toBe(429);
  });
  it("uses the other model when the first has no room this minute", async () => {
    process.env.GENIE_RPM = "2";
    for (let i = 0; i < 4; i++) await pacedFetch(gemini);
    delete process.env.GENIE_RPM;
    expect(asked).toEqual(["first", "first", "second", "second"]);
  });
  it("asks the other model at once when one is busy", async () => {
    spent.first = "Busy";
    expect(await (await pacedFetch(gemini)).text()).toBe("hello");
    expect(asked).toEqual(["first", "second"]);
  });
  it("returns the 503 when every request is turned away", async () => {
    spent.first = spent.second = "Busy";
    expect((await pacedFetch(gemini)).status).toBe(503);
    expect(asked).toHaveLength(3);
  });
});
