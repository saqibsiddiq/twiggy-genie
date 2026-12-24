import { getDb } from "@/lib/db";
import { modelKey } from "@/lib/genie/agent";
import { guard } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = () => guard(async () => {
  const [r] = await (await getDb()).query("SELECT (SELECT count(*) FROM restaurants)::int restaurants, (SELECT count(*) FROM dishes)::int dishes");
  return { ok: true, ...r, model_key: Boolean(modelKey()) };
});
