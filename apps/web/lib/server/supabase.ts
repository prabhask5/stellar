import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import {
  createClient,
  isAuthError,
  isAuthSessionMissingError,
  type SupabaseClient,
} from "@supabase/supabase-js";
import type { Database } from "@stellar/db";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { type KnownToken, knownToken, ownerAccessToken, TOKEN_PREFIX } from "./api-tokens";
import { getConfig, type ReadyConfig, requireConfig } from "./config";
import { ApiError, isSecure } from "./http";
import { AUTH_COOKIE, DEVICE_COOKIE } from "./supabase-cookie";

export { AUTH_COOKIE, DEVICE_COOKIE };

export type Db = SupabaseClient<Database>;

const COOKIE_MAX_AGE = 60 * 60 * 24 * 400;

let admin: { key: string; client: Db } | null = null;

/**
 * A 404 with a list in it is no answer of PostgREST's, which says what is missing. supabase-js makes it "no
 * rows, and all is well": to the server that would be a token that was stopped, so it is a failure here.
 */
async function asked(...what: Parameters<typeof fetch>): Promise<Response> {
  const answer = await fetch(...what);
  if (answer.status !== 404) return answer;
  const text = await answer.text();
  return text.trimStart().startsWith("[")
    ? Response.json({ message: "Supabase did not answer." }, { status: 502 })
    : new Response(text, { status: 404, statusText: answer.statusText, headers: answer.headers });
}

/** Service-role client. Server only; bypasses RLS. */
export function adminClient(
  config: { supabaseUrl: string; supabaseServiceRoleKey: string } = requireConfig(),
): Db {
  const key = `${config.supabaseUrl}|${config.supabaseServiceRoleKey}`;
  if (admin?.key === key) return admin.client;
  const client = createClient<Database>(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: asked },
  });
  admin = { key, client };
  return client;
}

/** A client with no stored session, for password sign-in and token refresh. */
export function statelessClient(
  config: { supabaseUrl: string; supabaseAnonKey: string } = requireConfig(),
): Db {
  return createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** A client acting as the owner of an access token; RLS applies. */
export function tokenClient(
  token: string,
  config: { supabaseUrl: string; supabaseAnonKey: string } = requireConfig(),
): Db {
  return createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

/** What the auth server says of a session that is over. */
const OVER = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_expired",
  "user_not_found",
  "user_banned",
  "bad_jwt",
  // What is not a refresh token at all.
  "validation_failed",
]);

/**
 * Whether the auth server itself said that a session is over. Anything else (a Supabase that is
 * restarting, a gateway that answers for it, a rate limit) says nothing about the session, and
 * must sign nobody out.
 */
export function sessionIsOver(error: unknown): boolean {
  if (!isAuthError(error)) return false;
  // What supabase-js makes of "session_not_found", which it gives without its code.
  if (isAuthSessionMissingError(error)) return true;
  if (error.code) return OVER.has(error.code);
  // Auth servers from before there were codes.
  return (
    [400, 401, 403].includes(error.status ?? 0) &&
    /refresh token|session|jwt|does not exist/i.test(error.message)
  );
}

/** Why there is no session to use: it is over, or Supabase could not say. */
export function noSession(error: unknown): ApiError {
  return sessionIsOver(error)
    ? new ApiError("unauthorized", "Your session has expired. Enter your passcode again.")
    : new ApiError("upstream_error", "Could not reach Supabase. Try again in a moment.");
}

type CookieWrites = Parameters<SetAllCookies>[0];

async function writeCookies(req: NextRequest, list: CookieWrites): Promise<void> {
  const store = await cookies();
  for (const { name, value, options } of list) {
    store.set(name, value, {
      ...options,
      httpOnly: true,
      secure: isSecure(req),
      sameSite: "lax",
      path: "/",
    });
  }
}

/**
 * Cookie-backed client for the web app. The session lives in httpOnly cookies,
 * so page scripts can never read the refresh token.
 */
export async function cookieClient(
  req: NextRequest,
  config: ReadyConfig = requireConfig(),
  write: (list: CookieWrites) => void | Promise<void> = (list) => writeCookies(req, list),
): Promise<Db> {
  const store = await cookies();
  return createServerClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
    cookieOptions: {
      name: AUTH_COOKIE,
      httpOnly: true,
      secure: isSecure(req),
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    },
    cookies: {
      getAll: () => store.getAll(),
      setAll: write,
    },
  });
}

