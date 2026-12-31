"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { TextArea } from "@/components/ui/field";
import { CheckIcon, XIcon } from "@/components/ui/icons";
import { Key } from "@/components/ui/key";
import { Sheet } from "@/components/ui/sheet";
import { api, ApiRequestError } from "@/lib/client/api";
import { type CollectionTable, getRows } from "@/lib/client/cache";
import { useDeviceList } from "@/lib/client/data/devices";
import { useReady } from "@/lib/client/data/hooks";
import { ask } from "@/lib/client/demo";
import { type Diagnostics, diagnostics, type RequestRecord } from "@/lib/client/diagnostics";
import { play } from "@/lib/client/motion";
import { serverNow } from "@/lib/client/session";
import { type SyncState, useSync } from "@/lib/client/sync-store";
import { APP_VERSION } from "@/lib/version";
import { Fact, Facts, Note, Say } from "./parts";

/** What `/api/setup/connection` says. */
interface Told {
  supabaseUrl: string;
  reachable: boolean;
  schemaVersion: number | null;
  latestSchemaVersion: number;
  upToDate: boolean;
  /** How the tables can be updated: with nobody's help, or by hand. */
  updates: "itself" | "manual";
  appSecretSource: "env" | "file";
  resetPasscodeEnv: boolean;
}
interface Check {
  id: string;
  label: string;
  ok: boolean;
  message: string;
  hint?: string;
}

const KEY = ["connection"] as const;
/** Columns that stand side by side. */
const COLUMNS = 24;

const TABLES: readonly [table: CollectionTable, one: string, many: string][] = [
  ["sp_tasks", "A task", "Tasks"],
  ["sp_task_lists", "A task list", "Task lists"],
  ["sp_goals", "A goal", "Goals"],
  ["sp_goal_lists", "A goal list", "Goal lists"],
  ["sp_routines", "A routine", "Routines"],
  ["sp_routine_logs", "A routine’s day", "Days of routines"],
  ["sp_events", "An event", "Events"],
  ["sp_block_lists", "A block list", "Block lists"],
  ["sp_block_list_sites", "A blocked site", "Blocked sites"],
];
const CALLS: Record<string, string> = {
  sp_sync: "What changed",
  sp_bootstrap: "The settings",
  sp_settings: "The settings",
  sp_focus_get: "The timer",
  sp_focus_settings: "The timer",
  sp_timer_action: "The timer",
  sp_routine_log_set: "A routine’s day",
  sp_goal_increment: "A goal",
  sp_quotes: "Quotes",
  sp_focus_sessions: "Focus sessions",
  session: "The session",
  devices: "Devices",
  tokens: "API tokens",
  passkeys: "Passkeys",
  instance: "The version",
  connection: "The connection",
  connect: "A test",
  key: "The Apple key",
};

/** What was asked for, in words where there are some. */
function nameOf({ method, path }: RequestRecord): string {
  const end = path.split("/").pop() ?? path;
  const table = TABLES.find(([name]) => name === end);
  if (table) return method === "GET" ? table[2] : table[1];
  return CALLS[end] ?? path.replace(/^\/(rest\/v1\/(rpc\/)?|api\/v1\/|api\/)/, "");
}

