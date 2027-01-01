// The passcode beside an API token when Supabase is away, slow or says no: the server's own modules, against
// a Supabase that does so on request. A failure of a service is never a 401, which tells an app that its
// token is dead; and nobody else waits for it.
import { mkdtempSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.STELLAR_DATA_DIR = mkdtempSync(join(tmpdir(), "stellar-away-"));
/** Quick: what is tried here is who asks what, and when. The real one is tried in e2e/proof.spec.ts. */
vi.mock("@web/lib/server/passcode", async (original) => {
  const { createHash } = await import("node:crypto");
  const quick = (text: string) => `quick ${createHash("sha256").update(text).digest("hex")}`;
  return {
    ...(await original<object>()),
    hashPasscode: async (text: string) => quick(text),
    verifyPasscode: async (hash: string, text: string) => hash === quick(text),
  };
});

const RIGHT = "246810";
const WRONG = "135791";
const [OWNER, TOKEN, OTHER] = ["1", "2", "3"].map(
  (n) => `${n.repeat(8)}-0000-4000-8000-000000000000`,
) as [string, string, string];

type How = "there" | "gone" | "broken" | "silent" | Gateway;
/** What answers in the place of a Supabase that is starting: none of these says anything about a row. */
type Gateway = "empty" | "lost" | "none" | "starting" | "odd";
const GATEWAY: Gateway[] = ["empty", "lost", "none", "starting", "odd"];
/** How each look at the token goes, in turn; then it is there. */
let looks: How[] = [];
/** How long every answer takes. */
let slow = 0;
/** How what is changed about a token is answered, and how a device is looked up. */
let stuck: How = "there";
let devices: How = "gone";
/** How it is answered that a device is taken off the list. */
let takenOff: How = "there";
let asked: { method: string; table: string; body: string }[] = [];
const did = (method: string, table: string) =>
  asked.filter((one) => one.method === method && one.table === table);

const part = (what: object) => Buffer.from(JSON.stringify(what)).toString("base64url");
const token = () => ({
  id: TOKEN,
  last_used_at: new Date().toISOString(),
  device_id: OTHER,
  name: "iPhone",
});
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const piece of req) body += piece;
  const url = new URL(req.url!, "http://supabase.test");
  const table = url.pathname.split("/").at(-1)!;
  const method = req.method!;
  asked.push({ method, table, body });
  if (slow) await new Promise((soon) => setTimeout(soon, slow));
  const say = (status: number, what?: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(what === undefined ? "" : JSON.stringify(what));
  };
  const one = req.headers.accept?.includes("vnd.pgrst.object");
  const rows = (...all: object[]) =>
    one && !all[0]
      ? say(406, { code: "PGRST116", details: "The result contains 0 rows", message: "None" })
      : say(200, one ? all[0] : all);
  const as = (how: How, row: object) => {
    if (how === "silent") return;
    if (how === "broken") return say(500, { message: "the database is away" });
    if (how === "empty") return say(200);
    if (how === "lost") return say(404);
    if (how === "none") return say(404, []);
    if (how === "starting") return say(200, { status: "starting" });
    if (how === "odd") return say(200, [{ status: "starting" }]);
    // A change that asks for no rows is told none.
    if (method === "PATCH" && !req.headers.prefer?.includes("representation")) return say(204);
    return how === "gone" ? rows() : rows(row);
  };
  if (url.pathname === "/auth/v1/token") {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return say(200, {
      access_token: `${part({})}.${part({ sub: OWNER, exp, session_id: OTHER })}.x`,
      refresh_token: "r",
      token_type: "bearer",
      expires_in: 3600,
      user: { id: OWNER },
    });
  }
  const device = { id: OTHER, auth_session_id: null };
  if (table === "sp_devices") return as(method === "GET" ? devices : takenOff, device);
  if (table !== "sp_api_tokens") return method === "POST" ? say(201) : rows();
  if (method === "POST")
    return rows({ ...token(), id: OTHER, hint: "sp_xxxx", created_at: token().last_used_at });
  return as(method === "GET" ? (looks.shift() ?? "there") : stuck, token());
});
await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const { updateStoredConfig, readStoredConfig } = await import("@web/lib/server/config");
const { hashPasscode } = await import("@web/lib/server/passcode");
const { checkPasscode } = await import("@web/lib/server/auth");
const { clearLockout, readLockout, recordFailure } = await import("@web/lib/server/lockout");
const { stillKnown } = await import("@web/lib/server/api-tokens");
const { resetRateLimits } = await import("@web/lib/server/rate-limit");
const tokens = await import("@web/app/api/v1/tokens/route");
const oneToken = await import("@web/app/api/v1/tokens/[id]/route");
const change = await import("@web/app/api/v1/auth/passcode/change/route");
const leave = await import("@web/app/api/v1/auth/logout/route");
const device = await import("@web/app/api/v1/devices/[id]/route");
const verify = await import("@web/app/api/setup/verify/route");

