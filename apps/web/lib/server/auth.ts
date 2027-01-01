import { randomBytes } from "node:crypto";
import type { PasscodeRequest, PasskeyRequest, SessionTokens } from "@stellar/shared";
import type { Session } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { type ReadyConfig, requireConfig, updateStoredConfig } from "./config";
import { ApiError, clientIp, isSecure, MAX_BODY_BYTES, readJson } from "./http";
import { type KnownToken, tokenStands } from "./api-tokens";
import { endSession, everyDeviceLeaves, quiet } from "./leaving";
import { clearLockout, readLockout, recordFailure, remainingLockMs } from "./lockout";
import { hashPasscode, isValidPasscode, verifyPasscode } from "./passcode";
import { checkPasskey } from "./passkeys";
import { limit } from "./rate-limit";
import { away, rowsFrom, rowsOf } from "./rows";
import { OWNER_EMAIL, runSql } from "./setup";
import {
  adminClient,
  type AuthContext,
  AUTH_COOKIE,
  authenticate,
  cookieClient,
  decodeJwt,
  DEVICE_COOKIE,
  noSession,
  statelessClient,
} from "./supabase";
import { HERE_COOKIE } from "./supabase-cookie";

type AuthEventKind =
  | "passcode_success"
  | "passcode_failure"
  | "passcode_locked"
  | "passcode_changed"
  | "passcode_reset"
  | "passkey_success"
  | "passkey_failure"
  | "passkey_added"
  | "passkey_removed"
  | "signed_out"
  | "signed_out_everywhere"
  | "device_revoked"
  | "token_created"
  | "token_revoked";

export async function logAuthEvent(
  kind: AuthEventKind,
  deviceKind: string | null,
  ip: string | null,
): Promise<void> {
  try {
    const config = requireConfig();
    await adminClient(config)
      .from("sp_auth_events")
      .insert({ user_id: config.ownerUserId, kind, device_kind: deviceKind, ip });
  } catch (err) {
    console.warn("[auth] could not record auth event", err);
  }
}

function lockedError(ms: number): ApiError {
  const seconds = Math.ceil(ms / 1000);
  const wait = seconds >= 120 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
  return new ApiError("locked", `Too many attempts. Try again in ${wait}.`, seconds);
}

/** `hash`: what it was held against. */
type Tried = { kind: "ok"; hash: string } | { kind: "locked" | "failed"; ms: number };
/** Throws when whoever tries may not any more: then nothing is looked at, or nothing of it counts. */
type Stands = () => Promise<void>;

/**
 * Passcodes are tried one at a time, and changed in the same line. It is one for the whole process, which
 * is the only one: a route may be a bundle of its own, with modules of its own.
 */
interface Line {
  last: Promise<unknown>;
  /** Until then Supabase is taken to be away, as somebody in the line has just found it. */
  away: number;
}
declare global {
  var __stellarPasscodes: Line | undefined;
}
const line = (globalThis.__stellarPasscodes ??= { last: Promise.resolve(), away: 0 });
/** For how long those behind such a one are told the same at once, and don't each wait for it again. */
const AWAY_MS = 2_000;

function inLine<T>(work: () => Promise<T>): Promise<T> {
  const turn = line.last.then(work);
  line.last = turn.catch(() => undefined);
  return turn;
}

/** Asks in the line, where everybody waits behind it: the page where one signs in, too. */
async function askInLine(stands: Stands): Promise<void> {
  if (Date.now() < line.away) throw away();
  await stands().catch((error: unknown) => {
    if (error instanceof ApiError && error.code === "upstream_error")
      line.away = Date.now() + AWAY_MS;
    throw error;
  });
}

/** Looks at a passcode under the lockout, which counts everybody's tries together. */
async function tryPasscode(
  req: NextRequest,
  passcode: string,
  deviceKind: string | null,
  stands?: Stands,
): Promise<Tried> {
  limit(req, "passcode", 20);
  requireConfig();
  const waits = (): Tried | null => {
    const ms = remainingLockMs(readLockout(), Date.now());
    return ms > 0 ? { kind: "locked", ms } : null;
  };
  // The lock is read before the (slow) hash and written after it, so tries sent together would all be
  // looked at before any of them counted. In a line, five are five, however they arrive. While all have to
  // wait nobody stands in it.
  const outcome =
    waits() ??
    (await inLine(async (): Promise<Tried> => {
      const waiting = waits();
      if (waiting) return waiting;
      if (stands) await askInLine(stands);
      // Read here and not before: it may have been changed, or taken away, meanwhile.
      const config = requireConfig();
      const ok = isValidPasscode(passcode) && (await verifyPasscode(config.passcodeHash, passcode));
      if (stands) await askInLine(stands);
      if (!ok) return { kind: "failed", ms: remainingLockMs(recordFailure(), Date.now()) };
      clearLockout();
      // Set before its length was kept: from here on it is known.
      if (config.passcodeLength !== passcode.length)
        updateStoredConfig({ passcodeLength: passcode.length });
      return { kind: "ok", hash: config.passcodeHash };
    }));
  // (Nobody waits behind this look.)
  if (outcome.kind === "locked") {
    await stands?.();
    await logAuthEvent("passcode_locked", deviceKind, clientIp(req));
  }
  if (outcome.kind === "failed") await logAuthEvent("passcode_failure", deviceKind, clientIp(req));
  return outcome;
}

