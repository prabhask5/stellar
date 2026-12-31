import { zChangePasscodeRequest, zNewPasscode } from "@stellar/shared";
import { changePasscode, checkPasscode, proven } from "@/lib/server/auth";
import { api, json, preflight } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Changes the passcode. A session says the current one; a token has said it as its proof. */
export const POST = api(async (req) => {
  const { auth, body } = await proven(req);
  let next: string;
  if (auth.via === "token") next = zNewPasscode.parse(await body()).new_passcode;
  else {
    const asked = zChangePasscodeRequest.parse(await body());
    await checkPasscode(req, asked.current_passcode, null);
    next = asked.new_passcode;
  }
  return json({ ok: true, passcode_version: await changePasscode(req, next) });
});
