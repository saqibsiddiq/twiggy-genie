import { createServer } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { QuotaError, pacedFetch, waiting } from "@/lib/genie/pace";

let hits = 0, silent = 0, url = "";
const server = createServer((_req, res) => { if (++hits > silent) res.end("hello"); }); // the first `silent` requests never get an answer
beforeAll(async () => {
  process.env.GENIE_FIRST_BYTE_MS = "150";
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://localhost:${(server.address() as { port: number }).port}`;
});
afterAll(() => { delete process.env.GENIE_FIRST_BYTE_MS; server.closeAllConnections(); server.close(); });

it("sends a silent model request again", async () => {
  hits = 0; silent = 1;
  expect(await (await pacedFetch(url)).text()).toBe("hello");
  expect(hits).toBe(2);
});
it("gives up with an error instead of hanging", async () => {
  hits = 0; silent = 99;
  await expect(pacedFetch(url)).rejects.toThrow(/did not answer/);
  expect(hits).toBe(3);
});
it("does not retry when the caller cancels", async () => {
  hits = 0; silent = 99;
  await expect(pacedFetch(url, { signal: AbortSignal.timeout(50) })).rejects.toThrow();
  expect(hits).toBe(1);
});

describe("spent quotas", () => {
  const asked: string[] = [];
  const spent: Record<string, "PerDay" | "PerMinute"> = {};
  let gemini = "", n = 0;
  const fake = createServer((req, res) => {
    const model = req.url!.match(/models\/([^:]+):/)![1]!;
    asked.push(model.replace(/-\d+$/, ""));
    const why = spent[model.replace(/-\d+$/, "")];
    if (!why) return res.end("hello");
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
});
