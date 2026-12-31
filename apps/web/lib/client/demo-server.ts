/**
 * The stand-in for the server in demo mode. It lives in this tab: every request the app would
 * send to its own server is answered here (see `ask` in demo.ts), and so is every table that is
 * not in memory yet. Nothing leaves the browser.
 *
 * `world` says how things are going out there. The demo's journeys (components/demo) change it to
 * show what cannot be seen on a good day: a server that takes its time or does not answer, a
 * wrong key, tables that cannot be made, a passcode that is locked out.
 */
import type { ApiToken, DeviceInfo, Passkey } from "@stellar/shared";
import { APP_VERSION } from "../version";
import type { FocusSession } from "@stellar/db";
import type { QueryKey } from "@tanstack/react-query";
import { type FocusCache, getRows, keys, queryClient } from "./cache";
import type { FocusTotals } from "./data/focus-stats";
import { sampleData } from "./demo-data";
import { pretend, type RequestRecord } from "./diagnostics";
import { writeLock } from "./lock";
import type { PushStatus, TestPushResult } from "./push";
import { useSync } from "./sync-store";

export const DEMO_PASSCODE = "123456";

export interface World {
  /** What is not in memory yet: answered at once, still on its way, or not coming. */
  tables: "here" | "coming" | "lost";
  /** A planner nobody has used yet. */
  empty: boolean;
  /** How long an answer takes. */
  ms: number;
  /** One table after another, so far apart: what a new device has to wait for. */
  trickle: number;
  /** The server does not answer at all. */
  silent: boolean;
  /** How far setup has come. */
  setup: "new" | "connected" | "tables" | "reset" | "complete";
  /** The keys and the secret come from the environment. */
  env: boolean;
  /** RESET_PASSCODE is still set. */
  resetPasscode: boolean;
  keys: "right" | "wrong" | "unreachable";
  /** Supabase tells of changes as they happen. */
  live: boolean;
  /** There is nothing new in a file that is brought in. */
  known: boolean;
  migrate: "works" | "fails" | "drops" | "by-hand";
  /** The SQL that was run by hand has arrived. */
  verified: boolean;
  /** Passcode attempts left before it locks, and for how long it does. */
  attempts: number;
  lockSeconds: number;
  /** There are passkeys, one of them of this device. */
  passkeys: boolean;
  push: "off" | "on" | "blocked" | "needs-install" | "unsupported";
  pushTest: "arrives" | "outdated" | "refused";
  /** The connection as Settings finds it. */
  connection: "good" | "behind" | "gone";
  apple: boolean;
  tokens: boolean;
  /** Signed in long ago, and not here now. */
  oldDevices: boolean;
  /** The server has a way to the database itself: devices can be signed out one by one. */
  database: boolean;
}

const GOOD_DAY: World = {
  tables: "here",
  empty: false,
  ms: 260,
  trickle: 0,
  silent: false,
  setup: "new",
  env: false,
  resetPasscode: false,
  keys: "right",
  live: true,
  known: false,
  migrate: "works",
  verified: true,
  attempts: 5,
  lockSeconds: 30,
  passkeys: false,
  push: "off",
  pushTest: "arrives",
  connection: "good",
  apple: false,
  tokens: true,
  database: true,
  oldDevices: false,
};

export const world: World = { ...GOOD_DAY };

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

// ── what is remembered ──────────────────────────────────────────────────────
let sample = new Map<string, unknown>();
let devices: DeviceInfo[] = [];
let tokens: ApiToken[] = [];
let passkeys: Passkey[] = [];
/** The one there is by now. */
let passcode = DEMO_PASSCODE;
export const demoPasscode = (): string => passcode;
let made = 0;
let asking = new Set<() => void>();

const device = (name: string, kind: DeviceInfo["kind"], star: number, seen = 0): DeviceInfo => ({
  id: `demo-${star}`,
  name,
  kind,
  current: star === 0,
  star,
  last_seen_at: ago(seen),
  created_at: ago(60 * 24 * 40),
  revoked_at: null,
});
const token = (id: string, name: string, hint: string, used: number | null): ApiToken => ({
  id,
  name,
  hint,
  last_used_at: used === null ? null : ago(used),
  created_at: ago(60 * 24 * 12),
});

