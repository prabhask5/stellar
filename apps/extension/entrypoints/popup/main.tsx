import { normalizeAppUrl } from "@stellar/shared/normalize";
import { isBlockingActive, phaseLabel } from "@stellar/shared/timer";
import { play, SPRING } from "@stellar/ui-tokens/motion";
import { NUCLEAR_BLADES } from "@stellar/ui-tokens/nuclear";
import { Orbiting } from "@stellar/ui-tokens/orbiting";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { browser } from "wxt/browser";
import { ApiError, findInstance, type InstanceInfo, passcodeLogin } from "../../lib/api.ts";
import { alwaysOf, localEndsAt } from "../../lib/blocking.ts";
import { clientFor } from "../../lib/client.ts";
import { Face } from "../../lib/face.tsx";
import { setConnection, setStatus } from "../../lib/storage.ts";
import type { Connection, LinkStatus, Snapshot } from "../../lib/types.ts";
import { send, useLink, useNow } from "../../lib/use-link.ts";
import "./style.css";

const BROWSER_NAME = import.meta.env.BROWSER === "firefox" ? "Firefox" : "Chrome";

function Icon({ d, fill, size = 20 }: { d: string; fill?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke={fill ? "none" : "currentColor"}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
function Gear() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
    </svg>
  );
}
const ICON = {
  back: "m14.5 5.5-6.5 6.5 6.5 6.5",
  play: "M8 5.5v13l10.5-6.5L8 5.5Z",
  pause: "M7 5.5h3.4v13H7zM13.6 5.5H17v13h-3.4z",
  stop: "M7 7h10v10H7z",
  skip: "M6.5 6v12l8.5-6-8.5-6ZM16.4 6h1.9v12h-1.9z",
};

// ── connect ─────────────────────────────────────────────────────────────────
/** What was typed, for whoever looks at the settings in between. */
let typed = "";
const cxWaits = (className: string, waits: boolean) =>
  waits ? `${className} sp-waits` : className;
