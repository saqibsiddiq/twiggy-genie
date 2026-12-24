import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export const BASE = process.env.BASE_URL ?? "http://localhost:3000";

export interface ToolCall { name: string; input: any; output: any }
export interface Turn { said: string; reply: string; tools: ToolCall[]; ms: number; usage: { in: number; cached: number; out: number }; error?: string; model?: string }

/** One user talking to Genie over HTTP, exactly as the web app does, plus an MCP connection to check the real state. */
export class Session {
  turns: Turn[] = [];
  private chat = randomUUID();
  private constructor(private token: string, private mcp: Client) {}

  static async open(profile: object) {
    const r = await fetch(`${BASE}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
    if (!r.ok) throw new Error(`eval token: ${r.status} ${await r.text()}`);
    const { token } = (await r.json()) as { token: string };
    const mcp = new Client({ name: "eval", version: "1" });
    await mcp.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    return new Session(token, mcp);
  }
  async tool(name: string, args = {}) {
    const r = await this.mcp.callTool({ name, arguments: args });
    return JSON.parse((r.content as any)[0].text);
  }
  async order() { const o = await this.tool("track_order"); return o.error ? null : o; }

  async say(text: string): Promise<Turn> {
    const t0 = Date.now();
    const turn: Turn = { said: text, reply: "", tools: [], ms: 0, usage: { in: 0, cached: 0, out: 0 } };
    const r = await fetch(`${BASE}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` }, body: JSON.stringify({ id: this.chat, text }) });
    const calls = new Map<string, ToolCall>();
    for (const line of (await r.text()).split("\n")) {
      if (!line.startsWith("data: {")) continue;
      const e = JSON.parse(line.slice(6));
      if (e.type === "text-delta") turn.reply += e.delta;
      if (e.type === "tool-input-available") { const c = { name: e.toolName, input: e.input, output: null }; calls.set(e.toolCallId, c); turn.tools.push(c); }
      if (e.type === "tool-output-available") calls.get(e.toolCallId)!.output = e.output;
      if (e.type === "error") turn.error = e.errorText;
      if (e.type === "finish" && e.messageMetadata?.usage) {
        const u = e.messageMetadata.usage;
        turn.ms = e.messageMetadata.ms;
        turn.model = e.messageMetadata.model;
        turn.usage = { in: u.inputTokens ?? 0, cached: u.inputTokenDetails?.cacheReadTokens ?? 0, out: u.outputTokens ?? 0 };
      }
    }
    if (!r.ok) turn.error = `HTTP ${r.status}`;
    turn.ms ||= Date.now() - t0; // the server reports time without queueing for the rate limit
    this.turns.push(turn);
    return turn;
  }
  close() { return this.mcp.close(); }
}
