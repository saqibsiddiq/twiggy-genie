import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearer, userFromToken } from "@/lib/auth";
import { buildMcpServer } from "@/lib/mcp";

export const maxDuration = 60;

// Browser-based clients such as MCP Inspector need CORS. A wildcard is safe: this endpoint ignores cookies.
const CORS = {
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};
const rpcError = (status: number, code: number, message: string, headers: object = {}) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status, headers: { ...CORS, ...headers } });

export async function POST(req: Request) {
  const user = await userFromToken(bearer(req), ["mcp", "eval"]);
  if (!user) return rpcError(401, -32001, "Send a valid Twiggy token: Authorization: Bearer <token>", { "WWW-Authenticate": 'Bearer realm="twiggy", error="invalid_token"' });

  // Stateless: a fresh server per request, so any instance can answer any call.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const server = buildMcpServer(user);
  await server.connect(transport);
  const headers = new Headers(req.headers);
  headers.set("accept", "application/json, text/event-stream"); // tolerate clients that send only one of the two
  const res = await transport.handleRequest(new Request(req.url, { method: "POST", headers, body: await req.text() }));
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}

// There is no server-initiated stream and no session to delete, and the spec's answer for that is 405.
const notAllowed = () => rpcError(405, -32000, "Use POST. This server is stateless.", { Allow: "POST, OPTIONS" });
export { notAllowed as GET, notAllowed as DELETE };
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
