import { logAuthEvent, proven } from "@/lib/server/auth";
import { ApiError, api, clientIp, json, preflight } from "@/lib/server/http";
import { removePasskey } from "@/lib/server/passkeys";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** The passkey opens nothing from now on. The passcode does. */
export const DELETE = api<{ id: string }>(async (req, { id }) => {
  await proven(req);
  if (!removePasskey(id)) throw new ApiError("not_found", "That passkey was not found.");
  await logAuthEvent("passkey_removed", null, clientIp(req));
  return json({ ok: true });
});
