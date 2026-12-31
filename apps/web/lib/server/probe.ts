import { normalizeSupabaseUrl } from "@stellar/shared";
import { decodeJwt } from "./supabase";

/** `live`: whether changes are told as they happen. Stellar works without it, and says so. */
export type CheckId = "url" | "auth" | "rest" | "service" | "live";

export interface Check {
  id: CheckId;
  label: string;
  ok: boolean;
  message: string;
  hint?: string;
}

export interface ProbeResult {
  ok: boolean;
  url: string | null;
  checks: Check[];
}

export interface ProbeInput {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

const TIMEOUT_MS = 8000;

async function get(
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: string } | { error: string }> {
  try {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "follow",
      cache: "no-store",
    });
    return { status: res.status, body: (await res.text()).slice(0, 2000) };
  } catch (err) {
    const e = err as Error & { cause?: { code?: string } };
    if (e.name === "TimeoutError") return { error: "timed out" };
    return { error: e.cause?.code ?? e.message };
  }
}

function roleOf(key: string): string | null {
  if (key.startsWith("sb_publishable_")) return "anon";
  if (key.startsWith("sb_secret_")) return "service_role";
  const role = decodeJwt(key)?.role;
  return typeof role === "string" ? role : null;
}

/** True when a 401/403 is about the key itself rather than about what the key may read. */
function keyRejected(status: number, body: string): boolean {
  if (status !== 401 && status !== 403) return false;
  return (
    /JWSError|JWT|PGRST30\d|invalid api key|no api key|invalid authentication|unauthorized/i.test(
      body,
    ) || body.trim() === ""
  );
}

function keyHeaders(key: string): Record<string, string> {
  return { apikey: key, Authorization: `Bearer ${key}` };
}

/**
 * Checks a Supabase connection the way the wizard reports it: one clear
 * pass/fail per check, each with a hint about how to fix it.
 */
export async function probeSupabase(input: ProbeInput): Promise<ProbeResult> {
  const checks: Check[] = [];
  const anonKey = input.anonKey.trim();
  const serviceRoleKey = input.serviceRoleKey.trim();

  const normalized = normalizeSupabaseUrl(input.url);
  if (!normalized.ok) {
    checks.push({
      id: "url",
      label: "Supabase URL",
      ok: false,
      message: normalized.message,
      hint: "It looks like https://database.example.com.",
    });
    return { ok: false, url: null, checks };
  }
  const { url, changed, entered } = normalized.value;

  // Auth health
  const health = await get(`${url}/auth/v1/health`, anonKey ? keyHeaders(anonKey) : {});
  if ("error" in health) {
    checks.push({
      id: "url",
      label: "Supabase URL",
      ok: false,
      message: `Could not reach ${url} (${health.error}).`,
      hint: "Check the address, and that this server can reach it. If Supabase runs on the same host, use its public URL rather than localhost.",
    });
    return { ok: false, url, checks };
  }
  const looksLikeGoTrue = health.status === 200 && /gotrue|"version"|"name"/i.test(health.body);
  checks.push({
    id: "url",
    label: "Supabase URL",
    ok: true,
    message: changed ? `Found Supabase at ${url} (you entered ${entered}).` : `Reached ${url}.`,
  });
  if (looksLikeGoTrue) {
    checks.push({ id: "auth", label: "Auth service", ok: true, message: "Auth is healthy." });
  } else if (health.status === 401 || health.status === 403) {
    checks.push({
      id: "auth",
      label: "Auth service",
      ok: false,
      message: `Auth rejected the publishable key (HTTP ${health.status}).`,
      hint: "Copy it again from your Supabase settings, under API Keys (ANON_KEY in a self-hosted .env).",
    });
  } else {
    checks.push({
      id: "auth",
      label: "Auth service",
      ok: false,
      message: `${url}/auth/v1/health answered HTTP ${health.status}, which is not a Supabase auth service.`,
      hint: "Use the API URL (the Kong gateway, often port 8000), not the Studio dashboard address.",
    });
  }

  // REST with the publishable key, which was called the anon key
  const anonRole = roleOf(anonKey);
  const serviceRole = roleOf(serviceRoleKey);
  if (!anonKey) {
    checks.push({
      id: "rest",
      label: "Database API (publishable key)",
      ok: false,
      message: "Enter the publishable key.",
    });
  } else if (anonRole === "service_role") {
    checks.push({
      id: "rest",
      label: "Database API (publishable key)",
      ok: false,
      message: "That is a secret key, not the publishable key.",
      hint: "The two keys look alike. The publishable key is the public one; they may be swapped.",
    });
  } else {
    const rest = await get(`${url}/rest/v1/`, keyHeaders(anonKey));
    if ("error" in rest) {
      checks.push({
        id: "rest",
        label: "Database API (publishable key)",
        ok: false,
        message: `Could not reach ${url}/rest/v1/ (${rest.error}).`,
      });
    } else if (rest.status === 200 || (rest.status < 500 && !keyRejected(rest.status, rest.body))) {
      // Some instances hide the schema root from anon; anything but a key error means the key was accepted.
      checks.push({
        id: "rest",
        label: "Database API (publishable key)",
        ok: true,
        message: "The database API accepted the publishable key.",
      });
    } else if (rest.status === 401 || rest.status === 403) {
      checks.push({
        id: "rest",
        label: "Database API (publishable key)",
        ok: false,
        message: `The database API rejected the publishable key (HTTP ${rest.status}).`,
        hint: "Make sure the key belongs to this Supabase instance and was copied in full.",
      });
    } else {
      checks.push({
        id: "rest",
        label: "Database API (publishable key)",
        ok: false,
        message: `${url}/rest/v1/ answered HTTP ${rest.status}.`,
        hint: "PostgREST may be down, or the URL points somewhere other than the Supabase API.",
      });
    }
  }

  // The secret key, which was called the service role key, via the admin API
  if (!serviceRoleKey) {
    checks.push({
      id: "service",
      label: "Secret key",
      ok: false,
      message: "Enter the secret key.",
    });
  } else if (serviceRole === "anon") {
    checks.push({
      id: "service",
      label: "Secret key",
      ok: false,
      message: "That is a publishable key, not the secret key.",
      hint: "It is the one that begins with sb_secret_, or SERVICE_ROLE_KEY in a self-hosted .env. It is only stored on this server, encrypted.",
    });
  } else {
    // Looking up a user that cannot exist: 404 proves the key has admin rights without listing anyone.
    const adminRes = await get(
      `${url}/auth/v1/admin/users/00000000-0000-0000-0000-000000000000`,
      keyHeaders(serviceRoleKey),
    );
    if ("error" in adminRes) {
      checks.push({
        id: "service",
        label: "Secret key",
        ok: false,
        message: `Could not reach the admin API (${adminRes.error}).`,
      });
    } else if (adminRes.status === 404 || adminRes.status === 200) {
      checks.push({
        id: "service",
        label: "Secret key",
        ok: true,
        message: "The secret key works.",
      });
    } else {
      checks.push({
        id: "service",
        label: "Secret key",
        ok: false,
        message: `The admin API rejected the secret key (HTTP ${adminRes.status}).`,
        hint: "Copy it again. A SERVICE_ROLE_KEY must be signed with the same JWT secret as this instance.",
      });
    }
  }

  const ok = checks.every((c) => c.ok);
  if (ok) {
    const live = await answersLive(url, anonKey);
    checks.push({
      id: "live",
      label: "Live updates",
      ok: live,
      message: live
        ? "Changes are told as they happen."
        : "Your Supabase does not tell of changes as they happen. Stellar asks every half a minute instead.",
      ...(live ? {} : { hint: "Is its Realtime service running, and let through by the gateway?" }),
    });
  }
  return { ok, url, checks };
}

