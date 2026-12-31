"use client";

import type { Instance } from "@stellar/shared";
import { isDateStr, todayIn } from "@stellar/shared";
import { Orbiting } from "@stellar/ui-tokens/orbiting";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Choosing, type Refusal } from "@/components/auth/choosing";
import { Offer } from "@/components/auth/offer";
import { keepLock } from "@/components/auth/sign-in";
import { cx } from "@/components/ui/cx";
import { inputClass, TextArea } from "@/components/ui/field";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "@/components/ui/icons";
import { Key } from "@/components/ui/key";
import { SKY, useSkyView } from "@/components/universe/use-sky-view";
import { api, ApiRequestError } from "@/lib/client/api";
import { ask, here } from "@/lib/client/demo";
import { deviceKind, deviceName } from "@/lib/client/device";
import { loadLight } from "@/lib/client/light";
import { play, SOFT } from "@/lib/client/motion";
import { canHavePasskeys } from "@/lib/client/passkey";
import { warmVerifier } from "@/lib/client/verifier";
import { deviceZone, zones } from "@/lib/client/zones";

type FieldName = "url" | "anonKey" | "serviceRoleKey" | "databaseUrl";
interface SetupState {
  stage: "connect" | "database" | "passcode" | "complete";
  passcodeReset: boolean;
  resetPasscodeEnv: boolean;
  fromEnv: Record<"supabaseUrl" | "anonKey" | "serviceRoleKey" | "databaseUrl", boolean>;
  supabaseUrl: string | null;
}
interface Check {
  id: "url" | "auth" | "rest" | "service" | "live";
  ok: boolean;
  message: string;
  hint?: string;
}
type Typed = Record<FieldName, string>;
/** What is asked on the last page, as it stands there. */
interface Days {
  timezone: string;
  weekStart: "0" | "1";
  birthdate: string;
}

const why = (error: unknown): string =>
  error instanceof ApiRequestError && error.code !== "network"
    ? error.message
    : "Your server can’t be reached. Try again.";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Setting up, in three pages, on a server that has nothing in it yet. Nothing typed is lost on the way. */
