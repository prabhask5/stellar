// What something else says in Supabase's place (a gateway that is starting, a proxy that has lost its way)
// is not the database's word: nothing is saved, empty, stopped or signed out by it. And where one of several
// steps failed, the same request sent again does the rest. The server's own routes, against a small
// Supabase that keeps its rows and gives such an answer on request.
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.STELLAR_DATA_DIR = mkdtempSync(join(tmpdir(), "stellar-false-"));
vi.mock("@web/node_modules/next/headers", () => ({
  cookies: async () => ({ get: () => undefined, getAll: () => jar, set() {}, delete() {} }),
}));

/** Quick: what is tried here is what the answers are taken for. The real one is tried in e2e/proof.spec.ts. */
vi.mock("@web/lib/server/passcode", async (original) => {
  const { createHash } = await import("node:crypto");
  const quick = (text: string) => `quick ${createHash("sha256").update(text).digest("hex")}`;
  return {
    ...(await original<object>()),
    hashPasscode: async (text: string) => quick(text),
    verifyPasscode: async (hash: string, text: string) => hash === quick(text),
  };
});

const PASSCODE = "246810";
const [OWNER, TOKEN, PHONE, LAPTOP, SESSION, TASK, NOBODY] = [..."1234567"].map(
  (n) => `${n.repeat(8)}-0000-4000-8000-000000000000`,
) as [string, string, string, string, string, string, string];

// ── a small Supabase ────────────────────────────────────────────────────────
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let sessions: Set<string>;
let password: string;
/** The cookies of whoever asks. */
let jar: { name: string; value: string }[] = [];
/** What is said in the place of an answer, by the method and the table or function that is asked for. */
let wrong: Record<string, Answer>;
type Answer = (typeof FALSE)[number];
const FALSE = ["broken", "empty", "lost", "none", "starting", "odd"] as const;
const SAID: Record<Answer, [number, string]> = {
  broken: [500, `{"message":"the database is away"}`],
  empty: [200, ""],
  lost: [404, ""],
  none: [404, "[]"],
  starting: [200, `{"status":"starting"}`],
  odd: [200, `[{"status":"starting"}]`],
};

const part = (what: object) => Buffer.from(JSON.stringify(what)).toString("base64url");
const jwt = (session_id: string, left = 3600) => {
  const exp = Math.floor(Date.now() / 1000) + left;
  return `${part({})}.${part({ sub: OWNER, exp, session_id })}.x`;
};
const sessionOf = (req: http.IncomingMessage) =>
  JSON.parse(Buffer.from(req.headers.authorization!.split(".")[1]!, "base64url").toString())
    .session_id as string;

/** Of a table's rows, those that are asked for. */
const matches = (row: Row, params: URLSearchParams) =>
  [...params].every(([column, filter]) => {
    const value = row[column] ?? null;
    if (filter === "is.null") return value === null;
    if (filter.startsWith("eq.")) return String(value) === filter.slice(3);
    if (filter.startsWith("in.(")) return filter.slice(4, -1).split(",").includes(String(value));
    return true;
  });