/** Everything as it was in the beginning, with `change` made to it. */
export function reset(change: Partial<World> = {}): void {
  Object.assign(world, GOOD_DAY, change);
  made = 0;
  asked = 0;
  sample = new Map(
    sampleData().map(([key, data]) => [
      JSON.stringify(key),
      world.empty ? unused(key, data) : data,
    ]),
  );
  accounts();
  locks();
  release();
}

/** What a planner has before its first day: settings, quotes, and a timer that stands still. */
function unused(key: QueryKey, data: unknown): unknown {
  if (Array.isArray(data)) return key.includes("sp_quotes") ? data : [];
  if (key[0] === keys.settings[0]) return { ...(data as object), birthdate: null };
  if (key[0] !== keys.focusStats(30)[0]) return data;
  const stats = data as { days: object[] };
  const days = stats.days.map((d) => ({ ...d, minutes: 0 }));
  return { ...stats, today_minutes: 0, total_minutes: 0, streak_days: 0, days };
}

/** Another list of devices or of tokens, while everything else stays as it is. */
export function remake(how: Pick<Partial<World>, "oldDevices" | "tokens" | "passkeys">): void {
  Object.assign(world, how);
  accounts();
}

const passkey = (id: string, name: string, added: number, used: number | null): Passkey => ({
  id,
  name,
  host: window.location.hostname,
  created_at: ago(added),
  last_used_at: used === null ? null : ago(used),
});

/** What the lock checks the demo's passcode against, as `makeVerifier` would have it. */
const VERIFIER =
  "$argon2id$v=19$m=32768,t=2,p=1$c3RlbGxhciBkZW1vIDAxLg$mJaX6EAquyVHHm5GS8FKh1ovNNdBbgDRnbXHxKELCpA";

/** The device knows the passcode there is, and the lock is off. */
function locks(): void {
  writeLock({
    verifier: VERIFIER,
    length: DEMO_PASSCODE.length,
    after: null,
    version: 1,
    stale: false,
    fails: 0,
    until: 0,
    passkeys: world.passkeys ? ["demo-passkey-1"] : [],
  });
}

function accounts(): void {
  passcode = DEMO_PASSCODE;
  passkeys = world.passkeys
    ? [
        passkey("demo-passkey-1", "Safari on iPhone", 40, 1),
        passkey("demo-passkey-2", "Chrome on Mac", 60 * 24 * 24, 60 * 24),
      ]
    : [];
  devices = [
    device("This browser", "web", 0),
    device("iPhone", "pwa", 1),
    device("Stellar Focus in Chrome", "extension", 2),
    ...(world.oldDevices
      ? [
          device("Firefox extension", "extension", 3, 60 * 5),
          device("My planner app", "ios", 4, 60 * 24 * 2),
          device("Safari on iPad", "pwa", 5, 60 * 24 * 20),
          device("Firefox on Mac", "web", 6, 60 * 24 * 33),
          device("Chrome on Windows", "web", 7, 60 * 24 * 36),
        ]
      : []),
  ];
  tokens = world.tokens
    ? [
        token("demo-token-1", "Morning Shortcut", "sp_4kQz", 42),
        token("demo-token-2", "Backup script", "sp_9tLm", null),
      ]
    : [];
}

/** Those who asked for a table are answered, or told that there is no answer. */
function release(): void {
  if (world.tables === "coming") return;
  const waiting = asking;
  asking = new Set();
  for (const go of waiting) go();
}

export function change(how: Partial<World>): void {
  Object.assign(world, how);
  release();
}

/** Puts the sample data in the cache, or takes what is there away when it is still to come. */
export function seed(): void {
  for (const [key, data] of sample) {
    const queryKey = JSON.parse(key) as QueryKey;
    if (world.tables === "here") queryClient.setQueryData(queryKey, data);
    else void queryClient.resetQueries({ queryKey, exact: true });
  }
  for (const queryKey of [
    keys.devices,
    keys.apiTokens,
    ["passkeys"],
    ["connection"],
    ["apple-push"],
  ])
    void queryClient.invalidateQueries({ queryKey });
}