const config = {
  supabaseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  supabaseAnonKey: "anon",
  supabaseServiceRoleKey: "service",
  schemaVerified: true,
  ownerUserId: OWNER,
  ownerPassword: "the owner's",
  passcodeHash: await hashPasscode(RIGHT),
  passcodeLength: 6,
  setupCompletedAt: new Date().toISOString(),
};

let from = 0;
type Route = typeof tokens.POST;
const request = (body?: unknown, method = "POST") =>
  Object.assign(
    new Request("http://app.test/api/v1/x", {
      method,
      headers: {
        authorization: "Bearer sp_good",
        "x-forwarded-for": `10.0.${Math.floor(++from / 250)}.${from % 250}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    {
      nextUrl: new URL("http://app.test/api/v1/x"),
      cookies: { get: () => undefined, has: () => false },
    },
  ) as unknown as Parameters<Route>[0];
const ask = async (route: unknown, body?: unknown, id = TOKEN, method = "POST") => {
  const res = await (route as Route)(request(body, method), {
    params: Promise.resolve({ id }) as never,
  });
  const said = await res.text();
  return {
    status: res.status,
    code: said.startsWith("{") ? JSON.parse(said).error?.code : undefined,
  };
};
const shown = (passcode: unknown, more = {}) => ({ name: "Watch", ...more, proof: { passcode } });
const AWAY = { status: 502, code: "upstream_error" };
/** The page where one signs in: how long it takes to answer, and what. */
async function signIn(passcode = RIGHT) {
  const began = performance.now();
  const said = await checkPasscode(request(), passcode, "web").then(
    () => "in",
    (error: { code: string }) => error.code,
  );
  return { said, ms: performance.now() - began };
}

describe("an API token with the passcode, and Supabase", () => {
  beforeEach(() => {
    updateStoredConfig(config);
    looks = [];
    asked = [];
    slow = 0;
    stuck = "there";
    devices = "gone";
    takenOff = "there";
    clearLockout();
    resetRateLimits();
    globalThis.__stellarPasscodes!.away = 0;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("that fails at any of the looks is no 401, and nothing is done or counted", async () => {
    // (The last look comes after a right try, which has begun the count anew by then.)
    const counted = (good: number) => {
      expect(readLockout().failures, `${good}`).toBe(good < 4 ? 1 : 0);
      clearLockout();
      recordFailure();
    };
    recordFailure();
    for (const passcode of [RIGHT, WRONG])
      for (let good = 0; good < 5; good++) {
        // (A wrong one never gets as far as the last look.)
        if (passcode === WRONG && good === 4) continue;
        globalThis.__stellarPasscodes!.away = 0;
        looks = [...Array<How>(good).fill("there"), "broken"];
        expect(await ask(tokens.POST, shown(passcode)), `${passcode} ${good}`).toEqual(AWAY);
        expect(looks, `${good}`).toEqual([]);
        counted(good);
      }
    expect(did("POST", "sp_api_tokens")).toEqual([]);
    // The same looks, and the token gone: that is a 401.
    globalThis.__stellarPasscodes!.away = 0;
    for (let good = 0; good < 5; good++) {
      looks = [...Array<How>(good).fill("there"), "gone"];
      expect((await ask(tokens.POST, shown(RIGHT))).status, `${good}`).toBe(401);
      counted(good);
    }
    expect(did("POST", "sp_api_tokens")).toEqual([]);
    expect((await ask(tokens.POST, shown(RIGHT))).status).toBe(201);
    expect(did("POST", "sp_api_tokens")).toHaveLength(1);
  });

  it("that never answers keeps nobody from signing in", { timeout: 20_000 }, async () => {
    // Ten of them stand in the line, one behind the other, and nobody answers what they ask there.
    const others = [];
    for (let n = 0; n < 10; n++) {
      looks = ["there", "there", ...(n ? [] : (["silent"] as const))];
      others.push(ask(tokens.POST, shown(RIGHT)));
      await vi.waitFor(() => expect(looks).toEqual([]));
      await new Promise((soon) => setTimeout(soon, 20));
    }
    looks = Array<How>(40).fill("silent");
    const { said, ms } = await signIn();
    expect(said).toBe("in");
    // One look's three seconds, and not ten times that.
    expect(ms).toBeLessThan(4_500);
    expect(await Promise.all(others)).toEqual(Array(10).fill(AWAY));
    expect(readLockout().failures).toBe(0);
  });

  it("that is slow holds up nobody while all have to wait", { timeout: 20_000 }, async () => {
    slow = 100;
    for (let n = 0; n < 5; n++) recordFailure();
    const others = Array.from({ length: 80 }, () => ask(tokens.POST, shown(WRONG)));
    // Each has had its two looks before the try: they stand in the line now, if they stand in one at all.
    await vi.waitFor(() => expect(asked.length).toBeGreaterThanOrEqual(160), 5_000);
    await new Promise((soon) => setTimeout(soon, 150));
    const { said, ms } = await signIn();
    process.stdout.write(`stellar: signing in beside 80 tries took ${Math.round(ms)} ms\n`);
    expect(said).toBe("locked");
    expect(ms).toBeLessThan(1_000);
    expect(await Promise.all(others)).toEqual(Array(80).fill({ status: 429, code: "wait" }));
    expect(readLockout().failures).toBe(5);
    // One that was stopped meanwhile is told so, and is not counted.
    looks = ["there", "there", "gone"];
    expect((await ask(tokens.POST, shown(WRONG))).status).toBe(401);
    expect(readLockout().failures).toBe(5);
  });

  it("never says that a token is stopped when it is not", async () => {
    for (const how of ["broken", ...GATEWAY] as const) {
      stuck = how;
      expect(await ask(leave.POST, shown(RIGHT)), how).toEqual(AWAY);
      expect(await ask(oneToken.DELETE, shown(RIGHT), OTHER, "DELETE"), how).toEqual(AWAY);
    }
    // The database's own word for it, and then it is done.
    stuck = "gone";
    expect((await ask(oneToken.DELETE, shown(RIGHT), OTHER, "DELETE")).status).toBe(404);
    stuck = "there";
    expect((await ask(leave.POST, shown(RIGHT))).status).toBe(200);
  });

  it("is not taken for the database when something else answers in its place", async () => {
    for (const how of GATEWAY)
      for (let good = 0; good < 5; good++) {
        globalThis.__stellarPasscodes!.away = 0;
        looks = [...Array<How>(good).fill("there"), how];
        expect(await ask(tokens.POST, shown(RIGHT)), `${how} ${good}`).toEqual(AWAY);
        expect(looks, `${how} ${good}`).toEqual([]);
      }
    expect(did("POST", "sp_api_tokens")).toEqual([]);
    // Nor is a device said to be gone then.
    for (const how of ["broken", ...GATEWAY] as const) {
      devices = how;
      // (No token has registered it.)
      looks = [...Array<How>(5).fill("there"), "gone"];
      expect(await ask(device.DELETE, shown(RIGHT), OTHER, "DELETE"), how).toEqual(AWAY);
    }
    devices = "gone";
    looks = [...Array<How>(5).fill("there"), "gone"];
    expect((await ask(device.DELETE, shown(RIGHT), OTHER, "DELETE")).status).toBe(404);
  });

  it("changes no passcode for a token that is stopped while it stands in the line", async () => {
    const line = globalThis.__stellarPasscodes!;
    let go = () => {};
    slow = 60;
    const lookedAt = () => did("GET", "sp_api_tokens").length;
    const changing = ask(change.POST, shown(RIGHT, { new_passcode: "975310" }));
    // While its passcode is tried somebody else comes to stand behind it, and takes a while.
    await vi.waitFor(() => expect(lookedAt()).toBe(4), { interval: 5 });
    line.last = line.last.then(() => new Promise<void>((done) => (go = done)));
    await vi.waitFor(() => expect(lookedAt()).toBe(5), { interval: 5 });
    await new Promise((soon) => setTimeout(soon, 200));
    const before = readStoredConfig()!.passcodeHash;
    looks = ["gone"];
    go();
    expect((await changing).status).toBe(401);
    expect(looks).toEqual([]);
    expect(readStoredConfig()!.passcodeHash).toBe(before);
  });

  it("never says that a device is off the list when it is not", async () => {
    devices = "there";
    for (const how of ["broken", ...GATEWAY] as const) {
      takenOff = how;
      looks = [...Array<How>(5).fill("there"), "gone"];
      expect(await ask(device.DELETE, shown(RIGHT), OTHER, "DELETE"), how).toEqual(AWAY);
    }
    takenOff = "there";
    looks = [...Array<How>(5).fill("there"), "gone"];
    expect((await ask(device.DELETE, shown(RIGHT), OTHER, "DELETE")).status).toBe(200);
    // Its own, and the token stays: the same.
    for (const how of ["broken", ...GATEWAY] as const) {
      takenOff = how;
      expect(await ask(device.DELETE, { proof: null }, OTHER, "DELETE"), how).toEqual(AWAY);
    }
    // Whoever listens is not sent away because nobody could say which tokens there are.
    for (const how of ["broken", ...GATEWAY] as const) {
      looks = [how];
      await expect(stillKnown([TOKEN]), how).rejects.toThrow();
    }
    expect([...(await stillKnown([TOKEN]))]).toEqual([TOKEN]);
  });

  it("changes the passcode once, when two ask at once with the same one", async () => {
    const version = readStoredConfig()!.passcodeVersion;
    const next = "975310";
    const both = await Promise.all(
      [1, 2].map(() => ask(change.POST, shown(RIGHT, { new_passcode: next }))),
    );
    expect(both.map((a) => a.status).sort()).toEqual([200, 403]);
    expect(both.find((a) => a.status === 403)!.code).toBe("wrong_passcode");
    expect(readStoredConfig()!.passcodeVersion).toBe(version + 1);
    expect(readLockout().failures).toBe(0);
    expect((await signIn()).said).toBe("unauthorized");
    expect((await signIn(next)).said).toBe("in");
  });

  it("acts with the connection there is after the proof", async () => {
    // (Another password of the owner's: whoever signed out everywhere meanwhile has changed it.)
    slow = 30;
    const making = ask(tokens.POST, shown(RIGHT));
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(1));
    updateStoredConfig({ ownerPassword: "another", ownerUserId: OWNER.replaceAll("1", "4") });
    expect((await making).status).toBe(201);
    const [entered] = asked.filter((one) => one.table === "token");
    expect(entered!.body).toContain("another");
    const [made] = did("POST", "sp_api_tokens");
    expect(made!.body).toContain(OWNER.replaceAll("1", "4"));
  });

  it("is a wait where the setup's own limit would have another word", async () => {
    const answers = [];
    for (let n = 0; n < 45; n++) {
      from = 0;
      answers.push(await ask(verify.POST, shown(RIGHT)));
    }
    expect(answers.at(-1)).toEqual({ status: 429, code: "wait" });
    expect(answers.map((a) => a.code)).not.toContain("rate_limited");
    // Before it is set up there is no passcode whose limit that could be: a word that looks like a token
    // gets nobody past the setup's.
    updateStoredConfig({ setupCompletedAt: null });
    resetRateLimits();
    const open = [];
    for (let n = 0; n < 41; n++) {
      from = 0;
      open.push(await ask(verify.POST, {}));
    }
    expect(open.at(-2)!.status).toBe(200);
    expect(open.at(-1)).toEqual({ status: 429, code: "rate_limited" });
  });

  it("signs a device out for good, or says that it did not", async () => {
    // Its own, with nothing as a proof: the device goes, and the token stays.
    expect((await ask(device.DELETE, { proof: null }, OTHER, "DELETE")).status).toBe(200);
    expect((await ask(device.DELETE, undefined, OTHER, "DELETE")).status).toBe(200);
    expect(did("DELETE", "sp_api_tokens")).toEqual([]);
    // Who asks is looked at before what is asked.
    looks = ["gone"];
    expect((await ask(device.DELETE, { proof: null }, "nonsense", "DELETE")).status).toBe(401);
    // Something that should have been a proof, and is none.
    for (const proof of [{}, { passcode: null }, "246810"])
      expect((await ask(device.DELETE, { proof }, OTHER, "DELETE")).code).toBe("needs_proof");
    // Whose device it is cannot be read: it is not taken for nobody's.
    looks = [...Array<How>(5).fill("there"), "broken"];
    expect(await ask(device.DELETE, shown(RIGHT), OTHER, "DELETE")).toEqual(AWAY);
    expect((await ask(device.DELETE, shown(RIGHT), OTHER, "DELETE")).status).toBe(200);
    expect(did("DELETE", "sp_api_tokens")).toHaveLength(1);
  });
});