/** Whether Supabase Realtime lets a channel be joined. */
function answersLive(url: string, anonKey: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new WebSocket(
      `${url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`,
    );
    const done = (answered: boolean) => {
      clearTimeout(timer);
      socket.close();
      resolve(answered);
    };
    const timer = setTimeout(() => done(false), 5000);
    socket.onopen = () =>
      socket.send(
        JSON.stringify({ topic: "realtime:sp-setup", event: "phx_join", payload: {}, ref: "1" }),
      );
    socket.onmessage = (message) => {
      const { event, payload } = JSON.parse(String(message.data)) as {
        event?: string;
        payload?: { status?: string };
      };
      if (event === "phx_reply") done(payload?.status === "ok");
    };
    socket.onerror = () => done(false);
  });
}

export type FieldName = "url" | "anonKey" | "serviceRoleKey";
/** `ok` is null when it can't be told yet: it takes another field that is not there. */
export interface FieldCheck {
  ok: boolean | null;
  message: string;
}
/** What Supabase calls the keys now. The names in the code are the roles behind them. */
const NAMES: Record<string, string> = { anon: "publishable", service_role: "secret" };

/** Looks at one field of the setup as it is left, and says what is wrong with it in words. */
export async function probeField(field: FieldName, input: ProbeInput): Promise<FieldCheck> {
  const wrong = (message: string): FieldCheck => ({ ok: false, message });
  const right: FieldCheck = { ok: true, message: "" };
  const unknown: FieldCheck = { ok: null, message: "" };
  const address = normalizeSupabaseUrl(input.url);
  if (field === "url") {
    if (!address.ok) return wrong(address.message);
    // It wants a key before it says anything, and that is an answer.
    const answer = await get(`${address.value.url}/auth/v1/health`, {});
    if ("error" in answer) return wrong(`Nothing answers there (${answer.error}).`);
    return answer.status === 404 || answer.status >= 500
      ? wrong(`Something answers there, and it is not a Supabase (HTTP ${answer.status}).`)
      : right;
  }
  const anon = field === "anonKey";
  const key = input[field].trim();
  const [wanted, other] = anon ? ["anon", "service_role"] : ["service_role", "anon"];
  const role = roleOf(key);
  if (role === other) {
    const again = key === (anon ? input.serviceRoleKey : input.anonKey).trim() ? " again" : "";
    return wrong(
      `That is the ${NAMES[other!]} key${again}. The ${NAMES[wanted!]} key is the other one.`,
    );
  }
  if (role !== wanted) return wrong(`That does not look like a ${NAMES[wanted!]} key.`);
  if (!address.ok) return unknown;
  const { url } = address.value;
  const answer = await get(
    anon
      ? `${url}/auth/v1/health`
      : `${url}/auth/v1/admin/users/00000000-0000-0000-0000-000000000000`,
    keyHeaders(key),
  );
  if ("error" in answer) return unknown;
  return answer.status === 200 || answer.status === 404
    ? right
    : wrong("It was refused. Copy it again from your Supabase settings.");
}
