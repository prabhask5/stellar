// What an API token alone may not do, and does with the web app's passcode in the same request: an app
// with an address and a token can then do all that the web app's Settings can. A token that somebody
// found still gets no further with it.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { type APIRequestContext, request as requests } from "@playwright/test";
import { OPERATIONS } from "@stellar/shared/openapi";
import {
  clearLockout,
  DATA_DIR,
  ensureConfigured,
  expect,
  PASSCODE,
  sql,
  test,
  uniqueIp,
  wipeData,
} from "./support/helpers";

const V1 = "/api/v1";
/** Long enough to be found nowhere by chance. */
const WRONG = "804217359062";
const LONG = "917305826417";

interface Answer {
  status: number;
  text: string;
  headers: Record<string, string>;
  data: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A program with this token, at an address of its own. */
function program(request: APIRequestContext, token: string) {
  const from = uniqueIp();
  const send = async (method: string, at: string, body?: unknown, more = {}): Promise<Answer> => {
    const res = await request.fetch(at.startsWith("/api") ? at : `${V1}${at}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "x-forwarded-for": from,
        "content-type": "application/json",
        ...more,
      },
      ...(body === undefined
        ? {}
        : { data: typeof body === "string" ? Buffer.from(body) : { ...body } }),
    });
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      // The script of the tables is no JSON.
    }
    return { status: res.status(), text, headers: res.headers(), data };
  };
  return {
    send,
    with: (passcode: unknown, method: string, at: string, body: object = {}) =>
      send(method, at, { ...body, proof: { passcode } }),
  };
}
/** Somebody who is signed in with a cookie, as a page is. */
async function page(baseURL: string | undefined): Promise<APIRequestContext> {
  const context = await requests.newContext({
    baseURL,
    extraHTTPHeaders: { "x-forwarded-for": uniqueIp() },
  });
  const entered = await context.post(`${V1}/auth/passcode`, {
    data: { passcode: PASSCODE, device: { name: "Page", kind: "web" } },
  });
  expect(entered.status()).toBe(200);
  return context;
}
const refused = (answer: Answer) => [answer.status, answer.data.error?.code];
const failures = () => {
  try {
    return JSON.parse(readFileSync(path.join(DATA_DIR, "lockout.json"), "utf8")).failures as number;
  } catch {
    return 0;
  }
};

/** Every row the app has, and what the auth server wrote down, as text. */
async function everyRow(): Promise<string> {
  const tables = await sql<{ name: string }>(
    `select format('%I.%I', table_schema, table_name) as name from information_schema.tables
      where table_type = 'BASE TABLE' and (table_schema = 'auth' or table_name like 'sp\\_%')`,
  );
  const all = await Promise.all(
    tables.map(({ name }) => sql<{ row: string }>(`select t::text as row from ${name} t`)),
  );
  return all.flatMap((rows) => rows.map(({ row }) => row)).join("\n");
}
const everyFile = () =>
  readdirSync(DATA_DIR, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => readFileSync(path.join(f.parentPath, f.name), "utf8"))
    .join("\n");

test.describe("an API token with the passcode", () => {
  let owner = "";
  let mine: { id: string; token: string };
  const make = async (request: APIRequestContext, name: string) =>
    (await program(request, owner).send("POST", "/tokens", { name })).data as {
      id: string;
      token: string;
    };

  test.beforeEach(async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "the API is exercised once");
    await ensureConfigured(request);
    await wipeData();
    await sql("delete from sp_api_tokens");
    await sql("delete from sp_devices where kind = 'ios'");
    clearLockout();
    const entered = await request.post(`${V1}/auth/passcode`, {
      headers: { "x-forwarded-for": uniqueIp() },
      data: { passcode: PASSCODE, device: { name: "Proof test", kind: "ios" } },
    });
    owner = (await entered.json()).session.access_token;
    mine = await make(request, "iPhone");
  });

  const PROVEN = OPERATIONS.filter((op) => op.proof);
  const address = (op: (typeof OPERATIONS)[number]) =>
    `${op.base ?? V1}${op.path.replace("{id}", randomUUID())}`;

  test("alone it is refused everywhere, and no proof is taken from anywhere but the body", async ({
    request,
  }) => {
    expect(PROVEN.length).toBeGreaterThan(8);
    const app = program(request, mine.token);
    for (const op of PROVEN) {
      const what = `${op.method} ${op.path}`;
      const method = op.method.toUpperCase();
      // A name for the token, so that only the missing passcode can be what is wrong.
      const body = { name: "Another", new_passcode: "135790" };
      for (const proof of [undefined, null, PASSCODE, {}, { passcode: null }, { passcode: "" }])
        expect(refused(await app.send(method, address(op), { ...body, proof })), what).toEqual([
          403,
          "needs_proof",
        ]);
      expect(
        refused(await app.send(method, address(op), { ...body, proof: { passcode: +PASSCODE } })),
        what,
      ).toEqual([403, "needs_proof"]);
      expect(
        refused(
          await app.send(method, `${address(op)}?passcode=${PASSCODE}`, body, {
            passcode: PASSCODE,
            proof: PASSCODE,
            cookie: `passcode=${PASSCODE}`,
          }),
        ),
        what,
      ).toEqual([403, "needs_proof"]);
      expect(refused(await app.with(WRONG, method, address(op), body)), what).toEqual([
        403,
        "wrong_passcode",
      ]);
      expect(failures(), what).toBe(1);
      clearLockout();
    }
    // Nothing was done: the same token, the same passcode, everybody still in.
    expect(await sql("select id from sp_api_tokens")).toEqual([{ id: mine.id }]);
    expect((await program(request, owner).send("GET", "/tokens")).status).toBe(200);
    expect((await app.with(PASSCODE, "POST", "/tokens/read")).status).toBe(200);
  });

  test("what is a browser's alone stays refused, with the right passcode too", async ({
    request,
  }) => {
    const app = program(request, mine.token);
    for (const op of OPERATIONS.filter((one) => one.session)) {
      const answer = await (op.method === "get"
        ? app.send("GET", address(op))
        : app.with(PASSCODE, op.method.toUpperCase(), address(op)));
      expect(refused(answer), `${op.method} ${op.path}`).toEqual([403, "forbidden"]);
    }
    const connect = await app.with(PASSCODE, "POST", "/api/setup/connect", {
      url: "https://elsewhere.example.com",
    });
    expect(refused(connect)).toEqual([403, "forbidden"]);
  });

  test("with it, a token sees, makes and stops tokens", async ({ request }) => {
    const app = program(request, mine.token);
    expect((await (await request.get(`${V1}/instance`)).json()).proof).toEqual(["passcode"]);
    const made = await app.with(PASSCODE, "POST", "/tokens", { name: "Watch" });
    expect(made.status).toBe(201);
    expect(made.data).toMatchObject({ name: "Watch", token: expect.stringMatching(/^sp_/) });
    // Nothing of it was kept: the next request needs the passcode again.
    expect(refused(await app.send("POST", "/tokens", { name: "One more" }))).toEqual([
      403,
      "needs_proof",
    ]);
    const { data } = (await app.with(PASSCODE, "POST", "/tokens/read")).data;
    expect(data.map((t: { name: string; current?: true }) => [t.name, t.current])).toEqual([
      ["iPhone", true],
      ["Watch", undefined],
    ]);
    // What is wrong with the rest is said as ever, once the passcode was right.
    const nameless = await app.with(PASSCODE, "POST", "/tokens", { name: "" });
    expect(refused(nameless)).toEqual([400, "bad_request"]);
    expect((await app.with(PASSCODE, "DELETE", `/tokens/${made.data.id}`)).status).toBe(200);
    expect((await program(request, made.data.token).send("GET", "/tasks")).status).toBe(401);
    expect(refused(await app.with(PASSCODE, "DELETE", `/tokens/${made.data.id}`))).toEqual([
      404,
      "not_found",
    ]);
    expect((await app.with(PASSCODE, "POST", "/auth/passkeys/read")).data).toEqual({ data: [] });
    expect(refused(await app.with(PASSCODE, "DELETE", "/auth/passkeys/none"))).toEqual([
      404,
      "not_found",
    ]);
    const script = await app.with(PASSCODE, "POST", "/api/setup/sql/read");
    expect(script.text).toContain("create table");
    expect((await app.with(PASSCODE, "POST", "/api/setup/verify")).data.ok).toBe(true);
  });

  test("a stopped token learns nothing about a passcode, and its tries are not counted", async ({
    request,
  }) => {
    const other = await make(request, "Lost phone");
    const lost = program(request, other.token);
    await program(request, owner).send("DELETE", `/tokens/${other.id}`);
    for (const passcode of [PASSCODE, WRONG])
      for (const op of PROVEN)
        expect(
          refused(await lost.with(passcode, op.method.toUpperCase(), address(op), { name: "x" })),
          op.path,
        ).toEqual([401, "unauthorized"]);
    expect(failures()).toBe(0);
  });

  test("a token that is stopped while its request is on the way does nothing with it", async ({
    request,
    baseURL,
  }) => {
    for (const passcode of [PASSCODE, WRONG]) {
      const other = await make(request, "Half a request");
      const body = JSON.stringify({ name: "Made too late", proof: { passcode } });
      const sending = http.request(`${baseURL}${V1}/tokens`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${other.token}`,
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        },
      });
      const status = new Promise<number | undefined>((answered, broke) => {
        sending.on("response", (res) => {
          res.resume();
          answered(res.statusCode);
        });
        sending.on("error", broke);
      });
      sending.write(body.slice(0, 1));
      // The server has looked the token up, found it good, and waits for the rest.
      await expect
        .poll(
          async () =>
            (await sql("select last_used_at from sp_api_tokens where id = $1", [other.id]))[0]
              ?.last_used_at,
        )
        .not.toBeNull();
      await program(request, owner).send("DELETE", `/tokens/${other.id}`);
      sending.end(body.slice(1));
      expect(await status).toBe(401);
      expect(await sql("select id from sp_api_tokens where name = 'Made too late'")).toEqual([]);
      expect(failures()).toBe(0);
    }
  });

  test("many wrong ones at once, from everywhere, are five; the rest goes on", async ({
    request,
    baseURL,
  }) => {
    const browserIn = await page(baseURL);
    const tokens = [mine, await make(request, "Two"), await make(request, "Three")];
    const guesses = await Promise.all(
      Array.from({ length: 30 }, (_, n) =>
        program(request, tokens[n % 3]!.token).with(`80421735${1000 + n}`, "POST", "/tokens", {
          name: "Guessed",
        }),
      ),
    );
    const codes = guesses.map((g) => `${g.status} ${g.data.error.code} ${g.data.error.wrong}`);
    expect(codes.filter((c) => c === "403 wrong_passcode undefined")).toHaveLength(4);
    // The fifth was looked at, and began the wait.
    expect(codes.filter((c) => c === "429 wait true")).toHaveLength(1);
    expect(codes.filter((c) => c === "429 wait false")).toHaveLength(25);
    for (const g of guesses.filter((one) => one.status === 429))
      expect(Number(g.headers["retry-after"])).toBeGreaterThan(0);
    expect(failures()).toBe(5);

    // The right one waits as well, for a token as on the page where one signs in.
    const app = program(request, mine.token);
    const right = await app.with(PASSCODE, "POST", "/tokens", { name: "Right" });
    expect(refused(right)).toEqual([429, "wait"]);
    expect(right.data.error.wrong).toBe(false);
    const entered = await request.post(`${V1}/auth/passcode`, {
      data: { passcode: PASSCODE, device: { name: "Page", kind: "web" } },
    });
    expect(entered.status()).toBe(423);
    expect(await sql("select id from sp_api_tokens")).toHaveLength(3);
    // What needs no passcode goes on.
    expect((await app.send("GET", "/tasks")).status).toBe(200);
    expect((await browserIn.get(`${V1}/tokens`)).status()).toBe(200);
    const byBrowser = await browserIn.post(`${V1}/tokens`, { data: { name: "Browser" } });
    expect(byBrowser.status()).toBe(201);
    await browserIn.dispose();

    // A page's wrong ones and a token's are one count, and a right one begins it anew.
    clearLockout();
    for (let n = 0; n < 3; n++)
      await request.post(`${V1}/auth/passcode`, {
        data: { passcode: WRONG, device: { name: "Page", kind: "web" } },
      });
    expect(refused(await app.with(WRONG, "POST", "/tokens/read"))).toEqual([403, "wrong_passcode"]);
    expect(failures()).toBe(4);
    expect((await app.with(PASSCODE, "POST", "/tokens/read")).status).toBe(200);
    expect(failures()).toBe(0);
  });

  test("five tries are five, whichever routes they come by at once", async ({ request }) => {
    // (Each route may be a bundle of its own in the server that is built.)
    const ways = [
      ["POST", "/tokens"],
      ["DELETE", `/tokens/${mine.id}`],
      ["POST", "/auth/passkeys/read"],
      ["POST", "/auth/passcode/change"],
    ] as const;
    const guesses = await Promise.all(
      Array.from({ length: 30 }, async (_, n) => {
        const way = ways[n % 5];
        if (way)
          return program(request, mine.token).with(WRONG, way[0], way[1], {
            name: "Guessed",
            ...{ new_passcode: "135790" },
          });
        const page = await request.post(`${V1}/auth/passcode`, {
          headers: { "x-forwarded-for": uniqueIp() },
          data: { passcode: WRONG, device: { name: "Page", kind: "ios" } },
        });
        return { status: page.status(), data: await page.json() };
      }),
    );
    const codes = guesses.map((g) => g.data.error.code as string);
    expect(codes.filter((c) => c === "wrong_passcode" || c === "unauthorized")).toHaveLength(4);
    expect(codes.filter((c) => c === "wait" || c === "locked")).toHaveLength(26);
    expect(failures()).toBe(5);
  });

  test("the passcode changed by a token: nobody is signed out, and Supabase hears nothing", async ({
    request,
    baseURL,
  }) => {
    const browserIn = await page(baseURL);
    const other = await make(request, "iPad");
    const app = program(request, mine.token);
    await app.send("POST", "/devices", { name: "iPhone" });
    // An open stream, and the auth server as it is.
    const over = new AbortController();
    const stream = await fetch(`${baseURL}${V1}/live`, {
      headers: { Authorization: `Bearer ${other.token}` },
      signal: over.signal,
    });
    let ended = false;
    void stream.body!.pipeTo(new WritableStream()).then(
      () => (ended = true),
      () => (ended = true),
    );
    await program(request, other.token).send("GET", "/tasks");
    const auth = () =>
      sql(`select u.encrypted_password, u.updated_at::text,
          (select json_agg(s order by s.id) from auth.sessions s where s.user_id = u.id) sessions,
          (select json_agg(r order by r.id) from auth.refresh_tokens r where r.user_id = u.id::text) refresh
        from auth.users u where u.email = 'owner@stellar.local'`);
    // (The server's own session behind a token begins with the first thing it asks.)
    const connection = await app.send("GET", "/api/setup/connection");
    const before = await auth();
    const version = (await (await request.get(`${V1}/instance`)).json()).passcode_version;

    const bad = await app.with(PASSCODE, "POST", "/auth/passcode/change", { new_passcode: "123" });
    expect(refused(bad)).toEqual([400, "bad_request"]);
    // The field of a browser says nothing for a token.
    const old = await app.send("POST", "/auth/passcode/change", {
      current_passcode: PASSCODE,
      new_passcode: LONG,
    });
    expect(refused(old)).toEqual([403, "needs_proof"]);
    const done = await app.with(PASSCODE, "POST", "/auth/passcode/change", { new_passcode: LONG });
    expect([done.status, done.data]).toEqual([200, { ok: true, passcode_version: version + 1 }]);

    expect(await auth()).toEqual(before);
    expect((await app.send("GET", "/api/setup/connection")).data).toEqual(connection.data);
    for (const { token } of [mine, other])
      expect((await program(request, token).send("GET", "/tasks")).status).toBe(200);
    expect((await browserIn.get(`${V1}/auth/session`)).status()).toBe(200);
    expect((await program(request, owner).send("GET", "/tokens")).status).toBe(200);
    expect(ended).toBe(false);
    over.abort();

    // From now on it is the new one, for everybody.
    expect(refused(await app.with(PASSCODE, "POST", "/tokens/read"))).toEqual([
      403,
      "wrong_passcode",
    ]);
    const broken = await app.send(
      "POST",
      "/tokens",
      `{"name": "x", "proof": {"passcode": "${LONG}"`,
    );
    expect(refused(broken)).toEqual([400, "bad_request"]);
    const wrong = await app.with(WRONG, "POST", "/tokens/read");
    const right = await app.with(LONG, "POST", "/tokens", { name: 7 });
    const back = await app.with(LONG, "POST", "/auth/passcode/change", { new_passcode: PASSCODE });
    expect([wrong.status, right.status, back.status]).toEqual([403, 400, 200]);

    // And neither one is anywhere: in an answer, a row, or a file of the server's.
    const said = [done, broken, wrong, right, back].map((a) => a.text + JSON.stringify(a.headers));
    for (const place of [said.join(), await everyRow(), everyFile()])
      for (const passcode of [LONG, WRONG]) expect(place.includes(passcode)).toBe(false);
    await browserIn.dispose();
  });

  test("devices: its own alone, the others with the passcode, and signing out", async ({
    request,
    baseURL,
  }) => {
    const [a, b] = [await page(baseURL), await page(baseURL)];
    const app = program(request, mine.token);
    const own = (await app.send("POST", "/devices", { name: "iPhone" })).data;
    const list = async () => (await app.send("GET", "/devices")).data.data as { id: string }[];
    const sessionOf = async (context: APIRequestContext) =>
      (await (await context.get(`${V1}/auth/session`)).json()).device_id as string;
    const deviceA = await sessionOf(a);

    expect(refused(await app.send("DELETE", `/devices/${deviceA}`))).toEqual([403, "needs_proof"]);
    expect((await app.with(PASSCODE, "DELETE", `/devices/${deviceA}`)).status).toBe(200);
    expect((await a.get(`${V1}/auth/session`)).status()).toBe(401);
    expect((await b.get(`${V1}/auth/session`)).status()).toBe(200);

    // Its own, as before: the device goes and the token stays.
    expect((await app.send("DELETE", `/devices/${own.id}`)).status).toBe(200);
    expect((await list()).map((d) => d.id)).not.toContain(own.id);

    // Everywhere: every browser, and no token.
    const everywhere = await app.with(PASSCODE, "POST", "/auth/logout-everywhere");
    expect([everywhere.status, everywhere.headers["set-cookie"]]).toEqual([200, undefined]);
    expect((await b.get(`${V1}/auth/session`)).status()).toBe(401);
    expect((await program(request, owner).send("GET", "/tokens")).status).toBe(401);
    expect((await app.send("GET", "/tasks")).status).toBe(200);

    // Here: the token is how an app is signed in. Its device goes with it.
    const again = (await app.send("POST", "/devices", { name: "iPhone" })).data;
    expect(refused(await app.send("POST", "/auth/logout"))).toEqual([403, "needs_proof"]);
    expect((await app.with(PASSCODE, "POST", "/auth/logout")).status).toBe(200);
    expect((await app.send("GET", "/tasks")).status).toBe(401);
    expect(await sql("select id from sp_api_tokens")).toEqual([]);
    expect(await sql("select id from sp_devices where id = $1", [again.id])).toEqual([]);
    await a.dispose();
    await b.dispose();
  });
});