const notThatOne = () => new ApiError("unauthorized", "Not that one.");

/**
 * Checks one for signing in. The caller learns only that it did not work, or how long to wait. Answers the
 * hash it was held against.
 */
export async function checkPasscode(
  req: NextRequest,
  passcode: string,
  deviceKind: string | null = null,
): Promise<string> {
  const outcome = await tryPasscode(req, passcode, deviceKind);
  if (outcome.kind === "ok") return outcome.hash;
  throw outcome.ms > 0 ? lockedError(outcome.ms) : notThatOne();
}

/** Too many from one address, right or wrong: to an app with a token that is the same wait. */
const asWait = (error: unknown): unknown =>
  error instanceof ApiError && error.code === "rate_limited"
    ? new ApiError("wait", error.message, error.retryAfterSeconds, false)
    : error;

/**
 * The passcode beside an API token. Its answers are words of their own and never a 401, which tells an
 * app that its token is no good any more. Answers the hash it was held against.
 */
async function checkProof(req: NextRequest, proof: unknown, stands: Stands): Promise<string> {
  const passcode = (proof as { passcode?: unknown } | null | undefined)?.passcode;
  if (typeof passcode !== "string" || !passcode)
    throw new ApiError("needs_proof", "This needs your passcode.");
  const outcome = await tryPasscode(req, passcode, null, stands).catch((error: unknown) => {
    throw asWait(error);
  });
  if (outcome.kind === "ok") return outcome.hash;
  if (outcome.ms > 0) {
    const { message, retryAfterSeconds } = lockedError(outcome.ms);
    throw new ApiError("wait", message, retryAfterSeconds, outcome.kind === "failed");
  }
  throw new ApiError("wrong_passcode", "Not that one.");
}

/** How long the body of such a request may take. It is a name and a passcode. */
const BODY_MS = 10_000;

export interface Proven {
  auth: AuthContext;
  /** A token without the passcode, which the route takes as it is. */
  alone: boolean;
  /** What was sent, without the proof. */
  body: () => Promise<unknown>;
  /** With a token: the hash its passcode was held against, and whether it is there still. */
  hash?: string;
  stands?: Stands;
}

/**
 * Who asks for what an API token alone may not do: a session, as ever, or a token that has the passcode
 * in the body of this very request. Nothing is kept of it, so the next request needs it again; and it is
 * out of the body before anything else reads that, so no error can say it.
 *
 * A token can be stopped while its request is on the way, and a body can be sent as slowly as somebody
 * likes. So it is looked up again when all of that has come, right before the passcode is tried, once more
 * before the try is counted, and last of all before the route begins.
 *
 * `enough`: what this token may do without it, where nothing was sent as a proof.
 */
export async function proven(
  req: NextRequest,
  enough: (token: KnownToken) => boolean = () => false,
): Promise<Proven> {
  let rest: unknown;
  let alone = false;
  let hash: string | undefined;
  let stands: Stands | undefined;
  const auth = await authenticate(req, {
    verify: true,
    proof: async (token) => {
      const still = (stands = () => tokenStands(token.id));
      // One that was stopped is told so before it hears what is wrong with what it sent.
      const sent = await readJson(req, MAX_BODY_BYTES, BODY_MS).then(
        (body) => ({ body }),
        (wrong: unknown) => ({ wrong }),
      );
      await still();
      if ("wrong" in sent) throw sent.wrong;
      const { proof, ...others } = (sent.body ?? {}) as Record<string, unknown>;
      rest = others;
      alone = (proof ?? null) === null && enough(token);
      if (!alone) hash = await checkProof(req, proof, still);
    },
  });
  await stands?.();
  return {
    auth,
    alone,
    hash,
    stands,
    body: async () => (auth.via === "token" ? rest : readJson(req)),
  };
}

function toTokens(session: Session, userId: string): SessionTokens {
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at ?? Math.floor(Date.now() / 1000) + session.expires_in,
    expires_in: session.expires_in,
    token_type: "bearer",
    user_id: userId,
  };
}

