/**
 * Checks a running planner from outside, through its API, the way a program of the owner's would:
 *
 *   STELLAR_URL=https://planner.example.com STELLAR_TOKEN=sp_… node tests/live/check.mjs
 *
 * It is safe on an instance that is in use:
 *  - it changes only what it has made itself, all of it called "QA check …";
 *  - it takes that away again, whatever happens, and looks that it is gone;
 *  - it compares everything else before and after;
 *  - it never does what cannot be kept to its own rows: the timer, the settings, "move all to
 *    today", other devices, tokens, the passcode, notifications or the connection. The token itself is
 *    made a device for a moment, unless it is one already.
 *
 * What it prints says nothing of the owner's: no address, no names, no contents.
 */
import { randomUUID } from "node:crypto";

const { STELLAR_URL, STELLAR_TOKEN } = process.env;
if (!STELLAR_URL || !STELLAR_TOKEN) {
  console.error("Set STELLAR_URL and STELLAR_TOKEN (Settings → API tokens).");
  process.exit(2);
}
const ROOT = STELLAR_URL.replace(/\/+$/, "");
const V1 = `${ROOT}/api/v1`;
const MARK = "QA check";
const SITE = "example.com";
const run = randomUUID().slice(0, 8);
const called = (what) => `${MARK} ${run}: ${what}`;

let checks = 0;
const failures = [];
const times = [];
const hide = (text) => String(text).replaceAll(ROOT, "").replaceAll(STELLAR_TOKEN, "sp_…");

function is(what, actual, expected) {
  checks++;
  if (JSON.stringify(actual) === JSON.stringify(expected)) return true;
  failures.push(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  return false;
}
async function part(name, work) {
  const before = failures.length;
  try {
    await work();
  } catch (err) {
    failures.push(`${name}: ${hide(err?.message ?? err)}`);
  }
  console.info(`${failures.length === before ? "ok  " : "FAIL"} ${name}`);
}

/** One request. `token: null` sends none. A server that is busy is given a moment, once. */
async function ask(method, url, { body, token = STELLAR_TOKEN, again = true } = {}) {
  const started = performance.now();
  const res = await fetch(url.startsWith("http") ? url : V1 + url, {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  times.push(performance.now() - started);
  if (res.status === 429 && again) {
    await new Promise((r) => setTimeout(r, 1000 * Number(res.headers.get("retry-after") ?? 5)));
    return ask(method, url, { body, token, again: false });
  }
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Not every answer is JSON.
  }
  return { status: res.status, headers: res.headers, text, data };
}
/** A request that has to work. */
async function must(method, url, body, status = method === "POST" ? 201 : 200) {
  const res = await ask(method, url, { body });
  if (res.status !== status)
    throw new Error(
      `${method} ${url.replace(/[0-9a-f-]{36}/g, "{id}")} answered ${res.status}, not ${status}` +
        (res.data?.error ? ` (${res.data.error.code}: ${res.data.error.message})` : ""),
    );
  return res.data;
}

/** The live stream: what it says, and when it was heard. */
async function listen() {
  const over = new AbortController();
  const res = await fetch(`${V1}/live`, {
    headers: { Authorization: `Bearer ${STELLAR_TOKEN}`, "Accept-Encoding": "gzip, br" },
    signal: over.signal,
  });
  const said = [];
  void (async () => {
    const text = new TextDecoder();
    let rest = "";
    for await (const chunk of res.body) {
      rest += text.decode(chunk, { stream: true });
      for (let end; (end = rest.indexOf("\n\n")) >= 0; rest = rest.slice(end + 2)) {
        const [, name, data] = /^event: (\w+)\ndata: (.*)$/m.exec(rest.slice(0, end)) ?? [];
        said.push({ name: name ?? "beat", data: data && JSON.parse(data), at: performance.now() });
      }
    }
  })().catch(() => {});
  /** The first of these after the first `from`, or null when it does not come in time. */
  const heard = async (name, from = 0, patience = 10_000) => {
    for (const until = performance.now() + patience; performance.now() < until;) {
      const found = said.slice(from).find((s) => s.name === name);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 5));
    }
    return null;
  };
  return { res, said, heard, close: () => over.abort() };
}

// ── what is there ───────────────────────────────────────────────────────────
/** Everything but the clock, and what a planner in use changes by itself. */
function still(sync) {
  const rows = {};
  for (const [table, { data }] of Object.entries(sync.tables))
    for (const row of data) rows[`${table}/${row.id ?? `${row.routine_id}/${row.date}`}`] = row;
  return { rows, settings: sync.settings, timer: sync.focus.settings };
}
const mine = (row) => [row.name, row.text].some((text) => String(text ?? "").startsWith(MARK));

