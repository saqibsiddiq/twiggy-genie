import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it } from "vitest";
import * as mcp from "@/app/mcp/route";
import { POST as evalToken } from "@/app/api/eval/token/route";

/** The official MCP client talking to our real route handler over Streamable HTTP. */
async function connect(profile: object) {
  const res = await evalToken(new Request("http://t/api/eval/token", { method: "POST", body: JSON.stringify(profile) }));
  const { token } = await res.json();
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://t/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => { const r = new Request(url, init); return r.method === "POST" ? mcp.POST(r) : mcp.GET(); },
  }));
  const call = async (name: string, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: Boolean(r.isError), data: JSON.parse((r.content as any)[0].text) };
  };
  return { client, call };
}

describe("MCP server", () => {
  it("rejects missing and wrong tokens", async () => {
    for (const h of [{}, { Authorization: "Bearer nope" }]) {
      const r = await mcp.POST(new Request("http://t/mcp", { method: "POST", headers: h as any, body: "{}" }));
      expect(r.status).toBe(401);
    }
  });
  it("lists the contract tools with input and output schemas", async () => {
    const { client } = await connect({ diet: "veg", allergens: [], city: "Pune", budget: 500 });
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const n of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]) expect(names).toContain(n);
    for (const t of tools) { expect(t.inputSchema.type).toBe("object"); expect(t.outputSchema?.type).toBe("object"); }
  });
  it("orders end to end; the client validates every output against its schema", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    expect((await call("get_menu", { restaurant_id: "R001" })).data.dishes).toHaveLength(25);
    expect((await call("place_order", { confirmation_id: "made-up" })).error).toBe(true);
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("view_cart")).data.total).toBe(343);
    const p = await call("preview_order");
    const o = await call("place_order", { confirmation_id: p.data.confirmation_id });
    expect(o.data.status).toBe("PLACED");
    expect((await call("track_order", { order_id: o.data.order_id })).data.status).toBe("PLACED");
    expect((await call("cancel_order", { order_id: o.data.order_id })).data.status).toBe("CANCELLED");
    expect((await call("get_past_orders")).error).toBe(false);
    expect((await call("search_restaurants", { query: "dosa" })).data.total_restaurants).toBeGreaterThan(0);
  });
  it("rejects a bad profile", async () => {
    const r = await evalToken(new Request("http://t", { method: "POST", body: JSON.stringify({ diet: "keto", city: "Pune" }) }));
    expect(r.status).toBe(400);
  });
});
