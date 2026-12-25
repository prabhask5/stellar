import { createHash, randomBytes } from "node:crypto";
import type { ApiToken, ApiTokenCreated } from "@stellar/shared";
import type { NextRequest } from "next/server";
import { type ReadyConfig, requireConfig } from "./config";
import { ApiError, clientIp } from "./http";
import { rateLimit } from "./rate-limit";
import { OWNER_EMAIL } from "./setup";
import { adminClient, statelessClient } from "./supabase";

/**
 * API tokens: how a Shortcut, a script or another program of the owner's calls the API. A token
 * does not expire, can be revoked at once, and is kept as its SHA-256 only. (A token is 256 random
 * bits, so unlike the PIN it needs no slow hash.)
 */
export const TOKEN_PREFIX = "sp_";
const COLUMNS = "id, name, hint, last_used_at, created_at";
/** How many requests a minute one address may make with a token that is not known. */
const UNKNOWN_PER_MINUTE = 30;

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export async function listTokens(): Promise<ApiToken[]> {
  const config = requireConfig();
  const { data, error } = await adminClient(config)
    .from("sp_api_tokens")
    .select(COLUMNS)
    .eq("user_id", config.ownerUserId)
    .order("created_at", { ascending: true });
  if (error) throw new ApiError("upstream_error", error.message);
  return data;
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
  return { ...data, token };
}

/** Whoever holds it is refused from the next request on. False when there is no such token. */
export async function revokeToken(id: string): Promise<boolean> {
  const config = requireConfig();
  const { data, error } = await adminClient(config)
    .from("sp_api_tokens")
    .delete()
    .eq("id", id)
    .eq("user_id", config.ownerUserId)
    .select("id");
  if (error) throw new ApiError("upstream_error", error.message);
  return data.length > 0;
}

/** Which token this is. Refuses one that is not known, or was revoked. */
export async function knownToken(
  req: NextRequest,
  token: string,
  config: ReadyConfig,
): Promise<string> {
  const admin = adminClient(config);
  const { data, error } = await admin
    .from("sp_api_tokens")
    .select("id, last_used_at")
    .eq("token_hash", hashOf(token))
    .eq("user_id", config.ownerUserId)
    .maybeSingle();
  if (error)
    throw new ApiError("upstream_error", "Could not reach Supabase. Try again in a moment.");
  if (!data) {
    const limited = rateLimit(`token:${clientIp(req)}`, UNKNOWN_PER_MINUTE, 60_000);
    if (!limited.allowed)
      throw new ApiError(
        "rate_limited",
        "Too many requests. Wait a moment and try again.",
        limited.retryAfterSeconds,
      );
    throw new ApiError("unauthorized", "That API token isn't known, or was revoked.");
  }
  // Once a minute is enough to say when it was last used.
  if (Date.now() - Date.parse(data.last_used_at ?? "1970-01-01") > 60_000)
    await admin
      .from("sp_api_tokens")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", data.id);
  return data.id;
}

/**
 * The server's own session of the hidden owner. A caller with an API token acts through it, so
 * row-level security holds for a token as for everyone else. It belongs to no device, so what a
 * token changes says `changed_by: null`.
 */
interface OwnSession {
  of: string;
  accessToken: string;
  /** Unix seconds. */
  expiresAt: number;
}
let own: OwnSession | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** An access token with less than this left is replaced. */
const FRESH_SECONDS = 300;

export async function ownerAccessToken(config: ReadyConfig): Promise<string> {
  // Another connection, or a password rotated by "sign out everywhere", starts a new session.
  const of = [config.supabaseUrl, config.ownerUserId, config.ownerPassword].join("|");
  const fresh = () =>
    own?.of === of && own.expiresAt - Date.now() / 1000 > FRESH_SECONDS ? own.accessToken : null;
  const now = fresh();
  if (now) return now;
  // One at a time, so that requests that arrive together share one sign-in.
  const run = queue.then(async () => {
    const ready = fresh();
    if (ready) return ready;
    const { data, error } = await statelessClient(config).auth.signInWithPassword({
      email: OWNER_EMAIL,
      password: config.ownerPassword,
    });
    if (error || !data.session)
      throw new ApiError("upstream_error", "Could not reach Supabase. Try again in a moment.");
    const { access_token, expires_at, expires_in } = data.session;
    own = {
      of,
      accessToken: access_token,
      expiresAt: expires_at ?? Math.floor(Date.now() / 1000) + expires_in,
    };
    return access_token;
  });
  queue = run.catch(() => null);
  return run;
}
