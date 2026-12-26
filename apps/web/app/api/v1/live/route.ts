import { NextResponse } from "next/server";
import { stillKnown } from "@/lib/server/api-tokens";
import { requireConfig } from "@/lib/server/config";
import { ApiError, api, preflight } from "@/lib/server/http";
import { hub, type Listener } from "@/lib/server/live";
import { liveDeps } from "@/lib/server/live-upstream";
import { guard } from "@/lib/server/resource";
import { type AuthContext, decodeJwt, sessionIsOver, statelessClient } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** This many events unread, and nobody is reading. */
const UNREAD_MAX = 64;

/** Whether the token has not been revoked, or the session not ended, since the stream began. */
async function allowed(auth: AuthContext): Promise<boolean> {
  if (auth.tokenId) return (await stillKnown([auth.tokenId])).has(auth.tokenId);
  // An access token holds for an hour. Its app has a newer one then, and connects with that.
  if (Number(decodeJwt(auth.token)?.exp ?? 0) * 1000 < Date.now()) return false;
  const { error } = await statelessClient(requireConfig()).auth.getUser(auth.token);
  return !(error && sessionIsOver(error));
}

/** Says "something changed", with the newest sync cursor and nothing else. See lib/server/live.ts. */
export const GET = api(async (req) => {
  const auth = await guard(req);
  const live = hub(liveDeps);
  if (live.full())
    throw new ApiError("rate_limited", "Too many devices are listening. Try again later.", 30);
  const encoder = new TextEncoder();
  let leave = () => {};
  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        const write = (text: string) => controller.enqueue(encoder.encode(text));
        const listener: Listener = {
          tokenId: auth.tokenId ?? null,
          deviceId: auth.deviceId ?? null,
          send(text) {
            if ((controller.desiredSize ?? 0) < -UNREAD_MAX) return false;
            try {
              write(text);
              return true;
            } catch {
              return false;
            }
          },
          end() {
            try {
              controller.close();
            } catch {
              // It was closed from the other side.
            }
          },
          allowed: () => allowed(auth),
        };
        // Something at once, so that everything on the way passes the headers on.
        write("retry: 1000\n: connected\n\n");
        leave = live.join(listener);
      },
      cancel: () => leave(),
    },
    { highWaterMark: 1 },
  );
  if (req.signal.aborted) leave();
  else req.signal.addEventListener("abort", () => leave(), { once: true });
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // Next.js would compress it, and hold it back to do so.
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
