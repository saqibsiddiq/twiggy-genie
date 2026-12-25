import { pastChats } from "@/lib/genie/chats";
import { authed } from "@/lib/http";

export const GET = authed(async (user) => ({ chats: await pastChats(user) }));