const went = (r: RequestRecord): boolean => r.status > 0 && r.status < 400;
const count = (n: number): string => n.toLocaleString("en-US");
const size = (n: number): string =>
  n < 1000
    ? `${n} B`
    : n < 1e6
      ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB`
      : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const clockOf = (at: number): string => new Date(at).toLocaleTimeString("en-GB");
function ago(at: number, now: number): string {
  if (!at) return "none yet";
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${Math.floor(s / 5) * 5} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return m === 1 ? "a minute ago" : `${m} minutes ago`;
  const h = Math.floor(m / 60);
  return h === 1 ? "an hour ago" : `${h} hours ago`;
}

/** The whole state in one sentence: that all is well, or the first thing that is not. */
function stateOf(
  sync: SyncState,
  d: Diagnostics | null,
  told: Told | undefined,
  away: boolean,
): string {
  const last = d?.recent.at(-1);
  if (!sync.online) return "No signal. What you do is kept here, and sent when there is.";
  if (sync.signedOut) return "You are signed out. What you do is kept here until you sign in.";
  if (away) return "Your server isn’t answering.";
  if ((last && last.status === 0) || told?.reachable === false)
    return "Your Supabase isn’t answering.";
  if (told?.resetPasscodeEnv) return "RESET_PASSCODE is still set on your server.";
  if (told && !told.upToDate) return "The tables are older than this Stellar. Update them below.";
  if (sync.refused > 0)
    return `Your server refused ${sync.refused === 1 ? "one change" : `${count(sync.refused)} changes`}.`;
  if (d && sync.realtime !== "connected")
    return "Live updates are not heard. Stellar asks by itself instead.";
  return d && told ? "All is well." : "Having a look.";
}

/** Everything about the way to the owner's Supabase: read once a second, and only while it is looked at. */
export function Connection() {
  const [d, setD] = useState<Diagnostics | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  const sync = useSync();
  const ready = useReady((s) => s.ready);
  const devices = useDeviceList().data?.data.length;
  const { data: told, isError: away } = useQuery({
    queryKey: KEY,
    queryFn: () => api<Told>("/api/setup/connection"),
    enabled: ready,
    staleTime: 15_000,
  });

  useEffect(() => {
    const read = () => document.visibilityState === "visible" && setD(diagnostics());
    read();
    const timer = setInterval(read, 1000);
    void navigator.storage
      ?.estimate?.()
      .then((e) => setRoom(e.usage ?? null))
      .catch(() => {});
    return () => clearInterval(timer);
  }, []);

  const now = Date.now();
  const recent = d?.recent ?? [];
  const last = recent.at(-1);
  const answers = sync.online && told?.reachable !== false && (!last || last.status > 0);
  const heard = answers && sync.realtime === "connected";
  const times = recent
    .filter(went)
    .map((r) => r.ms)
    .sort((a, b) => a - b);
  const usual = times[Math.floor(times.length / 2)];
  const state = stateOf(sync, d, told, away);

  const report = (): string =>
    [
      state,
      ...Object.entries({
        Stellar: APP_VERSION,
        When: new Date().toISOString(),
        Device: navigator.userAgent,
        Database: usual === undefined ? "nothing asked yet" : `in ${usual} ms, usually`,
        "From the server": told ? (told.reachable ? "answers" : "no answer") : "?",
        Tables: told ? `version ${told.schemaVersion ?? "?"} of ${told.latestSchemaVersion}` : "?",
        Updated: told?.updates ?? "?",
        "Live updates": `${sync.realtime}, ${d?.realtime.events ?? 0} heard, ${d?.realtime.drops ?? 0} lost`,
        Requests: `${d?.requests ?? 0}, ${d?.failed ?? 0} failed`,
        Waiting: sync.pending,
        Refused: sync.refused,
        "Changed twice": sync.twice,
        Devices: devices ?? "?",
        ...Object.fromEntries(TABLES.map(([table, , many]) => [many, getRows(table).length])),
      }).map(([name, value]) => `${name}: ${value}`),
      ...(d?.errors.length ? ["What went wrong:"] : []),
      ...(d?.errors ?? []).map(
        (e) =>
          `${new Date(e.at).toISOString()} ${e.method} ${e.path}: ${e.status || "no answer"}${e.error ? ` ${e.error}` : ""}`,
      ),
    ].join("\n");

  return (
    <div data-testid="connection">
      <Say>{state} This is what goes between this device and your Supabase.</Say>
      <div className="glass rounded-list px-[18px] pb-4 pt-2">
        <dl className="grid grid-cols-2 gap-x-4">
          <Dial
            name="Database"
            well={d ? answers : undefined}
            says={answers ? "Answers" : "No answer"}
          >
            {usual === undefined ? "nothing asked yet" : `in ${count(usual)} ms, usually`}
          </Dial>
          <Dial
            name="Live updates"
            well={d ? heard : undefined}
            says={heard ? "Listening" : "Not heard"}
          >
            {d ? `${count(d.realtime.events)} heard, ${ago(d.realtime.lastEventAt, now)}` : "…"}
          </Dial>
          <Dial
            name="To send"
            well={d ? sync.pending === 0 : undefined}
            says={sync.pending === 0 ? "Nothing" : `${count(sync.pending)} waiting`}
          >
            {d ? `${count(d.sync.sent)} sent, ${ago(d.sync.lastSentAt, now)}` : "…"}
          </Dial>
          <Dial
            name="Devices"
            well={devices === undefined ? undefined : true}
            says={
              devices === undefined
                ? "Not known"
                : devices === 1
                  ? "Only this"
                  : `${devices} in all`
            }
          >
            signed in to it
          </Dial>
        </dl>

        <Part>How long it takes</Part>
        <Times recent={recent} />
        <p className="mt-2.5 text-[14px] leading-5 text-fg-2 tnum">
          {times.length === 0
            ? "A column for each answer, as it comes."
            : times.length === 1
              ? `The one so far took ${count(times[0]!)} ms.`
              : `From ${count(times[0]!)} to ${count(times.at(-1)!)} ms, the last ${times.length}.`}
        </p>
        <dl className="mt-3.5 grid grid-cols-4 gap-2 max-[359px]:grid-cols-2">
          {[
            ["Requests", count(d?.requests ?? 0)],
            ["Failed", count(d?.failed ?? 0)],
            ["Sent", size(d?.bytesSent ?? 0)],
            ["Received", size(d?.bytesReceived ?? 0)],
          ].map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-[13.5px] leading-[18px] text-fg-2">{name}</dt>
              <dd
                className={cx(
                  "text-[18px] font-semibold leading-6 tnum",
                  name === "Failed" && value !== "0" && "text-danger",
                )}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <Part>The tape</Part>
        {/* As tall when it is empty: it fills while you look, and what is below must hold still. */}
        <ol
          tabIndex={0}
          aria-label="The last requests"
          className="h-[232px] overflow-y-auto overscroll-contain rounded-button bg-[rgba(10,8,28,0.45)] px-3 py-2 font-mono text-[13px] leading-[1.5] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.13)]"
        >
          {recent.length === 0 && (
            <li className="py-1 text-fg-2">Nothing has gone over the wire yet.</li>
          )}
          {[...recent].reverse().map((r, i) => (
            <li
              key={`${r.at}:${i}`}
              className={cx("flex gap-[7px] py-[3px] tnum", !went(r) && "text-danger")}
            >
              <span className="shrink-0 text-fg-2">{clockOf(r.at)}</span>
              <span className="shrink-0">{r.method}</span>
              <span className="min-w-0 flex-1 truncate" title={r.path}>
                {nameOf(r)}
              </span>
              <span className="shrink-0">{r.status || "none"}</span>
              <span className="shrink-0 text-fg-2">{r.ms} ms</span>
            </li>
          ))}
        </ol>

        <Part>On this device</Part>
        <Facts>
          {TABLES.map(([table, , many]) => (
            <Fact key={table} name={many}>
              {d ? count(getRows(table).length) : "…"}
            </Fact>
          ))}
          <Fact name="Refused by your server">{count(sync.refused)}</Fact>
          <Fact name="Room it takes">
            {room === null ? "Your browser does not say" : size(room)}
          </Fact>
        </Facts>

        <Part>Your Supabase</Part>
        <Facts>
          <Fact name="Where it is">
            {told ? hostOf(told.supabaseUrl) : away ? "Not known" : "…"}
          </Fact>
          <Fact name="From your server">
            {told
              ? told.reachable
                ? "Answers"
                : "Does not answer"
              : away
                ? "Your server is not reached"
                : "…"}
          </Fact>
          <Fact name="Its tables">
            {!told
              ? "…"
              : told.schemaVersion === null
                ? "Not known"
                : told.upToDate
                  ? `Version ${told.schemaVersion}, the newest`
                  : `Version ${told.schemaVersion} of ${told.latestSchemaVersion}`}
          </Fact>
          <Fact name="Kept up to date">
            {!told ? "…" : told.updates === "manual" ? "By you, by hand" : "By itself"}
          </Fact>
          <Fact name="The key to its keys">
            {!told ? "…" : told.appSecretSource === "env" ? "APP_SECRET" : "A file beside them"}
          </Fact>
          <Fact name="This device’s clock">{clockWords()}</Fact>
        </Facts>

        {d && d.errors.length > 0 && (
          <>
            <Part>What went wrong</Part>
            <ul className="[&>*+*]:border-t [&>*+*]:border-separator">
              {[...d.errors]
                .reverse()
                .slice(0, 5)
                .map((e, i) => (
                  <li key={`${e.at}:${i}`} className="py-2 text-[14px] leading-5">
                    {nameOf(e)}
                    <span className="block text-[13px] text-danger">
                      {clockOf(e.at)}, {e.error || (e.status ? `HTTP ${e.status}` : "no answer")}
                    </span>
                  </li>
                ))}
            </ul>
          </>
        )}
      </div>
      <Hands told={told} report={report} />
    </div>
  );
}

const Part = ({ children }: { children: ReactNode }) => (
  <h2 className="mb-2 mt-[22px] text-title3">{children}</h2>
);

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
function clockWords(): string {
  const off = Math.round((serverNow() - Date.now()) / 1000);
  return Math.abs(off) <= 2
    ? "As your server’s"
    : `${count(Math.abs(off))} s ${off < 0 ? "ahead" : "behind"}`;
}

function Dial({
  name,
  says,
  well,
  children,
}: {
  name: string;
  says: string;
  /** Left out: there is nothing to say of it yet. */
  well?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-separator py-3">
      <dt className="flex items-center gap-[7px] text-[13.5px] leading-[18px]">
        <span
          className={cx(
            "size-2 shrink-0 rounded-full",
            well === undefined ? "bg-fg-2" : well ? "bg-success" : "bg-danger",
          )}
          aria-hidden="true"
        />
        {name}
      </dt>
      <dd>
        <b className="mt-0.5 block text-[19px] font-semibold leading-[25px]">
          {well === undefined ? "…" : says}
        </b>
        <span className="block text-[13px] leading-[18px] text-fg-2 tnum">{children}</span>
      </dd>
    </div>
  );
}

/** How long the last requests took, oldest first. A slow one does not flatten the others. */
function Times({ recent }: { recent: RequestRecord[] }) {
  const height = (ms: number) => Math.max(8, Math.min(100, Math.sqrt(ms / 1200) * 100));
  const shown = recent.slice(-COLUMNS);
  return (
    <div
      className="flex h-[74px] items-end gap-[3px] border-b-[1.5px] border-fg"
      role="img"
      aria-label={`How long the last ${shown.length} requests took`}
    >
      {shown.map((r, i) => (
        <i
          key={`${r.at}:${i}`}
          className={cx("min-w-[3px] flex-1", went(r) ? "bg-accent" : "bg-danger")}
          style={{ height: `${went(r) ? height(r.ms) : 100}%` }}
        />
      ))}
    </div>
  );
}

/** The three things that can be done, and what came of them. */
function Hands({ told, report }: { told: Told | undefined; report: () => string }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<"test" | "tables" | null>(null);
  const [said, setSaid] = useState("");
  const [checks, setChecks] = useState<Check[]>([]);
  const [sql, setSql] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const read = () => client.invalidateQueries({ queryKey: KEY });
  const reason = (error: unknown) =>
    error instanceof ApiRequestError && error.code !== "network"
      ? error.message
      : "Your server can’t be reached.";

  const test = async () => {
    setBusy("test");
    setSaid("");
    setChecks([]);
    try {
      const { checks: found } = await api<{ checks: Check[] }>("/api/setup/connect", {
        body: { dryRun: true },
      });
      // One after the other, as they would be ticked off by hand.
      for (let n = 1; n <= found.length; n++) {
        setChecks(found.slice(0, n));
        await new Promise((r) => setTimeout(r, 140));
      }
      const wrong = found.find((c) => !c.ok);
      setSaid(wrong ? wrong.message : "All of it works.");
      await read();
    } catch (error) {
      setSaid(reason(error));
    }
    setBusy(null);
  };

  const update = async () => {
    setBusy("tables");
    setSaid("");
    setChecks([]);
    try {
      const res = await ask("/api/setup/migrate", { method: "POST", credentials: "same-origin" });
      const lines = (await res.text()).trim().split("\n");
      const result = JSON.parse(lines.at(-1) ?? "{}") as {
        ok?: boolean;
        method?: string;
        applied?: number[];
        error?: string;
      };
      const n = result.applied?.length ?? 0;
      if (result.ok)
        setSaid(
          n === 0
            ? "The tables were up to date already."
            : `${n === 1 ? "One change was" : `${n} changes were`} made to the tables.`,
        );
      else if (result.method === "manual")
        setSql(await ask("/api/setup/sql", { credentials: "same-origin" }).then((r) => r.text()));
      else setSaid(result.error ?? "The tables could not be updated.");
      await read();
    } catch {
      setSaid("Your server can’t be reached.");
    }
    setBusy(null);
  };

  const verify = async () => {
    setBusy("tables");
    try {
      const res = await api<{ ok: boolean; message: string }>("/api/setup/verify", {
        method: "POST",
      });
      setSaid(res.message);
      if (res.ok) setSql(null);
      await read();
    } catch (error) {
      setSaid(reason(error));
    }
    setBusy(null);
  };

  const copy = (text: string, then: () => void) =>
    void navigator.clipboard
      ?.writeText(text)
      .then(then, () => setSaid("Your browser did not let it be copied."));

  return (
    <>
      {told?.resetPasscodeEnv && (
        <p
          className="glass mt-3.5 rounded-list p-4 text-[14px] leading-5 text-warning"
          role="alert"
        >
          RESET_PASSCODE is still set. Take it out of the server’s environment, or your passcode is
          cleared the next time it starts.
        </p>
      )}
      {checks.length > 0 && (
        <ul className="glass mt-3.5 rounded-list px-4 py-1.5" aria-label="Checks">
          {checks.map((c) => (
            <Checked key={c.id + c.label} ok={c.ok} hint={c.ok ? undefined : c.hint}>
              {c.message}
            </Checked>
          ))}
        </ul>
      )}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5 max-[359px]:grid-cols-1">
        <Key waits={busy === "test"} disabled={busy === "tables"} onClick={() => void test()}>
          Test it
        </Key>
        <Key
          main={told ? !told.upToDate : false}
          className="!px-1.5"
          waits={busy === "tables" && sql === null}
          disabled={busy === "test"}
          onClick={() => void update()}
        >
          Update the tables
        </Key>
        <Key
          className="col-span-full"
          onClick={() => copy(report(), () => setSaid("The report is copied."))}
        >
          Copy a report
        </Key>
      </div>
      <Note live>
        {busy === "test"
          ? "Asking it."
          : busy === "tables"
            ? "Looking at the tables."
            : said || "There are no keys in the report."}
      </Note>

      <Sheet
        open={sql !== null}
        onOpenChange={(open) => !open && setSql(null)}
        title="Update them by hand"
        description="Your server has no way in to do it by itself. Run all of this in the SQL editor of your Supabase, then check again."
        width={560}
      >
        <TextArea
          label="The SQL"
          readOnly
          mono
          rows={10}
          value={sql ?? ""}
          className="max-h-[300px] resize-none text-[12px]"
          onFocus={(e) => e.currentTarget.select()}
        />
        <div className="mt-4 flex gap-2.5">
          <Key
            className="min-w-0 flex-1"
            onClick={() =>
              copy(sql ?? "", () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
            }
          >
            {copied ? "Copied" : "Copy it"}
          </Key>
          <Key
            main
            className="min-w-0 flex-1"
            waits={busy === "tables"}
            onClick={() => void verify()}
          >
            Check again
          </Key>
        </div>
        <p className="mt-3 text-[13.5px] leading-[19px] text-fg-2" role="status">
          {said}
        </p>
      </Sheet>
    </>
  );
}

/** One thing that was looked at: ticked off, or crossed. Setup has the same. */
export function Checked({
  ok,
  hint,
  children,
}: {
  ok: boolean;
  hint?: string;
  children: ReactNode;
}) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    play(mark.current, [{ transform: "scale(0.2)", opacity: 0 }, {}], { duration: 260 });
  }, []);
  return (
    <li className="flex min-h-[38px] items-start gap-2.5 py-[7px] text-[15px] leading-6">
      <span
        ref={mark}
        className={cx(
          "mt-px grid size-[22px] shrink-0 place-items-center rounded-full",
          ok ? "bg-success text-accent-ink" : "bg-danger-key text-white",
        )}
      >
        {ok ? <CheckIcon size={15} strokeWidth={2.8} /> : <XIcon size={14} strokeWidth={2.8} />}
      </span>
      <span className="min-w-0">
        <span className="sr-only">{ok ? "Done: " : "Not right: "}</span>
        {children}
        {hint && <span className="block text-[13.5px] leading-[18px] text-fg-2">{hint}</span>}
      </span>
    </li>
  );
}
