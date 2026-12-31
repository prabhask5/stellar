// GET /api/v1/live, and an app that has only the server's address and an API token: no passcode, no
// Supabase, no second host.
import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { zLiveCursor, zSync } from "@stellar/shared";
import {
  clearLockout,
  ensureConfigured,
  expect,
  PASSCODE,
  signIn,
  sql,
  test,
  uniqueIp,
  wipeData,
} from "./support/helpers";

const V1 = "/api/v1";

/** Everything a phone has. */
function phone(baseURL: string, token: string) {
  const headers = { Authorization: `Bearer ${token}`, "x-forwarded-for": uniqueIp() };
  const ask = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(baseURL + V1 + path, {
      method,
      headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, data: await res.json() };
  };
  return {
    ask,
    sync: async (since?: string) => {
      const query = since ? `?updated_since=${encodeURIComponent(since)}` : "";
      return zSync.parse((await ask("GET", `/sync${query}`)).data);
    },
    /** Opens the stream. What it says is read as it comes, and timed. */
    listen: async () => {
      const over = new AbortController();
      const res = await fetch(`${baseURL}${V1}/live`, {
        headers: { ...headers, "Accept-Encoding": "gzip, br" },
        signal: over.signal,
      });
      const events: { name: string; cursor: string; at: number }[] = [];
      let ended = false;
      let raw = "";
      void (async () => {
        const text = new TextDecoder();
        let rest = "";
        for await (const chunk of res.body!) {
          const piece = text.decode(chunk as Uint8Array, { stream: true });
          raw += piece;
          rest += piece;
          for (let end; (end = rest.indexOf("\n\n")) >= 0; rest = rest.slice(end + 2)) {
            const said = /^event: (\w+)\ndata: (.*)$/m.exec(rest.slice(0, end));
            if (said)
              events.push({
                name: said[1]!,
                cursor: zLiveCursor.strict().parse(JSON.parse(said[2]!)).server_time,
                at: Date.now(),
              });
          }
        }
        ended = true;
      })().catch(() => (ended = true));
      const changes = () => events.filter((e) => e.name === "change");
      return {
        res,
        events,
        changes,
        raw: () => raw,
        ended: () => ended,
        close: () => over.abort(),
        ready: () =>
          expect.poll(() => events.map((e) => e.name), { timeout: 20_000 }).toContain("ready"),
      };
    },
  };
}

async function token(request: APIRequestContext, name: string) {
  const from = { "x-forwarded-for": uniqueIp() };
  const signedIn = await request.post(`${V1}/auth/passcode`, {
    headers: from,
    data: { passcode: PASSCODE, device: { name: "Setup", kind: "ios" } },
  });
  const owner = (await signedIn.json()).session.access_token as string;
  const made = await request.post(`${V1}/tokens`, {
    headers: { ...from, Authorization: `Bearer ${owner}` },
    data: { name },
  });
  const { id, token } = (await made.json()) as { id: string; token: string };
  const revoke = () =>
    request.delete(`${V1}/tokens/${id}`, {
      headers: { ...from, Authorization: `Bearer ${owner}` },
    });
  return { id, token, owner, revoke };
}

