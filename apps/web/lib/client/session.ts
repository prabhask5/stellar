import { beginAnew } from "./anew";
import { DemoError, here as inDemo, isDemo } from "./demo";
import { api, ApiRequestError } from "./api";
import { useSync } from "./sync-store";

/** What the page knows about its session. The refresh token never reaches JavaScript. */
export interface WebSession {
  accessToken: string;
  /** Unix seconds. */
  expiresAt: number;
  userId: string;
  deviceId: string | null;
  supabaseUrl: string;
  supabaseAnonKey: string;
  vapidPublicKey: string | null;
}

/** Non-secret values kept across launches so the app can open offline. */
export interface SessionMeta {
  userId: string;
  deviceId: string | null;
  supabaseUrl: string;
  supabaseAnonKey: string;
  vapidPublicKey: string | null;
}

interface SessionResponse {
  access_token: string;
  expires_at: number;
  user_id: string;
  device_id: string | null;
  supabase_url: string;
  supabase_anon_key: string;
  vapid_public_key: string | null;
  server_time: string;
}

const META_KEY = "sp-session-meta";
const REFRESH_MARGIN_S = 90;

let current: WebSession | null = null;
let inflight: Promise<WebSession> | null = null;
let skewMs = 0;

/** Server clock estimate: local clock corrected by the last observed skew. */
export function serverNow(): number {
  return Date.now() + skewMs;
}

/** How far the skew may be off, and when it was measured. */
let measured = { off: Infinity, at: 0 };
/** After this a clock may have been set, or run away. */
const SKEW_KEEPS_MS = 10 * 60_000;
/**
 * The server's clock, from an answer to a request that was sent at `sentAt`. When on its way the clock was
 * read nobody knows, so a slow answer tells less than the quick one before it, and does not count.
 */
export function setServerSkew(serverTime: string, sentAt: number): void {
  const now = Date.now();
  const skew = Date.parse(serverTime) - (sentAt + now) / 2;
  if (!Number.isFinite(skew)) return;
  const off = (now - sentAt) / 2;
  const isWrong = Math.abs(skew - skewMs) > off + measured.off;
  if (off > measured.off && now - measured.at < SKEW_KEEPS_MS && !isWrong) return;
  skewMs = skew;
  measured = { off, at: now };
}

export function readMeta(): SessionMeta | null {
  if (isDemo()) return null;
  if (current) {
    const { accessToken: _a, expiresAt: _e, ...meta } = current;
    return meta;
  }
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as SessionMeta) : null;
  } catch {
    return null;
  }
}

function writeMeta(meta: SessionMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // storage unavailable: offline boot is simply not possible
  }
}

export function clearSessionState(): void {
  current = null;
  try {
    localStorage.removeItem(META_KEY);
  } catch {
    // ignored
  }
}

function fresh(session: WebSession | null): session is WebSession {
  return session !== null && session.expiresAt - serverNow() / 1000 > REFRESH_MARGIN_S;
}

/** To the keypad, and back to where one was. */
export function goToLock(): void {
  if (typeof window === "undefined") return;
  if (isDemo()) return beginAnew(inDemo("/lock"));
  const here = window.location.pathname + window.location.search + window.location.hash;
  const next =
    here && here !== "/" && !here.startsWith("/lock") ? `?next=${encodeURIComponent(here)}` : "";
  // A new page on purpose: the app begins again with a session of its own.
  window.location.assign(new URL(`/lock${next}`, window.location.origin));
}

/**
 * The server no longer knows this device: it was signed out from another one, or everywhere, or was
 * away for too long. Everything that is on it can still be read and written, and signing in sends
 * the rest. Only a device with nothing on it goes to the keypad by itself.
 */
function ended(): void {
  if (isDemo() || useSync.getState().signedOut) return;
  current = null;
  const { fresh: empty, pending } = useSync.getState();
  // (One that nobody has signed in on since it was cleared has nothing, however it looks.)
  if ((empty || !readMeta()) && pending === 0) {
    clearSessionState();
    return goToLock();
  }
  useSync.setState({ signedOut: true });
}

async function fetchSession(): Promise<WebSession> {
  const startedAt = Date.now();
  const res = await api<SessionResponse>("/api/v1/auth/session");
  setServerSkew(res.server_time, startedAt);
  const session: WebSession = {
    accessToken: res.access_token,
    expiresAt: res.expires_at,
    userId: res.user_id,
    deviceId: res.device_id,
    supabaseUrl: res.supabase_url,
    supabaseAnonKey: res.supabase_anon_key,
    vapidPublicKey: res.vapid_public_key,
  };
  current = session;
  writeMeta({
    userId: session.userId,
    deviceId: session.deviceId,
    supabaseUrl: session.supabaseUrl,
    supabaseAnonKey: session.supabaseAnonKey,
    vapidPublicKey: session.vapidPublicKey,
  });
  return session;
}

/**
 * The current session, refreshed through the server when it is close to
 * expiring. Rejects with `unauthorized` when the passcode is needed again and with
 * `network` when offline.
 */
export function getSession(force = false): Promise<WebSession> {
  if (isDemo()) return Promise.reject(new DemoError());
  if (!force && fresh(current)) return Promise.resolve(current);
  if (!inflight) {
    inflight = fetchSession()
      .catch((err: unknown) => {
        if (
          err instanceof ApiRequestError &&
          (err.code === "unauthorized" || err.code === "not_configured")
        ) {
          ended();
        }
        throw err;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** For supabase-js: the access token, or null when none can be had right now (offline). */
export async function getAccessToken(): Promise<string | null> {
  try {
    return (await getSession()).accessToken;
  } catch {
    return current && current.expiresAt * 1000 > serverNow() ? current.accessToken : null;
  }
}