const server = http.createServer(async (req, res) => {
  let text = "";
  for await (const piece of req) text += piece;
  const url = new URL(req.url!, "http://supabase.test");
  const method = req.method!;
  const name = url.pathname.replace(/^\/(rest|auth)\/v1\//, "").replace(/\/[0-9a-f-]{36}$/, "");
  const say = (status: number, what?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(what === undefined ? "" : typeof what === "string" ? what : JSON.stringify(what));
  };
  const how = wrong[`${method} ${name}`];
  if (how) return say(...SAID[how]);
  const over = () => say(403, { code: "session_not_found", message: "Session not found" });

  if (name === "token" && url.searchParams.get("grant_type") === "refresh_token") {
    const id = (JSON.parse(text) as { refresh_token: string }).refresh_token;
    if (!sessions.has(id))
      return say(400, { code: "refresh_token_not_found", message: "Invalid Refresh Token" });
    const user = { id: OWNER };
    return say(200, { access_token: jwt(id), refresh_token: id, expires_in: 3600, user });
  }
  if (name === "token") {
    const grant = JSON.parse(text) as { password?: string };
    if (grant.password !== password) return say(400, { code: "invalid_credentials" });
    const id = randomUUID();
    sessions.add(id);
    const user = { id: OWNER };
    return say(200, { access_token: jwt(id), refresh_token: id, expires_in: 3600, user });
  }
  if (name === "user") return sessions.has(sessionOf(req)) ? say(200, { id: OWNER }) : over();
  if (name === "logout") {
    if (!sessions.delete(sessionOf(req))) return over();
    if (url.searchParams.get("scope") === "global") sessions.clear();
    return say(204);
  }
  if (name === "admin/users") {
    if (!url.pathname.endsWith(OWNER))
      return say(404, { code: "user_not_found", message: "User not found" });
    // As the auth server does it: with a new password every session is over.
    password = (JSON.parse(text) as { password: string }).password;
    sessions.clear();
    return say(200, { id: OWNER });
  }
  if (url.pathname === "/pg/query") {
    const { query } = JSON.parse(text) as { query: string };
    const id = /auth\.sessions where id = '([^']+)'/.exec(query)?.[1];
    return say(200, id ? [{ gone: Number(sessions.delete(id)) }] : [{ ok: 1 }]);
  }
  if (name === "rpc/sp_now") return say(200, JSON.stringify(new Date().toISOString()));
  if (name === "rpc/sp_export") return say(200, { format: "stellar-planner-export", tasks: [] });
  // A row of nulls: there is no such goal.
  if (name === "rpc/sp_goal_increment") return say(200, { id: null, name: null });
  if (name.startsWith("rpc/")) return say(204);

  const table = (tables[name] ??= []);
  const mine = table.filter((row) => matches(row, url.searchParams));
  if (method === "POST") {
    const row = { id: randomUUID(), created_at: new Date().toISOString(), ...JSON.parse(text) };
    table.push(row);
    mine.splice(0, mine.length, row);
  }
  if (method === "PATCH") for (const row of mine) Object.assign(row, JSON.parse(text));
  if (method === "DELETE") {
    tables[name] = table.filter((row) => !mine.includes(row));
    if (name === "sp_devices")
      for (const { id } of mine) {
        tables.sp_apple_tokens = tables.sp_apple_tokens!.filter((one) => one.device_id !== id);
        for (const one of tables.sp_api_tokens!) if (one.device_id === id) one.device_id = null;
      }
  }
  if (method !== "GET" && !req.headers.prefer?.includes("return=representation"))
    return say(method === "POST" ? 201 : 204);
  const range = { "content-range": mine.length ? `0-${mine.length - 1}/*` : "*/*" };
  const isOne = req.headers.accept?.includes("vnd.pgrst.object");
  if (isOne && mine.length !== 1) return say(406, { code: "PGRST116", message: "Not one row" });
  return say(method === "POST" ? 201 : 200, isOne ? mine[0] : mine, range);
});
await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

// ── the server ──────────────────────────────────────────────────────────────
const { updateStoredConfig, readStoredConfig } = await import("@web/lib/server/config");
const { hashPasscode } = await import("@web/lib/server/passcode");
const { resetRateLimits } = await import("@web/lib/server/rate-limit");
const { createPasscode } = await import("@web/lib/server/setup");
const { adminClient, tokenClient } = await import("@web/lib/server/supabase");
const task = await import("@web/app/api/v1/tasks/[id]/route");
const sync = await import("@web/app/api/v1/sync/route");
const step = await import("@web/app/api/v1/goals/[id]/increment/route");
const log = await import("@web/app/api/v1/routines/[id]/logs/[date]/route");
const reorder = await import("@web/app/api/v1/tasks/reorder/route");
const exported = await import("@web/app/api/v1/export/route");
const tokens = await import("@web/app/api/v1/tokens/route");
const oneToken = await import("@web/app/api/v1/tokens/[id]/route");
const devices = await import("@web/app/api/v1/devices/route");
const device = await import("@web/app/api/v1/devices/[id]/route");
const leave = await import("@web/app/api/v1/auth/logout/route");
const leaveAll = await import("@web/app/api/v1/auth/logout-everywhere/route");