export function SetupWizard() {
  const router = useRouter();
  const [state, setState] = useState<SetupState>();
  const [failed, setFailed] = useState("");
  const [step, setStep] = useState(0);
  const [offered, setOffered] = useState(false);
  const [typed, setTyped] = useState<Typed>({
    url: "",
    anonKey: "",
    serviceRoleKey: "",
    databaseUrl: "",
  });
  const [ready, setReady] = useState(false);
  const [days, setDays] = useState<Days>({ timezone: "UTC", weekStart: "1", birthdate: "" });
  /** The passcode that was chosen, for whoever comes back and chooses another. */
  const chosen = useRef<string>(undefined);

  const load = useCallback(async () => {
    setFailed("");
    setDays((d) => ({ ...d, timezone: deviceZone() }));
    try {
      const found = await api<SetupState>("/api/setup/state");
      if (found.stage === "complete") {
        // The last page can be come back to: it is all optional, and the owner is signed in.
        if (new URLSearchParams(window.location.search).get("step") !== "days")
          return window.location.replace(here("/"));
        setStep(2);
      } else if (found.stage === "passcode") {
        setReady(true);
        setStep(1);
      }
      setTyped((t) => ({ ...t, url: found.supabaseUrl ?? "" }));
      setState(found);
    } catch (error) {
      setFailed(why(error));
    }
  }, []);
  useEffect(() => {
    void load();
    warmVerifier();
  }, [load]);

  const go = (next: number) => {
    setOffered(false);
    setStep(next);
    const url = new URL(window.location.href);
    if (next === 2) url.searchParams.set("step", "days");
    else url.searchParams.delete("step");
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const enter = () => router.replace(here("/"));

  const choose = async (passcode: string): Promise<Refusal | undefined> => {
    const reset = state?.passcodeReset;
    try {
      if (chosen.current === undefined)
        await api("/api/setup/passcode", {
          body: {
            passcode,
            confirm: passcode,
            device: { name: deviceName(), kind: deviceKind() },
          },
        });
      else if (chosen.current !== passcode)
        await api("/api/v1/auth/passcode/change", {
          body: { current_passcode: chosen.current, new_passcode: passcode },
        });
      chosen.current = passcode;
      await keepLock(passcode, await api<Instance>("/api/v1/instance"));
    } catch (error) {
      return { said: why(error), ask: "fresh" };
    }
    if (canHavePasskeys()) setOffered(true);
    else if (reset) enter();
    else go(2);
    return undefined;
  };

  if (failed)
    return (
      <Frame at="failed" far>
        <div className="my-auto pb-[12dvh] md:pb-0">
          <Title about={failed}>Setup can’t start</Title>
          <Key main className="mt-4" onClick={() => void load()}>
            Try again
          </Key>
        </div>
      </Frame>
    );
  if (!state) return <Frame at="none" far />;

  if (step === 0)
    return (
      <Frame at="connect" far card step={0}>
        <Title about="Stellar keeps everything in your own Supabase.">
          Where does your universe live?
        </Title>
        <Connect
          state={state}
          typed={typed}
          onTyped={setTyped}
          ready={ready}
          onReady={() => {
            setReady(true);
            go(1);
          }}
        />
      </Frame>
    );
  if (step === 1 && offered)
    return (
      <Frame at="offer" narrow>
        <Offer onDone={() => (state.passcodeReset ? enter() : go(2))} />
      </Frame>
    );
  if (step === 1)
    return (
      <Frame at="passcode" narrow step={state.passcodeReset ? undefined : 1}>
        <Choosing
          first="fresh"
          sky
          words={{
            now: ["", ""],
            fresh: [
              state.passcodeReset ? "Choose a new passcode" : "Choose a passcode",
              "Six digits, or more. It opens Stellar on every device.",
            ],
            again: ["Once more", "So that it is the one you meant."],
          }}
          onChosen={choose}
        />
        {state.resetPasscodeEnv && (
          <p className="sp-over-sky mt-4 text-center text-[13.5px] leading-[19px] text-fg-2">
            Then take RESET_PASSCODE out of your server’s environment, or it is cleared again the
            next time it starts.
          </p>
        )}
        {!state.passcodeReset && (
          <div className="pt-5">
            <Back onPress={() => go(0)} />
          </div>
        )}
      </Frame>
    );
  return (
    <Frame at="days" step={2}>
      <AboutYourDays
        days={days}
        onDays={setDays}
        onBack={
          // Come back to later, the passcode is changed in Settings.
          chosen.current === undefined ? undefined : () => go(1)
        }
        onDone={enter}
      />
    </Frame>
  );
}

// ── the page ────────────────────────────────────────────────────────────────
function Frame({
  at,
  step,
  card,
  narrow,
  far,
  children,
}: {
  at: string;
  /** Which of the three it is. */
  step?: number;
  /** All of it is on one glass. */
  card?: boolean;
  narrow?: boolean;
  /** There is no database yet: the galaxy is far away. */
  far?: boolean;
  children?: ReactNode;
}) {
  const page = useRef<HTMLDivElement>(null);
  useSkyView(far ? SKY.far : SKY.nearer);
  useEffect(() => {
    let stop = () => {};
    void loadLight()
      .then((light) => (stop = light.startGlass()))
      .catch(() => {});
    return () => stop();
  }, []);
  // Every page comes up out of the sky like the first one did.
  useLayoutEffect(() => {
    play(page.current, [{ opacity: 0, transform: "translateY(26px) scale(0.97)" }, {}], {
      duration: 720,
      easing: SOFT,
    });
  }, [at]);
  return (
    <main className={cx("flex min-h-dvh flex-col items-center pb-safe pt-safe", !card && "sp-dim")}>
      <div
        ref={page}
        data-testid="setup"
        data-at={at}
        className={cx(
          "relative flex flex-1 flex-col",
          card
            ? "glass my-2 w-[calc(100%-20px)] flex-none rounded-[28px] px-[18px] pb-[18px] pt-4 md:my-auto md:w-[640px] md:px-7 md:pb-7 md:pt-6"
            : cx(
                "w-full px-5 pb-6 pt-2 md:my-auto md:flex-none md:py-10",
                narrow ? "md:w-[460px]" : "md:w-[680px]",
              ),
        )}
      >
        {step !== undefined && <Progress step={step} />}
        {children}
      </div>
    </main>
  );
}

function Progress({ step }: { step: number }) {
  return (
    <div className="mb-5">
      <p className="sp-over-sky flex justify-between text-[14px] font-semibold leading-5">
        <span>Setting up Stellar</span>
        <span>{step + 1} of 3</span>
      </p>
      <div
        className="mt-2 grid grid-cols-3 gap-1.5"
        role="progressbar"
        aria-label="Setting up"
        aria-valuemin={1}
        aria-valuemax={3}
        aria-valuenow={step + 1}
      >
        {[0, 1, 2].map((i) => (
          <i key={i} className={cx("h-[3px] rounded-full", i <= step ? "bg-accent" : "bg-track")} />
        ))}
      </div>
    </div>
  );
}

function Title({ children, about }: { children: string; about?: string }) {
  return (
    <header className="mb-4">
      <h1 className="sp-over-sky text-[32px] font-bold leading-[38px] tracking-[-0.02em]">
        {children}
      </h1>
      {about && <p className="sp-over-sky mt-2 text-[15px] leading-[21px] text-fg-2">{about}</p>}
    </header>
  );
}

const Back = ({ onPress }: { onPress: () => void }) => (
  <Key aria-label="Back" className="!w-14 !px-0" onClick={onPress}>
    <ChevronLeftIcon size={22} />
  </Key>
);

// ── 1. where it lives ───────────────────────────────────────────────────────
const TICKS = ["Reached it", "Both keys work", "Live updates are on", "Tables are ready"] as const;
type Tick = "done" | "skipped" | undefined;

function Connect({
  state,
  typed,
  onTyped,
  ready,
  onReady,
}: {
  state: SetupState;
  typed: Typed;
  onTyped: (change: (typed: Typed) => Typed) => void;
  /** It was all done before, and one has come back to it. */
  ready: boolean;
  onReady: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [ticks, setTicks] = useState<readonly Tick[]>(ready ? TICKS.map(() => "done") : []);
  const [tables, setTables] = useState("");
  const [sql, setSql] = useState<string | null>(null);
  const env = state.fromEnv;
  const saved = state.stage !== "connect";

  const put = (field: FieldName) => (value: string) => onTyped((t) => ({ ...t, [field]: value }));
  /** Ticks one off, and lets it be seen. */
  const tick = async (i: number, how: Tick = "done") => {
    setTicks((t) => TICKS.map((_, at) => (at === i ? how : t[at])));
    await wait(260);
  };

  const connect = async () => {
    if (busy) return;
    setBusy(true);
    setSaid("");
    setTicks([]);
    setTables("");
    try {
      const { ok, url, checks } = await api<{ ok: boolean; url: string | null; checks: Check[] }>(
        "/api/setup/connect",
        { body: typed },
      );
      if (url) put("url")(url);
      const passed = (id: Check["id"]) => checks.some((c) => c.id === id && c.ok);
      if (passed("url") && passed("auth")) await tick(0);
      if (!ok) {
        const wrong = checks.find((c) => !c.ok);
        setSaid([wrong?.message, wrong?.hint].filter(Boolean).join(" "));
        return setBusy(false);
      }
      await tick(1);
      await tick(2, passed("live") ? "done" : "skipped");
      const outcome = await makeTables((n, all) => setTables(`Making the tables, ${n} of ${all}`));
      setTables("");
      if (outcome !== "made") {
        if (outcome === "manual")
          setSql(await ask("/api/setup/sql", { credentials: "same-origin" }).then((r) => r.text()));
        else setSaid(outcome.said);
        return setBusy(false);
      }
      await tick(3);
      await wait(420);
      setBusy(false);
      onReady();
    } catch (error) {
      setTables("");
      setSaid(why(error));
      setBusy(false);
    }
  };

  const field = (name: FieldName, label: string, more: Partial<FieldProps> = {}) => (
    <Field
      name={name}
      label={label}
      value={typed[name]}
      typed={typed}
      onChange={put(name)}
      fixed={env[name === "url" ? "supabaseUrl" : name]}
      placeholder={saved && name !== "url" ? "Saved. Leave it empty to keep it." : undefined}
      {...more}
    />
  );

  /** What it begins with, and what it was called before: both kinds are taken. */
  const older = (placeholder: string): Partial<FieldProps> => (saved ? {} : { placeholder });

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void connect();
      }}
    >
      {field("url", "Supabase address", { placeholder: "https://database.example.com" })}
      {field("anonKey", "Publishable key", older("sb_publishable_… or the anon key"))}
      {field("serviceRoleKey", "Secret key", {
        secret: true,
        ...older("sb_secret_… or the service role key"),
      })}
      <details className="sp-details mb-4">
        <summary>
          <ChevronRightIcon size={15} strokeWidth={2.4} />
          The tables can’t be made with the keys alone?
        </summary>
        <div className="pt-3">
          {field("databaseUrl", "Postgres connection string", {
            secret: true,
            placeholder: "postgresql://postgres:password@host:5432/postgres",
          })}
        </div>
      </details>
      <ul className="mb-4" aria-label="Checks" data-testid="checks">
        {TICKS.map((name, i) => (
          <li
            key={name}
            data-ok={ticks[i] === "done" || undefined}
            className="flex min-h-[34px] items-center gap-3 text-[15px] leading-5"
          >
            <span
              className={cx(
                "relative grid size-[22px] shrink-0 place-items-center rounded-full border-2 [--sp-orbit-after:0s] [--sp-orbit-width:33px]",
                ticks[i]
                  ? "border-fg-2 text-success"
                  : busy && (i === 0 || ticks[i - 1])
                    ? "border-transparent text-transparent"
                    : "border-fg-2/60 text-transparent",
              )}
            >
              <CheckIcon size={13} strokeWidth={3} />
              {busy && !ticks[i] && (i === 0 || ticks[i - 1]) && <Orbiting />}
            </span>
            {ticks[i] === "skipped"
              ? "No live updates; Stellar asks instead"
              : i === 3 && tables
                ? tables
                : name}
          </li>
        ))}
      </ul>
      {sql !== null && <ByHand sql={sql} onDone={onReady} />}
      <p
        className={cx("text-[14px] leading-5 text-danger", said && "mb-3.5")}
        role="alert"
        data-testid="setup-said"
      >
        {said}
      </p>
      {sql === null && (
        <Key main type="submit" waits={busy}>
          Connect
        </Key>
      )}
    </form>
  );
}

