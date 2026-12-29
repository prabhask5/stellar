import { z } from "zod";
import { checkPasscode } from "@/lib/server/auth";
import { api, json, readJson } from "@/lib/server/http";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";

/**
 * What a page that was open during the update to 1.1 still asks, to unlock itself. Not part of the
 * described API: the lock is the device's own by now (lib/client/lock.ts).
 */
export const POST = api(async (req) => {
  await authenticate(req);
  const { pin } = z.object({ pin: z.string().min(1).max(64) }).parse(await readJson(req));
  await checkPasscode(req, pin, "web");
  return json({ ok: true });
});
