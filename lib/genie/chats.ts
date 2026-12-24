import type { UIMessage } from "ai";
import type { User } from "../commerce";
import { getDb } from "../db";
import { freshState, type GenieState } from "./limits";

export interface Chat { id: string; messages: UIMessage[]; state: GenieState }

/** Returns the chat, creating it on first use. Null when the id belongs to somebody else. */
export async function openChat(user: User, id: string): Promise<Chat | null> {
  const db = await getDb();
  await db.query("INSERT INTO chats (id, user_id, state) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, user.id, JSON.stringify(freshState())]);
  const [c] = await db.query("SELECT id, messages, state FROM chats WHERE id = $1 AND user_id = $2", [id, user.id]);
  return (c as Chat) ?? null;
}
export async function latestChat(user: User): Promise<Chat | null> {
  const [c] = await (await getDb()).query("SELECT id, messages, state FROM chats WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1", [user.id]);
  return (c as Chat) ?? null;
}
export async function saveMessages(user: User, id: string, messages: UIMessage[]) {
  await (await getDb()).query("UPDATE chats SET messages = $3, updated_at = now() WHERE id = $1 AND user_id = $2", [id, user.id, JSON.stringify(messages)]);
}
export async function saveState(user: User, id: string, state: GenieState) {
  await (await getDb()).query("UPDATE chats SET state = $3 WHERE id = $1 AND user_id = $2", [id, user.id, JSON.stringify(state)]);
}
