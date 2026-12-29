import { zApplePushKey } from "@stellar/shared";
import { appleKeyProblem, normalizeAppleKey } from "@/lib/server/apple-push";
import { requireConfig, updateStoredConfig } from "@/lib/server/config";
import { ApiError, api, json, preflight, readJson } from "@/lib/server/http";
import { type AuthContext, authenticate } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

async function status(auth: AuthContext) {
  const config = requireConfig();
  const { count } = await auth.supabase
    .from("sp_apple_tokens")
    .select("id", { count: "exact", head: true })
    .eq("kind", "device");
  return json({
    configured: config.applePush !== null,
    key_id: config.applePush?.keyId ?? null,
    team_id: config.applePush?.teamId ?? null,
    from_env: config.fromEnv.applePush,
    devices: count ?? 0,
  });
}

function changeable(): void {
  if (requireConfig().fromEnv.applePush)
    throw new ApiError("conflict", "The Apple key is set in the server's environment.");
}

export const GET = api(async (req) => status(await authenticate(req, { tokens: true })));

/** Stores the key. It goes into the encrypted config and never comes back out. */
export const PUT = api(async (req) => {
  // Changes the server's own configuration, so the auth server is asked about the token.
  const auth = await authenticate(req, { verify: true, tokens: true });
  changeable();
  const body = zApplePushKey.parse(await readJson(req));
  const problem = appleKeyProblem(body.key);
  if (problem) throw new ApiError("bad_request", problem);
  updateStoredConfig({
    applePush: { keyId: body.key_id, teamId: body.team_id, key: normalizeAppleKey(body.key) },
  });
  return status(auth);
});

export const DELETE = api(async (req) => {
  const auth = await authenticate(req, { verify: true, tokens: true });
  changeable();
  updateStoredConfig({ applePush: null });
  return status(auth);
});