function Connect({ reconnect }: { reconnect: Connection | null }) {
  const [url, setUrl] = useState(reconnect?.appUrl ?? typed);
  useEffect(() => void (typed = url), [url]);
  const [found, setFound] = useState<{ appUrl: string; instance: InstanceInfo } | null>(null);
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const find = async (value: string) => {
    setError(null);
    const normalized = normalizeAppUrl(value);
    if (!normalized.ok) return setError(normalized.message);
    setBusy(true);
    try {
      // Must be requested from this click. Chrome grants it at install; Firefox asks here.
      // Needed to reach your instance and Supabase, and to redirect blocked sites.
      const granted = await browser.permissions
        .request({ origins: ["<all_urls>"] })
        .catch(() => true);
      if (!granted)
        throw new ApiError(
          "forbidden",
          "Without site access the extension can't reach your planner or block sites. Try again and allow it.",
        );
      setFound(await findInstance(normalized.value));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  // Reconnecting after the session ended: the instance is already known.
  useEffect(() => {
    if (reconnect) void find(reconnect.appUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async (value: string) => {
    if (!found || busy || value.length < 6) return;
    setBusy(true);
    setError(null);
    try {
      const { session, deviceId } = await passcodeLogin(
        found.appUrl,
        value,
        `${BROWSER_NAME} extension`,
      );
      const connection: Connection = {
        appUrl: found.appUrl,
        supabaseUrl: found.instance.supabaseUrl as string,
        supabaseAnonKey: found.instance.supabaseAnonKey as string,
        userId: session.user_id,
        deviceId,
        connectedAt: Date.now(),
      };
      await setConnection(connection);
      const { error: sessionError } = await clientFor(connection).auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      });
      if (sessionError)
        throw new ApiError(
          "upstream_error",
          "Signed in, but the session could not be stored. Try again.",
        );
      await setStatus("connected");
      // The background takes it from here: subscribe to Realtime and fetch the current state.
      await send({ type: "connected" });
    } catch (err) {
      setPasscode("");
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  if (!found) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      if (!busy) void find(url);
    };
    return (
      <form className="find" onSubmit={submit}>
        <Beacon />
        <h1 className="title">Find your planner</h1>
        <p className="line">Its address, then your passcode. Once.</p>
        <label className="label" htmlFor="app-url">
          Address
        </label>
        <input
          id="app-url"
          className="field"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="planner.example.com"
          autoFocus
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="url"
        />
        <button
          type="submit"
          className={cxWaits("btn btn--primary btn--block find__go", busy)}
          aria-busy={busy || undefined}
          disabled={!url.trim()}
        >
          Connect
          {busy && <Orbiting />}
        </button>
        <p className="error" role="alert">
          {error}
        </p>
        {reconnect && <DisconnectButton disabled={busy} />}
      </form>
    );
  }

  const length = found.instance.passcode_length ?? null;
  const press = (key: string) => {
    if (busy) return;
    if (key === "back") return setPasscode((p) => p.slice(0, -1));
    if (passcode.length >= 12) return;
    setError(null);
    const next = passcode + key;
    setPasscode(next);
    if (next.length === length) void connect(next);
  };
  return (
    <div className="passcode">
      <h1 className="title">Enter your passcode</h1>
      <p className="line" role="status">
        Found your planner at {new URL(found.appUrl).host}
      </p>
      <div
        className="passcode__dots"
        role="status"
        aria-label={`${passcode.length} digits entered`}
      >
        {Array.from({ length: Math.max(length ?? 6, passcode.length) }, (_, i) => (
          <i
            key={i}
            className="sp-passcode-dot"
            data-looks={busy || undefined}
            data-on={i < passcode.length || undefined}
            style={{ animationDelay: `${i * 45}ms` }}
          />
        ))}
      </div>
      <PasscodeKeys onPress={press} onSubmit={() => void connect(passcode)} disabled={busy} />
      <p className="error" role="alert">
        {error}
      </p>
      <div className="grow" />
      {/* Its last digit sends a passcode whose length is known. */}
      {length === null && (
        <button
          type="button"
          className={cxWaits("btn btn--primary btn--block", busy)}
          aria-busy={busy || undefined}
          disabled={passcode.length < 6}
          onClick={() => void connect(passcode)}
        >
          Connect
          {busy && <Orbiting />}
        </button>
      )}
      {reconnect ? (
        <DisconnectButton disabled={busy} />
      ) : (
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => (setFound(null), setPasscode(""), setError(null))}
        >
          Use a different address
        </button>
      )}
    </div>
  );
}

/** A planet looking for its sun. */
function Beacon() {
  return (
    <svg className="beacon" width="150" height="150" viewBox="-75 -75 150 150" aria-hidden="true">
      <ellipse
        rx="66"
        ry="26"
        fill="none"
        stroke="var(--sp-lilac)"
        strokeOpacity=".45"
        strokeWidth="1.5"
        strokeDasharray="1 7"
        strokeLinecap="round"
        transform="rotate(-20)"
      />
      <circle r="22" fill="var(--sp-accent)" />
      <circle className="beacon__light" r="38" fill="var(--sp-accent)" opacity=".12" />
      <circle cx="62" cy="-22" r="6" fill="var(--sp-rose)" />
    </svg>
  );
}

/** A way out when the passcode cannot be entered (wrong instance, passcode forgotten): unlink and start over. */
function DisconnectButton({ disabled }: { disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={busy ? "quiet sp-waits" : "quiet"}
      disabled={disabled}
      aria-busy={busy || undefined}
      onClick={() => {
        if (busy) return;
        setBusy(true);
        void send({ type: "disconnect" })
          .catch(() => undefined)
          .then(() => setBusy(false));
      }}
    >
      Disconnect this browser
      {busy && <Orbiting />}
    </button>
  );
}

function PasscodeKeys({
  onPress,
  onSubmit,
  disabled,
}: {
  onPress: (key: string) => void;
  onSubmit: () => void;
  disabled: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) onPress(e.key);
      else if (e.key === "Backspace") onPress("back");
      else if (e.key === "Enter") onSubmit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="keypad" aria-label="Keypad">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => (
        <button
          key={k}
          type="button"
          className="key sp-key"
          disabled={disabled}
          onClick={() => onPress(k)}
        >
          {k}
        </button>
      ))}
      <span />
      <button type="button" className="key sp-key" disabled={disabled} onClick={() => onPress("0")}>
        0
      </button>
      <button
        type="button"
        className="key key--plain"
        disabled={disabled}
        aria-label="Delete"
        onClick={() => onPress("back")}
      >
        Delete
      </button>
    </div>
  );
}

