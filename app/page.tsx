import { cookies } from "next/headers";
import { AuthForm } from "@/components/auth-form";
import { Genie } from "@/components/genie";
import { SESSION_COOKIE, userFromToken } from "@/lib/auth";
import { latestChat } from "@/lib/genie/chats";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await userFromToken((await cookies()).get(SESSION_COOKIE)?.value, ["session"]);
  if (!user) return <AuthForm />;
  const chat = await latestChat(user);
  const { id: _id, lat: _lat, lng: _lng, ...me } = user;
  return <Genie me={me} chatId={chat?.id ?? crypto.randomUUID()} initial={chat?.messages ?? []} />;
}
