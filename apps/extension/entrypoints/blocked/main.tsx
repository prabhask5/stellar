import { phaseLabel } from "@stellar/shared/timer";
import { play } from "@stellar/ui-tokens/motion";
import { emitCosmic } from "@stellar/universe/bus";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { alwaysOf, covers, decide, localEndsAt } from "../../lib/blocking.ts";
import { Face } from "../../lib/face.tsx";
import { parseBlockedLocation } from "../../lib/rules.ts";
import type { Snapshot } from "../../lib/types.ts";
import { send, useLink, useNow } from "../../lib/use-link.ts";
import "./style.css";

// The page answers at once; the galaxy comes when it can.
const Sky = lazy(() => import("../../lib/sky.tsx").then((m) => ({ default: m.Sky })));

/** How long the light of the end is watched before the page that was wanted opens. */
const BACK_AFTER_MS = 2800;
/** A page opened by itself a moment ago and closed again is not opened by itself once more. */
const AGAIN_MS = 15_000;

/** The timer as it stands once the focus phase has run out here and nobody has said so yet. */
function next(snapshot: Snapshot, now: number): Snapshot {
  const { state, settings } = snapshot;
  if (state.status !== "running" || state.phase !== "focus") return snapshot;
  // Still running: the site was taken off its list, and the phase goes on.
  if ((localEndsAt(snapshot) ?? 0) > now) return snapshot;
  const long = state.round % Math.max(1, settings.rounds_before_long) === 0;
  return {
    ...snapshot,
    state: { ...state, status: "awaiting", phase: long ? "long_break" : "short_break" },
  };
}

/** Goes back to the page that was wanted, as soon as somebody is looking. */
function useWayBack(target: string | null, open: boolean): void {
  useEffect(() => {
    if (!open || !target) return;
    const key = `back:${target}`;
    if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < AGAIN_MS) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(() => {
        // The rules are taken away by the background; it has done so once it answers.
        void send({ type: "resync" })
          .catch(() => undefined)
          .then(() => {
            sessionStorage.setItem(key, String(Date.now()));
            window.location.replace(target);
          });
      }, BACK_AFTER_MS);
    };
    go();
    document.addEventListener("visibilitychange", go);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", go);
    };
  }, [target, open]);
}

/**
 * What stands in the timer's place for a site that has no end to wait for: a black hole in the middle
 * of the galaxy. It draws itself in once the site is taken off the list.
 */
function BlackHole() {
  const gas = (
    <div className="hole__gas">
      <i />
    </div>
  );
  return (
    <div className="hole" aria-hidden="true">
      <i className="hole__glow" />
      <div className="hole__back">{gas}</div>
      <i className="hole__lens" />
      <i className="hole__disc" />
      <div className="hole__front">
        <div className="hole__near">{gas}</div>
      </div>
      <i className="hole__star" />
    </div>
  );
}

/**
 * Shown instead of a blocked site. There is deliberately no way to unlock it here. A site on the
 * focus list opens when the focus phase ends (pausing does not count), from any device; one on the
 * nuclear list when it is taken off, or the list is switched off, in the planner. Then the light
 * bursts past the edge, and the page that was wanted opens.
 */
function Blocked() {
  const { loaded, connection, snapshot, status } = useLink();
  const now = useNow(250, snapshot ? localEndsAt(snapshot) : null);
  const { site, target } = useMemo(
    () => parseBlockedLocation(window.location.search, window.location.hash),
    [],
  );
  const ring = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  // Ask the background for fresh state when the page opens and when it regains focus.
  useEffect(() => {
    const refresh = () => void send({ type: "resync" }).catch(() => undefined);
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  const decision = decide(snapshot, now);
  // The page that was wanted says it best: the rule that sent it here may be of the other list.
  const host = target ? new URL(target).hostname : site;
  const closed = decision.block && (host === "" || covers(decision.patterns, host));
  const nuclear = closed && host !== "" && covers(alwaysOf(snapshot), host);
  useWayBack(target, loaded && !closed);

  // The moment it opens, seen from here.
  const was = useRef(false);
  /** It was closed by the nuclear list, so there is a black hole here to go. */
  const [hole, setHole] = useState(false);
  if (nuclear && !hole) setHole(true);
  // Off that list and still closed: the timer takes its place.
  if (closed && !nuclear && hole) setHole(false);
  useEffect(() => {
    if (!loaded) return;
    if (was.current && !closed) {
      emitCosmic({ type: "focus_completed" });
      play(
        ring.current?.querySelector(".halo"),
        [
          { transform: "scale(1)", opacity: 1 },
          { transform: "scale(3.2)", opacity: 0 },
        ],
        1500,
      );
      play(
        title.current,
        [
          { opacity: 0, filter: "blur(10px)", transform: "scale(1.1)" },
          { opacity: 1, filter: "none", transform: "none" },
        ],
        800,
      );
    }
    was.current = closed;
  }, [loaded, closed]);

  if (!loaded) return null;

  const state = snapshot?.state;
  const over = snapshot ? next(snapshot, now) : null;
  const after = over !== null && over.state.phase !== "focus";
  const live = closed || (over?.state.phase === "focus" && over.state.status !== "idle");
  const paused = state?.status === "paused";
  return (
    <>
      <Suspense>
        <Sky behind={ring} />
      </Suspense>
      <main
        className="blocked sp-focus"
        data-open={!closed || undefined}
        data-tone={nuclear ? "nuclear" : undefined}
      >
        <div ref={ring}>
          {hole ? (
            <BlackHole />
          ) : live && snapshot && state ? (
            <Face
              snapshot={snapshot}
              now={now}
              eyebrow={`Focus · Round ${state.round} of ${snapshot.settings.rounds_before_long}`}
              caption={paused ? "paused" : "remaining"}
            />
          ) : (
            over && (
              <Face
                snapshot={over}
                now={now}
                done
                eyebrow={after ? "Focus done" : phaseLabel(over.state.phase)}
                caption={
                  !after
                    ? "Open"
                    : over.settings.short_break_min === 5 && over.state.phase === "short_break"
                      ? "Take five"
                      : "Take a break"
                }
              />
            )
          )}
        </div>
        <h1 ref={title}>
          {nuclear ? "This orbit stays closed." : closed ? "This orbit is closed." : "Open again."}
        </h1>
        {nuclear ? (
          <p className="blocked__line">
            {alwaysOf(snapshot).find((p) => covers([p], host)) ?? host} is on your Nuclear block
            list.
          </p>
        ) : closed ? (
          <p className="blocked__line">
            {site || "This site"} is blocked until your focus phase ends.
            {paused ? " The timer is paused, and the block stays on." : ""}
          </p>
        ) : (
          <p className="blocked__line">
            {target ? (
              <>
                Taking you back to{" "}
                <a href={target} rel="noreferrer">
                  {site || new URL(target).hostname}
                </a>
                .
              </>
            ) : (
              "Your sites are open."
            )}
          </p>
        )}
        <p className="blocked__foot">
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
          {!connection
            ? "Not connected"
            : status === "offline"
              ? state?.status === "running"
                ? "Offline. The timer runs on."
                : "Offline"
              : status === "connected"
                ? "Synced with your planner"
                : "Signed out. Open Stellar Focus to sign in again."}
        </p>
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Blocked />);
