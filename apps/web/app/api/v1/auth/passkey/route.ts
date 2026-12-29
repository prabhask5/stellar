import { zPasskeyRequest } from "@stellar/shared";
import { passkeyLogin } from "@/lib/server/auth";
import { api, json, preflight, readJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Signs the hidden owner in with a passkey. The answer is the passcode's. */
export const POST = api(async (req) => {
  const { deviceId, session } = await passkeyLogin(req, zPasskeyRequest.parse(await readJson(req)));
  return json({ ok: true as const, device_id: deviceId, ...(session ? { session } : {}) });
});