/** Made here, and still to be taken away. Newest first, so that what is in a list goes before it. */
const made = [];
const keep = (path) => made.unshift(path);
async function takeAway() {
  for (const path of made.splice(0)) {
    // Its sites outlive a block list until it is purged, so they go first.
    if (path.startsWith("/block-lists/"))
      await ask("DELETE", `${path}/sites`, { body: { patterns: [SITE] } }).catch(() => null);
    const res = await ask("DELETE", path).catch(() => null);
    if (res?.status !== 200 && res?.status !== 404)
      failures.push(`Left behind after ${res?.status ?? "no answer"}: ${path}`);
  }
}

// ── the checks ──────────────────────────────────────────────────────────────
await part("It is up, and says what it is", async () => {
  const health = await ask("GET", `${ROOT}/api/health`, { token: null });
  is("Health", health.status, 200);
  const { data } = await ask("GET", "/instance", { token: null });
  is("Its name", data?.name, "Stellar");
  is("Set up", data?.configured, true);
  const connected = await ask("GET", `${ROOT}/api/setup/connection`);
  is("The connection can be looked at with a token", connected.status, 200);
  is("And no key is in it", /eyJ[\w-]{8}|sb_\w|postgres(ql)?:/.test(connected.text), false);
});

let api = { paths: {} };
/** Its address: what sets Stellar up stands beside `/api/v1`, and says so. */
const at = (path) => {
  const [base] = api.paths[path].servers ?? [];
  return base ? base.url.replace("{appUrl}", ROOT) + path : path;
};
await part("Every address of the API is shut without a token", async () => {
  api = (await ask("GET", "/openapi.json", { token: null })).data;
  const reads = Object.entries(api.paths).filter(
    ([path, ops]) => ops.get && !path.includes("{") && ops.get.security?.length !== 0,
  );
  is("There are addresses to try", reads.length > 15, true);
  for (const [path] of reads)
    is(`${path} without a token`, (await ask("GET", at(path), { token: null })).status, 401);
  // Not for each: whoever tries one wrong token after another has to wait.
  for (const path of ["/tasks", "/sync", "/export"])
    is(`${path} with a wrong token`, (await ask("GET", path, { token: "sp_wrong" })).status, 401);
});

await part("Every list can be read, and what is a session's cannot", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const needs = { "/routines/days": `?from=${today}&to=${today}` };
  for (const [path, ops] of Object.entries(api.paths)) {
    if (!ops.get || path.includes("{") || ops.get.security?.length === 0) continue;
    // This one does not end. It has a part of its own.
    if (path === "/live") continue;
    // `403` is documented where a token is not enough.
    const wanted = ops.get.responses["403"] ? 403 : 200;
    is(`GET ${path}`, (await ask("GET", at(path) + (needs[path] ?? ""))).status, wanted);
  }
});