// ── timer ───────────────────────────────────────────────────────────────────
const STATUS_TEXT: Record<LinkStatus, string> = {
  connected: "Synced",
  offline: "Offline",
  needs_passcode: "Passcode needed",
  disconnected: "Not connected",
};

type Action = "start" | "pause" | "resume" | "skip" | "end";

function Timer({
  snapshot,
  connection,
  status,
}: {
  snapshot: Snapshot;
  connection: Connection;
  status: LinkStatus;
}) {
  const now = useNow(250, localEndsAt(snapshot));
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { state, settings, blocking } = snapshot;
  const counts = {
    focus: blocking.counts?.focus ?? blocking.patterns.length,
    nuclear: blocking.counts?.nuclear ?? 0,
  };
  // The signal is back, or the timer went on anyway: what was said is over.
  useEffect(() => {
    const over = () => setError(null);
    over();
    window.addEventListener("online", over);
    return () => window.removeEventListener("online", over);
  }, [state.version, status]);

  const act = async (action: Action) => {
    if (busy) return;
    setBusy(action);
    setError(null);
    const result = await send<{ ok: boolean; error: string | null }>({
      type: "timer",
      action,
    }).catch(() => ({ ok: false, error: "failed" }));
    if (!result.ok)
      setError(
        result.error === "offline"
          ? "You're offline, so your planner didn't hear that. Try again when you're back."
          : result.error === "version_conflict"
            ? null
            : "That didn't go through. Try again.",
      );
    setBusy(null);
  };

  const main =
    state.status === "running" ? "pause" : state.status === "paused" ? "resume" : "start";
  const mainLabel =
    main === "pause"
      ? "Pause"
      : main === "resume"
        ? "Resume"
        : state.status === "awaiting"
          ? `Start ${phaseLabel(state.phase).toLowerCase()}`
          : "Start focus";
  const idle = state.status === "idle";
  // With no connection it can be over before anybody has said so.
  const over = state.status === "running" && (localEndsAt(snapshot) ?? Infinity) <= now;
  const active = isBlockingActive(state) && !over;
  const onBreak = state.phase !== "focus";
  const caption =
    state.status === "paused"
      ? "Paused"
      : state.status !== "running"
        ? "Ready when you are"
        : onBreak
          ? alwaysOf(snapshot).length
            ? "Focus sites are open"
            : "Everything is open"
          : `Round ${state.round} of ${settings.rounds_before_long}`;

  return (
    <div className="timer sp-focus" data-break={onBreak || undefined}>
      <Face
        snapshot={snapshot}
        now={now}
        size={250}
        eyebrow={phaseLabel(state.phase)}
        caption={caption}
      />
      <div className="controls">
        <Control
          label="End session"
          waits={busy === "end"}
          disabled={idle}
          onClick={() => void act("end")}
        >
          <Icon d={ICON.stop} fill size={21} />
        </Control>
        <Control label={mainLabel} main waits={busy === main} onClick={() => void act(main)}>
          <Icon d={main === "pause" ? ICON.pause : ICON.play} fill size={30} />
        </Control>
        <Control
          label="Skip phase"
          waits={busy === "skip"}
          disabled={idle}
          onClick={() => void act("skip")}
        >
          <Icon d={ICON.skip} fill size={21} />
        </Control>
      </div>
      {error && (
        <p className="error error--center" role="alert">
          {error}
        </p>
      )}
      <div className="lists">
        <BlockList
          name="Focus block list"
          tone={blocking.patterns.length || !counts.focus ? (onBreak ? "break" : "focus") : "off"}
          count={counts.focus}
          on={blocking.patterns.length > 0}
          now={
            active
              ? "blocked now"
              : (onBreak && !idle) || over
                ? "open for now"
                : "blocked while you focus"
          }
        >
          <Icon
            d="M12 9.5v4l2.5 1.5M9.5 2.75h5M12 6a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15Z"
            size={24}
          />
        </BlockList>
        <BlockList
          name="Nuclear block list"
          tone={alwaysOf(snapshot).length || !counts.nuclear ? "nuclear" : "off"}
          count={counts.nuclear}
          on={alwaysOf(snapshot).length > 0}
          now="blocked all the time"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.1"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="1.7" />
            <path d={NUCLEAR_BLADES} />
          </svg>
        </BlockList>
      </div>
      <div className="foot">
        <span className="foot__status" role="status">
          <span
            className={
              status === "connected"
                ? "dot dot--live"
                : status === "offline"
                  ? "dot dot--warn"
                  : "dot"
            }
            aria-hidden="true"
          />
          {STATUS_TEXT[status]}
        </span>
        <a href={`${connection.appUrl}/focus`} target="_blank" rel="noreferrer">
          Open Stellar
        </a>
      </div>
    </div>
  );
}

