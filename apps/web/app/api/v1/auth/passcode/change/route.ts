import { zChangePasscodeRequest, zNewPasscode } from "@stellar/shared";
import { changePasscode, checkPasscode, proven } from "@/lib/server/auth";
import { api, json, preflight } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Changes the passcode. A session says the current one; a token has said it as its proof. */
export const POST = api(async (req) => {
  const { hash, stands, body } = await proven(req);
  if (hash) {
    const { new_passcode } = zNewPasscode.parse(await body());
    const passcode_version = await changePasscode(req, { hash, stands }, new_passcode);
    return json({ ok: true, passcode_version });
  }
  const asked = zChangePasscodeRequest.parse(await body());
  const shown = { hash: await checkPasscode(req, asked.current_passcode, null) };
  const passcode_version = await changePasscode(req, shown, asked.new_passcode);
  return json({ ok: true, passcode_version });
});