async function recordDevice(
  config: ReadyConfig,
  device: PasscodeRequest["device"],
  session: Session,
  existingId: string | null,
): Promise<string | null> {
  const admin = adminClient(config);
  const claims = decodeJwt(session.access_token);
  const sessionId = typeof claims?.session_id === "string" ? claims.session_id : null;
  const now = new Date().toISOString();
  if (existingId) {
    const { data } = await admin
      .from("sp_devices")
      .update({
        name: device.name,
        kind: device.kind,
        auth_session_id: sessionId,
        last_seen_at: now,
        revoked_at: null,
      })
      .eq("id", existingId)
      .eq("user_id", config.ownerUserId)
      .select("id")
      .maybeSingle();
    if (data) return data.id;
  }
  const { data, error } = await admin
    .from("sp_devices")
    .insert({
      user_id: config.ownerUserId,
      name: device.name,
      kind: device.kind,
      auth_session_id: sessionId,
      last_seen_at: now,
    })
    .select("id")
    .single();
  if (error) {
    console.warn("[auth] could not record device", error.message);
    return null;
  }
  return data.id;
}

export interface PasscodeLoginResult {
  deviceId: string | null;
  /** Only for extension and iOS clients. Web clients get httpOnly cookies. */
  session?: SessionTokens;
}

/** Signs the hidden owner in after a correct passcode. */
export async function passcodeLogin(
  req: NextRequest,
  body: PasscodeRequest,
): Promise<PasscodeLoginResult> {
  await checkPasscode(req, body.passcode, body.device.kind);
  return enter(req, body.device, "passcode_success");
}

/** The same after a passkey. */
export async function passkeyLogin(
  req: NextRequest,
  body: PasskeyRequest,
): Promise<PasscodeLoginResult> {
  await checkPasskey(req, body.response).catch(async (error: unknown) => {
    await logAuthEvent("passkey_failure", body.device.kind, clientIp(req));
    throw error;
  });
  return enter(req, body.device, "passkey_success");
}

async function enter(
  req: NextRequest,
  device: PasscodeRequest["device"],
  how: AuthEventKind,
): Promise<PasscodeLoginResult> {
  const config = requireConfig();
  const usesCookies = device.kind === "web" || device.kind === "pwa";
  const client = usesCookies ? await cookieClient(req, config) : statelessClient(config);
  const { data, error } = await client.auth.signInWithPassword({
    email: OWNER_EMAIL,
    password: config.ownerPassword,
  });
  if (error || !data.session) {
    console.error("[auth] owner sign-in failed", error?.message);
    throw new ApiError(
      "upstream_error",
      "Your Supabase did not let your server in. Its log says why.",
    );
  }
  const store = await cookies();
  const existing = usesCookies ? (store.get(DEVICE_COOKIE)?.value ?? null) : null;
  const deviceId = await recordDevice(config, device, data.session, existing);
  if (usesCookies && deviceId) {
    store.set(DEVICE_COOKIE, deviceId, {
      httpOnly: true,
      secure: isSecure(req),
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 400,
    });
  }
  if (usesCookies) await markHere(req);
  // First sign-in creates the owner's singleton rows.
  await client
    .rpc("sp_bootstrap")
    .then(({ error: e }) => e && console.warn("[auth] bootstrap failed", e.message));
  await logAuthEvent(how, device.kind, clientIp(req));
  return usesCookies
    ? { deviceId }
    : { deviceId, session: toTokens(data.session, config.ownerUserId) };
}

/** Exchanges a refresh token (extension, iOS). */
export async function refreshTokens(
  req: NextRequest,
  refreshToken: string,
): Promise<SessionTokens> {
  limit(req, "refresh", 60);
  const config = requireConfig();
  const { data, error } = await statelessClient(config).auth.refreshSession({
    refresh_token: refreshToken,
  });
  if (error) throw noSession(error);
  if (!data.session || data.user?.id !== config.ownerUserId) {
    throw new ApiError("unauthorized", "Your session has expired. Enter your passcode again.");
  }
  return toTokens(data.session, config.ownerUserId);
}

/** From now on, or for longer, this device has the planner on it (supabase-cookie.ts). */
export async function markHere(req: NextRequest): Promise<void> {
  (await cookies()).set(HERE_COOKIE, "1", {
    // The page takes it away itself when it is signed out with no signal.
    httpOnly: false,
    secure: isSecure(req),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 400,
  });
}

/** `left`: the owner has signed this device out. Else its session is over, and what is on it stays. */
export async function clearSessionCookies(left = true): Promise<void> {
  const store = await cookies();
  if (left) store.delete(HERE_COOKIE);
  for (const c of store.getAll()) {
    if (
      c.name === AUTH_COOKIE ||
      c.name.startsWith(`${AUTH_COOKIE}.`) ||
      c.name.startsWith(`${AUTH_COOKIE}-`)
    ) {
      store.delete(c.name);
    }
  }
}