/** One of the two lists, and what is true of its sites now. They are changed in the planner. */
function BlockList({
  name,
  tone,
  count,
  on,
  now,
  children,
}: {
  name: string;
  tone: "focus" | "break" | "nuclear" | "off";
  count: number;
  on: boolean;
  now: string;
  children: ReactNode;
}) {
  return (
    <section className="list glass" data-tone={tone} aria-label={name}>
      {children}
      <div>
        <h2>{name}</h2>
        <p>
          {count === 0
            ? "No sites yet"
            : `${count} ${count === 1 ? "site" : "sites"}, ${on ? now : "switched off"}`}
        </p>
      </div>
    </section>
  );
}

/** Start, pause and resume are one button; it gives as it changes. */
function Control({
  label,
  main,
  waits,
  disabled,
  onClick,
  children,
}: {
  label: string;
  main?: boolean;
  /** It was pressed, and the answer is not there yet. */
  waits: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const last = useRef(label);
  useLayoutEffect(() => {
    if (last.current === label) return;
    last.current = label;
    play(ref.current, [{ transform: "scale(0.86)" }, { transform: "none" }], {
      duration: 520,
      easing: SPRING,
    });
  }, [label]);
  return (
    <button
      ref={ref}
      type="button"
      className={`sp-ctl${main ? " sp-ctl--play" : ""}${waits ? " sp-waits" : ""}`}
      aria-busy={waits || undefined}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      {waits && <Orbiting />}
    </button>
  );
}

function Settings({
  connection,
  status,
  onBack,
}: {
  connection: Connection | null;
  status: LinkStatus;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const rows: [string, string][] = connection
    ? [
        ["Planner", connection.appUrl],
        ["Status", STATUS_TEXT[status]],
        [
          "Connected",
          new Date(connection.connectedAt).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
        ],
      ]
    : [["Status", STATUS_TEXT[status]]];
  rows.push(["Version", browser.runtime.getManifest().version]);
  return (
    <div className="settings">
      <h1 className="title">Settings</h1>
      <dl className="card glass rows">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="small">
        {connection
          ? "Disconnecting removes the session and the block from this browser. Everything you made stays in your planner."
          : "Once connected, the timer here is the one in your planner, and the sites on your two block lists stay closed."}
      </p>
      <div className="grow" />
      {connection && (
        <button
          type="button"
          className={`btn btn--danger btn--block${busy ? " sp-waits" : ""}`}
          aria-busy={busy || undefined}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            await send({ type: "disconnect" }).catch(() => undefined);
            onBack();
          }}
        >
          Disconnect
          {busy && <Orbiting />}
        </button>
      )}
    </div>
  );
}

function Popup() {
  const { loaded, connection, snapshot, status } = useLink();
  const [view, setView] = useState<"main" | "settings">("main");

  useEffect(() => {
    void send({ type: "resync" }).catch(() => undefined);
  }, []);

  if (!loaded) return <div className="popup" />;
  const linked = connection !== null && status !== "disconnected" && status !== "needs_passcode";

  return (
    <main className="popup">
      <div className="sp-nebula" aria-hidden="true">
        <i />
      </div>
      <header className="bar">
        {view === "settings" ? (
          <button
            type="button"
            className="gear gear--back"
            aria-label="Back"
            onClick={() => setView("main")}
          >
            <Icon d={ICON.back} />
          </button>
        ) : (
          <>
            <span className="bar__name">Stellar Focus</span>
            <button
              type="button"
              className="gear"
              aria-label="Settings"
              onClick={() => setView("settings")}
            >
              <Gear />
            </button>
          </>
        )}
      </header>
      {view === "settings" ? (
        <Settings
          connection={linked ? connection : null}
          status={status}
          onBack={() => setView("main")}
        />
      ) : !linked || !connection ? (
        <Connect reconnect={status === "needs_passcode" ? connection : null} key={status} />
      ) : snapshot ? (
        <Timer snapshot={snapshot} connection={connection} status={status} />
      ) : (
        <p className="line waiting" role="status">
          Fetching your timer
        </p>
      )}
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Popup />);