interface FieldProps {
  name: FieldName;
  label: string;
  value: string;
  typed: Typed;
  onChange: (value: string) => void;
  /** Set by the server's environment: said, and not asked. */
  fixed: boolean;
  secret?: boolean;
  placeholder?: string;
}

/** A field that is looked at as it is left, and says in words what is wrong with it. */
function Field({ name, label, value, typed, onChange, fixed, secret, placeholder }: FieldProps) {
  const [found, setFound] = useState<{ ok: boolean | null; message: string }>();
  const looked = useRef("");
  const [asks, setAsks] = useState(false);
  const look = async () => {
    const now = value.trim();
    if (name === "databaseUrl") {
      const wrong = now !== "" && !/^postgres(ql)?:\/\//i.test(now);
      return setFound(wrong ? { ok: false, message: "It begins with postgresql://." } : undefined);
    }
    if (now === looked.current) return;
    looked.current = now;
    setFound(undefined);
    if (now === "") return;
    setAsks(true);
    try {
      const answer = await api<{ ok: boolean | null; message: string }>("/api/setup/check", {
        body: { ...typed, field: name },
      });
      // What is in it by now may be something else.
      if (looked.current !== now) return;
      setFound(answer);
      // What could not be told yet is looked at again when it is left again.
      if (answer.ok === null) looked.current = "";
    } catch {
      looked.current = "";
    } finally {
      if (looked.current === now || looked.current === "") setAsks(false);
    }
  };
  const id = `setup-${name}`;
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="mb-1.5 block text-[14px] font-semibold leading-5">
        {label}
      </label>
      <span className="relative block">
        <input
          id={id}
          name={name}
          // No password field: Safari would ask to save the key as the password of this address.
          type="text"
          value={fixed ? "Set by the server" : value}
          disabled={fixed}
          placeholder={placeholder}
          inputMode={name === "url" ? "url" : undefined}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          aria-invalid={found?.ok === false || undefined}
          aria-describedby={found?.message ? `${id}-said` : undefined}
          onChange={(e) => {
            onChange(e.target.value);
            if (found) setFound(undefined);
          }}
          onBlur={() => void look()}
          className={cx(
            inputClass,
            "!h-[52px] pr-11",
            secret && !fixed && "peer not-focus:text-transparent",
          )}
        />
        {/* Drawn over it: iOS takes whatever hides its own letters for a password as well, and asks
            to save it. In the field one sees what one puts in. */}
        {secret && !fixed && value && (
          <span
            aria-hidden="true"
            data-testid={`${id}-dots`}
            className="pointer-events-none absolute inset-y-0 left-[15px] right-11 grid items-center overflow-hidden whitespace-nowrap text-[17px] peer-focus:hidden"
          >
            {"•".repeat(Math.min(value.length, 80))}
          </span>
        )}
        {asks && !found && (
          <span className="absolute inset-y-0 right-1.5 w-9">
            <Orbiting />
          </span>
        )}
        {found?.ok && (
          <CheckIcon
            size={20}
            strokeWidth={2.2}
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-success"
          />
        )}
      </span>
      {found?.message && (
        <p
          id={`${id}-said`}
          role="alert"
          className="mt-1.5 text-[14px] leading-5 font-semibold text-danger"
        >
          {found.message}
        </p>
      )}
    </div>
  );
}

