import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const RIGHT = "917305826417";
const WRONG = "804217359062";
const NEXT = "615093728440";
const rows: unknown[] = [];
/** What the database says each time the token is looked up; when that is over, that it is there. */
let looked: (boolean | (() => Promise<boolean>))[] = [];
const isThere = async () => {
  const next = looked.shift() ?? true;
  return typeof next === "function" ? next() : next;
};

process.env.STELLAR_DATA_DIR = mkdtempSync(join(tmpdir(), "stellar-proof-"));
let passcodeHash = "";
let [first, second] = ["", ""];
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
vi.mock("@web/lib/server/config", async (original) => ({
  ...(await original<object>()),
  getConfig: () => ({ passcodeHash, passcodeLength: 12, ownerUserId: "owner" }),
  requireConfig: () => {
    if (!passcodeHash) throw new NotConfiguredError();
    return { passcodeHash, passcodeLength: 12, ownerUserId: "owner" };
  },
}));
vi.mock("@web/lib/server/api-tokens", async () => {
  const { ApiError } = await import("@web/lib/server/http");
  return {
    tokensAway: () => new ApiError("upstream_error", "Away."),
    tokenStands: async () => {
      if (!(await isThere())) throw new ApiError("unauthorized", "That API token was stopped.");
    },
  };
});
vi.mock("@web/lib/server/supabase", async () => {
  const { ApiError } = await import("@web/lib/server/http");
  return {
    // A database that takes nothing down, so that the server says that it could not write.
    adminClient: () => ({
      from: () => ({
        insert: (row: unknown) => {
          rows.push(row);
          throw new Error("the database is away");
        },
      }),
    }),
    authenticate: async (_: unknown, opts: { proof: (token: object) => Promise<void> }) => {
      if (!(await isThere()))
        throw new ApiError("unauthorized", "That API token isn't known, or was stopped.");
      await opts.proof({ id: "token", deviceId: null });
      return { via: "token", tokenId: "token" };
    },
  };
});

const { NotConfiguredError } = await import("@web/lib/server/config");
const { api, json } = await import("@web/lib/server/http");
const { proven } = await import("@web/lib/server/auth");
const { hashPasscode } = await import("@web/lib/server/passcode");
const { resetRateLimits } = await import("@web/lib/server/rate-limit");
const { clearLockout, readLockout } = await import("@web/lib/server/lockout");
const { zApiTokenCreate } = await import("@stellar/shared");

const seen: unknown[] = [];
const route = api(async (req) => {
  const { body } = await proven(req);
  const rest = await body();
  seen.push(rest);
  if ((rest as { fail?: boolean }).fail) throw new Error("something of the server's broke");
  return json(zApiTokenCreate.strict().parse(rest));
});
const ask = async (body: string | ReadableStream, address = "10.0.0.1") => {
  const res = await route(
    new Request("http://planner.test/api/v1/tokens", {
      method: "POST",
      headers: { authorization: "Bearer sp_x", "x-forwarded-for": address },
      body,
      ...(typeof body === "string" ? {} : { duplex: "half" }),
    }) as Parameters<typeof route>[0],
    { params: Promise.resolve({}) },
  );
  return { status: res.status, text: await res.text(), after: res.headers.get("retry-after") };
};
const sent = (passcode: unknown, rest = {}) =>
  ask(JSON.stringify({ name: "Watch", ...rest, proof: { passcode } }));

