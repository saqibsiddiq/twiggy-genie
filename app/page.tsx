import { cookies } from "next/headers";
import { Genie } from "@/components/genie";
import { Welcome } from "@/components/welcome";
import { SESSION_COOKIE, userFromToken } from "@/lib/auth";
import { pastOrders } from "@/lib/commerce";
import { latestChat } from "@/lib/genie/chats";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await userFromToken((await cookies()).get(SESSION_COOKIE)?.value, ["session"]);
  if (!user) return <Welcome />;
  const [chat, past] = await Promise.all([latestChat(user), pastOrders(user, 3)]);
  const usual = past.favourites.find((f) => f.available_now);
  const { id: _id, lat: _lat, lng: _lng, ...me } = user;
  return <Genie me={me} usual={usual && { dish_id: usual.dish_id, name: usual.name, restaurant: usual.restaurant }} chatId={chat?.id ?? crypto.randomUUID()} initial={chat?.messages ?? []} />;
}