/** The server writes a finished phase down; here this does, or what was focused would be gone with the timer. */
function writeDown(): void {
  let known: string | null = null;
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.query.queryKey[0] !== keys.focus[0]) return;
    const cache = event.query.state.data as FocusCache | undefined;
    const at = cache?.state.last_completed_at ?? null;
    if (!cache || at === known) return;
    known = at;
    const { state, settings } = cache;
    const seconds = settings.focus_min * 60;
    if (!at || state.last_completed_phase !== "focus" || Date.now() - Date.parse(at) > 20_000)
      return;
    queryClient.setQueryData<FocusSession[]>(keys.table("sp_focus_sessions"), (all) =>
      all?.[0]
        ? [
            {
              ...all[0],
              id: crypto.randomUUID(),
              round: state.round,
              planned_seconds: seconds,
              actual_seconds: seconds,
              completed: true,
              started_at: new Date(Date.parse(at) - seconds * 1000).toISOString(),
              ended_at: at,
            },
            ...all,
          ]
        : all,
    );
    queryClient.setQueryData<FocusTotals>(keys.focusStats(30), (stats) =>
      stats
        ? {
            ...stats,
            today_minutes: stats.today_minutes + seconds / 60,
            total_minutes: stats.total_minutes + seconds / 60,
            days: stats.days.map((d) =>
              d.date === stats.today ? { ...d, minutes: d.minutes + seconds / 60 } : d,
            ),
          }
        : stats,
    );
  });
}

let begun = false;

/**
 * The app has opened. Asked by its pages and by the demo's controls, whichever come first; and
 * by the pages again when they are come back to from the passcode screen or setup. Then everything is
 * as it was left.
 */
export function begin(): void {
  if (begun) return;
  begun = true;
  reset();
  seed();
  writeDown();
  pretend(traffic());
  useSync.setState({ realtime: "connected", devices: 3 });
}

/** How many tables were asked for since the journey began. */
let asked = 0;

/** How many there are of a table that is still to come. */
export function countOf(key: QueryKey): number {
  const rows = queryClient.getQueryData(key) ?? sample.get(JSON.stringify(key));
  return Array.isArray(rows) ? rows.length : 0;
}

/** One table, for whoever does not have it in memory. */
export async function sampleOf(key: QueryKey): Promise<unknown> {
  if (world.trickle > 0) await wait(world.trickle * ++asked);
  while (world.tables === "coming") await new Promise<void>((go) => asking.add(go));
  if (world.tables === "lost") {
    await wait(world.ms);
    throw new Error("No answer.");
  }
  // Asked while the page was opening, answered after a visitor's first change: that is kept.
  return queryClient.getQueryData(key) ?? sample.get(JSON.stringify(key));
}

function traffic() {
  const paths = ["sp_tasks", "sp_goals", "sp_routine_logs", "sp_events", "rpc/sp_focus_get"];
  const recent: RequestRecord[] = Array.from({ length: 32 }, (_, i) => ({
    at: Date.now() - (32 - i) * 47_000,
    method: i % 3 === 1 ? "PATCH" : "GET",
    path: `/rest/v1/${paths[i % paths.length]!}`,
    status: i === 21 ? 503 : 200,
    ms: 38 + ((i * 37) % 71) + (i === 21 ? 240 : 0),
    sent: i % 3 === 1 ? 180 : 0,
    received: 900 + ((i * 613) % 5000),
    ...(i === 21 ? { error: "Service Unavailable" } : {}),
  }));
  return {
    since: Date.now() - 26 * 60_000,
    requests: 118,
    failed: 1,
    bytesSent: 9_400,
    bytesReceived: 412_000,
    recent,
    errors: recent.filter((r) => r.status >= 400),
    realtime: {
      events: 64,
      lastEventAt: Date.now() - 90_000,
      lastTable: "sp_tasks",
      connects: 1,
      drops: 0,
      connectedAt: Date.now() - 26 * 60_000,
      byTable: { sp_tasks: 41, sp_routine_logs: 15, sp_focus_state: 8 },
    },
    sync: { sent: 37, lastSentAt: Date.now() - 140_000, conflicts: 0, rejected: 0 },
  };
}

// ── answers ─────────────────────────────────────────────────────────────────
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const refuse = (status: number, code: string, message: string, seconds?: number) =>
  json({ error: { code, message, ...(seconds ? { retry_after_seconds: seconds } : {}) } }, status);