describe("the passcode beside an API token", () => {
  beforeAll(async () => {
    first = await hashPasscode(RIGHT);
    second = await hashPasscode(NEXT);
  });
  beforeEach(() => {
    looked = [];
    passcodeHash = first;
    seen.length = rows.length = 0;
    clearLockout();
    resetRateLimits();
  });

  it("is in no answer, no line the server prints, no row and no file", async () => {
    const said: string[] = [];
    const out = [
      ...(["log", "info", "warn", "error", "debug"] as const).map((how) =>
        vi
          .spyOn(console, how)
          .mockImplementation(
            (...what) =>
              void said.push(what.map((w) => (w instanceof Error ? w.stack : String(w))).join()),
          ),
      ),
      vi.spyOn(process.stdout, "write").mockImplementation((text) => {
        said.push(String(text));
        return true;
      }),
      vi.spyOn(process.stderr, "write").mockImplementation((text) => {
        said.push(String(text));
        return true;
      }),
    ];
    const answers = [
      await sent(RIGHT),
      await sent(RIGHT, { name: 7 }),
      await sent(RIGHT, { unknown: true }),
      await sent(RIGHT, { fail: true }),
      await sent(WRONG),
      await sent(+RIGHT),
      await ask(`{"proof": {"passcode": "${RIGHT}"`),
      await ask(`{"proof": "${RIGHT}"}`),
      await ask(`"${RIGHT}"`),
      await ask(`["${RIGHT}"]`),
    ];
    for (const spy of out) spy.mockRestore();
    expect(answers.map((a) => a.status)).toEqual([
      200, 400, 400, 500, 403, 403, 400, 403, 403, 403,
    ]);
    // What the routes read has no proof in it any more.
    expect(seen).toEqual([
      { name: "Watch" },
      { name: 7 },
      { name: "Watch", unknown: true },
      { name: "Watch", fail: true },
    ]);
    // (The server did print, and did write: else this says nothing.)
    expect(said.join("\n")).toContain("could not record auth event");
    expect(said.join("\n")).toContain("something of the server's broke");
    expect(rows).toHaveLength(1);
    const dir = process.env.STELLAR_DATA_DIR!;
    const files = readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8"));
    expect(files.length).toBeGreaterThan(0);
    const all = JSON.stringify([answers, said, rows, files]);
    for (const passcode of [RIGHT, WRONG]) expect(all.includes(passcode)).toBe(false);
  });

  it("is not looked at for a token that is not known", async () => {
    looked = [false, false];
    expect((await sent(RIGHT)).status).toBe(401);
    expect((await sent(WRONG)).status).toBe(401);
    expect(readLockout().failures).toBe(0);
  });

  it("does nothing for a token that is stopped meanwhile, and counts nothing", async () => {
    // One wrong try of somebody's, which such a request must neither add to nor take away.
    expect((await sent(WRONG)).status).toBe(403);
    // Found good at first, then: gone when the body had come, before the try, and after it.
    for (const good of [1, 2, 3])
      for (const passcode of [RIGHT, WRONG]) {
        looked = [...Array<boolean>(good).fill(true), false];
        expect((await sent(passcode)).status, `${good}`).toBe(401);
        expect(readLockout().failures, `${good}`).toBe(1);
      }
    // And last of all before the route begins: the passcode was right, and still nothing is done.
    looked = [true, true, true, true, false];
    expect((await sent(RIGHT)).status).toBe(401);
    expect(looked).toEqual([]);
    expect(seen).toEqual([]);
  });

  it("is held against the passcode there is when its turn comes", async () => {
    let go = () => {};
    const held = new Promise<boolean>((done) => (go = () => done(true)));
    // The first one stands at its turn, and the others behind it.
    looked = [true, true, () => held];
    const before = sent(WRONG);
    await vi.waitFor(() => expect(looked).toEqual([]));
    const [old, next] = [sent(RIGHT), sent(NEXT)];
    await new Promise((soon) => setTimeout(soon, 50));
    passcodeHash = second;
    go();
    expect((await before).status).toBe(403);
    expect((await old).status).toBe(403);
    expect((await next).status).toBe(200);
  });

  it("counts nothing where there is no passcode, and says so", async () => {
    passcodeHash = "";
    const answer = await sent(RIGHT);
    expect([answer.status, JSON.parse(answer.text).error.code]).toEqual([503, "not_configured"]);
    expect(readLockout().failures).toBe(0);
    expect(seen).toEqual([]);
  });

  it("does not wait for ever for a body, and reads none of it afterwards", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let more: ReadableStreamDefaultController<Uint8Array>;
    let pulled = 0;
    const slow = new ReadableStream<Uint8Array>(
      { start: (to) => void (more = to), pull: () => void pulled++ },
      { highWaterMark: 0 },
    );
    let answer: Awaited<ReturnType<typeof ask>> | undefined;
    void ask(slow).then((is) => (answer = is));
    for (let n = 0; n < 9; n++) {
      await vi.advanceTimersByTimeAsync(1_000);
      more!.enqueue(new TextEncoder().encode(" "));
    }
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(answer?.status).toBe(400));
    const before = pulled;
    for (let n = 0; n < 5; n++) {
      more!.enqueue(new TextEncoder().encode(" "));
      await new Promise((soon) => setTimeout(soon));
    }
    // (The one read it was in the middle of is all that may end yet.)
    expect(pulled - before).toBeLessThanOrEqual(1);
    expect(readLockout().failures).toBe(0);
  });

  it("reads no more of a body than may be sent, though its length was not said", async () => {
    let pieces = 0;
    const endless = new ReadableStream<Uint8Array>(
      { pull: (to) => void (pieces++, to.enqueue(new Uint8Array(100_000).fill(32))) },
      { highWaterMark: 0 },
    );
    expect((await ask(endless)).status).toBe(400);
    expect(pieces).toBe(11);
  });

  it("says that the token was stopped before it says what is wrong with the body", async () => {
    for (const body of [`{"proof": `, "x".repeat(1_000_001)]) {
      expect((await ask(body)).status).toBe(400);
      looked = [true, false];
      expect((await ask(body)).status).toBe(401);
    }
  });

  it("is a wait, and no other word, when one address asks too often", async () => {
    const answers = [];
    for (let n = 0; n < 22; n++) answers.push(await sent(RIGHT));
    expect(answers.map((a) => a.status)).toEqual([...Array(20).fill(200), 429, 429]);
    expect(JSON.parse(answers[21]!.text).error).toMatchObject({ code: "wait", wrong: false });
    expect(Number(answers[21]!.after)).toBeGreaterThan(0);
  });
});
