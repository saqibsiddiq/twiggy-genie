import { afterEach, expect, it, vi } from "vitest";
import * as shop from "@/lib/commerce";
import { openTurn, runGenie } from "@/lib/genie/agent";
import { freshState, type GenieState } from "@/lib/genie/limits";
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
