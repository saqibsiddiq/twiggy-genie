import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { generateId, type UIMessage, type UIMessageChunk } from "ai";
import { openTurn, type TurnOptions } from "./agent";

/**
 * For development on your own machine: Genie runs on the Claude Code login you already have, with no API key.
 * A personal plan is for its owner's use, so this never runs on a deployment. `npm run dev:claude` turns it on.
 */
export const useLocalClaude = () => process.env.GENIE_LOCAL_CLAUDE === "1" && !process.env.VERCEL;

const PREFIX = "mcp__genie__";

/** Claude Code reaches the guarded tools over HTTP. The server lives for one turn, on this machine only, behind a random secret. */
async function serveTools(turn: Awaited<ReturnType<typeof openTurn>>) {
  const secret = randomBytes(24).toString("hex");
  const http = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${secret}`) { res.writeHead(401).end(); return; }
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    const mcp = new Server({ name: "genie", version: "1.0.0" }, { capabilities: { tools: {} } });
    mcp.setRequestHandler(ListToolsRequestSchema, () => ({ tools: turn.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }));
    mcp.setRequestHandler(CallToolRequestSchema, async ({ params }) => ({ content: [{ type: "text" as const, text: JSON.stringify(await turn.call(params.name, params.arguments)) }] }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const config = { mcpServers: { genie: { type: "http", url: `http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`, headers: { Authorization: `Bearer ${secret}` } } } };
  return { config: JSON.stringify(config), close: () => { http.closeAllConnections(); http.close(); } };
}

/** Earlier messages as text, tool results included, so "the second one" still means something. */
function transcript(history: UIMessage[]) {
  const lines = history.slice(-16, -1).flatMap((m) => m.parts.map((p) => {
    if (p.type === "text") return `${m.role === "user" ? "User" : "Genie"}: ${p.text}`;
    if (p.type === "dynamic-tool" && p.state === "output-available") return `[tool ${p.toolName} ${JSON.stringify(p.input)} returned ${JSON.stringify(p.output).slice(0, 4000)}]`;
    return "";
  })).filter(Boolean);
  return lines.length ? `<earlier_in_this_chat>\n${lines.join("\n")}\n</earlier_in_this_chat>\n\n` : "";
}

export async function runLocalClaude(opts: TurnOptions, write: (chunk: UIMessageChunk) => void) {
  const started = Date.now();
  const turn = await openTurn(opts);
  const ready = turn.scripted();
  if (ready) {
    const id = generateId();
    for (const c of [{ type: "start" }, { type: "start-step" }, { type: "text-start", id }, { type: "text-delta", id, delta: ready }, { type: "text-end", id }, { type: "finish-step" }, { type: "finish", messageMetadata: { ms: Date.now() - started, queued_ms: 0 } }] as UIMessageChunk[]) write(c);
    return turn.close();
  }
  const server = await serveTools(turn);

  // The user's own login must be used, so settings inherited from a parent Claude session or an API key are dropped.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k))) as NodeJS.ProcessEnv;
  const child = spawn("claude", [
    "-p", "--model", process.env.GENIE_CLAUDE_MODEL || "haiku", "--system-prompt", turn.instructions,
    "--tools", "", "--strict-mcp-config", "--mcp-config", server.config, "--allowedTools", `${PREFIX}*`,
    "--setting-sources", "", "--no-session-persistence", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
  ], { cwd: tmpdir(), env: { ...env, MAX_THINKING_TOKENS: "0", ENABLE_TOOL_SEARCH: "false" }, stdio: ["pipe", "pipe", "pipe"] });
  let errors = "", timedOut = false;
  const failed = new Promise<never>((_, reject) => child.on("error", (e) => reject(new Error(`Could not start Claude Code: ${e.message}`))));
  failed.catch(() => {});
  child.stderr.on("data", (d) => { errors += d; });
  child.stdin.on("error", () => {}); // it exited early; the reason is reported below
  child.stdin.end(`${transcript(opts.history)}${opts.text}`);
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, 90_000);

  let text = "", model: string | undefined, result: any;
  const say = (delta: string) => { if (!text) write({ type: "text-start", id: (text = generateId()) }); write({ type: "text-delta", id: text, delta }); };
  const endText = () => { if (text) write({ type: "text-end", id: text }); text = ""; };
  const read = async () => {
    for await (const line of createInterface({ input: child.stdout })) {
      if (!line.startsWith("{")) continue;
      const e = JSON.parse(line);
      if (e.type === "stream_event" && e.event.type === "content_block_delta" && e.event.delta.type === "text_delta") say(e.event.delta.text);
      if (e.type === "stream_event" && e.event.type === "content_block_stop") endText();
      if (e.type === "assistant") {
        model = e.message.model;
        for (const b of e.message.content) if (b.type === "tool_use") write({ type: "tool-input-available", toolCallId: b.id, toolName: b.name.replace(PREFIX, ""), input: b.input, dynamic: true });
      }
      if (e.type === "user" && Array.isArray(e.message.content)) {
        for (const b of e.message.content) if (b.type === "tool_result") {
          const raw = typeof b.content === "string" ? b.content : b.content?.[0]?.text ?? "";
          let output: unknown;
          try { output = JSON.parse(raw); } catch { output = { error: { code: "TOOL_FAILED", message: raw } }; }
          write({ type: "tool-output-available", toolCallId: b.tool_use_id, output, dynamic: true });
        }
        const said = turn.scripted();
        if (said) { say(said); endText(); return; }
      }
      if (e.type === "result") { result = e; return; }
    }
  };
  try {
    write({ type: "start" });
    write({ type: "start-step" });
    await Promise.race([read(), failed]);
    if (!turn.scripted() && (!result || result.is_error)) throw new Error(timedOut ? "Claude took too long." : String(result?.result || errors || "Claude Code stopped early.").slice(0, 500));
    write({ type: "finish-step" });
    const u = result?.usage ?? {};
    const cached = u.cache_read_input_tokens ?? 0;
    write({ type: "finish", messageMetadata: {
      model: model && `${model} (local)`, ms: Date.now() - started, queued_ms: 0,
      usage: { inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + cached, inputTokenDetails: { cacheReadTokens: cached }, outputTokens: u.output_tokens ?? 0 },
    } });
  } finally {
    clearTimeout(timer); child.kill(); server.close(); await turn.close();
  }
}
