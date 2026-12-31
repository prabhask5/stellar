/**
 * The operations that check.mjs leaves out, on a planner that is in use (`STELLAR_URL`,
 * `STELLAR_TOKEN`): rows of its own, called "QA …" and taken away again; the owner's settings written as they
 * are; and everything a token may not do. Everything else is compared before and after.
 */
import { randomUUID as id } from "node:crypto";

const { STELLAR_URL, STELLAR_TOKEN: T } = process.env;
if (!STELLAR_URL || !T) {
  console.error("Set STELLAR_URL and STELLAR_TOKEN (Settings → API tokens).");
  process.exit(2);
}
const A = STELLAR_URL.replace(/\/+$/, "");
/** What was answered, with nothing of the owner's in it. */
const why = (x) => (x?.s ? `${x.s} ${x.b?.error?.code ?? ""}` : "");
let bad = 0,
  n = 0;
const ok = (name, v, x = "") => {
  n++;
  if (!v) bad++;
  if (!v) console.info("FAIL", name, why(x));
};
const call = async (m, p, b, t = T) => {
  const r = await fetch(A + (p.startsWith("/setup") || p === "/health" ? "/api" : "/api/v1") + p, {
    method: m,
    headers: {
      ...(t ? { Authorization: "Bearer " + t } : {}),
      ...(b ? { "Content-Type": "application/json" } : {}),
    },
    body: b && JSON.stringify(b),
  });
  const x = await r.text();
  let j;
  try {
    j = JSON.parse(x);
  } catch {
    j = x.slice(0, 200);
  }
  return { s: r.status, b: j };
};
const is = async (name, s, ...a) => {
  const r = await call(...a);
  ok(`${a[0]} ${a[1]} ${name} -> ${s}`, [s].flat().includes(r.s), r);
  return r.b;
};
const snap = async () => {
  const x = (await call("GET", "/sync")).b;
  const strip = (o) =>
    JSON.stringify(o, (k, v) =>
      ["updated_at", "changed_by", "version"].includes(k) ? undefined : v,
    );
  return {
    t: Object.fromEntries(
      Object.entries(x.tables).map(([k, v]) => [
        k,
        strip(
          (v.data ?? v).slice().sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
        ),
      ]),
    ),
    s: strip(x.settings),
    f: strip(x.focus),
    d: strip((x.devices.data ?? x.devices).map((d) => d.id).sort()),
  };
};
const before = await snap();
const mine = [];
const made = async (p, b) => {
  const i = id();
  await is("made", 201, "POST", p, { id: i, ...b });
  mine.unshift(`${p}/${i}`);
  return i;
};
const date = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
try {
  // own rows: change and reorder
  for (const [p, extra, patch] of [
    ["/task-lists", {}, { name: "QA rest b" }],
    ["/goal-lists", {}, { name: "QA rest b", emoji: "🎯" }],
    [
      "/routines",
      { type: "todo", frequency: "daily", start_date: date(0) },
      { name: "QA rest b", description: "QA" },
    ],
    ["/block-lists", {}, { name: "QA rest b" }],
  ]) {
    const one = await made(p, { name: "QA rest 1", ...extra }),
      two = await made(p, { name: "QA rest 2", ...extra });
    const got = await is("changed", 200, "PATCH", `${p}/${one}`, patch);
    ok(p + " patch is in the answer", got.name === "QA rest b", got);
    const rows = (await call("GET", p)).b.data ?? (await call("GET", p)).b;
    const r = (x) => rows.find((y) => y.id === x).sort_order;
    await is("in another order", 200, "POST", p + "/reorder", {
      items: [{ id: one, sort_order: r(two) + 1 }],
    });
    const after = (await call("GET", p)).b.data ?? (await call("GET", p)).b;
    const at = (x) => after.findIndex((y) => y.id === x);
    ok(
      p + " the order is another",
      after.find((y) => y.id === one).sort_order > after.find((y) => y.id === two).sort_order,
      [at(one), at(two)],
    );
    await is("nothing to order", 400, "POST", p + "/reorder", { items: [] });
    await is("no name", 400, "PATCH", `${p}/${one}`, { name: "" });
    await is("unknown", 404, "PATCH", `${p}/${id()}`, { name: "x" });
    await is("no token", 401, "PATCH", `${p}/${one}`, { name: "x" }, null);
    if (p === "/goal-lists") {
      const g = await made("/goals", {
          list_id: one,
          name: "QA goal",
          type: "progress",
          total_amount: 5,
        }),
        h = await made("/goals", { list_id: one, name: "QA goal 2", type: "todo" });
      const c = await is("changed", 200, "PATCH", "/goals/" + g, { total_amount: 7, unit: "QA" });
      ok("goal total", Number(c.total_amount) === 7, c);
      await is("order", 200, "POST", "/goals/reorder", { items: [{ id: h, sort_order: 0.5 }] });
      await is("bad total", 400, "PATCH", "/goals/" + g, { total_amount: -1 });
      await is("no items", 400, "POST", "/goals/reorder", { items: [] });
    }
  }
  // overdue: only when nothing of the owner's is
  const tz = (await call("GET", "/settings")).b.timezone;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const tasks = (await call("GET", "/sync")).b.tables;
  const all = Object.entries(tasks).find(([k]) => /tasks$/.test(k))[1].data;
  const over = all.filter(
    (t) => t.due_date && t.due_date < today && !t.completed && !t.deleted_at,
  ).length;
  if (over === 0) {
    const t = await made("/tasks", { name: "QA overdue", due_date: date(-3) });
    const r = await is("moves mine", 200, "POST", "/tasks/postpone-overdue");
    const now = (await call("GET", "/sync")).b.tables;
    ok(
      "it is due today",
      JSON.stringify(now).includes(`"id":"${t}"`) &&
        Object.values(now)
          .flatMap((v) => v.data ?? [])
          .find((x) => x.id === t).due_date === today,
      r,
    );
  } else console.info("-- postpone-overdue left out: the owner has overdue tasks");
  await is("no token", 401, "POST", "/tasks/postpone-overdue", null, null);
  // import: rows of my own
  const exp = (await call("GET", "/export")).b;
  const list = id();
  const key =
    Object.keys(exp).find((k) => /task_lists$/.test(k)) ??
    Object.keys(exp.data ?? {}).find((k) => /task_lists$/.test(k));
  const env = {
    format: exp.format,
    format_version: exp.format_version,
    schema_version: exp.schema_version,
    exported_at: new Date().toISOString(),
  };
  const rowsOf = exp[key] ? null : "data";
  const body = rowsOf
    ? {
        ...env,
        data: { [key]: [{ id: list, name: "QA imported", emoji: "🧪", sort_order: 9999 }] },
      }
    : { ...env, [key]: [{ id: list, name: "QA imported", emoji: "🧪", sort_order: 9999 }] };
  const im = await is("my own list", 200, "POST", "/import", body);
  mine.unshift("/task-lists/" + list);
  ok("it is there", JSON.stringify((await call("GET", "/task-lists")).b).includes(list), im);
  await is("twice is harmless", 200, "POST", "/import", body);
  await is("not an export", 400, "POST", "/import", { format: "x" });
  await is("no token", 401, "POST", "/import", body, null);
  // settings: the values they have
  const st = (await call("GET", "/settings")).b;
  await is("as they are", 200, "PUT", "/settings", { week_start: st.week_start });
  await is("nonsense", 400, "PUT", "/settings", { week_start: 5 });
  await is("a zone that is none", 400, "PUT", "/settings", { timezone: "Mars/Base" });
  const fs = (await call("GET", "/focus/settings")).b;
  await is("as they are", 200, "PUT", "/focus/settings", { focus_min: fs.focus_min });
  await is("nonsense", 400, "PUT", "/focus/settings", { focus_min: 0 });
  // the timer: only what is refused
  const v = (await call("GET", "/focus/state")).b;
  const ver = (v.state ?? v).version;
  await is("another version", 409, "POST", "/focus/actions", {
    action: "start",
    expectedVersion: Number(ver) + 1000,
  });
  await is("no such action", 400, "POST", "/focus/actions", {
    action: "explode",
    expectedVersion: 0,
  });
  await is(
    "no token",
    401,
    "POST",
    "/focus/actions",
    { action: "start", expectedVersion: 0 },
    null,
  );
  // Apple push without a key
  const k = await is("no key is named", 200, "GET", "/push/apple/key");
  await is("a key that is none", 400, "PUT", "/push/apple/key", {
    key_id: "ABCDEFGHIJ",
    team_id: "ABCDEFGHIJ",
    key: "no key",
  });
  if (!JSON.stringify(k).includes('key_id":"'))
    await is("nothing to remove", [200, 409], "DELETE", "/push/apple/key");
  await is("nonsense", 400, "POST", "/push/apple", { token: "zz" });
  // closed to tokens
  for (const [m, p, b] of [
    ["GET", "/auth/passkeys"],
    ["POST", "/auth/passkeys", {}],
    ["POST", "/auth/passkeys/options"],
    ["DELETE", "/auth/passkeys/" + id()],
    ["POST", "/auth/logout"],
    ["GET", "/auth/session"],
    ["POST", "/auth/logout-everywhere"],
    ["GET", "/tokens"],
    ["DELETE", "/tokens/" + id()],
    ["GET", "/push/subscriptions"],
    ["GET", "/setup/sql"],
    ["POST", "/setup/verify"],
    // Nor with a proof that isn't there: what comes with one is in e2e/proof.spec.ts.
    ["POST", "/tokens/read"],
    ["POST", "/auth/passkeys/read"],
    ["POST", "/setup/sql/read"],
  ]) {
    await is("not for a token", m === "POST" && b ? [400, 403] : 403, m, p, b);
    /* Whoever is not signed in can say goodbye. */ await is(
      "not for nobody",
      p === "/auth/logout" ? 200 : m === "POST" && b ? [400, 401] : 401,
      m,
      p,
      b,
      null,
    );
  }
  for (const [p, b] of [
    ["/auth/passcode/change", { current_passcode: "x" }],
    ["/tokens", {}],
    ["/push/subscriptions", {}],
    ["/auth/unlock", {}],
  ])
    await is("a body that is none", [400, 403], "POST", p, b);
  await is("a body that is none", [400, 403], "DELETE", "/push/subscriptions", {});
  // for whoever is not signed in, with nothing that counts as a try
  await is("without a passcode", 400, "POST", "/auth/passcode", {}, null);
  await is("without a pin", 400, "POST", "/auth/pin", {}, null);
  await is("without an answer", 400, "POST", "/auth/passkey", {}, null);
  await is("a challenge", 200, "POST", "/auth/passkey/options", null, null);
  await is("without one", [400, 401], "POST", "/auth/refresh", {}, null);
  await is("a wrong one", 401, "POST", "/auth/refresh", { refresh_token: "qa-wrong" }, null);
  // setup, which is over
  const s = await is("state", 200, "GET", "/setup/state", null, null);
  ok("setup says complete", s.stage === "complete", s);
  ok("and no secret", !/eyJ|sb_secret/.test(JSON.stringify(s)));
  await is("a second passcode", [400, 403], "POST", "/setup/passcode", {}, null);
  await is("a check", [400, 401, 403], "POST", "/setup/check", { field: "url" }, null);
  await is("connect without a session", [400, 401, 403], "POST", "/setup/connect", {}, null);
  await is("dry run with a token", 200, "POST", "/setup/connect", { dryRun: true });
  await is("not for nobody", 401, "POST", "/setup/migrate", null, null);
} finally {
  for (const p of mine) {
    const r = await call("DELETE", p);
    if (![200, 404].includes(r.s)) console.info("LEFT", p, r.s);
  }
}
const after = await snap();
for (const k of Object.keys(before.t)) ok("as before: " + k, before.t[k] === after.t[k], k);
ok("settings as before", before.s === after.s);
ok("timer as before", before.f === after.f, [before.f, after.f]);
ok("devices as before", before.d === after.d);
console.info(`${n} checks, ${bad} failed.`);
process.exit(bad ? 1 : 0);
