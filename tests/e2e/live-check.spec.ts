// tests/live/check.mjs looks at a planner that is in use, through its API. Here it looks at this
// one: it has to pass, to leave everything as it was, and to notice when something is wrong.
import { execFile } from "node:child_process";
import {
  ensureConfigured,
  expect,
  PASSCODE,
  sql,
  test,
  uniqueIp,
  wipeData,
} from "./support/helpers";
import { fromRoot } from "../support/paths";

const OWNER = "(select id from auth.users where email = 'owner@stellar.local')";
const TABLES = [
  "sp_task_lists",
  "sp_tasks",
  "sp_goal_lists",
  "sp_goals",
  "sp_routines",
  "sp_routine_logs",
  "sp_events",
  "sp_block_lists",
  "sp_block_list_sites",
  "sp_quotes",
  "sp_settings",
  "sp_focus_state",
  "sp_focus_settings",
  "sp_focus_sessions",
  "sp_devices",
];

function check(url: string, token: string): Promise<{ code: number; said: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [fromRoot("tests/live/check.mjs")],
      { env: { ...process.env, STELLAR_URL: url, STELLAR_TOKEN: token } },
      (err, out, errors) =>
        resolve({ code: err ? Number(err.code ?? 1) : 0, said: `${out}\n${errors}` }),
    );
  });
}
/** What is alive in every table, to the last column. */
async function everything(): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of TABLES)
    out[table] = (
      await sql(
        `select to_jsonb(t) - 'last_seen_at' as row from ${table} t
         where coalesce(to_jsonb(t) ->> 'deleted_at', '') = '' order by to_jsonb(t)::text`,
      )
    ).map((r) => r.row);
  return out;
}

test("the check of a live planner passes, and leaves everything as it was", async ({
  request,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "desktop", "the API is exercised once");
  test.setTimeout(120_000);
  await ensureConfigured(request);
  await wipeData();
  await sql(`insert into sp_tasks (user_id, name) values (${OWNER}, 'The owner''s, do not touch')`);
  await sql(
    `insert into sp_events (user_id, name, date) values (${OWNER}, 'Theirs too', '2030-05-01')`,
  );
  const from = { "x-forwarded-for": uniqueIp() };
  const signedIn = await request.post("/api/v1/auth/passcode", {
    headers: from,
    data: { passcode: PASSCODE, device: { name: "Live check", kind: "ios" } },
  });
  const { session } = await signedIn.json();
  const { id, token } = await (
    await request.post("/api/v1/tokens", {
      headers: { ...from, Authorization: `Bearer ${session.access_token}` },
      data: { name: "Live check" },
    })
  ).json();

  const before = await everything();
  const good = await check(baseURL!, token);
  expect(good.said).not.toContain("FAIL");
  expect(good.code, good.said).toBe(0);
  expect(await everything()).toEqual(before);
  // Its log can be read by anyone: nothing of the owner's is in it.
  for (const secret of [baseURL!, token, "do not touch", "Theirs too"])
    expect(good.said).not.toContain(secret);

  // Shut out, it says so and has changed nothing.
  await sql(`delete from sp_api_tokens where id = '${id}'`);
  expect((await check(baseURL!, token)).code).toBe(1);
  expect(await everything()).toEqual(before);
});
