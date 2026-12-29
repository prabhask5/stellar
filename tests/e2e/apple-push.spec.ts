import { generateKeyPairSync } from "node:crypto";
import {
  createServer,
  type Http2Server,
  type IncomingHttpHeaders,
  type ServerHttp2Stream,
} from "node:http2";
import type { AddressInfo } from "node:net";
import {
  clearLockout,
  ensureConfigured,
  expect,
  PASSCODE,
  sql,
  test,
  uniqueIp,
  wipeData,
} from "./support/helpers";

/**
 * The server's side of an iPhone app: registering with Apple's push service, and what is
 * sent there. Apple is a small HTTP/2 server in this file (APPLE_PUSH_HOST in the config).
 */

interface Sent {
  token: string;
  headers: IncomingHttpHeaders;
  body: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const pem = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const [phone, gone, live] = ["a1".repeat(32), "b2".repeat(32), "c3".repeat(40)];

test.describe("Apple push", () => {
  let apple: Http2Server;
  let auth = "";
  const sent: Sent[] = [];

  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "desktop", "the API is exercised once");
  });

  test.beforeAll(async ({ request }, info) => {
    if (info.project.name !== "desktop") return;
    apple = createServer();
    apple.on("stream", (stream: ServerHttp2Stream, headers) => {
      let text = "";
      stream.setEncoding("utf8");
      stream.on("data", (c: string) => (text += c));
      stream.on("end", () => {
        const token = String(headers[":path"]).split("/").pop()!;
        sent.push({ token, headers, body: JSON.parse(text) });
        if (token === gone) {
          stream.respond({ ":status": 410 });
          stream.end(JSON.stringify({ reason: "Unregistered" }));
        } else {
          stream.respond({ ":status": 200 });
          stream.end();
        }
      });
    });
    await new Promise<void>((resolve) => apple.listen(3198, "127.0.0.1", resolve));
    expect((apple.address() as AddressInfo).port).toBe(3198);

    await ensureConfigured(request);
    await wipeData();
    clearLockout();
    const res = await request.post("/api/v1/auth/passcode", {
      headers: { "x-forwarded-for": uniqueIp() },
      data: { passcode: PASSCODE, device: { name: "iPhone", kind: "ios" } },
    });
    auth = `Bearer ${(await res.json()).session.access_token}`;
  });

  test.afterAll(async ({ request }, info) => {
    if (info.project.name !== "desktop") return;
    await request.delete("/api/v1/push/apple/key", { headers: { Authorization: auth } });
    await sql("delete from public.sp_apple_tokens");
    await new Promise((resolve) => apple.close(resolve));
  });

  test("the owner's key is checked, kept, and never shown", async ({ request }) => {
    const headers = { Authorization: auth };
    const none = await (await request.get("/api/v1/push/apple/key", { headers })).json();
    expect(none).toMatchObject({ configured: false, key_id: null, from_env: false });
    const wrong = await request.put("/api/v1/push/apple/key", {
      headers,
      data: { key_id: "ABCDE12345", team_id: "TEAM123456", key: "not a key" },
    });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).error.message).toMatch(/\.p8/);
    const res = await request.put("/api/v1/push/apple/key", {
      headers,
      data: { key_id: "ABCDE12345", team_id: "TEAM123456", key: pem },
    });
    expect(res.status()).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ configured: true, key_id: "ABCDE12345" });
    expect(text).not.toContain("PRIVATE");
    expect((await (await request.get("/api/v1/instance")).json()).apple_push).toBe(true);
    // Nobody else may set it.
    const anon = await request.put("/api/v1/push/apple/key", { data: {}, headers: { cookie: "" } });
    expect(anon.status()).toBe(401);
  });

  test("a registered iPhone gets the notification, a dead token is forgotten", async ({
    request,
  }) => {
    const headers = { Authorization: auth };
    for (const token of [phone.toUpperCase(), gone]) {
      const res = await request.post("/api/v1/push/apple", {
        headers,
        data: { token, topic: "app.example.stellar" },
      });
      expect(res.status(), await res.text()).toBe(201);
    }
    // Twice is once.
    await request.post("/api/v1/push/apple", {
      headers,
      data: { token: phone, topic: "app.example.stellar" },
    });
    const bad = await request.post("/api/v1/push/apple", {
      headers,
      data: { token: "hello", topic: "app.example.stellar" },
    });
    expect(bad.status()).toBe(400);
    const rows = await sql<{ token: string; kind: string }>(
      "select t.token, d.kind from public.sp_apple_tokens t join public.sp_devices d on d.id = t.device_id",
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.kind === "ios")).toBe(true);

    const result = await (await request.post("/api/v1/push/test", { headers })).json();
    expect(result).toMatchObject({ sent: 1, removed: 1, failed: 0, configured: true });
    const mine = sent.find((s) => s.token === phone)!;
    expect(mine.headers["apns-topic"]).toBe("app.example.stellar");
    expect(mine.headers["apns-push-type"]).toBe("alert");
    expect(mine.headers.authorization).toMatch(/^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    expect(mine.body.aps.alert.title).toBe("Stellar");
    expect(await sql("select 1 from public.sp_apple_tokens where token = $1", [gone])).toEqual([]);
  });

  test("a Live Activity follows the timer, whichever device moves it", async ({ request }) => {
    const headers = { Authorization: auth };
    const act = async (action: string) => {
      const { state } = await (await request.get("/api/v1/focus/state", { headers })).json();
      const res = await request.post("/api/v1/focus/actions", {
        headers,
        data: { action, expectedVersion: Number(state.version) },
      });
      expect(res.status(), await res.text()).toBe(200);
    };
    const updates = () => sent.filter((s) => s.token === live).map((s) => s.body.aps);
    await act("start");
    await request.post("/api/v1/push/apple", {
      headers,
      data: { token: live, kind: "activity", topic: "app.example.stellar" },
    });
    // The server learns where the timer is before it can notice that it moved.
    await expect
      .poll(async () => {
        await act("pause");
        await act("resume");
        return updates().length;
      })
      .toBeGreaterThan(0);
    await expect.poll(() => updates().at(-1)?.["content-state"].status).toBe("running");
    const last = sent.filter((s) => s.token === live).at(-1)!;
    expect(last.headers["apns-topic"]).toBe("app.example.stellar.push-type.liveactivity");
    expect(last.headers["apns-push-type"]).toBe("liveactivity");
    expect(last.body.aps["content-state"].ends_at).toBeGreaterThan(Date.now() / 1000);
    await act("end");
    await expect.poll(() => updates().at(-1)?.event).toBe("end");
    await expect
      .poll(() => sql("select 1 from public.sp_apple_tokens where token = $1", [live]))
      .toEqual([]);
  });
});
