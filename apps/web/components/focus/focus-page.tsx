"use client";

import { GivesBack } from "@/components/ui/came-from";
import { here } from "@/lib/client/demo";
import { useUi } from "@/lib/client/ui-store";
import { isBlockingActive } from "@stellar/shared";
import { viewAt } from "@stellar/universe/modes";
import { setUniverseState } from "@stellar/universe/state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import {
  BellIcon,
  ExitFullscreenIcon,
  FullscreenIcon,
  SlidersIcon,
} from "@/components/ui/icons-more";
import { Page, PageHeader } from "@/components/ui/page";
import { SegmentedControl } from "@/components/ui/segmented";
import { useBack } from "@/lib/client/back";
import { type FocusCache, keys, queryClient } from "@/lib/client/cache";
import { timerAction } from "@/lib/client/data/focus";
import { focusStats } from "@/lib/client/data/focus-stats";
import { SAMPLE_BLOCKING, SAMPLE_FOCUS } from "@/lib/client/data/sample";
import { useCollection, useFocus, useWaiting } from "@/lib/client/data/hooks";
import { usePush } from "@/lib/client/use-push";
import { BlockingCard } from "./blocking";
import { FocusSettingsSheet } from "./settings-sheet";
import { FocusStats } from "./stats";
import { PhaseStrip, TimerControls, TimerFace } from "./timer";

const IOS_HINT =
  "On iPhone, add Stellar to your Home Screen first; notifications work from the installed app.";

const RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
] as const;

