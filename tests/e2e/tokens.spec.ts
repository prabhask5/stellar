// API tokens: made in Settings, shown once, and good for the planner's contents and nothing else.
import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { zSync } from "@stellar/shared";
import { OPERATIONS } from "@stellar/shared/openapi";
import {
  arrived,
  clearLockout,
  ensureConfigured,
  expect,
  hydrated,
  PIN,
  signIn,
  sql,
  SUPABASE_URL,
  test,
  uniqueIp,
  wipeData,
} from "./support/helpers";
import { expectInvariants } from "./support/invariants";

const V1 = "/api/v1";
const bearer = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "x-forwarded-for": uniqueIp(),
});

/** A session of its own, as an iPhone app has. */
async function session(request: APIRequestContext): Promise<string> {
  const res = await request.post(`${V1}/auth/pin`, {
    headers: { "x-forwarded-for": uniqueIp() },
    data: { pin: PIN, device: { name: "Token test", kind: "ios" } },
  });
  expect(res.status()).toBe(200);
  return (await res.json()).session.access_token;
}
async function make(request: APIRequestContext, owner: string, name = "Script") {
  const res = await request.post(`${V1}/tokens`, { headers: bearer(owner), data: { name } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: string; name: string; hint: string; token: string };
}

test.beforeAll(async ({ request }) => {
  await ensureConfigured(request);
});
test.beforeEach(async () => {
  await wipeData();
  await sql("delete from sp_api_tokens");
  clearLockout();
});

test.describe("API tokens, asked from outside", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "the API is exercised once");
  });

  test("a token reads and writes the planner until it is revoked", async ({ request }) => {
    const owner = await session(request);
    const made = await make(request, owner);
    expect(made.token).toMatch(/^sp_[\w-]{43}$/);
    expect(made.token.startsWith(made.hint)).toBe(true);

    // What is kept is a hash, and the list does not give even that away.
    const [row] = await sql<{ token_hash: string }>("select * from sp_api_tokens");
    expect(JSON.stringify(row)).not.toContain(made.token);
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    const list = async () =>
      (await (await request.get(`${V1}/tokens`, { headers: bearer(owner) })).json()).data;
    expect(await list()).toEqual([
      {
        id: made.id,
        name: "Script",
        hint: made.hint,
        last_used_at: null,
        created_at: expect.any(String),
      },
    ]);

    const mine = bearer(made.token);
    const id = randomUUID();
    const created = await request.post(`${V1}/tasks`, {
      headers: mine,
      data: { id, name: "From a script" },
    });
    expect(created.status()).toBe(201);
    // Nobody's device: the server's own session wrote it.
    expect((await created.json()).changed_by).toBeNull();
    const sync = zSync.parse(await (await request.get(`${V1}/sync`, { headers: mine })).json());
    expect(sync.tables.tasks.data.map((t) => t.id)).toEqual([id]);
    expect((await list())[0].last_used_at).not.toBeNull();

    const gone = await request.delete(`${V1}/tokens/${made.id}`, { headers: bearer(owner) });
    expect(gone.status()).toBe(200);
    const after = await request.get(`${V1}/tasks`, { headers: mine });
    expect(after.status()).toBe(401);
    expect((await after.json()).error.message).toContain("revoked");
    const again = await request.delete(`${V1}/tokens/${made.id}`, { headers: bearer(owner) });
    expect(again.status()).toBe(404);
    const log = await sql<{ kind: string }>(
      "select kind from sp_auth_events order by created_at desc limit 2",
    );
    expect(log.map((e) => e.kind)).toEqual(["token_revoked", "token_created"]);
  });

  test("every operation takes a token, or refuses it, as the API's description says", async ({
    request,
  }) => {
    const { token, id } = await make(request, await session(request));
    for (const op of OPERATIONS) {
      // One that never ends is looked at in live.spec.ts.
      if (op.public || op.stream) continue;
      // Asked with a body that is no good, so that nothing is changed: who is asking is
      // looked at before what is asked.
      const path = op.path
        .replace("{date}", "2026-01-01")
        .replace(/\{\w+\}/g, op.path.startsWith("/tokens") ? id : randomUUID());
      const res = await request.fetch(`${V1}${path}`, {
        method: op.method,
        headers: { ...bearer(token), "content-type": "application/json" },
        ...(op.method === "get" ? {} : { data: "[]" }),
      });
      const what = `${op.method} ${op.path}: ${res.status()}`;
      if (op.session) expect(res.status(), what).toBe(403);
      else {
        expect([401, 403], what).not.toContain(res.status());
        expect(res.status(), what).toBeLessThan(500);
      }
    }
    // What is not in the description: the PIN, everybody's sessions, and the connection.
    for (const path of [
      "/api/v1/auth/pin/change",
      "/api/v1/auth/logout-everywhere",
      "/api/v1/auth/unlock",
      "/api/setup/connect",
      "/api/setup/migrate",
      "/api/setup/verify",
    ])
      expect((await request.post(path, { headers: bearer(token), data: {} })).status(), path).toBe(
        403,
      );
    for (const path of ["/api/setup/connection", "/api/setup/sql"])
      expect((await request.get(path, { headers: bearer(token) })).status(), path).toBe(403);
    // It is still there: it could not even revoke itself.
    expect(await sql("select id from sp_api_tokens")).toEqual([{ id }]);
  });

  test("the database gives tokens to nobody, and guessing one is slowed down", async ({
    request,
  }) => {
    const owner = await session(request);
    await make(request, owner);
    const { supabaseAnonKey } = await (await request.get(`${V1}/instance`)).json();
    for (const method of ["get", "post"] as const) {
      const res = await request[method](`${SUPABASE_URL}/rest/v1/sp_api_tokens`, {
        headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${owner}` },
        ...(method === "post" ? { data: { name: "x", token_hash: "x", hint: "x" } } : {}),
      });
      expect(res.status(), method).toBe(403);
    }
    const from = { Authorization: "Bearer sp_guess", "x-forwarded-for": uniqueIp() };
    const answers: number[] = [];
    for (let n = 0; n < 32; n++)
      answers.push((await request.get(`${V1}/tasks`, { headers: from })).status());
    expect(answers.slice(0, 30)).toEqual(Array(30).fill(401));
    expect(answers.slice(30)).toEqual([429, 429]);
  });

  test("signing out everywhere leaves a token working", async ({ request }) => {
    const owner = await session(request);
    const { token } = await make(request, owner);
    const works = async () =>
      (await request.get(`${V1}/settings`, { headers: bearer(token) })).status();
    expect(await works()).toBe(200);
    const out = await request.post(`${V1}/auth/logout-everywhere`, { headers: bearer(owner) });
    expect(out.status()).toBe(200);
    expect(await works()).toBe(200);
  });
});

test("Settings: a token is made, shown once, used and revoked", async ({
  page,
  context,
  request,
}) => {
  // Enough of them that a new one has no room below the list without scrolling.
  await sql(`insert into sp_api_tokens (user_id, name, token_hash, hint)
    select u.id, 'Old ' || n, 'hash ' || n, 'sp_old' || n
      from auth.users u, generate_series(1, 6) n where u.email = 'owner@stellar.local'`);
  await signIn(context);
  await page.goto("/settings#tokens");
  await hydrated(page);
  await arrived(page);
  const section = page.getByRole("region", { name: "API tokens" });
  const list = section.getByTestId("api-tokens");
  const make = section.getByRole("button", { name: "Make a token" });
  await expect(make).toBeDisabled();
  await section.getByLabel("What the new token is for").fill("My Shortcut");
  await make.click();

  const card = section.getByRole("group", { name: "The token for My Shortcut" });
  const token = await card.getByRole("code").innerText();
  expect(token).toMatch(/^sp_[\w-]{43}$/);
  // All of it is in sight: on a phone, above the tab bar.
  const copy = card.getByRole("button", { name: "Copy token" });
  await expect
    .poll(() =>
      copy.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }),
    )
    .toBe(true);
  await expect(list).toContainText(`${token.slice(0, 7)}… · never used`);
  await expectInvariants(page, "a new API token");

  const res = await request.post(`${V1}/tasks`, {
    headers: bearer(token),
    data: { name: "Added by a Shortcut" },
  });
  expect(res.status()).toBe(201);

  // Never again: not on the page, and not in what the app keeps on this device.
  await card.getByRole("button", { name: "Done" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await hydrated(page);
  await expect(list).toContainText("My Shortcut");
  await expect(list).toContainText("used just now");
  expect(await page.content()).not.toContain(token);

  await list.getByRole("button", { name: "Revoke My Shortcut" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  await expect(list).not.toContainText("My Shortcut");
  expect((await request.get(`${V1}/tasks`, { headers: bearer(token) })).status()).toBe(401);
});
