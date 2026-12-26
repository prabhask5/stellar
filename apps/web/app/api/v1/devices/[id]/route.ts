import { zId } from "@stellar/shared";
import { forgetDevice, revokeToken, tokenOf } from "@/lib/server/api-tokens";
import { logAuthEvent, revokeDevice } from "@/lib/server/auth";
import { ApiError, api, clientIp, json, preflight } from "@/lib/server/http";
import { streamsAreOn } from "@/lib/server/live";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/**
 * Signs one device out. A device that a token has registered goes with its token, which would
 * otherwise bring it back; the others need DATABASE_URL, to end their session. A token can only
 * take its own device away, and stays valid.
 */
export const DELETE = api<{ id: string }>(async (req, params) => {
  const auth = await authenticate(req, { verify: true, tokens: true });
  const id = zId.parse(params.id);
  if (auth.via === "token") {
    if (auth.deviceId !== id) throw new ApiError("not_found", "That is not this token's device.");
    await forgetDevice(id);
    if (auth.tokenId) streamsAreOn(auth.tokenId, null);
    return json({ ok: true });
  }
  const token = await tokenOf(id);
  const found = token ? await revokeToken(token) : await revokeDevice(id);
  if (!found) throw new ApiError("not_found", "That device was not found.");
  await logAuthEvent(token ? "token_revoked" : "device_revoked", null, clientIp(req));
  return json({ ok: true });
});
