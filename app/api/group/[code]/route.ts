import { z } from "zod";
import { groupAdd, groupView } from "@/lib/group";
import { caller, guard, limitRate } from "@/lib/http";

type Ctx = { params: Promise<{ code: string }> };
const Add = z.object({ name: z.string().max(60), dish_id: z.string(), quantity: z.number().int().min(1).max(10).default(1) });

export const GET = (_req: Request, { params }: Ctx) => guard(async () => groupView((await params).code));
export const POST = (req: Request, { params }: Ctx) => guard(async () => {
  await limitRate("group-add", caller(req), 60);
  const b = Add.parse(await req.json());
  return groupAdd((await params).code, b.name, b.dish_id, b.quantity);
});
