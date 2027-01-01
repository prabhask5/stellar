import { createHash, randomBytes } from "node:crypto";
import type { ApiToken, ApiTokenCreated, DeviceInfo } from "@stellar/shared";
import type { NextRequest } from "next/server";
import { appleTokensChanged } from "./apple-push";
import { type ReadyConfig, requireConfig } from "./config";
import { ApiError, clientIp } from "./http";
import { endStreams, streamsAreOn } from "./live";
import { quiet } from "./leaving";
import { rateLimit } from "./rate-limit";
import { away as tokensAway, rowsFrom, rowsOf } from "./rows";
import { OWNER_EMAIL } from "./setup";
import { adminClient, decodeJwt, statelessClient } from "./supabase";

/**
 * API tokens: how a Shortcut, a script or another program of the owner's calls the API. A token
 * does not expire, can be revoked at once, and is kept as its SHA-256 only. (A token is 256 random
 * bits, so unlike the passcode it needs no slow hash.)
 */
export const TOKEN_PREFIX = "sp_";
const COLUMNS = "id, name, hint, last_used_at, created_at";
/** How many requests a minute one address may make with a token that is not known. */
const UNKNOWN_PER_MINUTE = 30;

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

/** `asks`: the token that wants to know, which is marked. */
export async function listTokens(asks?: string): Promise<ApiToken[]> {
  const config = requireConfig();
  const rows = rowsFrom(
    await adminClient(config)
      .from("sp_api_tokens")
      .select(COLUMNS)
      .eq("user_id", config.ownerUserId)
      .order("created_at", { ascending: true }),
  );
  return rows.map((row) => (row.id === asks ? { ...row, current: true } : row));
}

/** Makes a token. This is the only time it can be shown. */
export async function createToken(name: string): Promise<ApiTokenCreated> {
  const config = requireConfig();
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const { data, error } = await adminClient(config)
    .from("sp_api_tokens")
    .insert({
      user_id: config.ownerUserId,
      name,
      token_hash: hashOf(token),
      hint: token.slice(0, TOKEN_PREFIX.length + 4),
    })
    .select(COLUMNS)
    .single();
  if (error) throw new ApiError("upstream_error", error.message);
  // Else it would be shown, and open nothing.
  if (typeof data.id !== "string") throw tokensAway();
  return { ...data, token };
}

/**
 * Whoever holds it is refused from the next request on. The device it had registered goes with
 * it, and with that its star and its push tokens. False when there is no such token. The token is the last
 * to go, and the device's row keeps its place until then: asked again by either's id, the rest is done.
 */
export async function revokeToken(id: string): Promise<boolean> {
  const config = requireConfig();
  const admin = adminClient(config);
  const [token] = rowsFrom(
    await admin
      .from("sp_api_tokens")
      .select("id, device_id")
      .eq("id", id)
      .eq("user_id", config.ownerUserId),
  );
  if (!token) return false;
  const device = token.device_id;
  if (device) {
    await quiet([device]);
    rowsFrom(
      await admin
        .from("sp_devices")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", device)
        .select("id"),
    );
  }
  const [gone] = rowsFrom(
    await admin
      .from("sp_api_tokens")
      .delete()
      .eq("id", id)
      .eq("user_id", config.ownerUserId)
      .select("id"),
  );
  endStreams(id);
  // (It is off the list by now: a row that stays behind is seen by nobody.)
  if (device)
    await forgetDevice(device).catch((error: unknown) =>
      console.warn("[tokens] the row of a stopped token's device stays", error),
    );
  return gone !== undefined;
}

export interface KnownToken {
  id: string;
  deviceId: string | null;
}

/** Which token this is, and the device it has registered. Refuses one that is not known, or was stopped. */
export async function knownToken(
  req: NextRequest,
  token: string,
  config: ReadyConfig,
): Promise<KnownToken> {
  const admin = adminClient(config);
  const rows = rowsOf(
    await admin
      .from("sp_api_tokens")
      .select("id, last_used_at, device_id")
      .eq("token_hash", hashOf(token))
      .eq("user_id", config.ownerUserId),
  );
  if (!rows) throw tokensAway();
  const [data] = rows;
  if (!data) {
    const limited = rateLimit(`token:${clientIp(req)}`, UNKNOWN_PER_MINUTE, 60_000);
    if (!limited.allowed)
      throw new ApiError(
        "rate_limited",
        "Too many requests. Wait a moment and try again.",
        limited.retryAfterSeconds,
      );
    throw new ApiError("unauthorized", "That API token isn't known, or was stopped.");
  }
  // Once a minute is enough to say when it was last used.
  if (Date.now() - Date.parse(data.last_used_at ?? "1970-01-01") > 60_000) {
    const now = new Date().toISOString();
    await admin.from("sp_api_tokens").update({ last_used_at: now }).eq("id", data.id);
    if (data.device_id)
      await admin.from("sp_devices").update({ last_seen_at: now }).eq("id", data.device_id);
  }
  return { id: data.id, deviceId: data.device_id };
}

/** How long such a look-up may take: others stand behind it (auth.ts). */
const LOOK_MS = 3_000;

/** Throws for a token that was stopped since its request began. */
export async function tokenStands(id: string): Promise<void> {
  const rows = rowsOf(
    await adminClient()
      .from("sp_api_tokens")
      .select("id")
      .eq("id", id)
      .abortSignal(AbortSignal.timeout(LOOK_MS)),
  );
  if (!rows || (rows[0] && rows[0].id !== id)) throw tokensAway();
  if (!rows[0]) throw new ApiError("unauthorized", "That API token was stopped.");
}

