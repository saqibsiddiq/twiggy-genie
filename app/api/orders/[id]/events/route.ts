import { trackOrder } from "@/lib/commerce";
import { authed } from "@/lib/http";

export const maxDuration = 300;

/** Server-sent events: one message per status change. EventSource reconnects by itself if the stream is cut. */
export const GET = authed(async (user, req, { id }) => {
  const first = await trackOrder(user, id);
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      let order = first, sent = "";
      try {
        while (!req.signal.aborted) {
          ctrl.enqueue(enc.encode(order.status !== sent ? `data: ${JSON.stringify(order)}\n\n` : ": keep-alive\n\n"));
          sent = order.status;
          if (sent === "DELIVERED" || sent === "CANCELLED") break;
          await new Promise((r) => setTimeout(r, 2000));
          order = await trackOrder(user, id);
        }
        ctrl.close();
      } catch { /* the client went away */ }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
});
