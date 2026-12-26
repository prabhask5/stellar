/** Plays the scenes of the demo, one at a time, each from the same beginning. */
import { create } from "zustand";
import { bootWith, begin, change, reset, seed } from "@/lib/client/demo-server";
import { applyLook } from "@/lib/client/demo-look";
import { here } from "@/lib/client/demo";
import { forgetPlayed } from "@/lib/client/prefs";
import { useSync } from "@/lib/client/sync-store";
import { useToasts } from "@/lib/client/toast";
import { useUi } from "@/lib/client/ui-store";
import { makeHands, Stopped } from "./hands";
import type { Overlay } from "./overlays";
import { fits, type Scene, SCENES } from "./scenes";

interface Stage {
  scene: Scene | null;
  state: "playing" | "shown" | "failed";
  overlay: Overlay | null;
  /** The scenes play one after the other (film.ts). */
  film: boolean;
}
export const useStage = create<Stage>(() => ({
  scene: null,
  state: "shown",
  overlay: null,
  film: false,
}));

const KEY = "sp-demo-scene";
export const remember = (id: string | null, opening = false) => {
  if (id === null) sessionStorage.removeItem(KEY);
  else sessionStorage.setItem(KEY, JSON.stringify({ id, opening }));
};

let running: AbortController | null = null;
let push: (path: string) => void = () => {};
/** Whether the page these controls are on is still there. */
let there = false;
export const isThere = () => there;

const frame = () => new Promise((r) => setTimeout(r, 60));

/** Closes whatever is open and takes back whatever the last scene has set. */
async function clear(): Promise<void> {
  running?.abort();
  useStage.setState({ overlay: null });
  useUi.setState({ locked: false, commandOpen: false, openRow: null, lingering: new Set() });
  // Ends a flight, a page that has stepped aside, and a menu.
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  for (let i = 0; i < 8; i++) {
    const open = document.querySelectorAll('[role="dialog"], [role="menu"]');
    if (!open.length) break;
    open[open.length - 1]!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await new Promise((r) => setTimeout(r, 160));
  }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  forgetPlayed();
  useSync.setState({
    online: true,
    pending: 0,
    waiting: new Set(),
    realtime: "connected",
    devices: 3,
    fresh: false,
    lost: false,
  });
  await frame();
  useToasts.setState({ toasts: [] });
}

async function perform(scene: Scene): Promise<void> {
  running?.abort();
  const mine = (running = new AbortController());
  const film = () => useStage.getState().film;
  const hands = makeHands(mine.signal, (overlay) => useStage.setState({ overlay }), film);
  useStage.setState({ scene, state: "playing" });
  try {
    const at = new URL(here(scene.at), window.location.href).pathname;
    await hands.until(() => window.location.pathname === at, 15_000);
    await hands.find({ css: "main" });
    await hands.wait(350);
    // Time to read what it is.
    if (film()) await hands.wait(scene.note ? 1500 : 450);
    if (fits(scene)) await scene.play?.(hands);
    if (!mine.signal.aborted) useStage.setState({ state: "shown" });
  } catch (err) {
    if (err instanceof Stopped || mine.signal.aborted) return;
    console.error(`[demo] ${scene.id}`, err);
    useStage.setState({ state: "failed" });
  }
}

export async function show(scene: Scene): Promise<void> {
  if (scene.boot) {
    bootWith(scene.boot);
    remember(scene.id, true);
    running?.abort();
    const to = here(scene.at);
    if (window.location.pathname + window.location.search === to) window.location.reload();
    else window.location.assign(to);
    // This page is on its way out: nothing comes after.
    return new Promise(() => {});
  }
  remember(scene.id);
  useStage.setState({ scene, state: "playing" });
  await clear();
  reset(scene.world);
  const url = new URL(here(scene.at), window.location.href);
  const moving = url.pathname !== window.location.pathname;
  window.scrollTo({ top: 0, behavior: "instant" });
  if (moving || url.search !== window.location.search) push(url.pathname + url.search);
  // The page that is left would show its shape in dust before it goes.
  if (moving) await waitFor(url.pathname);
  seed();
  useUi.setState((s) => ({ take: s.take + 1 }));
  // Whether notifications are on is asked again when the app is looked at again.
  document.dispatchEvent(new Event("visibilitychange"));
  await perform(scene);
}

async function waitFor(path: string): Promise<void> {
  for (let i = 0; i < 200 && window.location.pathname !== path; i++) await frame();
}

export const step = (by: 1 | -1): void => {
  const at = SCENES.findIndex((s) => s.id === useStage.getState().scene?.id);
  const next = SCENES[(at + by + SCENES.length) % SCENES.length];
  if (next) void show(next);
};

/** Back to the demo as it is by itself. */
export async function finish(): Promise<void> {
  remember(null);
  useStage.setState({ scene: null, state: "shown" });
  await clear();
  reset();
  change({});
  const path = window.location.pathname;
  if (path === here("/lock") || path === here("/setup") || path === here("/nowhere"))
    push(here("/"));
  else {
    seed();
    useUi.setState((s) => ({ take: s.take + 1 }));
  }
}

/** When the demo opens: the scene it was opened for, or the one that was on. */
export async function start(navigate: (path: string) => void): Promise<Scene | null> {
  push = navigate;
  there = true;
  applyLook();
  let was: { id?: string; opening?: boolean } = {};
  try {
    was = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as typeof was;
  } catch {
    // ignored
  }
  begin();
  const scene = SCENES.find((s) => s.id === was.id);
  if (!scene) return null;
  if (was.opening) {
    remember(scene.id);
    await perform(scene);
  } else useStage.setState({ scene, state: "shown" });
  return scene;
}

export const stop = (): void => {
  there = false;
  running?.abort();
};
