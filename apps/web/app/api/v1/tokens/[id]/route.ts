import { zId } from "@stellar/shared";
import { revokeToken } from "@/lib/server/api-tokens";
import { logAuthEvent } from "@/lib/server/auth";
import { ApiError, api, clientIp, json, preflight } from "@/lib/server/http";
import { authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Revokes one, at once. */
export const DELETE = api<{ id: string }>(async (req, params) => {
  await authenticate(req, { verify: true });
  if (!(await revokeToken(zId.parse(params.id))))
    throw new ApiError("not_found", "That token was not found.");
  await logAuthEvent("token_revoked", null, clientIp(req));
  return json({ ok: true });
});
