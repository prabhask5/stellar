import { zId } from "@stellar/shared";
import { revokeToken } from "@/lib/server/api-tokens";
import { logAuthEvent, proven } from "@/lib/server/auth";
import { ApiError, api, clientIp, json, preflight } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Revokes one, at once. */
export const DELETE = api<{ id: string }>(async (req, params) => {
  await proven(req);
  if (!(await revokeToken(zId.parse(params.id))))
    throw new ApiError("not_found", "That token was not found.");
  await logAuthEvent("token_revoked", null, clientIp(req));
  return json({ ok: true });
});
