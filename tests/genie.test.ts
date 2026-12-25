import { afterEach, expect, it, vi } from "vitest";
import * as shop from "@/lib/commerce";
import { openTurn, runGenie } from "@/lib/genie/agent";
import { openChat, pastChats, readChat, saveMessages } from "@/lib/genie/chats";
import { freshState, isVague, type GenieState } from "@/lib/genie/limits";
import { dish, makeUser } from "./helpers";

afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

it.each([["yes", "Your order is placed!"], ["haan", "Aapka order ho gaya!"]])("confirms a placed order after '%s' even if the model then stops answering", async (text, start) => {
  const { user } = await makeUser();
  const d = await dish("d.price < 300");
  await shop.addToCart(user, { dish_id: d.id, quantity: 1 });
  const preview = await shop.previewOrder(user, {});

  let calls = 0;
  process.env.GEMINI_API_KEY = "test";
  vi.stubGlobal("fetch", async () => {
    if (++calls > 1) throw new Error("the model is down");
    const chunk = { candidates: [{ content: { role: "model", parts: [{ functionCall: { name: "place_order", args: { confirmation_id: "anything" } } }] }, finishReason: "STOP" }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  });
  const result = await runGenie({
    user, text, history: [{ id: "1", role: "user", parts: [{ type: "text", text }] }],
    state: { ...freshState(), turn: 1, pending: { id: preview.confirmation_id, turn: 1 } }, saveState: async () => {},
  });
  const reply = await result.text;
  const order = await shop.trackOrder(user);
  expect(reply).toContain(start);
  expect(reply).toContain(d.name);
  expect(reply).toContain(`₹${order.total}`);
  expect(calls).toBe(1);
});

it("does not let a yes reach an old preview once the talk has moved to other dishes", async () => {
  const { user } = await makeUser();
  const d = await dish("d.price < 300");
  await shop.addToCart(user, { dish_id: d.id, quantity: 1 });
  const preview = await shop.previewOrder(user, {});
  let state: GenieState = { ...freshState(), turn: 1, pending: { id: preview.confirmation_id, turn: 1, total: preview.total } };
  const say = async (text: string, tool: string, args = {}) => {
    const turn = await openTurn({ user, text, history: [], state, saveState: async (s) => { state = s; } });
    const out = await turn.call(tool, args); await turn.close(); return out;
  };
  await say("what desserts are there?", "search_restaurants", { cuisine: "Desserts" });
  expect((await say("yes", "place_order")).error.code).toBe("AWAITING_USER_YES");
  expect((await shop.pastOrders(user)).recent_orders).toEqual([]);
});

/** Runs one turn where the model may answer only `replies` times. */
async function turnWith(user: shop.User, text: string, state: GenieState, replies: object[]) {
  let calls = 0;
  process.env.GEMINI_API_KEY = "test";
  vi.stubGlobal("fetch", async () => {
    const part = replies[calls++];
    if (!part) throw new Error("the model is down");
    return new Response(`data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP" }] })}\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  });
  const result = await runGenie({ user, text, history: [{ id: "1", role: "user", parts: [{ type: "text", text }] }], state, saveState: async () => {} });
  return { reply: await result.text, calls };
}

it("asks one question about a vague first message, without a model call", async () => {
  const { user } = await makeUser();
  const { reply, calls } = await turnWith(user, "something nice", freshState(), []);
  expect(calls).toBe(0);
  expect(reply).toMatch(/\?$/);
  expect((await shop.viewCart(user)).items).toEqual([]);
});

it.each(["something nice", "I'm hungry", "hi, i am so hungry!", "get me something good", "kuch accha khilao"])("sees '%s' as vague", (t) => expect(isVague(t)).toBe(true));
it.each(["something spicy", "something nice under 300", "good biryani", "yes", "something sweet", "healthy food", "I'm hungry, get me a dosa"])("sees '%s' as a request", (t) => expect(isVague(t)).toBe(false));

it("asks for the second yes in code, with the amount, and orders nothing", async () => {
  const { user } = await makeUser();
  const d = await dish("d.price BETWEEN 250 AND 400");
  await shop.addToCart(user, { dish_id: d.id, quantity: 10 });
  const preview = await shop.previewOrder(user, {});
  const { reply, calls } = await turnWith(user, "yes", { ...freshState(), turn: 1, pending: { id: preview.confirmation_id, turn: 1 } }, [{ functionCall: { name: "place_order", args: {} } }]);
  expect(calls).toBe(1);
  expect(reply).toContain(`₹${preview.total.toLocaleString("en-IN")}`);
  expect(reply).toMatch(/\?$/);
  await expect(shop.trackOrder(user)).rejects.toThrow();
});

it("lists a user's own chats by their first message, and nobody else's", async () => {
  const { user } = await makeUser(), { user: other } = await makeUser();
  const said = (text: string) => [{ id: "1", role: "user" as const, parts: [{ type: "text" as const, text }] }];
  await openChat(user, "chat-one-1"); await saveMessages(user, "chat-one-1", said("spicy dosa"));
  await openChat(user, "chat-empty"); // never used, so not listed
  await openChat(user, "chat-two-2"); await saveMessages(user, "chat-two-2", said("x".repeat(200)));
  expect(await pastChats(user)).toEqual([{ id: "chat-two-2", title: "x".repeat(60) }, { id: "chat-one-1", title: "spicy dosa" }]);
  expect(await pastChats(other)).toEqual([]);
  expect((await readChat(user, "chat-one-1"))?.messages).toHaveLength(1);
  expect(await readChat(other, "chat-one-1")).toBeNull();
});

it("keeps the part from another restaurant for its own order, with its own preview and yes", async () => {
  const { user } = await makeUser();
  const d = await dish("d.price < 300");
  let state: GenieState = freshState();
  const turn = async (text: string, ...calls: [string, object][]) => {
    const t = await openTurn({ user, text, history: [], state, saveState: async (s) => { state = s; } });
    const out: any[] = [];
    for (const [name, args] of calls) out.push(await t.call(name, args));
    await t.close();
    return { out, said: t.scripted(), instructions: t.instructions };
  };
  await turn("a thali and momos under 900, no soy", ["add_to_cart", { dish_id: d.id }], ["save_for_next_order", { request: "2 veg momos" }], ["preview_order", {}]);
  const placed = await turn("yes", ["place_order", {}]);
  expect(placed.out[0].next_order).toBe("2 veg momos");
  expect(placed.said).toContain("Next up: 2 veg momos");
  expect(state.limits).toMatchObject({ max_total: 900, avoid_allergens: ["soy"] }); // still the same request
  // This yes means "go on", so it cannot order anything by itself.
  const go = await turn("yes", ["place_order", {}]);
  expect(go.instructions).toContain("2 veg momos");
  expect(go.out[0].error.code).toBe("AWAITING_USER_YES");
  expect((await shop.pastOrders(user)).recent_orders).toHaveLength(1);
  await turn("actually, a coffee");
  expect(state.next).toBeUndefined();
});
