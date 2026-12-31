"use client";

/**
 * The universe layer for the web app: one container, mounted once behind the interface. It
 * creates the host when the app is signed in, tells it which page is showing, and marks the
 * document once the first galaxy frame is up so the CSS starfield can step back.
 *
 * This file and everything it imports is a lazy chunk; nothing here is in a route's
 * initial JavaScript.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cosmicLog, emitCosmic } from "./bus.ts";
import { createUniverseHost, type EnginePath, type UniverseHost } from "./host.ts";
import { type PageView, REACH_MS, type Screen, viewFor } from "./modes.ts";
import {
  getUniverseState,
  onSkyPanes,
  onUniverseState,
  setSkyDrawn,
  setSkyHeading,
  setSkyPlace,
  type UniverseAppState,
} from "./state.ts";

/** How long the canvas takes to fade in over the CSS starfield. */
const FADE_IN_MS = 400;

/**
 * How far the film is with which the app opens: "night" lies over the whole page, and there is time for
 * the galaxy to start; "on" is all that moves.
 */
const filmNow = () => document.documentElement.dataset.film;
const onFilm = (changed: () => void) => {
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributeFilter: ["data-film"] });
  return () => watch.disconnect();
};

/** The viewport as the camera rules want it, read from the layout so it follows every breakpoint. */
function screenNow(pathname: string): Screen {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const nav = document.querySelector("[data-universe-nav]")?.getBoundingClientRect();
  const ring =
    pathname === "/focus"
      ? document.querySelector("[data-universe-ring]")?.getBoundingClientRect()
      : undefined;
  return {
    width,
    height,
    nav: nav && nav.height > nav.width ? nav.width : 0,
    ...(ring && ring.width > 0
      ? {
          ring: {
            x: (ring.left + ring.width / 2) / width,
            y: (ring.top + window.scrollY + ring.height / 2) / height,
          },
        }
      : {}),
  };
}

function viewNow(state: UniverseAppState): PageView {
  if (state.view) return state.view;
  return viewFor(state.pathname, screenNow(state.pathname), state.reach);
}

interface Hook {
  events: () => readonly string[];
  emit?: typeof emitCosmic;
  /** From the idle moment the app started loading the universe to its first galaxy frame. */
  firstFrameMs?: number;
  probe?: () => ReturnType<UniverseHost["probe"]>;
}

export interface UniverseLayerProps {
  workerUrl: string;
  /** `performance.now()` when the app began loading this layer, to time the first frame from. */
  startedAt?: number;
}

export default function UniverseLayer({ workerUrl, startedAt }: UniverseLayerProps) {
  const state = useSyncExternalStore(onUniverseState, getUniverseState, getUniverseState);
  const filmed = useSyncExternalStore(onFilm, filmNow, () => undefined) === "on";
  const container = useRef<HTMLDivElement>(null);
  const host = useRef<UniverseHost | null>(null);
  const [ready, setReady] = useState<{ path: EnginePath; unseen: boolean } | null>(null);
  const { active, pathname, setting, focusing, reach, view, devices, surroundings, held } = state;

  // One host for as long as the app is signed in. It never remounts on navigation.
  useEffect(() => {
    const el = container.current;
    if (!active || !el) return;
    const now = getUniverseState();
    let settle: ReturnType<typeof setTimeout> | null = null;
    const hook = ((window as Window & { __stellarUniverse?: Hook }).__stellarUniverse ??= {
      events: cosmicLog,
    });
    const created = createUniverseHost({
      container: el,
      workerUrl,
      page: viewNow(now),
      setting: now.setting,
      focusing: now.focusing,
      devices: now.devices,
      surroundings: now.surroundings,
      onPlace: setSkyPlace,
      onReady: (info) => {
        document.documentElement.dataset.tier = info.tier;
        setReady({ path: info.path, unseen: filmNow() === "night" });
        setSkyDrawn(true);
        hook.firstFrameMs ??= performance.now() - (startedAt ?? performance.now());
        // The starfield stays until the canvas has faded in over it. Unseen, it need not.
        settle = setTimeout(
          () => {
            document.documentElement.dataset.sky = "3d";
          },
          filmNow() === "night" ? 0 : FADE_IN_MS + 50,
        );
      },
      onQuality: (tier) => {
        document.documentElement.dataset.tier = tier;
      },
      onFrost: (on) => {
        document.documentElement.toggleAttribute("data-frost", on);
      },
      onFailed: () => {
        setReady(null);
        setSkyDrawn(false);
        document.documentElement.dataset.sky = "css";
      },
    });
    host.current = created;
    onSkyPanes(created.setPanes);
    hook.emit = emitCosmic;
    hook.probe = () => created.probe();
    return () => {
      if (settle) clearTimeout(settle);
      onSkyPanes(null);
      created.destroy();
      host.current = null;
      document.documentElement.removeAttribute("data-frost");
      delete hook.probe;
      setReady(null);
      setSkyDrawn(false);
      document.documentElement.dataset.sky = "css";
    };
  }, [active, workerUrl, startedAt]);

  // Which page is showing, and where its free spot is. The layout of a page that was just
  // navigated to is only measurable once it is there.
  const lastReach = useRef(reach);
  useEffect(() => {
    if (!active) return;
    const far = lastReach.current !== reach;
    lastReach.current = reach;
    let frame = requestAnimationFrame(() => {
      const view = viewNow(getUniverseState());
      if (!host.current) return;
      const next = far ? { ...view, ms: REACH_MS } : view;
      host.current.setPage(next);
      setSkyHeading((next.shiftX + 1) / 2, (1 - next.shiftY) / 2, next.ms);
    });
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        host.current?.setPage({ ...viewNow(getUniverseState()), ms: 0 }),
      );
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [active, pathname, reach, view, ready]);

  useEffect(() => {
    host.current?.setDevices(devices);
  }, [devices, ready]);

  useEffect(() => {
    host.current?.setSurroundings(surroundings);
  }, [surroundings, ready]);

  useEffect(() => {
    host.current?.setQuality(setting);
  }, [setting, ready]);

  useEffect(() => {
    host.current?.setFocusing(focusing);
  }, [focusing, ready]);

  // During the film it stands: two that draw on one graphics card make each other late.
  useEffect(() => {
    if (ready) host.current?.hold(held || (filmed && "still"));
  }, [held, filmed, ready]);

  return (
    <div
      ref={container}
      className="sp-universe"
      aria-hidden="true"
      data-ready={ready !== null}
      data-mode={pathname === "/" && view === null ? "interactive" : "live"}
      data-path={ready?.path}
      style={{ opacity: ready ? 1 : 0, transitionDuration: `${ready?.unseen ? 0 : FADE_IN_MS}ms` }}
    />
  );
}