const URL_SHOWN = "https://database.example.com";

const setupState = () => ({
  stage: (
    {
      new: "connect",
      connected: "database",
      tables: "passcode",
      reset: "passcode",
      complete: "complete",
    } as const
  )[world.setup],
  configured: world.setup === "complete",
  firstRun: world.setup !== "reset",
  passcodeReset: world.setup === "reset",
  resetPasscodeEnv: world.resetPasscode,
  version: APP_VERSION,
  latestSchemaVersion: MIGRATIONS.length,
  appSecretSource: world.env ? "env" : "file",
  fromEnv: {
    supabaseUrl: world.env,
    anonKey: world.env,
    serviceRoleKey: world.env,
    databaseUrl: world.env,
  },
  hasDatabaseUrl: world.env,
  supabaseUrl: world.env || world.setup !== "new" ? URL_SHOWN : null,
});

/** What the real check says, for the same three outcomes (lib/server/probe.ts). */
function checks(url: string) {
  const check = (id: string, label: string, ok: boolean, message: string, hint?: string) => ({
    id,
    label,
    ok,
    message,
    ...(hint ? { hint } : {}),
  });
  if (world.keys === "unreachable")
    return [
      check(
        "url",
        "Supabase URL",
        false,
        `Could not reach ${url} (ECONNREFUSED).`,
        "Check the address, and that this server can reach it. If Supabase runs on the same host, use its public URL rather than localhost.",
      ),
    ];
  const wrong = world.keys === "wrong";
  return [
    check("url", "Supabase URL", true, `Reached ${url}.`),
    check("auth", "Auth service", true, "Auth is healthy."),
    check(
      "rest",
      "Database API (publishable key)",
      true,
      "The database API accepted the publishable key.",
    ),
    wrong
      ? check(
          "service",
          "Secret key",
          false,
          "That is a publishable key, not the secret key.",
          "It is the one that begins with sb_secret_, or SERVICE_ROLE_KEY in a self-hosted .env. It is only stored on this server, encrypted.",
        )
      : check("service", "Secret key", true, "The secret key works."),
    ...(wrong
      ? []
      : [check("live", "Live updates", world.live, "Changes are told as they happen.")]),
  ];
}

/** One field of the setup, as the real one would find it. */
function checkField(field: string, body: Body): { ok: boolean | null; message: string } {
  const right = { ok: true, message: "" };
  if (field === "url")
    return world.keys === "unreachable"
      ? { ok: false, message: "Nothing answers there (ECONNREFUSED)." }
      : right;
  if (field === "serviceRoleKey" && body.serviceRoleKey === body.anonKey)
    return {
      ok: false,
      message: "That is the publishable key again. The secret key is the other one.",
    };
  return right;
}

/** By the names of the real ones, in their order (a unit test compares them). */
export const MIGRATIONS = [
  "core",
  "tasks",
  "goals",
  "routines",
  "focus",
  "universe",
  "sync_and_maintenance",
  "quotes",
  "server_time",
  "polish_pass_1",
  "remove_progression",
  "events",
  "remove_universe_progression",
  "every_device",
  "api_tokens",
  "live",
  "every_action",
  "passcode_and_lock",
  "nothing_unseen",
  "two_block_lists",
];

/** The making of the tables, told line by line as it happens. */
function migrating(): Response {
  const encoder = new TextEncoder();
  const outcome = world.migrate;
  const pace = world.ms;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const say = (event: unknown) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      await wait(pace);
      say({ type: "plan", migrations: MIGRATIONS.map((name, i) => ({ version: i + 1, name })) });
      if (outcome === "by-hand") {
        await wait(pace);
        say({ type: "result", ok: false, method: "manual", error: "No direct connection." });
        return controller.close();
      }
      for (const [i, name] of MIGRATIONS.entries()) {
        const row = { type: "progress", version: i + 1, name };
        say({ ...row, status: "running" });
        await wait(pace);
        if (outcome === "drops" && i === 5) return controller.close();
        if (outcome === "fails" && i === 5) {
          const error = "permission denied for schema public";
          say({ ...row, status: "failed", error });
          say({ type: "result", ok: false, method: "direct", error });
          return controller.close();
        }
        say({ ...row, status: "done" });
      }
      // The tables of a connection that is behind miss the last two.
      const all = MIGRATIONS.map((_, i) => i + 1);
      say({
        type: "result",
        ok: true,
        method: "direct",
        schemaVersion: MIGRATIONS.length,
        applied: world.connection === "behind" ? all.slice(-2) : [],
      });
      if (world.connection === "behind") world.connection = "good";
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson" } });
}