export function decodeJwt(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export interface AuthContext {
  supabase: Db;
  token: string;
  userId: string;
  sessionId: string | null;
  via: "bearer" | "cookie" | "token";
  /** The API token's id, when the caller has one. */
  tokenId?: string;
  /** The device that token has registered. */
  deviceId?: string | null;
}

function bearerOf(req: NextRequest): string | null {
  const header = req.headers.get("authorization");
  return header?.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : null;
}

/** Whether the caller sent an API token, a good one or not. */
export const sentToken = (req: NextRequest): boolean =>
  bearerOf(req)?.startsWith(TOKEN_PREFIX) ?? false;

// Serialises cookie-session refreshes so two tabs never race the same refresh token.
let refreshChain: Promise<unknown> = Promise.resolve();

/**
 * Resolves the caller: `Authorization: Bearer` with an access token (the extension) or with an
 * API token (an iPhone app, a Shortcut, a script), or the httpOnly session cookie (web app). Only the instance
 * owner is accepted, since the Supabase project may host other users.
 *
 * API tokens are refused unless the route says `tokens: true`. They are enough for a whole app;
 * signing in, the passcode, other devices, the connection and tokens themselves are for a session, or
 * for a token with the passcode beside it (`proven` in auth.ts, which gives `proof`: it is asked once
 * the token is known, and before anything is done with it).
 */
export async function authenticate(
  req: NextRequest,
  opts: { verify?: boolean; tokens?: boolean; proof?: (token: KnownToken) => Promise<void> } = {},
): Promise<AuthContext> {
  const config = requireConfig();
  const bearer = bearerOf(req);
  if (bearer?.startsWith(TOKEN_PREFIX)) {
    const known = await knownToken(req, bearer, config);
    const { id: tokenId, deviceId } = known;
    await opts.proof?.(known);
    if (!opts.tokens && !opts.proof)
      throw new ApiError("forbidden", "An API token can't do this. Sign in with your passcode.");
    // Read anew: a proof may have taken a while.
    const now = requireConfig();
    const token = await ownerAccessToken(now, deviceId);
    return {
      supabase: tokenClient(token, now),
      token,
      userId: now.ownerUserId,
      sessionId: null,
      via: "token",
      tokenId,
      deviceId,
    };
  }
  const via: AuthContext["via"] = bearer ? "bearer" : "cookie";
  const token = bearer ?? (await cookieToken(req, config));
  if (!token) throw new ApiError("unauthorized", "Sign in with your passcode to continue.");

  const claims = decodeJwt(token);
  const sub = typeof claims?.sub === "string" ? claims.sub : null;
  const exp = typeof claims?.exp === "number" ? claims.exp : 0;
  if (!sub || sub !== config.ownerUserId || exp * 1000 < Date.now()) {
    throw new ApiError("unauthorized", "Your session has expired. Enter your passcode again.");
  }
  if (opts.verify) {
    // Ask the auth server, which also rejects revoked sessions.
    const { data, error } = await statelessClient(config).auth.getUser(token);
    if (error) throw noSession(error);
    if (data.user.id !== config.ownerUserId) {
      throw new ApiError("unauthorized", "Your session has expired. Enter your passcode again.");
    }
  }
  return {
    supabase: tokenClient(token, config),
    token,
    userId: sub,
    sessionId: typeof claims?.session_id === "string" ? claims.session_id : null,
    via,
  };
}

async function cookieToken(req: NextRequest, config: ReadyConfig): Promise<string | null> {
  const run = refreshChain.then(async () => {
    // supabase-js throws a session away when it cannot be renewed, whatever the reason: its
    // cookies are only written once it is known that the reason was the session's own.
    const writes: CookieWrites = [];
    const client = await cookieClient(req, config, (list) => void writes.push(...list));
    const { data, error } = await client.auth.getSession();
    if (error && !data.session && !sessionIsOver(error)) throw noSession(error);
    await writeCookies(req, writes);
    return data.session?.access_token ?? null;
  });
  refreshChain = run.catch(() => null);
  return run;
}

export function hasSupabase(): boolean {
  const c = getConfig();
  return Boolean(c.supabaseUrl && c.supabaseAnonKey && c.supabaseServiceRoleKey);
}