export function FocusPage() {
  const loaded = useFocus();
  const focus = loaded ?? SAMPLE_FOCUS;
  const blockLists = useCollection("sp_block_lists");
  const blockSites = useCollection("sp_block_list_sites");
  const log = useCollection("sp_focus_sessions");
  const stats = useQuery({ ...focusStats, enabled: loaded !== undefined });
  // Until all of it is known the page has its shape already, but nothing in it can be pressed.
  // The timer does not wait for its chart when counting it fails.
  const waiting = useWaiting(
    !loaded,
    blockLists.loading ||
      blockSites.loading ||
      log.loading ||
      (stats.isLoading && stats.failureCount === 0),
  );
  const { lists, sites } = waiting
    ? SAMPLE_BLOCKING
    : { lists: blockLists.rows, sites: blockSites.rows };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [range, setRange] = useState<"7" | "30">("7");
  const push = usePush();
  const overlay = useRef<HTMLDivElement>(null);
  const state = focus.state;

  // Space starts or pauses, unless a control or a dialog has the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(t.tagName) || t.isContentEditable)
      )
        return;
      // A sheet has the keyboard; the fullscreen timer (also a dialog) is ours.
      if (document.querySelector('[role="dialog"]:not([data-focus-fullscreen])')) return;
      if (useUi.getState().locked) return;
      // As it is now: a second press can be quicker than the page is drawn again.
      const s = queryClient.getQueryData<FocusCache>(keys.focus)?.state;
      if (!s) return;
      e.preventDefault();
      timerAction(s.status === "running" ? "pause" : s.status === "paused" ? "resume" : "start");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Home-screen shortcut "Start focus" opens here with ?start=1.
  const shortcutDone = useRef(false);
  useEffect(() => {
    if (
      shortcutDone.current ||
      !loaded ||
      new URLSearchParams(window.location.search).get("start") !== "1"
    )
      return;
    shortcutDone.current = true;
    window.history.replaceState(null, "", here("/focus"));
    if (loaded.state.status === "idle" || loaded.state.status === "awaiting") timerAction("start");
    else if (loaded.state.status === "paused") timerAction("resume");
  }, [loaded]);

  const exitFullscreen = useCallback(() => {
    setFullscreen(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  useBack(fullscreen, exitFullscreen);

  const enterFullscreen = useCallback(() => {
    setFullscreen(true);
    // The Fullscreen API is a bonus (not on iPhone); the overlay alone already hides everything else. The
    // whole page goes into it: the galaxy is not in the overlay, but behind it.
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  // The page, the navigation and the glass go; the galaxy moves behind the ring.
  useEffect(() => {
    if (!fullscreen) return;
    document.documentElement.dataset.fullscreen = "";
    setUniverseState({
      view: viewAt("focus", 0.5, 0.44, { ms: 1500, fill: 1.25, exposure: 0.85, pitch: 0.34 }),
    });
    return () => {
      delete document.documentElement.dataset.fullscreen;
      setUniverseState({ view: null });
    };
  }, [fullscreen]);

  useEffect(() => {
    if (!fullscreen) return;
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    overlay.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return exitFullscreen();
      // What is not to be seen is not to be reached either.
      if (e.key !== "Tab" || document.querySelector('[role="alertdialog"]')) return;
      const all = [...(overlay.current?.querySelectorAll<HTMLElement>("button:enabled") ?? [])];
      const at = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      all[(at + (e.shiftKey ? (at < 0 ? 0 : -1) : 1) + all.length) % all.length]?.focus();
    };
    document.addEventListener("fullscreenchange", onChange);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.removeEventListener("keydown", onKey);
    };
  }, [fullscreen, exitFullscreen]);

  const showBell =
    push.status?.support === "supported" &&
    !push.status.subscribed &&
    push.status.permission !== "denied";

  return (
    <Page className="sp-focus-page" waiting={waiting}>
      <PageHeader
        title="Focus"
        actions={
          <div className="sp-fade max-md:hidden">
            <SegmentedControl
              label="Chart range"
              fit="content"
              value={range}
              onChange={setRange}
              options={RANGES}
            />
          </div>
        }
      />

      <div
        inert={waiting}
        className="sp-focus grid grid-cols-1 gap-4 lg:grid-cols-[420px_minmax(0,1fr)] lg:items-start lg:gap-11"
        data-status={state.status}
        data-phase={state.phase}
        data-break={state.phase !== "focus" || undefined}
        data-blocking={isBlockingActive(state)}
        data-testid="focus"
      >
        <div className="min-w-0">
          <div className="sp-fade">
            <PhaseStrip state={state} settings={focus.settings} />
          </div>
          <div className="sp-stage flex flex-col items-center" data-arrive>
            <TimerFace
              state={state}
              settings={focus.settings}
              main
              className="mx-auto mb-6 mt-[26px]"
            />
            <TimerControls state={state} />
          </div>
          <div className="sp-fade mt-[30px]">
            <BlockingCard state={state} settings={focus.settings} lists={lists} sites={sites} />
            <div className="sp-on-sky mt-3 flex justify-center gap-2">
              <Chip icon={<SlidersIcon size={16} />} onClick={() => setSettingsOpen(true)}>
                Timer settings
              </Chip>
              <Chip icon={<FullscreenIcon size={16} />} onClick={enterFullscreen}>
                Fullscreen
              </Chip>
            </div>
            {showBell && (
              <Button
                variant="tinted"
                block
                className="sp-on-sky mt-3"
                icon={<BellIcon size={18} />}
                loading={push.busy}
                onClick={() => void push.toggle(true)}
              >
                Notify me when a phase ends
              </Button>
            )}
            {(showBell || push.status?.support === "needs-install") && (
              // In the app from the Home Screen that is done.
              <p className="sp-over-sky mt-3 text-center text-footnote text-fg-2 [@media(display-mode:standalone)]:hidden">
                {IOS_HINT}
              </p>
            )}
          </div>
        </div>
        <div className="sp-fade min-w-0 max-lg:mt-1.5">
          <FocusStats
            state={state}
            sessions={log.rows}
            days={range === "7" ? 7 : 30}
            waiting={waiting}
          />
        </div>
      </div>

      <FocusSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={focus.settings}
      />

      {fullscreen &&
        createPortal(
          <div
            ref={overlay}
            role="dialog"
            aria-modal="true"
            aria-label="Fullscreen timer"
            data-focus-fullscreen=""
            tabIndex={-1}
            data-break={state.phase !== "focus" || undefined}
            // Just the ring over the sky: the page steps out of the way (see `data-fullscreen`).
            className="sp-focus outline-none fixed inset-0 z-[55] flex flex-col items-center justify-center gap-10 animate-fade"
            style={{
              paddingTop: "var(--sat)",
              paddingBottom: "var(--sab)",
              paddingLeft: "var(--sal)",
              paddingRight: "var(--sar)",
            }}
            data-testid="focus-fullscreen"
          >
            <GivesBack />
            <IconButton
              label="Exit fullscreen"
              onClick={exitFullscreen}
              className="!absolute right-[max(20px,var(--sar))] top-[max(20px,calc(var(--sat)+var(--edge)))]"
            >
              <ExitFullscreenIcon size={20} />
            </IconButton>
            <TimerFace state={state} settings={focus.settings} />
            <TimerControls state={state} />
          </div>,
          document.body,
        )}
    </Page>
  );
}
