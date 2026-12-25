import { createUIMessageStream, createUIMessageStreamResponse, generateId, toUIMessageStream, type UIMessage } from "ai";
import { z } from "zod";
import { RuleError } from "@/lib/commerce";
import { runGenie } from "@/lib/genie/agent";
import { runLocalClaude, useLocalClaude } from "@/lib/genie/local-claude";
import { latestChat, openChat, readChat, saveMessages, saveState } from "@/lib/genie/chats";
import { QuotaError, waiting } from "@/lib/genie/pace";
import { authed, limitRate } from "@/lib/http";

export const maxDuration = 120;
const Body = z.object({ id: z.string().regex(/^[\w-]{8,64}$/), text: z.string().trim().min(1).max(1000) });

export const GET = authed(async (user, req) => {
  const asked = new URL(req.url).searchParams.get("id");
  const chat = asked ? await readChat(user, asked) : await latestChat(user);
  if (asked && !chat) throw new RuleError("NOT_FOUND", "There is no such chat.");
  return { id: chat?.id ?? null, messages: chat?.messages ?? [] };
});

/** The client sends only its new text. History and confirmation state live on the server, so neither can be forged. */
export const POST = authed(async (user, req) => {
  await limitRate("chat", user.id, 20);
  const { id, text } = Body.parse(await req.json());
  const chat = await openChat(user, id);
  if (!chat) throw new RuleError("NOT_FOUND", "There is no such chat.");
  const mine: UIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }] };
  const history = [...chat.messages, mine];
  await saveMessages(user, id, history);

  const turn = { user, history, text, state: chat.state, saveState: (s: typeof chat.state) => saveState(user, id, s) };
  if (useLocalClaude()) {
    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        originalMessages: history, generateId,
        execute: ({ writer }) => runLocalClaude(turn, (chunk) => writer.write(chunk)),
        onEnd: ({ messages }) => saveMessages(user, id, messages),
        onError: (e) => { console.error("genie (local Claude):", e); return "Genie could not reach Claude just now. Your cart is safe. Please try again."; },
      }),
    });
  }

  const started = Date.now();
  const queued: { ms: number; model?: string } = { ms: 0 };
  const result = await waiting.run(queued, () => runGenie(turn));
  void result.consumeStream(); // finish and save even if the browser disconnects
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: history,
      generateMessageId: generateId,
      messageMetadata: ({ part }) => part.type === "finish" ? { model: queued.model, ms: Date.now() - started - queued.ms, queued_ms: queued.ms, usage: part.totalUsage } : undefined,
      onEnd: ({ messages }) => saveMessages(user, id, messages),
      onError: (e) => e instanceof QuotaError ? "Genie has used up its model quota for today. Your cart is safe, and assistants connected over MCP still work." : "Genie could not reach its model just now. Your cart is safe. Please try again.",
    }),
  });
});