const first = await ask("GET", "/sync").catch(() => null);
if (first?.status !== 200) {
  console.error("Nothing was changed: the token could not read the planner.");
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
const before = still(first.data);
const since = first.data.server_time;

try {
  await part("What an earlier check left behind", async () => {
    for (const [key, row] of Object.entries(before.rows)) {
      if (!mine(row)) continue;
      const [table] = key.split("/");
      const path = table.replace("_", "-");
      if (
        [
          "tasks",
          "goals",
          "events",
          "routines",
          "task-lists",
          "goal-lists",
          "block-lists",
        ].includes(path)
      )
        keep(`/${path}/${row.id}`);
      if (path === "quotes") keep(`/quotes?id=${row.id}`);
      delete before.rows[key];
    }
    await takeAway();
  });

  await part("Tasks", async () => {
    const list = await must("POST", "/task-lists", { name: called("list"), emoji: "🧪" });
    keep(`/task-lists/${list.id}`);
    is(
      "Renamed",
      (await must("PATCH", `/task-lists/${list.id}`, { name: called("list, again") })).name,
      called("list, again"),
    );
    const id = randomUUID();
    const body = { id, name: called("task"), list_id: list.id };
    const task = await must("POST", "/tasks", body);
    keep(`/tasks/${id}`);
    is("In its list, without a date", [task.list_id, task.due_date], [list.id, null]);
    const twice = await ask("POST", "/tasks", { body });
    is("Sent twice it is made once", [twice.status < 300, twice.data?.id], [true, id]);
    const done = await must("PATCH", `/tasks/${id}`, { completed: true });
    is("Done", [done.completed, Boolean(done.completed_at)], [true, true]);
    const open = await must("PATCH", `/tasks/${id}`, { completed: false });
    is("Not done after all", [open.completed, open.completed_at], [false, null]);
    // Far from any day that is looked at.
    const dated = await must("POST", "/tasks", {
      name: called("some day"),
      due_date: "2099-12-31",
      due_time: "23:30",
    });
    keep(`/tasks/${dated.id}`);
    is("Its date", [dated.due_date, dated.due_time.slice(0, 5)], ["2099-12-31", "23:30"]);
    await must("POST", "/tasks/reorder", { items: [{ id, sort_order: 4.5 }] }, 200);
    const inList = (await must("GET", `/tasks?view=list&list_id=${list.id}`)).data;
    is(
      "The list has it, at its new place",
      inList.map((t) => [t.id, t.sort_order]),
      [[id, 4.5]],
    );
    const bad = await ask("POST", "/tasks", { body: { name: "", due_date: "tomorrow" } });
    is(
      "Nonsense is refused, with a reason",
      [bad.status, bad.data?.error?.code],
      [400, "bad_request"],
    );
    is(
      "A task that is not there",
      (await ask("PATCH", `/tasks/${randomUUID()}`, { body: { name: "x" } })).status,
      404,
    );
  });

  await part("Goals", async () => {
    const list = await must("POST", "/goal-lists", { name: called("goals"), emoji: "🧪" });
    keep(`/goal-lists/${list.id}`);
    const goal = await must("POST", "/goals", {
      list_id: list.id,
      name: called("goal"),
      type: "progress",
      total_amount: 10,
      unit: "steps",
    });
    keep(`/goals/${goal.id}`);
    const step = { delta: 4, op_id: randomUUID() };
    const amount = async (body) =>
      (await must("POST", `/goals/${goal.id}/increment`, body, 200)).current_amount;
    is("A step", await amount(step), 4);
    is("The same step, sent again", await amount(step), 4);
    is("Another", await amount({ delta: 6, op_id: randomUUID() }), 10);
    const [reached] = (await must("GET", `/goals?list_id=${list.id}`)).data;
    is("Reached", reached.completed, true);
  });

  await part("Routines", async () => {
    // Over before anything of the owner's began: it is on none of their days.
    const day = "2001-01-01";
    const routine = await must("POST", "/routines", {
      name: called("routine"),
      emoji: "🧪",
      type: "progress",
      total_amount: 3,
      unit: "glasses",
      frequency: "daily",
      start_date: day,
      end_date: "2001-01-02",
    });
    keep(`/routines/${routine.id}`);
    const some = await must("PUT", `/routines/${routine.id}/logs/${day}`, { amount: 1 });
    is("Some of it", [some.amount, some.completed], [1, false]);
    const all = await must("PUT", `/routines/${routine.id}/logs/${day}`, { amount: 3 });
    is("All of it", [all.amount, all.completed], [3, true]);
  });

  await part("Events, quotes and block lists", async () => {
    const event = await must("POST", "/events", {
      name: called("event"),
      emoji: "🧪",
      date: "2099-12-31",
    });
    keep(`/events/${event.id}`);
    is(
      "Moved",
      (await must("PATCH", `/events/${event.id}`, { time: "08:15" })).time.slice(0, 5),
      "08:15",
    );
    const quote = await must("POST", "/quotes", { text: called("quote") });
    keep(`/quotes?id=${quote.id}`);
    // It is never switched on, so nothing is blocked by it.
    const list = await must("POST", "/block-lists", { name: called("sites"), emoji: "🧪" });
    keep(`/block-lists/${list.id}`);
    await must(
      "POST",
      `/block-lists/${list.id}/sites`,
      { patterns: ["https://www.example.com/a"] },
      200,
    );
    const { data } = await must("GET", "/block-lists");
    const sites = data.find((l) => l.id === list.id)?.sites ?? [];
    is(
      "A site, as it is kept",
      sites.map((s) => s.pattern ?? s),
      [SITE],
    );
  });

  await part("The live stream", async () => {
    const { data: devices } = await must("GET", "/devices");
    // The iPhone's own token is a device already, and stays the one it is.
    if (!devices.some((d) => d.current)) {
      const device = await must("POST", "/devices", { name: called("device") });
      keep(`/devices/${device.id}`);
      is("The token is a device, with a star", typeof device.star, "number");
    }
    const live = await listen();
    try {
      is("It is open", live.res.status, 200);
      is(
        "Nothing on the way may keep it",
        ["content-type", "cache-control", "content-encoding"].map((h) => live.res.headers.get(h)),
        ["text/event-stream; charset=utf-8", "no-cache, no-transform", null],
      );
      const ready = await live.heard("ready", 0, 20_000);
      is("It is listening", Boolean(ready), true);
      if (!ready) return;
      const { devices: known, device_id } = await must("GET", "/sync");
      is("This device is here", known.find((d) => d.id === device_id)?.online, true);
      const id = randomUUID();
      const took = [];
      const pulled = [];
      let cursor = ready.data.server_time;
      for (const [method, path, body] of [
        ["POST", "/tasks", { id, name: called("heard") }],
        ["PATCH", `/tasks/${id}`, { completed: true }],
        ["PATCH", `/tasks/${id}`, { completed: false }],
        ["PATCH", `/tasks/${id}`, { name: called("heard again") }],
        ["DELETE", `/tasks/${id}`],
      ]) {
        const from = live.said.length;
        const sent = performance.now();
        if (method === "POST") keep(path + `/${id}`);
        await must(method, path, body);
        const change = await live.heard("change", from);
        is(`${method} is heard`, Boolean(change), true);
        if (!change) continue;
        took.push(Math.round(change.at - sent));
        is("Only where to sync from", Object.keys(change.data), ["server_time"]);
        const news = await must("GET", `/sync?updated_since=${encodeURIComponent(cursor)}`);
        pulled.push(Math.round(performance.now() - sent));
        const { data, deleted_ids } = news.tables.tasks;
        is(
          "And the sync has it",
          method === "DELETE" ? deleted_ids.includes(id) : data.some((t) => t.id === id),
          true,
        );
        cursor = news.server_time;
      }
      console.info(`     heard after ${took.join(", ")} ms, pulled after ${pulled.join(", ")} ms`);
      is("Under a second, from the write being sent", Math.min(...took) < 1000, true);
    } finally {
      live.close();
    }
  });

  await part("What a device that was away is told", async () => {
    const news = await must("GET", `/sync?updated_since=${encodeURIComponent(since)}`);
    const count = (table) => news.tables[table].data.filter(mine).length;
    is(
      "Everything made here",
      ["task_lists", "tasks", "goals", "routines", "events"].map(count),
      [1, 2, 1, 1, 1],
    );
  });
} finally {
  await part("Everything made here is gone", async () => {
    const ids = made.map((path) => /[0-9a-f-]{36}/.exec(path)[0]);
    await takeAway();
    const { data } = await ask("GET", "/sync");
    const after = still(data);
    is("Nothing by that name", Object.values(after.rows).filter(mine).length, 0);
    is(
      "And none of its ids",
      Object.keys(after.rows).filter((k) => ids.some((id) => k.includes(id))),
      [],
    );
    // What is the owner's. Something they changed meanwhile has a later `updated_at` and is theirs.
    let moved = 0;
    let gone = 0;
    for (const [key, row] of Object.entries(before.rows)) {
      const now = after.rows[key];
      if (!now) gone++;
      else if (now.updated_at === row.updated_at && JSON.stringify(now) !== JSON.stringify(row))
        moved++;
    }
    is("Rows of the owner's that are different", moved, 0);
    if (gone)
      console.info(`     ${gone} rows went meanwhile; this check deletes only what it has made`);
    // Said without their contents.
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    is("The settings are as they were", same(after.settings, before.settings), true);
    is("The timer's settings too", same(after.timer, before.timer), true);
  });
}

await part("The demo is whole, and needs nothing else", async () => {
  const start = await ask("GET", `${ROOT}/demo`, { token: null });
  is("Its first page", start.status, 200);
  const files = new Set(
    [...start.text.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1].replaceAll("&amp;", "&")),
  );
  is(
    "Everything it loads is under /demo",
    [...files].filter((f) => !f.startsWith("/demo")),
    [],
  );
  for (const file of [
    ...files,
    "/demo/sw.js",
    "/demo/universe-worker.js",
    "/demo/extension/pages/popup.html",
  ])
    is(file, (await ask("GET", ROOT + file, { token: null })).status, 200);
});

await part("The app asks who you are", async () => {
  const page = await ask("GET", `${ROOT}/tasks`, { token: null });
  // Its own passcode screen, or a sign-in in front of it.
  is(
    "A redirect",
    [page.status >= 300 && page.status < 400, page.text.includes(MARK)],
    [true, false],
  );
});

times.sort((a, b) => a - b);
console.info(
  `\n${checks} checks, ${times.length} requests, half of them within ${Math.round(times[times.length >> 1])} ms. Tables at version ${first.data.schema_version}.`,
);
for (const failure of failures) console.error(`  ✗ ${hide(failure)}`);
process.exit(failures.length ? 1 : 0);