test.describe("an app with an address and a token", () => {
  test.beforeAll(async ({ request }) => {
    await ensureConfigured(request);
  });
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== "desktop", "the API is exercised once");
    await wipeData();
    await sql("delete from sp_api_tokens");
    await sql("delete from sp_devices where kind = 'ios'");
    clearLockout();
  });

  test("two of them: one writes, the other hears it at once and pulls it", async ({
    request,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const a = phone(baseURL!, (await token(request, "iPhone")).token);
    const b = phone(baseURL!, (await token(request, "iPad")).token);
    const mine = await a.ask("POST", "/devices", { name: "iPhone" });
    const other = await b.ask("POST", "/devices", { name: "iPad" });
    expect([mine.status, other.status]).toEqual([201, 201]);
    expect(mine.data).toMatchObject({ name: "iPhone", kind: "ios", current: true });
    expect(mine.data.star).not.toBe(other.data.star);

    let known = await a.sync();
    expect(known.reset).toBe(true);
    expect(known.device_id).toBe(mine.data.id);
    const live = await a.listen();
    await live.ready();

    // Not once by luck: whatever it is, in both directions of a row's life.
    const id = randomUUID();
    const took: number[] = [];
    for (const [method, path, body] of [
      ["POST", "/tasks", { id, name: "Bring the umbrella" }],
      ["PATCH", `/tasks/${id}`, { completed: true }],
      ["DELETE", `/tasks/${id}`],
      ["PUT", "/settings", { week_start: 0 }],
    ] as const) {
      const before = live.changes().length;
      const at = Date.now();
      expect((await b.ask(method, path, body)).status).toBeLessThan(300);
      await expect.poll(() => live.changes().length, { intervals: [20] }).toBeGreaterThan(before);
      const heard = live.changes()[before]!;
      took.push(heard.at - at);
      expect(Date.parse(heard.cursor)).toBeGreaterThan(Date.parse(known.server_time));
      const news = await a.sync(known.server_time);
      if (method === "POST")
        expect(news.tables.tasks.data).toMatchObject([{ id, changed_by: other.data.id }]);
      if (method === "PATCH") expect(news.tables.tasks.data[0]!.completed).toBe(true);
      if (method === "DELETE") expect(news.tables.tasks.deleted_ids).toContain(id);
      if (method === "PUT") expect(news.settings.week_start).toBe(0);
      known = news;
    }
    // From the write being sent to the event being here. The best of several, as everywhere.
    expect(Math.min(...took), `${took.join(", ")} ms`).toBeLessThan(1000);
    // Never what it was about.
    expect(live.raw()).not.toContain("umbrella");
    live.close();
  });

  test("a burst is few events, nothing is none, and what Realtime does not carry still comes", async ({
    request,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const a = phone(baseURL!, (await token(request, "iPhone")).token);
    const { server_time } = await a.sync();
    const live = await a.listen();
    await live.ready();
    await sql(
      `insert into sp_tasks (user_id, name) select u.id, 'Task ' || n
         from auth.users u, generate_series(1, 40) n where u.email = 'owner@stellar.local'`,
    );
    await expect.poll(() => live.changes().length, { intervals: [20] }).toBeGreaterThan(0);
    // Longer than it takes to look by itself.
    await expect.poll(async () => (await a.sync(server_time)).tables.tasks.data.length).toBe(40);
    await new Promise((r) => setTimeout(r, 3500));
    const many = live.changes().length;
    expect(many).toBeLessThanOrEqual(5);

    // The phone is seen, and somebody else in the same Supabase does something.
    await a.ask("GET", "/tasks");
    await new Promise((r) => setTimeout(r, 6500));
    expect(live.changes()).toHaveLength(many);

    // Focus sessions are not in the publication.
    await sql(
      `insert into sp_focus_sessions (user_id, phase, round, planned_seconds, actual_seconds, completed, started_at, ended_at)
       select id, 'focus', 1, 1500, 1500, true, now(), now() from auth.users where email = 'owner@stellar.local'`,
    );
    await expect.poll(() => live.changes().length, { timeout: 5000 }).toBeGreaterThan(many);
    live.close();
  });

  test("it comes as it is said: not compressed, not held back, with a beat", async ({
    request,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const live = await phone(baseURL!, (await token(request, "iPhone")).token).listen();
    expect(live.res.status).toBe(200);
    const headers = Object.fromEntries(live.res.headers);
    expect(headers["content-type"]).toContain("text/event-stream");
    expect(headers["cache-control"]).toBe("no-cache, no-transform");
    expect(headers["x-accel-buffering"]).toBe("no");
    expect(headers["content-encoding"]).toBeUndefined();
    await live.ready();
    await expect.poll(live.raw, { timeout: 25_000 }).toContain(": beat\n\n");
    live.close();
    // Without a token there is nothing to hear.
    expect((await fetch(`${baseURL}${V1}/live`)).status).toBe(401);
  });

  test("revoked, it is over at once: the stream, the device, its star and its pushes", async ({
    request,
    baseURL,
  }) => {
    const made = await token(request, "iPhone");
    const a = phone(baseURL!, made.token);
    const push = { token: "ab".repeat(32), kind: "device", topic: "io.example.planner" };
    // A push token that belongs to nobody would outlive the API token.
    expect((await a.ask("POST", "/push/apple", push)).status).toBe(409);
    const device = (await a.ask("POST", "/devices", { name: "iPhone" })).data;
    const renamed = (await a.ask("POST", "/devices", { name: "My iPhone" })).data;
    expect(renamed).toMatchObject({ id: device.id, name: "My iPhone", star: device.star });
    expect((await a.ask("POST", "/push/apple", push)).status).toBe(201);
    expect(await sql("select device_id from sp_apple_tokens")).toEqual([{ device_id: device.id }]);
    expect((await a.ask("GET", "/devices")).data.data).toContainEqual(
      expect.objectContaining({ id: device.id, current: true }),
    );
    // Nobody else's device is its to sign out, without the passcode (proof.spec.ts).
    const [setup] = await sql("select id from sp_devices where name = 'Setup' limit 1");
    expect((await a.ask("DELETE", `/devices/${setup!.id}`)).status).toBe(403);

    const live = await a.listen();
    await live.ready();
    expect((await made.revoke()).status()).toBe(200);
    await expect.poll(live.ended, { timeout: 5000 }).toBe(true);
    expect((await (await a.listen()).res).status).toBe(401);
    expect(await sql(`select id from sp_devices where id = '${device.id}'`)).toEqual([]);
    expect(await sql("select id from sp_apple_tokens")).toEqual([]);
  });

  test("it is here for the web app, and the web app for it", async ({
    request,
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const a = phone(baseURL!, (await token(request, "iPhone")).token);
    const device = (await a.ask("POST", "/devices", { name: "Pocket phone" })).data;
    // Nobody listens, so nobody can tell.
    expect((await a.sync()).devices.map((d) => d.online)).not.toContain(true);

    await signIn(context);
    await page.goto("/settings#devices");
    const row = page.getByRole("listitem").filter({ hasText: "Pocket phone" });
    const now = row.getByText(/^Here now/);
    await expect(row).toBeVisible();
    await expect(now).toHaveCount(0);

    const live = await a.listen();
    await live.ready();
    await expect(now).toBeVisible();
    const here = async () => {
      const { devices } = await a.sync();
      return devices
        .filter((d) => d.online)
        .map((d) => (d.id === device.id ? "phone" : d.kind))
        .sort();
    };
    await expect.poll(here).toEqual(["phone", "web"]);

    // It is told when the browser goes, and then the sync has it.
    const before = live.changes().length;
    await page.goto("about:blank");
    await expect.poll(() => live.changes().length, { timeout: 15_000 }).toBeGreaterThan(before);
    await expect.poll(here).toEqual(["phone"]);

    await page.goto("/settings#devices");
    await expect(now).toBeVisible();
    live.close();
    await expect(now).toHaveCount(0, { timeout: 15_000 });
  });

  test("its device is the token's: signed out in Settings it is over too, everywhere it is not", async ({
    request,
    baseURL,
  }) => {
    const made = await token(request, "iPhone");
    const a = phone(baseURL!, made.token);
    const device = (await a.ask("POST", "/devices", { name: "iPhone" })).data;
    const owner = { Authorization: `Bearer ${made.owner}`, "x-forwarded-for": uniqueIp() };

    // "Sign out everywhere" leaves tokens working, and so its device.
    expect((await request.post(`${V1}/auth/logout-everywhere`, { headers: owner })).status()).toBe(
      200,
    );
    const task = await a.ask("POST", "/tasks", { name: "Still here" });
    expect(task.data.changed_by).toBe(device.id);
    expect((await a.sync()).devices.map((d) => d.id)).toContain(device.id);

    const again = await token(request, "Another");
    const gone = await request.delete(`${V1}/devices/${device.id}`, {
      headers: { ...owner, Authorization: `Bearer ${again.owner}` },
    });
    expect(gone.status()).toBe(200);
    expect((await a.ask("GET", "/tasks")).status).toBe(401);

    // An app can also take its own device away, and go on.
    const b = phone(baseURL!, again.token);
    const own = (await b.ask("POST", "/devices", { name: "iPad" })).data;
    expect((await b.ask("DELETE", `/devices/${own.id}`)).status).toBe(200);
    expect((await b.ask("POST", "/tasks", { name: "Nobody's" })).data.changed_by).toBeNull();
  });
});