const config = {
  supabaseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  supabaseAnonKey: "anon",
  supabaseServiceRoleKey: "service",
  schemaVerified: true,
  ownerUserId: OWNER,
  ownerPassword: "the owner's",
  passcodeHash: await hashPasscode(PASSCODE),
  passcodeLength: 6,
  setupCompletedAt: new Date().toISOString(),
};
const hashOf = async (token: string) =>
  (await import("node:crypto")).createHash("sha256").update(token).digest("hex");
const tokenHash = await hashOf("sp_good");

let from = 0;
/** `as`: an API token with the passcode beside it, or the session of the laptop's browser, sent along or in its cookie. */
async function ask(
  route: unknown,
  { as = "token", method = "POST", id = TOKEN, body = {} as object | null } = {},
) {
  const isRead = method === "GET";
  const sent = as === "token" ? { ...body, proof: { passcode: PASSCODE } } : body;
  const req = Object.assign(
    new Request("http://app.test/api/v1/x", {
      method,
      headers: {
        ...(as === "cookie"
          ? {}
          : { authorization: `Bearer ${as === "token" ? "sp_good" : jwt(SESSION)}` }),
        "x-forwarded-for": `10.1.${Math.floor(++from / 250)}.${from % 250}`,
      },
      ...(isRead ? {} : { body: JSON.stringify(sent) }),
    }),
    { nextUrl: new URL("http://app.test/api/v1/x"), cookies: { get: () => undefined } },
  );
  const res = await (route as (...all: unknown[]) => Promise<Response>)(req, {
    params: Promise.resolve({ id, date: "2027-01-01" }),
  });
  const said = await res.text();
  const json = said ? JSON.parse(said) : null;
  return { status: res.status, code: json?.error?.code as string | undefined, json };
}
const AWAY = { status: 502, code: "upstream_error" };

const rowOf = (table: string, id: string) => tables[table]!.find((row) => row.id === id);
const isListed = (id: string) => {
  const row = rowOf("sp_devices", id);
  return row !== undefined && !row.revoked_at;
};
const isSentTo = (id: string) =>
  [...tables.sp_push_subscriptions!, ...tables.sp_apple_tokens!].some(
    (one) => one.device_id === id,
  );

function begin() {
  const device = (id: string, kind: string, auth_session_id: string | null) => ({
    ...{ id, user_id: OWNER, name: kind, kind, auth_session_id, revoked_at: null, star: 1 },
  });
  const now = new Date().toISOString();
  const token = { id: TOKEN, user_id: OWNER, token_hash: tokenHash, device_id: PHONE };
  tables = {
    sp_api_tokens: [{ ...token, name: "iPhone", hint: "sp_good", last_used_at: now }],
    sp_devices: [device(PHONE, "ios", null), device(LAPTOP, "web", SESSION)],
    sp_push_subscriptions: [{ id: randomUUID(), user_id: OWNER, device_id: LAPTOP }],
    sp_apple_tokens: [{ id: randomUUID(), user_id: OWNER, device_id: PHONE }],
    sp_tasks: [{ id: TASK, user_id: OWNER, name: "Water the plants", deleted_at: null }],
  };
  sessions = new Set([SESSION]);
  password = config.ownerPassword;
  wrong = {};
  updateStoredConfig(config);
  resetRateLimits();
}

/**
 * Whichever step fails, and however: nobody is told that it is done. Then the same once more, with
 * everything well.
 */
async function finishes(
  steps: string[],
  act: () => Promise<{ status: number; code?: string }>,
  isDone: () => boolean,
  again = act,
) {
  for (const step of steps)
    for (const how of FALSE) {
      // (supabase-js asks for half a minute whether that is over.)
      if (step === "POST token" && how === "broken") continue;
      begin();
      expect(isDone()).toBe(false);
      wrong = { [step]: how };
      const { status, code } = await act();
      expect({ status, code }, `${step} ${how}`).toEqual(AWAY);
      wrong = {};
      expect((await again()).status, `${step} ${how}, again`).toBe(200);
      expect(isDone(), `${step} ${how}, again`).toBe(true);
    }
}

