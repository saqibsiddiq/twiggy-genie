import { createGoogle } from "@ai-sdk/google";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { convertToModelMessages, dynamicTool, isStepCount, jsonSchema, streamText, wrapLanguageModel, type ToolSet, type UIMessage } from "ai";
import { cartContributors, viewCart, type User } from "../commerce";
import { buildMcpServer } from "../mcp";
import { tighten } from "../rules";
import { freshState, isVague, placeBlockedBecause, replyLanguage, startTurn, type GenieState } from "./limits";
import { models, pacedFetch } from "./pace";
import { systemPrompt } from "./prompt";
import { asModelStream, askAgain, askWhat, receipt } from "./receipt";

export const modelKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;

type Args = Record<string, any>;

/** Genie's own memory, not part of the MCP contract: one order comes from one restaurant, so the rest waits its turn. */
const SAVE_NEXT = {
  name: "save_for_next_order",
  description: "Remember what the user also wants from ANOTHER restaurant. The app offers it as soon as the current order is placed. Pass everything still to be ordered; an empty string forgets it.",
  inputSchema: { type: "object" as const, properties: { request: { type: "string", description: 'In the user\'s words, for example "2 veg momos, not spicy"' } }, required: ["request"] },
};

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

export interface TurnOptions { user: User; history: UIMessage[]; text: string; state: GenieState; saveState: (s: GenieState) => Promise<void> }

/** The tools with Genie's guards around them. Every model gets exactly these, so no model can skip a rule. */
export async function openTurn(opts: TurnOptions) {
  const { user, text } = opts;
  let state = startTurn(opts.state, text);
  await opts.saveState(state);
  const save = async (patch: Partial<GenieState>) => { state = { ...state, ...patch }; await opts.saveState(state); };

  // Genie is an MCP client of the same server that external assistants use, connected in-process.
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "genie", version: "1.0.0" });
  await buildMcpServer(user).connect(serverSide);
  await client.connect(clientSide);

  // A reply that code writes instead of the model. A vague first message gets one question; after that the model carries the talk.
  let scripted = state.turn === 1 && isVague(text) ? askWhat(replyLanguage(text)) : undefined;
  // Models may ask for add_to_cart and preview_order in one step. Run calls strictly one after another.
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T,>(fn: () => Promise<T>) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

  const call = (name: string, raw: unknown) => inOrder(async () => {
    if (name === SAVE_NEXT.name) {
      const request = String((raw as Args)?.request ?? "").trim().slice(0, 200);
      await save({ next: request ? { request } : undefined });
      return { saved: request || null };
    }
    let args = applyLimits(name, (raw ?? {}) as Args, state);
    if (name === "place_order") {
      const reason = placeBlockedBecause(state, text);
      if (reason) return { error: { code: "AWAITING_USER_YES", message: reason } };
      args = { confirmation_id: state.pending!.id };
    }
    // The talk has moved to other dishes, so a later "yes" is not about the old preview.
    if ((name === "search_restaurants" || name === "get_menu") && state.pending && state.pending.turn < state.turn) await save({ pending: undefined });
    const res = await client.callTool({ name: name, arguments: args });
    const out = JSON.parse((res.content as { text: string }[])[0]!.text);

    if (name === "preview_order") {
      if (!res.isError) await save({ pending: { id: out.confirmation_id, turn: state.turn, total: out.total } });
      else await save({ pending: undefined, blockedBy: out.error?.code === "OVER_STATED_BUDGET" ? "max_total" : out.error?.code === "TOO_SLOW" ? "max_eta_minutes" : undefined });
    }
    if (name === "place_order") {
      if (out.error?.code === "SECOND_CONFIRMATION_REQUIRED") {
        await save({ pending: { id: out.error.confirmation_id, turn: state.turn, total: out.error.total } });
        scripted = askAgain(out.error.total, replyLanguage(text));
      }
      else if (!res.isError) {
        const next = state.next && { request: state.next.request, due: state.turn + 1 };
        scripted = receipt(out, replyLanguage(text), next?.request);
        // Limits belonged to that order, unless the rest of the same request is still to come.
        await save({ ...freshState(), turn: state.turn, pending: undefined, next, ...(next && { limits: state.limits }) });
        if (next) out.next_order = next.request;
      }
      else await save({ pending: undefined });
    }
    if (name === "add_to_cart" || name === "update_cart") await save({ pending: undefined });
    return out;
  });
  return {
    call, tools: [...(await client.listTools()).tools, SAVE_NEXT], scripted: () => scripted, close: () => client.close(),
    instructions: systemPrompt(user, await viewCart(user), state, text, (await cartContributors(user)).length > 0),
  };
}

export async function runGenie(opts: TurnOptions) {
  const { text } = opts;
  const turn = await openTurn(opts);
  const tools: ToolSet = {};
  for (const t of turn.tools) {
    tools[t.name] = dynamicTool({ description: t.description, inputSchema: jsonSchema(t.inputSchema as any), execute: (raw) => turn.call(t.name, raw) });
  }

  return streamText({
    model: wrapLanguageModel({
      model: createGoogle({ apiKey: modelKey(), fetch: pacedFetch })(models()[0]!),
      middleware: { specificationVersion: "v4", wrapStream: async ({ doStream }) => { const said = turn.scripted(); return said ? { stream: asModelStream(said) } : doStream(); } },
    }),
    instructions: turn.instructions,
    messages: await convertToModelMessages(opts.history.slice(-16), { ignoreIncompleteToolCalls: true }),
    tools,
    temperature: 0.2,
    maxRetries: 4,
    timeout: { chunkMs: 20_000 }, // a reply that stalls midway
    stopWhen: isStepCount(12),
    onEnd: () => turn.close(),
    onError: ({ error }) => { console.error("genie:", error instanceof Error ? `${error.name}: ${error.message}` : error); void turn.close(); },
  });
}
