// Who stays signed in while Supabase is unwell or an answer is lost: only the auth server's own
// word that a session is over may sign a browser out, because signing out also clears what the
// device keeps for working offline.
import { type ChildProcess, spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { type APIRequestContext, type APIResponse } from "@playwright/test";
import {
  clearLockout,
  DATA_DIR,
  DEVICE,
  ensureConfigured,
  expect,
  PASSCODE,
  resetInstance,
  sql,
  SUPABASE_URL,
  test,
} from "./support/helpers";

interface Kept {
  expires_at: number;
  refresh_token: string;
}

/** The session in a browser's cookies, which are in pieces when it is long. */
async function sessionOf(request: APIRequestContext): Promise<Kept> {
  const parts = (await request.storageState()).cookies
    .filter((c) => /^sp-auth(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const value = parts.map((c) => c.value).join("");
  return JSON.parse(
    Buffer.from(value.replace(/^base64-/, ""), "base64url").toString("utf8"),
  ) as Kept;
}
const cookieOf = (session: Kept) =>
  `sp-auth=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
/** As it is an hour later: the access token has run out, and the session must be renewed. */
const later = (session: Kept): Kept => ({ ...session, expires_at: 1 });

/** Whether an answer tells the browser to forget its session. */
const forgets = (res: APIResponse) =>
  res
    .headersArray()
    .some((h) => h.name.toLowerCase() === "set-cookie" && /^sp-auth[^=]*=;/.test(h.value));

test.describe("who stays signed in", () => {
  let gateway: Server | undefined;
  let server: ChildProcess | undefined;
  let base = "";
  /** What answers instead of Supabase; null lets every question through. */
  let says: [number, string] | null = null;

  test.beforeAll(async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "the server's part, the same for every browser");
    await resetInstance();
    await ensureConfigured(request);
    const asked = createServer((req, res) => {
      void (async () => {
        if (says) {
          res.writeHead(says[0], { "Content-Type": "application/json" });
          return res.end(says[1]);
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const { host: _host, connection: _connection, ...headers } = req.headers;
        const answer = await fetch(SUPABASE_URL + req.url, {
          method: req.method,
          headers: headers as Record<string, string>,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        });
        res.writeHead(answer.status, { "Content-Type": "application/json" });
        return res.end(await answer.text());
      })().catch(() => res.destroy());
    });
    gateway = asked;
    await new Promise<void>((ready) => asked.listen(0, "127.0.0.1", ready));
    // The app itself, on the same files, with its Supabase behind that gateway.
    base = "http://127.0.0.1:3197";
    server = spawn(
      process.execPath,
      [path.join(import.meta.dirname, "support/serve-standalone.mjs"), "3197"],
      {
        env: {
          ...process.env,
          STELLAR_DATA_DIR: DATA_DIR,
          SUPABASE_URL: `http://127.0.0.1:${(asked.address() as AddressInfo).port}`,
          HOSTNAME: "127.0.0.1",
        },
        stdio: "ignore",
      },
    );
    await expect
      .poll(async () => (await fetch(`${base}/api/health`).catch(() => null))?.status ?? 0, {
        timeout: 60_000,
      })
      .toBe(200);
  });
  test.beforeEach(() => {
    clearLockout();
    says = null;
  });
  test.afterAll(() => {
    server?.kill();
    gateway?.close();
  });

  const signedIn = async (request: APIRequestContext): Promise<Kept> => {
    const res = await request.post("/api/v1/auth/passcode", {
      data: { passcode: PASSCODE, device: DEVICE },
    });
    expect(res.ok(), await res.text()).toBe(true);
    return sessionOf(request);
  };
  const ask = (request: APIRequestContext, session: Kept) =>
    request.get(`${base}/api/v1/auth/session`, { headers: { cookie: cookieOf(session) } });

  test("a Supabase that is unwell signs nobody out", async ({ request, playwright }) => {
    // It is asked a few times before it is given up on.
    test.slow();
    const session = await signedIn(request);
    const bare = await playwright.request.newContext();
    for (const answer of [
      [429, '{"code":429,"error_code":"over_request_rate_limit","msg":"Rate limit reached"}'],
      [404, '{"message":"no Route matched with those values"}'],
      [503, "<html>"],
    ] as [number, string][]) {
      says = answer;
      for (const [when, kept] of [
        ["with an hour to go", session],
        ["to be renewed", later(session)],
      ] as const) {
        const res = await ask(bare, kept);
        expect(res.status(), `${answer[0]}, ${when}`).toBe(502);
        expect(forgets(res), `${answer[0]}, ${when}`).toBe(false);
      }
      const client = await bare.post(`${base}/api/v1/auth/refresh`, {
        data: { refresh_token: session.refresh_token },
      });
      expect(client.status(), `${answer[0]}, an API client`).toBe(502);
    }
    says = null;
    expect((await ask(bare, later(session))).status()).toBe(200);
    await bare.dispose();
  });

  test("a browser that never hears the answer can ask again, hours later too", async ({
    request,
    playwright,
  }) => {
    const session = await signedIn(request);
    const bare = await playwright.request.newContext();
    for (let i = 0; i < 4; i++) {
      const res = await ask(bare, later(session));
      expect(res.status(), `time ${i + 1}`).toBe(200);
      expect(forgets(res)).toBe(false);
      // Past the few seconds in which the auth server takes any token twice.
      await sql(
        `update auth.refresh_tokens set updated_at = updated_at - interval '3 hours',
           created_at = created_at - interval '3 hours'`,
      );
    }
    await bare.dispose();
  });

  test("a session that has ended signs its browser out", async ({ request, playwright }) => {
    const session = await signedIn(request);
    await sql("delete from auth.sessions");
    for (const kept of [session, later(session)]) {
      const bare = await playwright.request.newContext();
      const res = await ask(bare, kept);
      expect(res.status()).toBe(401);
      expect(forgets(res)).toBe(true);
      await bare.dispose();
    }
  });
});
