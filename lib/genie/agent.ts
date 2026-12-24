import { createGoogle } from "@ai-sdk/google";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { convertToModelMessages, dynamicTool, isStepCount, jsonSchema, streamText, wrapLanguageModel, type ToolSet, type UIMessage } from "ai";
import { viewCart, type OrderView, type User } from "../commerce";
import { buildMcpServer } from "../mcp";
import { tighten } from "../rules";
import { freshState, placeBlockedBecause, replyLanguage, startTurn, type GenieState } from "./limits";
import { models, pacedFetch } from "./pace";
import { systemPrompt } from "./prompt";
import { asModelStream, receipt } from "./receipt";

export const modelKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;

type Args = Record<string, any>;

/** Adds the limits the user stated to a tool call. Values from the model survive only if they are stricter. */
export function applyLimits(tool: string, args: Args, { limits }: GenieState): Args {
  const out = { ...args };
  const lower = (key: string, cap?: number) => { if (cap != null) out[key] = Math.min(cap, out[key] ?? cap); };
  if (tool === "search_restaurants" || tool === "add_to_cart" || tool === "get_menu") {
    out.avoid_allergens = [...new Set([...(args.avoid_allergens ?? []), ...limits.avoid_allergens])];
  }
  if (tool === "search_restaurants" || tool === "add_to_cart") {
    const diet = tighten({ diet: args.diet ?? "nonveg", allergens: [] }, { diet: limits.diet }).diet;
    if (diet !== "nonveg") out.diet = diet;
  }
  if (tool === "search_restaurants") { lower("max_price", limits.max_total); lower("max_eta_minutes", limits.max_eta_minutes); }
  if (tool === "preview_order") {
    // Only the user's own words set these. A limit invented by the model would block good orders.
    out.max_total = limits.max_total;
    out.max_eta_minutes = limits.max_eta_minutes;
  }
  return out;
}

export async function runGenie(opts: { user: User; history: UIMessage[]; text: string; state: GenieState; saveState: (s: GenieState) => Promise<void> }) {
  const { user, text } = opts;
  let state = startTurn(opts.state, text);
  await opts.saveState(state);
  const save = async (patch: Partial<GenieState>) => { state = { ...state, ...patch }; await opts.saveState(state); };

  // Genie is an MCP client of the same server that external assistants use, connected in-process.
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "genie", version: "1.0.0" });
  await buildMcpServer(user).connect(serverSide);
  await client.connect(clientSide);

  let placed: OrderView | undefined;
  // Models may ask for add_to_cart and preview_order in one step. Run calls strictly one after another.
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T,>(fn: () => Promise<T>) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

  const tools: ToolSet = {};
  for (const t of (await client.listTools()).tools) {
    tools[t.name] = dynamicTool({
      description: t.description,
      inputSchema: jsonSchema(t.inputSchema as any),
      execute: (raw) => inOrder(async () => {
        let args = applyLimits(t.name, (raw ?? {}) as Args, state);
        if (t.name === "place_order") {
          const reason = placeBlockedBecause(state, text);
          if (reason) return { error: { code: "AWAITING_USER_YES", message: reason } };
          args = { confirmation_id: state.pending!.id };
        }
        const res = await client.callTool({ name: t.name, arguments: args });
        const out = JSON.parse((res.content as { text: string }[])[0]!.text);

        if (t.name === "preview_order") {
          if (!res.isError) await save({ pending: { id: out.confirmation_id, turn: state.turn } });
          else await save({ pending: undefined, blockedBy: out.error?.code === "OVER_STATED_BUDGET" ? "max_total" : out.error?.code === "TOO_SLOW" ? "max_eta_minutes" : undefined });
        }
        if (t.name === "place_order") {
          if (out.error?.code === "SECOND_CONFIRMATION_REQUIRED") await save({ pending: { id: out.error.confirmation_id, turn: state.turn } });
          else if (!res.isError) { placed = out; await save({ ...freshState(), turn: state.turn }); } // limits belonged to that order
          else await save({ pending: undefined });
        }
        if (t.name === "add_to_cart" || t.name === "update_cart") await save({ pending: undefined });
        return out;
      }),
    });
  }

  return streamText({
    model: wrapLanguageModel({
      model: createGoogle({ apiKey: modelKey(), fetch: pacedFetch })(models()[0]!),
      middleware: { specificationVersion: "v4", wrapStream: async ({ doStream }) => placed ? { stream: asModelStream(receipt(placed, replyLanguage(text))) } : doStream() },
    }),
    instructions: systemPrompt(user, await viewCart(user), state, text),
    messages: await convertToModelMessages(opts.history.slice(-16), { ignoreIncompleteToolCalls: true }),
    tools,
    temperature: 0.2,
    maxRetries: 4,
    timeout: { chunkMs: 20_000 }, // a reply that stalls midway
    stopWhen: isStepCount(12),
    onEnd: () => client.close(),
    onError: ({ error }) => { console.error("genie:", error instanceof Error ? `${error.name}: ${error.message}` : error); void client.close(); },
  });
}
