import { createUIMessageStreamResponse, generateId, toUIMessageStream, type UIMessage } from "ai";
import { z } from "zod";
import { RuleError } from "@/lib/commerce";
import { MODEL, runGenie } from "@/lib/genie/agent";
import { latestChat, openChat, saveMessages, saveState } from "@/lib/genie/chats";
import { waiting } from "@/lib/genie/pace";
import { authed } from "@/lib/http";

export const maxDuration = 120;
const Body = z.object({ id: z.string().regex(/^[\w-]{8,64}$/), text: z.string().trim().min(1).max(1000) });

export const GET = authed(async (user) => {
  const chat = await latestChat(user);
  return { id: chat?.id ?? null, messages: chat?.messages ?? [] };
});

/** The client sends only its new text. History and confirmation state live on the server, so neither can be forged. */
export const POST = authed(async (user, req) => {
  const { id, text } = Body.parse(await req.json());
  const chat = await openChat(user, id);
  if (!chat) throw new RuleError("NOT_FOUND", "There is no such chat.");
  const mine: UIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }] };
  const history = [...chat.messages, mine];
  await saveMessages(user, id, history);

  const started = Date.now();
  const queued = { ms: 0 };
  const result = await waiting.run(queued, () => runGenie({ user, history, text, state: chat.state, saveState: (s) => saveState(user, id, s) }));
  void result.consumeStream(); // finish and save even if the browser disconnects
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: history,
      generateMessageId: generateId,
      messageMetadata: ({ part }) => part.type === "finish" ? { model: MODEL, ms: Date.now() - started - queued.ms, queued_ms: queued.ms, usage: part.totalUsage } : undefined,
      onEnd: ({ messages }) => saveMessages(user, id, messages),
      onError: () => "Genie could not reach its model just now. Your cart is safe. Please try again.",
    }),
  });
});
