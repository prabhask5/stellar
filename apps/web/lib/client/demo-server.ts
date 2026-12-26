/**
 * The stand-in for the server in demo mode. It lives in this tab: every request the app would
 * send to its own server is answered here (see `ask` in demo.ts), and so is every table that is
 * not in memory yet. Nothing leaves the browser.
 *
 * `world` says how things are going out there. The demo's scenes (components/demo) change it to
 * show what cannot be seen on a good day: a server that takes its time or does not answer, a
 * wrong key, tables that cannot be made, a PIN that is locked out.
 */
import type { ApiToken, DeviceInfo } from "@stellar/shared";
import type { QueryKey } from "@tanstack/react-query";
import { getRows, keys, queryClient } from "./cache";
import { sampleData } from "./demo-data";
import { pretend, type RequestRecord } from "./diagnostics";
import type { PushStatus, TestPushResult } from "./push";
import { useSync } from "./sync-store";

export const DEMO_PIN = "123456";

export interface World {
  /** What is not in memory yet: answered at once, still on its way, or not coming. */
  tables: "here" | "coming" | "lost";
  /** A planner nobody has used yet. */
  empty: boolean;
  /** How long an answer takes. */
  ms: number;
  /** The server does not answer at all. */
  silent: boolean;
  /** How far setup has come. */
  setup: "new" | "connected" | "tables" | "reset" | "complete";
  /** The keys and the secret come from the environment. */
  env: boolean;
  /** RESET_PIN is still set. */
  resetPin: boolean;
  keys: "right" | "wrong" | "unreachable";
  migrate: "works" | "fails" | "drops" | "by-hand";
  /** The SQL that was run by hand has arrived. */
  verified: boolean;
  /** PIN attempts left before it locks, and for how long it does. */
  attempts: number;
  lockSeconds: number;
  push: "off" | "on" | "blocked" | "needs-install" | "unsupported";
  pushTest: "arrives" | "outdated" | "refused";
  /** The connection as Settings finds it. */
  connection: "good" | "behind" | "gone";
  apple: boolean;
  tokens: boolean;
  /** Signed in long ago, and not here now. */
  oldDevices: boolean;
  /** A Postgres connection string is saved: devices can be signed out one by one. */
  database: boolean;
}

const GOOD_DAY: World = {
  tables: "here",
  empty: false,
  ms: 260,
  silent: false,
  setup: "new",
  env: false,
  resetPin: false,
  keys: "right",
  migrate: "works",
  verified: true,
  attempts: 5,
  lockSeconds: 30,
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
  sample = new Map(
    sampleData().map(([key, data]) => [
      JSON.stringify(key),
      world.empty ? unused(key, data) : data,
    ]),
  );
  accounts();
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
export function remake(how: Pick<Partial<World>, "oldDevices" | "tokens">): void {
  Object.assign(world, how);
  accounts();
}

function accounts(): void {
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
  for (const queryKey of [keys.devices, keys.apiTokens, ["connection"], ["apple-push"]])
    void queryClient.invalidateQueries({ queryKey });
}

const BOOT = "sp-demo-boot";
export interface Boot {
  world?: Partial<World>;
  /** Nothing is stored on this device: the flight home. */
  fresh?: boolean;
}

/** The app is about to be opened anew, like this. */
export function bootWith(boot: Boot): void {
  try {
    sessionStorage.setItem(BOOT, JSON.stringify(boot));
  } catch {
    // Without storage the app opens on a good day.
  }
}

let begun = false;

/**
 * The app has opened. Asked by its pages and by the demo's controls, whichever come first; and
 * by the pages again when they are come back to from the PIN screen or setup. Then everything is
 * as it was left.
 */
export function begin(): void {
  if (begun) return;
  begun = true;
  let boot: Boot = {};
  try {
    boot = JSON.parse(sessionStorage.getItem(BOOT) ?? "{}") as Boot;
    sessionStorage.removeItem(BOOT);
  } catch {
    // ignored
  }
  reset(boot.world);
  seed();
  pretend(traffic());
  useSync.setState({ realtime: "connected", devices: 3, fresh: boot.fresh ?? false });
}

/** One table, for whoever does not have it in memory. */
export async function sampleOf(key: QueryKey): Promise<unknown> {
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
      tables: "pin",
      reset: "pin",
      complete: "complete",
    } as const
  )[world.setup],
  configured: world.setup === "complete",
  firstRun: world.setup !== "reset",
  pinReset: world.setup === "reset",
  resetPinEnv: world.resetPin,
  version: "1.0.0",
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
    check("rest", "Database API (anon key)", true, "The database API accepted the anon key."),
    wrong
      ? check(
          "service",
          "Service role key",
          false,
          "That is an anon key, not the service role key.",
          "Use SERVICE_ROLE_KEY. It is only stored on this server, encrypted.",
        )
      : check("service", "Service role key", true, "The service role key works."),
  ];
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
      say({
        type: "result",
        ok: true,
        method: "direct",
        schemaVersion: MIGRATIONS.length,
        applied: [],
      });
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
          message: "The Stellar Planner tables were not found yet. Run the SQL, then verify again.",
        },
  );

function checkPin(pin: unknown): Response {
  if (world.attempts > 0 && pin === DEMO_PIN) {
    world.attempts = GOOD_DAY.attempts;
    return json({ ok: true });
  }
  world.attempts = Math.max(0, world.attempts - 1);
  if (world.attempts > 0) return refuse(401, "unauthorized", "That PIN didn't work. Try again.");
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
      return json({ name: "Stellar Planner", pinLength: DEMO_PIN.length });
    case "GET /api/setup/state":
      return json(setupState());
    case "POST /api/setup/connect": {
      const all = checks(String(body.url || URL_SHOWN));
      const ok = all.every((c) => c.ok);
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
        resetPinEnv: world.resetPin,
        version: "1.0.0",
      });
    }
    case "POST /api/v1/auth/pin":
    case "POST /api/v1/auth/unlock":
      return checkPin(body.pin);
    case "POST /api/v1/auth/pin/change":
      return checkPin(body.current_pin);
    case "GET /api/health":
      return json({ status: "ok", version: "1.0.0" });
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
      return json({ imported: { tasks: 24, goals: 6, routines: 4, routine_logs: 118 } });
    // What only has to have been heard.
    case "POST /api/setup/pin":
    case "PUT /api/v1/settings":
    case "POST /api/v1/auth/logout":
    case "POST /api/v1/auth/logout-everywhere":
      return json({ ok: true });
  }
  if (method === "DELETE") {
    const id = path.slice(path.lastIndexOf("/") + 1);
    devices = devices.filter((d) => d.id !== id);
    tokens = tokens.filter((t) => t.id !== id);
    return json({ ok: true });
  }
  return refuse(404, "not_found", "Not available in the demo.");
}

/** What `fetch` would have come back with. */
export async function answer(path: string, init?: RequestInit): Promise<Response> {
  await wait(world.ms);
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
    await wait(world.ms);
    if (world.push === "blocked")
      throw new Error(
        "Notifications are blocked for this site. Allow them in your browser settings, then try again.",
      );
    world.push = to;
  },
};
