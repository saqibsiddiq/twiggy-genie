import { createServer } from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { pacedFetch } from "@/lib/genie/pace";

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
