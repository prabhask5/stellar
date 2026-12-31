/**
 * Goes through docs/iphone-app.md from its first line to its last on a planner that is in use, with
 * nothing but its address and a token (`STELLAR_URL`, `STELLAR_TOKEN`). What it makes is called "QA …" and
 * is taken away again; it says nothing of the owner's.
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
let bad = 0;
const ok = (n, v, x = "") => {
  if (!v) bad++;
  console.info(v ? "ok  " : "FAIL", n, v ? "" : why(x));
};
const call = async (m, p, b, t = T) => {
  const r = await fetch(A + "/api/v1" + p, {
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
    j = x;
  }
  return { s: r.status, b: j };
};
const inst = await call("GET", "/instance", null, null);
ok("1.1 instance without a token", inst.s === 200 && "apple_push" in inst.b, inst);
const before = await call("GET", "/sync");
ok(
  "2 first sync resets",
  before.b.reset === true &&
    ["tables", "settings", "focus", "devices", "server_time"].every((k) => k in before.b),
  Object.keys(before.b),
);
const dev = await call("POST", "/devices", { name: "QA iPhone" });
ok("1.2 a device with a star", dev.s < 300 && dev.b.id && Number.isInteger(dev.b.star), dev);
const again = await call("POST", "/devices", { name: "QA iPhone two" });
ok(
  "1.2 again changes only the name",
  again.b.id === dev.b.id && again.b.name === "QA iPhone two",
  again,
);
ok("401 for a wrong token", (await call("GET", "/sync", null, "sp_wrong")).s === 401);
ok(
  "403 for what a token may not",
  (await call("GET", "/auth/tokens")).s === 403 || (await call("GET", "/tokens")).s === 403,
);
let cur = before.b.server_time;
const events = [];
const ac = new AbortController();
const st = await fetch(A + "/api/v1/live", {
  headers: { Authorization: "Bearer " + T },
  signal: ac.signal,
});
ok("3 live is a stream", /event-stream/.test(st.headers.get("content-type")));
(async () => {
  let buf = "";
  try {
    for await (const c of st.body) {
      buf += Buffer.from(c).toString();
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        events.push([Date.now(), buf.slice(0, i)]);
        buf = buf.slice(i + 2);
      }
    }
  } catch {
    // Closed by us, at the end.
  }
})();
const until = async (f, ms = 30000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const v = f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  return null;
};
ok("3 ready", await until(() => events.some((e) => /event: ready/.test(e[1]))));
const s2 = await call("GET", "/sync?updated_since=" + encodeURIComponent(cur));
ok(
  "3 online while listening",
  s2.b.devices?.find?.((d) => d.id === dev.b.id)?.online === true ||
    (s2.b.devices?.data ?? []).find((d) => d.id === dev.b.id)?.online === true,
  s2.b.devices,
);
cur = s2.b.server_time;
const task = id();
let t0 = Date.now();
const n = events.length;
const mk = await call("POST", "/tasks", { id: task, name: "QA walk" });
ok(
  "4 create with an id of one's own",
  mk.s < 300 && mk.b.id === task && mk.b.changed_by === dev.b.id,
  mk,
);
ok("4 again is harmless", (await call("POST", "/tasks", { id: task, name: "QA walk" })).s < 300);
const ch = await until(() => events.slice(n).find((e) => /event: change/.test(e[1])));
ok("3 change after " + (ch ? ch[0] - t0 : "-") + " ms", ch);
const s3 = await call("GET", "/sync?updated_since=" + encodeURIComponent(cur));
ok("2 the change is in the next sync", JSON.stringify(s3.b.tables).includes(task) && !s3.b.reset);
cur = s3.b.server_time;
const gl = id(),
  g = id(),
  op = id();
await call("POST", "/goal-lists", { id: gl, name: "QA walk" });
const gg = await call("POST", "/goals", {
  id: g,
  list_id: gl,
  name: "QA goal",
  type: "progress",
  total_amount: 10,
});
ok("4 goal", gg.s < 300, gg);
await call("POST", `/goals/${g}/increment`, { amount: 3, delta: 3, op_id: op });
const inc = await call("POST", `/goals/${g}/increment`, { amount: 3, delta: 3, op_id: op });
ok("4 a step counts once", JSON.stringify(inc.b).includes('"current_amount":3'), inc);
const late = await call("POST", "/focus/actions", { action: "pause", expectedVersion: -1 });
ok("4 a late timer action is 409 or 400", [409, 400].includes(late.s), late);
ok("404 is final", (await call("PATCH", "/tasks/" + id(), { name: "x" })).s === 404);
if (inst.b.apple_push === false) {
  const p = await call("POST", "/push/apple", {
    token: "ab".repeat(32),
    kind: "device",
    environment: "production",
    topic: "io.example.qa",
  });
  ok("5 a push token is taken", p.s < 300, p);
  ok("5 and forgotten", (await call("DELETE", "/push/apple", { token: "ab".repeat(32) })).s < 300);
} else console.info("-- apple push is set up: not touched");
for (const [p] of [["/tasks/" + task], ["/goals/" + g], ["/goal-lists/" + gl]])
  ok("away " + p.split("/")[1], (await call("DELETE", p)).s < 300);
const s4 = await call("GET", "/sync?updated_since=" + encodeURIComponent(cur));
ok("2 deleted_ids", JSON.stringify(s4.b.tables).includes(task));
ok("3 a beat within 25 s", await until(() => events.some((e) => /^: beat/.test(e[1])), 26000));
ac.abort();
ok("1 leaves", (await call("DELETE", "/devices/" + dev.b.id)).s < 300);
ok("the token still works", (await call("GET", "/sync")).s === 200);
const after = await call("GET", "/sync");
const size = (o) =>
  Object.fromEntries(Object.entries(o.b.tables).map(([k, v]) => [k, (v.data ?? v).length]));
ok("all is as before", JSON.stringify(size(after)) === JSON.stringify(size(before)), [
  size(before),
  size(after),
]);
const names = (o) =>
  (o.b.devices.data ?? o.b.devices)
    .map((d) => d.id)
    .sort()
    .join();
ok("devices as before", names(after) === names(before));
console.info(bad ? bad + " failed" : "All good.");
process.exit(bad ? 1 : 0);
