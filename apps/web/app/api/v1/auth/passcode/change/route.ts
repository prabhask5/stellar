import { zChangePasscodeRequest } from "@stellar/shared";
import { changePasscode } from "@/lib/server/auth";
import { api, json, preflight, readJson } from "@/lib/server/http";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Changes the passcode. Requires a session and the current passcode. */
export const POST = api(async (req) => {
  await authenticate(req, { verify: true });
  const body = zChangePasscodeRequest.parse(await readJson(req));
  const passcode_version = await changePasscode(req, body.current_passcode, body.new_passcode);
  return json({ ok: true, passcode_version });
});