/** Of these tokens, the ones that have not been revoked. */
export async function stillKnown(ids: readonly string[]): Promise<Set<string>> {
  const rows = rowsOf(
    await adminClient()
      .from("sp_api_tokens")
      .select("id")
      .in("id", [...ids]),
  );
  if (!rows) throw new Error("Supabase did not say which tokens there are.");
  return new Set(rows.map((row) => row.id));
}

// ── the device a token is on ────────────────────────────────────────────────
const DEVICE = "id, name, kind, last_seen_at, created_at, revoked_at, star";

/** Gives the token's device its name, and a star when it is new. Called again it renames it. */
export async function registerDevice(tokenId: string, name: string): Promise<DeviceInfo> {
  const config = requireConfig();
  const admin = adminClient(config);
  // One at a time: two calls that cross must not make two devices.
  return inTurn(async () => {
    const [token] = rowsFrom(
      await admin.from("sp_api_tokens").select("id, device_id").eq("id", tokenId),
    );
    if (!token) throw new ApiError("unauthorized", "That API token was stopped.");
    const known = token.device_id;
    const row = { name, last_seen_at: new Date().toISOString(), revoked_at: null };
    const { data, error } = await (
      known
        ? admin.from("sp_devices").update(row).eq("id", known)
        : admin.from("sp_devices").insert({ ...row, user_id: config.ownerUserId, kind: "ios" })
    )
      .select(DEVICE)
      .single();
    if (error) throw new ApiError("upstream_error", error.message);
    if (typeof data.id !== "string") throw tokensAway();
    if (!known) {
      const linked = rowsOf(
        await admin
          .from("sp_api_tokens")
          .update({ device_id: data.id })
          .eq("id", tokenId)
          .select("id"),
      );
      if (!linked?.length) {
        // Nobody's then, and the next call would make a second one.
        await admin.from("sp_devices").delete().eq("id", data.id);
        throw tokensAway();
      }
      streamsAreOn(tokenId, data.id);
    }
    return { ...data, kind: data.kind as DeviceInfo["kind"], current: true };
  });
}

/** Takes a token's device out of the sky, with its push tokens. The token goes on working. */
export async function forgetDevice(deviceId: string): Promise<void> {
  const config = requireConfig();
  const admin = adminClient(config);
  rowsFrom(await admin.from("sp_devices").delete().eq("id", deviceId).select("id"));
  const session = sessions.get(deviceId);
  sessions.delete(deviceId);
  if (session) await admin.auth.admin.signOut(session.accessToken, "local").catch(() => {});
  appleTokensChanged();
}

/** The token that has registered this device, when one has. */
export async function tokenOf(deviceId: string): Promise<string | null> {
  const rows = rowsOf(
    await adminClient().from("sp_api_tokens").select("id").eq("device_id", deviceId),
  );
  // Else its device goes, and the token that brings it back lives on.
  if (!rows) throw tokensAway();
  return rows[0]?.id ?? null;
}

/**
 * The server's own sessions of the hidden owner. A caller with an API token acts through one, so
 * row-level security holds for a token as for everyone else. A token that has registered a device
 * has a session to itself, and the database says of each change which device made it, from the
 * session, as it does for everyone. The other tokens share one that belongs to no device: what
 * they change says `changed_by: null`.
 */
interface OwnSession {
  of: string;
  accessToken: string;
  refreshToken: string;
  /** Unix seconds. */
  expiresAt: number;
}
const sessions = new Map<string, OwnSession>();
let queue: Promise<unknown> = Promise.resolve();
/** An access token with less than this left is replaced. */
const FRESH_SECONDS = 300;

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work);
  queue = run.catch(() => null);
  return run;
}

export async function ownerAccessToken(
  config: ReadyConfig,
  deviceId: string | null = null,
): Promise<string> {
  const key = deviceId ?? "";
  // Another connection, or a password rotated by "sign out everywhere", starts a new session.
  const of = [config.supabaseUrl, config.ownerUserId, config.ownerPassword].join("|");
  const fresh = () => {
    const own = sessions.get(key);
    return own?.of === of && own.expiresAt - Date.now() / 1000 > FRESH_SECONDS
      ? own.accessToken
      : null;
  };
  const now = fresh();
  if (now) return now;
  // One at a time, so that requests that arrive together share one sign-in.
  return inTurn(async () => {
    const ready = fresh();
    if (ready) return ready;
    const was = sessions.get(key);
    const { auth } = statelessClient(config);
    // The same session for as long as it can be renewed: a device keeps the one it is known by.
    const renewed =
      was?.of === of ? (await auth.refreshSession({ refresh_token: was.refreshToken })).data : null;
    const session =
      renewed?.session ??
      (await auth.signInWithPassword({ email: OWNER_EMAIL, password: config.ownerPassword })).data
        .session;
    if (!session)
      throw new ApiError("upstream_error", "Could not reach Supabase. Try again in a moment.");
    if (deviceId && !renewed?.session) {
      const { error } = await adminClient(config)
        .from("sp_devices")
        .update({
          auth_session_id: String(decodeJwt(session.access_token)?.session_id),
          // "Sign out everywhere" leaves tokens working, and so this device signed in.
          revoked_at: null,
        })
        .eq("id", deviceId);
      if (error) throw new ApiError("upstream_error", error.message);
    }
    sessions.set(key, {
      of,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
    });
    return session.access_token;
  });
}