/** Has the server make its tables, and hears how far it is. */
async function makeTables(
  tell: (made: number, all: number) => void,
): Promise<"made" | "manual" | { said: string }> {
  const dropped = { said: "The connection was lost while the tables were made. Try again." };
  const res = await ask("/api/setup/migrate", { method: "POST", credentials: "same-origin" });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    return { said: body?.error?.message ?? "The tables could not be made. Try again." };
  }
  type Event =
    | { type: "plan"; migrations: unknown[] }
    | { type: "progress"; status: string; error?: string }
    | { type: "result"; ok: boolean; method: string; error?: string };
  let all = 0;
  let made = 0;
  let outcome: "made" | "manual" | { said: string } = dropped;
  const hear = (raw: string) => {
    if (!raw.trim()) return;
    const event = JSON.parse(raw) as Event;
    if (event.type === "plan") tell(0, (all = event.migrations.length));
    else if (event.type === "progress") {
      if (event.status === "done" || event.status === "skipped") tell(++made, all);
    } else
      outcome = event.ok
        ? "made"
        : event.method === "manual"
          ? "manual"
          : { said: event.error ?? "The tables could not be made." };
  };
  // It is streamed line by line where the browser gives the response as a stream; where it does
  // not (some WebKit paths), the whole answer is read at the end.
  const reader = res.body?.getReader?.();
  try {
    if (!reader) for (const line of (await res.text()).split("\n")) hear(line);
    else {
      const decoder = new TextDecoder();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
        const lines = rest.split("\n");
        rest = done ? "" : (lines.pop() ?? "");
        lines.forEach(hear);
        if (done) break;
      }
    }
  } catch {
    return dropped;
  }
  return outcome;
}

