/**
 * The scenes one after the other, with nobody touching anything: a film of the whole app. It
 * leaves out what this screen does not have, gives each scene time to be seen, and goes slowly
 * down whatever is longer than the screen. A touch stops it, and it goes on from there.
 */
import { bootWith } from "@/lib/client/demo-server";
import { here } from "@/lib/client/demo";
import { toast } from "@/lib/client/toast";
import { finish, isThere, remember, show, start, useStage } from "./runner";
import { fits, GROUPS, type Scene, SCENES } from "./scenes";

const KEY = "sp-demo-film";
/** How long a finished scene stays, by its group. The sky takes longer than a sheet. */
const HOLD: Record<string, number> = {
  "What you do": 2800,
  "Your other devices": 2600,
  "By hand": 1300,
  "Waiting for data": 1700,
  Focus: 1600,
  Connection: 2200,
  Messages: 2000,
  Extension: 1500,
};
const HOLD_MS = 1100;
/** What may be longer than the screen, and is not shown further down by a scene of its own. */
const LONG = /^(page|setup|sheet|empty|focus-(settings|stats)|block)/;
const PIXELS_A_SECOND = 620;

const groupOf = new Map(GROUPS.flatMap((g) => g.scenes.map((s) => [s.id, g.name] as const)));

/** The showing that is on. Another number, and that one is over. */
let reel = 0;
let lock: WakeLockSentinel | null = null;

/** A phone that is not touched goes dark, unless it is asked not to. */
async function stayAwake(): Promise<void> {
  if (lock && !lock.released) return;
  lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const seen = async () => {
  while (document.hidden) await sleep(300);
};

/** Until what moves for a while has come to rest. What never stops is not waited for. */
async function rest(on: () => boolean): Promise<void> {
  for (let i = 0; i < 12 && on(); i++) {
    const moving = document.getAnimations().some((a) => {
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
      return a.playState === "running" && Number.isFinite(end) && end < 10_000;
    });
    if (!moving) return;
    await sleep(100);
  }
}

/** What scrolls: the inside of the sheet on top, or the page. */
function scroller(): Element | null {
  const sheet = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  if (!sheet) return document.scrollingElement;
  return (
    [sheet, ...sheet.querySelectorAll("*")].find(
      (el) =>
        el.scrollHeight > el.clientHeight + 40 &&
        /auto|scroll/.test(getComputedStyle(el).overflowY) &&
        // Not the wheel of a time, which would be set by it.
        !el.closest('[data-testid="time-wheel"]'),
    ) ?? null
  );
}
async function goDown(on: () => boolean): Promise<void> {
  const el = scroller();
  if (!el) return;
  const from = el.scrollTop;
  const way = el.scrollHeight - el.clientHeight - from;
  if (way < 40) return;
  const ms = Math.min(9000, 500 + (way / PIXELS_A_SECOND) * 1000);
  const began = performance.now();
  for (let t = 0; t < 1 && on();) {
    await new Promise(requestAnimationFrame);
    t = Math.min(1, (performance.now() - began) / ms);
    el.scrollTo({ top: from + way * t * t * (3 - 2 * t), behavior: "instant" });
  }
  await sleep(700);
}

/** Opens the app anew at a scene: the last one took the whole page with it. */
async function leap(scene: Scene): Promise<never> {
  bootWith(scene.boot ?? { world: scene.world });
  remember(scene.id, true);
  window.location.assign(here(scene.at));
  return new Promise(() => {});
}

async function roll(at: number, shown = false): Promise<void> {
  const mine = ++reel;
  const on = () => mine === reel;
  useStage.setState({ film: true });
  sessionStorage.setItem(KEY, "1");
  for (const scene of SCENES.slice(at)) {
    if (!shown) {
      if (!fits(scene)) continue;
      await seen();
      void stayAwake();
      if (!on()) return;
      if (!isThere()) await leap(scene);
      await show(scene);
    }
    shown = false;
    if (on()) await sleep(scene.hold ?? HOLD[groupOf.get(scene.id)!] ?? HOLD_MS);
    if (on()) await rest(on);
    if (on() && LONG.test(scene.id)) await goDown(on);
    if (!on()) return;
  }
  stopFilm();
  await finish();
  toast("That was everything.");
}

/** From this scene to the last one, or all of it. */
export const playFilm = (from?: Scene): void =>
  void roll(from ? Math.max(0, SCENES.indexOf(from)) : 0);

export function stopFilm(): void {
  reel++;
  sessionStorage.removeItem(KEY);
  useStage.setState({ film: false });
  void lock?.release().catch(() => {});
  lock = null;
}

/** When the demo opens. Some scenes open the app anew, and the film goes on after that. */
export async function open(navigate: (path: string) => void): Promise<void> {
  const on = sessionStorage.getItem(KEY) !== null;
  useStage.setState({ film: on });
  const mine = reel;
  const scene = await start(navigate);
  // Unless it was stopped meanwhile, whatever has begun since.
  if (on && scene && mine === reel) await roll(SCENES.indexOf(scene), true);
}
