import { zApplePushRegister, zApplePushUnregister } from "@stellar/shared";
import { appleTokensChanged } from "@/lib/server/apple-push";
import { ApiError, api, json, preflight, readJson } from "@/lib/server/http";
import { guard, rpc } from "@/lib/server/resource";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Registers (or refreshes) an iPhone app's token. */
export const POST = api(async (req) => {
  const auth = await guard(req);
  const body = zApplePushRegister.parse(await readJson(req));
  // What belongs to no device would go on being sent to after the token is revoked.
  if (auth.via === "token" && !auth.deviceId)
    throw new ApiError("conflict", "Name this device first, with POST /devices.");
  // The caller's own device, unless a session says otherwise.
  const deviceId =
    auth.deviceId ?? body.device_id ?? (await rpc<string | null>(auth, "sp__device"));
  const { error } = await auth.supabase.from("sp_apple_tokens").upsert(
    {
      user_id: auth.userId,
      token: body.token,
      kind: body.kind,
      environment: body.environment,
      topic: body.topic,
      device_id: deviceId,
    },
    { onConflict: "token" },
  );
  if (error) throw new ApiError("upstream_error", error.message);
  appleTokensChanged();
  return json({ ok: true }, { status: 201 });
});

/** Removes a token. Idempotent. */
export const DELETE = api(async (req) => {
  const auth = await guard(req);
  const { token } = zApplePushUnregister.parse(await readJson(req));
  const { error } = await auth.supabase.from("sp_apple_tokens").delete().eq("token", token);
  if (error) throw new ApiError("upstream_error", error.message);
  appleTokensChanged();
  return json({ ok: true });
});