/** The server has no way in to make the tables itself: the owner runs the SQL, and it looks again. */
function ByHand({ sql, onDone }: { sql: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sql);
    } catch {
      (document.getElementById("setup-sql") as HTMLTextAreaElement | null)?.select();
      document.execCommand("copy");
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const verify = async () => {
    setBusy(true);
    setSaid("");
    try {
      const { ok, message } = await api<{ ok: boolean; message: string }>("/api/setup/verify", {
        method: "POST",
      });
      if (ok) return onDone();
      setSaid(message);
    } catch (error) {
      setSaid(why(error));
    }
    setBusy(false);
  };
  return (
    <div className="mb-1" data-testid="by-hand">
      <p className="mb-3 text-[15px] leading-[21px]">
        Stellar has no way in to make its tables by itself. Run all of this in the SQL editor of
        your Supabase, then check again. Or give it the connection string above.
      </p>
      <TextArea
        id="setup-sql"
        label="The SQL"
        readOnly
        mono
        value={sql}
        rows={6}
        className="max-h-[180px] resize-none text-[12px]"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <Key onClick={() => void copy()}>{copied ? "Copied" : "Copy it"}</Key>
        <Key main waits={busy} onClick={() => void verify()}>
          Check again
        </Key>
      </div>
      <p className="mt-2.5 text-[14px] leading-5 text-danger" role="alert">
        {said}
      </p>
    </div>
  );
}