// (Each step fails in six ways, and is done again.)
describe("an answer that is not Supabase's", { timeout: 30_000 }, () => {
  beforeEach(() => {
    begin();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("saves, deletes and reads nothing", async () => {
    const change = { method: "PATCH", id: TASK, body: { name: "Read" } };
    for (const how of FALSE) {
      wrong = { "PATCH sp_tasks": how, "GET sp_devices": how, "POST rpc/sp_export": how };
      wrong["POST rpc/sp_sync"] = wrong["POST rpc/sp_goal_increment"] = how;
      wrong["POST rpc/sp_routine_log_set"] = how;
      const session = { as: "session" };
      for (const [what, route, asked] of [
        ["change", task.PATCH, { ...session, ...change }],
        ["change, with a token", task.PATCH, change],
        ["delete", task.DELETE, { ...session, method: "DELETE", id: TASK }],
        ["reorder", reorder.POST, { ...session, body: { items: [{ id: TASK, sort_order: 1 }] } }],
        ["devices", devices.GET, { ...session, method: "GET" }],
        ["sync", sync.GET, { ...session, method: "GET" }],
        ["step", step.POST, { ...session, id: TASK, body: { delta: 1 } }],
        ["log", log.PUT, { ...session, method: "PUT", id: TASK, body: { completed: true } }],
        ["export", exported.GET, { ...session, method: "GET" }],
      ] as const)
        expect(await ask(route, asked), `${what} ${how}`).toMatchObject(AWAY);
      wrong = { "GET sp_api_tokens": how };
      const list = await import("@web/lib/server/api-tokens");
      await expect(list.listTokens(), how).rejects.toMatchObject({ code: "upstream_error" });
      wrong = { "POST sp_api_tokens": how };
      const made = ask(tokens.POST, { ...session, body: { name: "Watch" } });
      expect(await made, how).toMatchObject(AWAY);
    }
    expect(rowOf("sp_tasks", TASK)).toMatchObject({ name: "Water the plants", deleted_at: null });
  });

  it("is a failure also where no rows are asked for", async () => {
    for (const how of FALSE) {
      if (how === "starting" || how === "odd") continue;
      wrong = { "DELETE sp_devices": how, "POST rpc/sp_any": how };
      for (const db of [adminClient(config), tokenClient(jwt(SESSION), config)]) {
        expect((await db.from("sp_devices").delete().eq("id", LAPTOP)).error, how).not.toBeNull();
        expect((await db.rpc("sp_any" as never)).error, how).not.toBeNull();
      }
    }
    wrong = {};
    const db = adminClient(config);
    expect((await db.from("sp_devices").delete().eq("id", LAPTOP)).error).toBeNull();
    expect((await db.rpc("sp_any" as never)).error).toBeNull();
  });

  it("is told from the database's own word that there is nothing", async () => {
    tables.sp_tasks = [];
    const db = tokenClient(jwt(SESSION), readStoredConfig() as never);
    const none = await db.from("sp_tasks").select("id");
    expect(none).toMatchObject({ data: [], error: null, status: 200 });
    const asked = { as: "session", method: "PATCH", id: TASK, body: { name: "Read" } };
    expect((await ask(task.PATCH, asked)).status).toBe(404);
    const goal = { as: "session", id: TASK, body: { delta: 1 } };
    expect((await ask(step.POST, goal)).status).toBe(404);
    expect((await ask(exported.GET, { as: "session", method: "GET" })).status).toBe(200);
    // Setup makes a new owner only where the auth server says in its words that the old one is gone.
    const { error } = await adminClient(config).auth.admin.updateUserById(NOBODY, {});
    expect(error).toMatchObject({ status: 404, message: "User not found" });
  });

  it("stops no token, and the next try does", async () => {
    const steps = [
      "GET sp_api_tokens",
      "DELETE sp_push_subscriptions",
      "DELETE sp_apple_tokens",
      "PATCH sp_devices",
      "DELETE sp_api_tokens",
    ];
    const stop = () => ask(oneToken.DELETE, { as: "session", method: "DELETE" });
    const takeOff = () => ask(device.DELETE, { as: "session", method: "DELETE", id: PHONE });
    const isDone = () => !rowOf("sp_api_tokens", TOKEN) && !isListed(PHONE) && !isSentTo(PHONE);
    await finishes(steps, stop, isDone);
    await finishes(steps, takeOff, isDone);
    // The app that signs itself out.
    await finishes(steps, () => ask(leave.POST), isDone);
    // Begun in one place, and ended in another.
    await finishes(steps, stop, isDone, takeOff);
  });

  it("signs no browser out, and the next try does", async () => {
    const isDone = () => !sessions.has(SESSION) && !isListed(LAPTOP) && !isSentTo(LAPTOP);
    const lists = [
      "GET sp_devices",
      "DELETE sp_push_subscriptions",
      "DELETE sp_apple_tokens",
      "PATCH sp_devices",
    ];
    const steps = [...lists, "POST logout"];
    await finishes(steps, () => ask(leave.POST, { as: "session" }), isDone);
    // By its cookie, whose access token has run out.
    const ended = { access_token: jwt(SESSION, -60), refresh_token: SESSION, expires_in: 3600 };
    const session = { ...ended, expires_at: 1, token_type: "bearer", user: { id: OWNER } };
    jar = [{ name: "sp-auth", value: `base64-${part(session)}` }];
    await finishes(["POST token", ...steps], () => ask(leave.POST, { as: "cookie" }), isDone);
    jar = [];
    const takeOff = () => ask(device.DELETE, { method: "DELETE", id: LAPTOP });
    await finishes(lists, takeOff, isDone);
    // The session is ended by SQL, and nothing said is not "it is over".
    for (const how of ["empty", "starting", "odd"] as const) {
      begin();
      wrong = { "POST /pg/query": how };
      expect(await takeOff(), how).toMatchObject(AWAY);
      expect(isListed(LAPTOP), how).toBe(true);
    }
  });

  it("signs nobody out everywhere, and the next try does", async () => {
    const isDone = () => !sessions.has(SESSION) && !isListed(LAPTOP) && !isSentTo(LAPTOP);
    const steps = ["DELETE sp_push_subscriptions", "PATCH sp_devices", "PUT admin/users"];
    const sent = () => ask(leaveAll.POST, { as: "session" });
    await finishes(["GET user", ...steps], sent, isDone);
    await finishes([...steps, "POST logout"], () => ask(leaveAll.POST), isDone);
    // A token goes on, with what it is sent; and the server still has the password there is.
    expect(rowOf("sp_api_tokens", TOKEN)).toBeDefined();
    expect(isSentTo(PHONE)).toBe(true);
    expect(readStoredConfig()!.ownerPassword).toBe(password);
  });

  it("makes no owner who could not sign in", async () => {
    for (const how of FALSE)
      for (const [step, ownerUserId] of [
        ["PUT admin/users", OWNER],
        ["POST admin/users", null],
      ] as const) {
        begin();
        updateStoredConfig({ setupCompletedAt: null, passcodeHash: null, ownerUserId });
        wrong = { [step]: how };
        const made = createPasscode(PASSCODE, PASSCODE);
        await expect(made, `${step} ${how}`).rejects.toMatchObject({ code: "upstream_error" });
        expect(readStoredConfig()!.passcodeHash).toBeNull();
      }
  });

  it("sets no new passcode, and the next try does", async () => {
    const choose = async () => {
      // As the server finds it when it starts with RESET_PASSCODE.
      updateStoredConfig({ passcodeHash: null });
      return createPasscode(PASSCODE, PASSCODE).then(
        () => ({ status: 200 }),
        ({ code }: { code: string }) => ({ status: 502, code }),
      );
    };
    const isDone = () =>
      readStoredConfig()!.passcodeHash !== null &&
      !isListed(LAPTOP) &&
      !isSentTo(LAPTOP) &&
      sessions.size === 0;
    const steps = ["DELETE sp_push_subscriptions", "PATCH sp_devices", "PUT admin/users"];
    await finishes([...steps, "POST token", "POST logout"], choose, isDone);
  });

  it("makes no second device of an iPhone", async () => {
    for (const how of FALSE) {
      begin();
      tables.sp_devices = [];
      tables.sp_api_tokens![0]!.device_id = null;
      wrong = { "PATCH sp_api_tokens": how };
      const named = { body: { name: "iPhone" } };
      expect(await ask(devices.POST, named), how).toMatchObject(AWAY);
      wrong = {};
      expect((await ask(devices.POST, named)).status, how).toBe(201);
      expect(tables.sp_devices, how).toHaveLength(1);
    }
  });
});