/** Signs the caller's own device out: it is off the list, and its session is over. */
export async function signOut({ token, sessionId }: AuthContext): Promise<void> {
  if (sessionId) {
    const admin = adminClient();
    const mine = rowsFrom(
      await admin.from("sp_devices").select("id").eq("auth_session_id", sessionId),
    );
    await quiet(mine.map(({ id }) => id));
    rowsFrom(
      await admin
        .from("sp_devices")
        .update({ revoked_at: new Date().toISOString(), auth_session_id: null })
        .eq("auth_session_id", sessionId)
        .select("id"),
    );
  }
  // Last: whoever has no session any more cannot ask for the rest.
  await endSession(token, "local");
}

/** Ends one device's session, and takes it off the list. False when there is no such device. */
export async function revokeDevice(deviceId: string): Promise<boolean> {
  const config = requireConfig();
  const admin = adminClient(config);
  const rows = rowsOf(
    await admin
      .from("sp_devices")
      .select("id, auth_session_id")
      .eq("id", deviceId)
      .eq("user_id", config.ownerUserId),
  );
  if (!rows)
    throw new ApiError("upstream_error", "Could not read the device. Try again in a moment.");
  const [device] = rows;
  if (!device) return false;
  const session = device.auth_session_id;
  if (session) {
    if (!/^[0-9a-f-]{36}$/.test(session))
      throw new ApiError("internal_error", "The device's session is not an id.");
    // Ending one session of several is not something the auth server's own API offers.
    const done = await runSql(
      `with gone as (delete from auth.sessions where id = '${session}' and user_id = '${config.ownerUserId}' returning 1) select count(*)::int as gone from gone`,
    );
    if (done === null)
      throw new ApiError(
        "conflict",
        "Signing one device out needs the Postgres connection string (DATABASE_URL). Sign out everywhere works without it.",
      );
    // It was over already, or it is now; but the database has to have said so.
    if (typeof (done[0] as { gone?: unknown } | undefined)?.gone !== "number") throw away();
  }
  await quiet([deviceId]);
  const gone = rowsOf(
    await admin
      .from("sp_devices")
      .update({ revoked_at: new Date().toISOString(), auth_session_id: null })
      .eq("id", deviceId)
      .select("id"),
  );
  // Its session is over, and it would still stand on the list: asked again, this is done once more.
  if (!gone)
    throw new ApiError(
      "upstream_error",
      "Could not take the device off the list. Try again in a moment.",
    );
  return true;
}

/**
 * Rotates the hidden password and ends every session on every device. API tokens stay. The password comes
 * late, because the auth server ends the sessions with it, and whoever asks again has none then.
 */
export async function signOutEverywhere(token: string): Promise<void> {
  const config = requireConfig();
  const admin = adminClient(config);
  await everyDeviceLeaves(config.ownerUserId);
  const password = randomBytes(48).toString("base64url").slice(0, 64);
  const { data, error } = await admin.auth.admin.updateUserById(config.ownerUserId, { password });
  if (error)
    throw new ApiError("upstream_error", `Could not rotate the owner password: ${error.message}`);
  // One that the auth server has not taken would let nobody in any more.
  if (data.user.id !== config.ownerUserId) throw away();
  updateStoredConfig({ ownerPassword: password });
  await endSession(token, "global");
}

/** What the passcode that somebody showed was held against, and for a token, whether it is there still. */
interface Shown {
  hash: string;
  stands?: Stands;
}

/**
 * Whoever asks has shown the passcode there is. Nobody is signed out, and Supabase hears nothing of it.
 * It is written in the line where passcodes are tried, and only while the one that was shown is still the
 * one there is: of two at once the second has shown an old one.
 */
export async function changePasscode(
  req: NextRequest,
  { hash, stands }: Shown,
  newPasscode: string,
): Promise<number> {
  if (!isValidPasscode(newPasscode))
    throw new ApiError("bad_request", "Your passcode must be 6 to 12 digits.");
  const passcodeHash = await hashPasscode(newPasscode);
  const version = await inLine(async () => {
    // (It may have been stopped while it stood in the line.)
    if (stands) await askInLine(stands);
    const config = requireConfig();
    if (config.passcodeHash !== hash) return null;
    const passcodeVersion = config.passcodeVersion + 1;
    updateStoredConfig({ passcodeHash, passcodeLength: newPasscode.length, passcodeVersion });
    return passcodeVersion;
  });
  if (version === null)
    throw stands ? new ApiError("wrong_passcode", "Not that one.") : notThatOne();
  await logAuthEvent("passcode_changed", null, clientIp(req));
  return version;
}