const SQL = MIGRATIONS.map(
  (name, i) => `-- ${String(i + 1).padStart(4, "0")}_${name}.sql\n-- (left out of the demo)\n`,
).join("\n");

const verify = () =>
  json(
    world.verified
      ? {
          ok: true,
          schemaVersion: MIGRATIONS.length,
          latestVersion: MIGRATIONS.length,
          message: `Database is ready (schema version ${MIGRATIONS.length}).`,
        }
      : {
          ok: false,
          schemaVersion: null,
          latestVersion: MIGRATIONS.length,
          message: "The Stellar tables were not found yet. Run the SQL, then check again.",
        },
  );

function checkPasscode(typed: unknown): Response {
  if (world.attempts > 0 && typed === passcode) {
    world.attempts = GOOD_DAY.attempts;
    return json({ ok: true, passcode_version: 1 });
  }
  world.attempts = Math.max(0, world.attempts - 1);
  if (world.attempts > 0) return refuse(401, "unauthorized", "Not that one.");
  // The next one may be right again.
  world.attempts = 1;
  return refuse(
    423,
    "locked",
    `Too many attempts. Try again in ${world.lockSeconds} seconds.`,
    world.lockSeconds,
  );
}

const appleStatus = () => ({
  configured: world.apple,
  key_id: world.apple ? "ABC123DEFG" : null,
  team_id: world.apple ? "DEF123GHIJ" : null,
  from_env: false,
  devices: world.apple ? 1 : 0,
});

const pushTest = (): TestPushResult => ({
  configured: true,
  subscriptions: 2,
  sent: world.pushTest === "refused" ? 0 : world.pushTest === "outdated" ? 1 : 2,
  failed: world.pushTest === "refused" ? 2 : 0,
  removed: world.pushTest === "outdated" ? 1 : 0,
  errors:
    world.pushTest === "refused"
      ? [{ service: "web.push.apple.com", status: 403, message: "BadJwtToken" }]
      : [],
});

const exported = () => ({
  format: "stellar-planner-export",
  note: "Made by the demo, from invented data.",
  tasks: getRows("sp_tasks"),
  task_lists: getRows("sp_task_lists"),
  goals: getRows("sp_goals"),
  goal_lists: getRows("sp_goal_lists"),
  routines: getRows("sp_routines"),
  routine_logs: getRows("sp_routine_logs"),
  events: getRows("sp_events"),
});

type Body = Record<string, unknown>;

