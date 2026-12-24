import { createPrivateKey, sign } from "node:crypto";
import { connect as h2connect, type ClientHttp2Session } from "node:http2";
import type { FocusState } from "@stellar/db";
import type { PushMessage, PushResult } from "./push";
import { type ApplePushKey, type ReadyConfig, requireConfig } from "./config";
import { adminClient } from "./supabase";

/**
 * Apple's push service, for the iPhone app: notifications, and the Live Activity that shows
 * a running phase on the Lock Screen. Signed with the owner's own key (a .p8 file from their
 * Apple developer account), over HTTP/2, with no library in between.
 */

const HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
} as const;
type Environment = keyof typeof HOSTS;

/** Tests point this at a server of their own. */
const host = (env: Environment) => process.env.APPLE_PUSH_HOST ?? HOSTS[env];

/** Accepts the file's contents, with or without its line breaks (an environment variable loses them). */
export function normalizeAppleKey(raw: string): string {
  const body = raw
    .replace(/\\n/g, "\n")
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  return `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g)?.join("\n") ?? ""}\n-----END PRIVATE KEY-----\n`;
}

/** Why a key can't be used, or null when it can. */
export function appleKeyProblem(raw: string): string | null {
  try {
    const key = createPrivateKey(normalizeAppleKey(raw));
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1")
      return "That is a private key, but not one from Apple.";
    return null;
  } catch {
    return "That doesn't look like a .p8 key. Paste the whole file.";
  }
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** The provider token. Apple wants the same one for 20 to 60 minutes, so it is kept for 40. */
let token: { for: string; at: number; value: string } | null = null;
export function providerToken(key: ApplePushKey, now = Date.now()): string {
  const id = `${key.keyId}.${key.teamId}.${key.key.length}`;
  if (token && token.for === id && now - token.at < 40 * 60_000) return token.value;
  const head = `${b64({ alg: "ES256", kid: key.keyId })}.${b64({ iss: key.teamId, iat: Math.floor(now / 1000) })}`;
  const signature = sign("sha256", Buffer.from(head), {
    key: createPrivateKey(normalizeAppleKey(key.key)),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  token = { for: id, at: now, value: `${head}.${signature}` };
  return token.value;
}

interface Target {
  id: string;
  token: string;
  environment: string;
  topic: string;
}
interface Delivery {
  type: "alert" | "liveactivity";
  payload: Record<string, unknown>;
  priority?: 5 | 10;
  collapse?: string;
  /** Unix seconds after which Apple may drop it. */
  expires: number;
}
interface Answer {
  status: number;
  reason: string;
}

const REQUEST_MS = 10_000;

function post(
  session: ClientHttp2Session,
  key: ApplePushKey,
  target: Target,
  d: Delivery,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = session.request({
      ":method": "POST",
      ":path": `/3/device/${target.token}`,
      authorization: `bearer ${providerToken(key)}`,
      "apns-topic":
        d.type === "liveactivity" ? `${target.topic}.push-type.liveactivity` : target.topic,
      "apns-push-type": d.type,
      "apns-priority": String(d.priority ?? 10),
      "apns-expiration": String(d.expires),
      ...(d.collapse ? { "apns-collapse-id": d.collapse } : {}),
      "content-type": "application/json",
    });
    let status = 0;
    let body = "";
    req.setEncoding("utf8");
    req.setTimeout(REQUEST_MS, () => req.destroy(new Error("Apple didn't answer in time.")));
    req.on("response", (h) => (status = Number(h[":status"] ?? 0)));
    req.on("data", (chunk: string) => (body += chunk));
    req.on("error", reject);
    req.on("end", () => {
      let reason = "";
      try {
        reason = (JSON.parse(body) as { reason?: string }).reason ?? "";
      } catch {
        // an empty body is a success
      }
      resolve({ status, reason });
    });
    req.end(JSON.stringify(d.payload));
  });
}

/**
 * Sends one payload to several tokens. A token Apple no longer knows is removed. A token
 * registered for the wrong environment (a TestFlight build after an Xcode one) is tried once
 * against the other, and remembered there when that works.
 */
async function deliver(
  config: ReadyConfig,
  key: ApplePushKey,
  targets: Target[],
  delivery: Delivery,
): Promise<Pick<PushResult, "sent" | "removed" | "failed" | "errors">> {
  const out = { sent: 0, removed: 0, failed: 0, errors: [] as PushResult["errors"] };
  const admin = adminClient(config);
  const sessions = new Map<string, ClientHttp2Session>();
  const open = (env: Environment) => {
    const url = host(env);
    const known = sessions.get(url);
    if (known && !known.closed && !known.destroyed) return known;
    const session = h2connect(url);
    // Reported by each request; without a listener it would take the process down.
    session.on("error", () => {});
    session.setTimeout(REQUEST_MS + 5000, () => session.destroy());
    sessions.set(url, session);
    return session;
  };
  try {
    await Promise.all(
      targets.map(async (t) => {
        const env: Environment = t.environment === "sandbox" ? "sandbox" : "production";
        try {
          let answer = await post(open(env), key, t, delivery);
          if (answer.status === 400 && answer.reason === "BadDeviceToken") {
            const other: Environment = env === "sandbox" ? "production" : "sandbox";
            answer = await post(open(other), key, t, delivery);
            if (answer.status === 200)
              await admin.from("sp_apple_tokens").update({ environment: other }).eq("id", t.id);
          }
          if (answer.status === 200) out.sent++;
          else if (
            answer.status === 410 ||
            answer.reason === "BadDeviceToken" ||
            answer.reason === "DeviceTokenNotForTopic"
          ) {
            await admin.from("sp_apple_tokens").delete().eq("id", t.id);
            out.removed++;
          } else {
            out.failed++;
            out.errors.push({
              service: "Apple",
              status: answer.status,
              message: answer.reason || "Refused",
            });
          }
        } catch (err) {
          out.failed++;
          out.errors.push({ service: "Apple", status: null, message: (err as Error).message });
        }
      }),
    );
  } finally {
    for (const s of sessions.values()) s.close();
  }
  for (const e of out.errors)
    console.warn("[push] Apple refused a notification", e.status ?? "", e.message);
  return out;
}

async function tokens(
  config: ReadyConfig,
  kinds: string[],
): Promise<(Target & { kind: string })[]> {
  const { data, error } = await adminClient(config)
    .from("sp_apple_tokens")
    .select("id, token, kind, environment, topic")
    .eq("user_id", config.ownerUserId)
    .in("kind", kinds);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** The same notification the browsers get, on every iPhone that registered. */
export async function sendApplePush(
  message: PushMessage,
  config: ReadyConfig = requireConfig(),
): Promise<PushResult> {
  const none: PushResult = { sent: 0, removed: 0, failed: 0, subscriptions: 0, errors: [] };
  if (!config.applePush) return none;
  let targets: Target[];
  try {
    targets = await tokens(config, ["device"]);
  } catch (err) {
    none.errors.push({ service: "database", status: null, message: (err as Error).message });
    return none;
  }
  if (!targets.length) return none;
  const tag = message.tag ?? "stellar";
  const result = await deliver(config, config.applePush, targets, {
    type: "alert",
    collapse: tag,
    expires: Math.floor(Date.now() / 1000) + 120,
    payload: {
      aps: {
        alert: { title: message.title, body: message.body },
        sound: "default",
        "thread-id": tag,
        // The app puts its buttons (start the break, skip) on this category.
        category: tag,
        "interruption-level": "time-sensitive",
      },
      url: message.url ?? "/",
    },
  });
  return { ...result, subscriptions: targets.length };
}

/** What the Live Activity shows. Dates are Unix seconds, so the phone counts down by itself. */
export function activityState(s: FocusState) {
  return {
    status: s.status,
    phase: s.phase,
    round: s.round,
    ends_at: s.phase_ends_at ? Math.round(Date.parse(s.phase_ends_at) / 1000) : null,
    started_at: s.phase_started_at ? Math.round(Date.parse(s.phase_started_at) / 1000) : null,
    remaining_ms: s.paused_remaining_ms,
    total_ms: s.phase_total_ms,
    version: Number(s.version),
  };
}

const TOKENS_MS = 30_000;

declare global {
  // On the process, not in this module: Next bundles the routes and the scheduler apart, and
  // each bundle has its own copy of a module's variables.
  var __stellarActivities:
    { at: number; any: boolean; last: { version: number; idle: boolean } | null } | undefined;
}
const memory = () => (globalThis.__stellarActivities ??= { at: 0, any: false, last: null });

/** A token was just registered or removed: look at once instead of within half a minute. */
export function appleTokensChanged(): void {
  memory().at = 0;
}

/**
 * Keeps Live Activities in step with the timer, whichever device changed it. Called on every
 * tick of the scheduler; without an activity token it costs one small query every 30 s.
 */
export async function syncActivities(config: ReadyConfig): Promise<void> {
  if (!config.applePush) return;
  const mem = memory();
  if (Date.now() - mem.at > TOKENS_MS) {
    mem.at = Date.now();
    mem.any = (await tokens(config, ["activity", "activity_start"])).length > 0;
  }
  if (!mem.any) {
    mem.last = null;
    return;
  }
  const { data, error } = await adminClient(config)
    .from("sp_focus_state")
    .select("*")
    .eq("user_id", config.ownerUserId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return;
  const state = data as unknown as FocusState;
  const now = { version: Number(state.version), idle: state.status === "idle" };
  const before = mem.last;
  mem.last = now;
  // The first look only learns where the timer is: whoever registered already knows.
  if (!before || before.version === now.version) return;

  const all = await tokens(config, ["activity", "activity_start"]);
  const running = all.filter((t) => t.kind === "activity");
  const timestamp = Math.floor(Date.now() / 1000);
  const content = activityState(state);
  const expires = timestamp + 600;
  if (running.length) {
    await deliver(config, config.applePush, running, {
      type: "liveactivity",
      expires,
      payload: {
        aps: {
          timestamp,
          event: now.idle ? "end" : "update",
          "content-state": content,
          ...(content.ends_at && !now.idle ? { "stale-date": content.ends_at + 60 } : {}),
          ...(now.idle ? { "dismissal-date": timestamp } : {}),
        },
      },
    });
    if (now.idle)
      await adminClient(config)
        .from("sp_apple_tokens")
        .delete()
        .in(
          "id",
          running.map((t) => t.id),
        );
    return;
  }
  const starters = all.filter((t) => t.kind === "activity_start");
  if (!starters.length || now.idle || state.status !== "running") return;
  await deliver(config, config.applePush, starters, {
    type: "liveactivity",
    expires,
    payload: {
      aps: {
        timestamp,
        event: "start",
        "attributes-type": "FocusActivityAttributes",
        attributes: {},
        "content-state": content,
        alert: { title: "Focus has started", body: "Your timer is running." },
      },
    },
  });
}
