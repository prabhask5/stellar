import { api, json, preflight } from "@/lib/server/http";
import { askForNew } from "@/lib/server/passkeys";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** What the browser is asked, to make a passkey for this address. */
export const POST = api(async (req) => {
  await authenticate(req, { verify: true });
  return json(await askForNew(req));
});