// ── 3. about your days ──────────────────────────────────────────────────────
function AboutYourDays({
  days,
  onDays,
  onBack,
  onDone,
}: {
  days: Days;
  onDays: (days: Days) => void;
  onBack?: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const today = todayIn(days.timezone, Date.now());
  const save = async () => {
    if (busy) return;
    const { timezone, weekStart, birthdate } = days;
    if (birthdate && (!isDateStr(birthdate) || birthdate > today))
      return setSaid("That birthdate is not a day in the past.");
    setBusy(true);
    setSaid("");
    try {
      await api("/api/v1/settings", {
        method: "PUT",
        body: { timezone, week_start: Number(weekStart), birthdate: birthdate || null },
      });
      onDone();
    } catch (error) {
      setSaid(why(error));
      setBusy(false);
    }
  };
  return (
    <form
      className="flex flex-1 flex-col"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Title about="All of it is optional, and can change later.">About your days</Title>
      <Choice
        id="setup-zone"
        label="Time zone"
        value={days.timezone}
        shown={zones(days.timezone).find((z) => z.value === days.timezone)?.short}
        onChange={(timezone) => onDays({ ...days, timezone })}
        options={zones(days.timezone)}
      />
      <Choice
        id="setup-week"
        label="The week starts on"
        value={days.weekStart}
        onChange={(v) => onDays({ ...days, weekStart: v as Days["weekStart"] })}
        options={[
          { value: "1", label: "Monday" },
          { value: "0", label: "Sunday" },
        ]}
      />
      <div className="mb-3.5">
        <label
          htmlFor="setup-birthdate"
          className="sp-over-sky mb-1.5 block text-[14px] font-semibold leading-5"
        >
          Birthdate, for the Life bar
        </label>
        <span className="relative block">
          <input
            id="setup-birthdate"
            type="date"
            autoComplete="off"
            max={today}
            value={days.birthdate}
            onChange={(e) => onDays({ ...days, birthdate: e.target.value })}
            data-empty={days.birthdate === "" || undefined}
            className={cx(inputClass, "sp-date !h-[52px] [color-scheme:dark]")}
          />
          {days.birthdate === "" && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-[15px] flex items-center text-fg-2"
            >
              Not given
            </span>
          )}
        </span>
      </div>
      <section className="glass mt-3 rounded-list p-4 text-[14.5px] leading-5">
        <h2 className="text-[16px] font-semibold leading-[21px]">
          Two things to do on your server
        </h2>
        <p className="mt-1.5">
          Switch off sign-ups in Supabase:{" "}
          <code className="font-mono text-[13.5px]">GOTRUE_DISABLE_SIGNUP=true</code>
        </p>
        <p className="mt-2">
          Back up the <code className="font-mono text-[13.5px]">/data</code> folder. The key to your
          settings is in it.
        </p>
      </section>
      <p className="sp-over-sky min-h-5 py-2 text-[14px] leading-5 text-danger" role="alert">
        {said}
      </p>
      <div className="mt-auto flex gap-2.5">
        {onBack && <Back onPress={onBack} />}
        <Key main type="submit" className="min-w-0 flex-1" waits={busy}>
          Enter your universe
        </Key>
      </div>
    </form>
  );
}

function Choice({
  id,
  label,
  value,
  shown,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  shown?: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="sp-over-sky mb-1.5 block text-[14px] font-semibold leading-5">
        {label}
      </label>
      <span
        className={cx(
          inputClass,
          "relative flex !h-[52px] items-center justify-between has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent/60",
        )}
      >
        <span aria-hidden="true">{shown ?? options.find((o) => o.value === value)?.label}</span>
        <ChevronDownIcon size={18} aria-hidden="true" />
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}
