import { type DeviceInfo, zDeviceRegister } from "@stellar/shared";
import { cookies } from "next/headers";
import { registerDevice } from "@/lib/server/api-tokens";
import { canRevokeDevices } from "@/lib/server/auth";
import { ApiError, api, json, preflight, readJson } from "@/lib/server/http";
import { withOnline } from "@/lib/server/live";
import { guard } from "@/lib/server/resource";
import { adminClient, authenticate, DEVICE_COOKIE } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** Devices that have signed in, most recently seen first. */
export const GET = api(async (req) => {
  const auth = await authenticate(req, { tokens: true });
  const { data, error } = await auth.supabase
    .from("sp_devices")
    .select("id, name, kind, last_seen_at, created_at, revoked_at, auth_session_id, star")
    .order("last_seen_at", { ascending: false });
  if (error) throw new ApiError("upstream_error", error.message);
  const store = await cookies();
  const cookieDevice = store.get(DEVICE_COOKIE)?.value ?? null;
  const devices: DeviceInfo[] = (data ?? []).map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind as DeviceInfo["kind"],
    last_seen_at: d.last_seen_at,
    created_at: d.created_at,
    revoked_at: d.revoked_at,
    star: d.star,
    current:
      (auth.sessionId !== null && d.auth_session_id === auth.sessionId) ||
      d.id === (auth.via === "token" ? auth.deviceId : cookieDevice),
  }));
  return json({
    data: withOnline(devices),
    can_revoke: canRevokeDevices(),
    server_time: new Date().toISOString(),
  });
});

/**
 * Names the device the caller is on. For a caller with an API token this is what makes it one:
 * it gets a star, what it changes carries its id, and it can register for pushes.
 */
export const POST = api(async (req) => {
  const auth = await guard(req);
  const { name } = zDeviceRegister.parse(await readJson(req));
  if (auth.tokenId) return json(await registerDevice(auth.tokenId, name), { status: 201 });
  const { data, error } = await adminClient()
    .from("sp_devices")
    .update({ name })
    .eq("auth_session_id", auth.sessionId ?? "")
    .is("revoked_at", null)
    .select("id, name, kind, last_seen_at, created_at, revoked_at, star")
    .maybeSingle();
  if (error) throw new ApiError("upstream_error", error.message);
  if (!data) throw new ApiError("not_found", "This session has no device.");
  return json({ ...data, current: true }, { status: 201 });
});