function route(method: string, path: string, body: Body): Response {
  switch (`${method} ${path}`) {
    case "GET /api/v1/instance":
      return json({
        name: "Stellar",
        version: APP_VERSION,
        api_version: 1,
        configured: world.setup === "complete" || world.setup === "new",
        passcode_length: passcode.length,
        passcode_version: 1,
        passkeys: passkeys.map((p) => p.id),
        apple_push: world.apple,
      });
    case "GET /api/setup/state":
      return json(setupState());
    case "POST /api/setup/connect": {
      const all = checks(String(body.url || URL_SHOWN));
      const ok = all.every((c) => c.ok || c.id === "live");
      if (ok && !body.dryRun) world.setup = "connected";
      return json({ ok, url: URL_SHOWN, saved: ok, checks: all });
    }
    case "POST /api/setup/migrate":
      return migrating();
    case "GET /api/setup/sql":
      return new Response(SQL, { headers: { "Content-Type": "text/plain" } });
    case "POST /api/setup/verify":
      return verify();
    case "GET /api/setup/connection": {
      const behind = world.connection === "behind";
      const gone = world.connection === "gone";
      return json({
        supabaseUrl: URL_SHOWN,
        reachable: !gone,
        schemaVersion: gone ? null : MIGRATIONS.length - (behind ? 2 : 0),
        latestSchemaVersion: MIGRATIONS.length,
        upToDate: !behind && !gone,
        hasDatabaseUrl: world.database,
        fromEnv: { supabaseUrl: false, anonKey: false, serviceRoleKey: false, databaseUrl: false },
        appSecretSource: world.env ? "env" : "file",
        resetPasscodeEnv: world.resetPasscode,
        updates: world.database ? "itself" : "manual",
        version: APP_VERSION,
      });
    }
    case "POST /api/setup/check":
      return json(checkField(String(body.field), body));
    case "POST /api/setup/passcode":
      passcode = String(body.passcode);
      return json({ ok: true });
    case "GET /api/v1/auth/passkeys":
      return json({ data: passkeys });
    case "POST /api/v1/auth/passkey/options":
    case "POST /api/v1/auth/passkeys/options":
      return json({ challenge: "" });
    case "POST /api/v1/auth/passkey":
      return json({ ok: true });
    case "POST /api/v1/auth/passkeys": {
      const row = passkey(`demo-passkey-${++made}`, String(body.name), 0, null);
      passkeys = [...passkeys, row];
      return json(row, 201);
    }
    case "POST /api/v1/auth/passcode":
      return checkPasscode(body.passcode);
    case "POST /api/v1/auth/passcode/change": {
      const answer = checkPasscode(body.current_passcode);
      if (answer.ok) passcode = String(body.new_passcode);
      return answer;
    }
    case "GET /api/health":
      return json({ status: "ok", version: APP_VERSION });
    case "GET /api/v1/devices":
      return json({ data: devices, can_revoke: world.database });
    case "GET /api/v1/tokens":
      return json({ data: tokens });
    case "POST /api/v1/tokens": {
      const secret = `sp_demo${String(++made).padStart(2, "0")}NotARealTokenItOpensNothing0000000000`;
      const row = token(`demo-made-${made}`, String(body.name), secret.slice(0, 7), null);
      row.created_at = ago(0);
      tokens = [...tokens, row];
      return json({ ...row, token: secret }, 201);
    }
    case "GET /api/v1/push/apple/key":
      return json(appleStatus());
    case "PUT /api/v1/push/apple/key":
      world.apple = true;
      return json(appleStatus());
    case "DELETE /api/v1/push/apple/key":
      world.apple = false;
      return json(appleStatus());
    case "POST /api/v1/push/test":
      return json(pushTest());
    case "GET /api/v1/export":
      return json(exported());
    case "POST /api/v1/import":
      return json({
        imported: world.known ? {} : { tasks: 24, goals: 6, routines: 4, routine_logs: 118 },
      });
    // What only has to have been heard.
    case "PUT /api/v1/settings":
    case "POST /api/v1/auth/logout":
    case "POST /api/v1/auth/logout-everywhere":
      return json({ ok: true });
  }
  if (method === "DELETE") {
    const id = path.slice(path.lastIndexOf("/") + 1);
    devices = devices.filter((d) => d.id !== id);
    tokens = tokens.filter((t) => t.id !== id);
    passkeys = passkeys.filter((p) => p.id !== id);
    return json({ ok: true });
  }
  return refuse(404, "not_found", "Not available in the demo.");
}

/** What `fetch` would have come back with. */
/** So much longer a change takes than a look. */
const CHANGE_MS = 450;

export async function answer(path: string, init?: RequestInit): Promise<Response> {
  // What is changed on a server takes a moment, and what was pressed shows that.
  await wait((init?.method ?? "GET") === "GET" ? world.ms : world.ms + CHANGE_MS);
  if (world.silent) throw new TypeError("Failed to fetch");
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Body) : {};
  return route(init?.method ?? "GET", path, body);
}

/** Notifications, without asking the browser for any. */
export const push = {
  status: (): PushStatus => ({
    support:
      world.push === "needs-install" || world.push === "unsupported" ? world.push : "supported",
    permission: world.push === "blocked" ? "denied" : world.push === "on" ? "granted" : "default",
    subscribed: world.push === "on",
  }),
  set: async (to: "on" | "off"): Promise<void> => {
    await wait(world.ms + CHANGE_MS);
    if (world.push === "blocked")
      throw new Error(
        "Notifications are blocked for this site. Allow them in your browser settings, then try again.",
      );
    world.push = to;
  },
};
