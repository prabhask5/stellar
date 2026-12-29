// The clock of a journey. Held, everything on the page stands still where it is, in the middle of a
// movement too, and goes on from there: what a finger on a film does. Rushed, what has to be waited for
// is over at once: that is how a journey is taken to a part in the middle of it. It is put in the place
// of the browser's own only while a journey plays.
import { setUniverseState } from "@stellar/universe/state";

interface Waiting {
  run: () => void;
  /** When it is due, on this clock. */
  due: number;
  real: number;
}
/** The browser's own, for what goes on while everything else is held. */
export const real = {
  now: performance.now.bind(performance),
  setTimeout: window.setTimeout.bind(window),
  clearTimeout: window.clearTimeout.bind(window),
  frame: window.requestAnimationFrame.bind(window),
  cancel: window.cancelAnimationFrame.bind(window),
  date: Date.now.bind(Date),
};
/** What this clock said when it was last set, when that was, and how fast it goes since. */
let said = real.now();
let since = said;
let rate = 1;
let stopped: number | undefined;
let nth = 1_000_000;
const timers = new Map<number, Waiting>();
const frames = new Map<number, FrameRequestCallback>();
const paused = new Set<Animation>();
let watch: ReturnType<typeof setInterval> | undefined;
/** The time of day when the clock was put in, and what it said itself. */
let day: { date: number; at: number } | undefined;

/** The time of the journey. */
export const now = () => stopped ?? said + (real.now() - since) * rate;
const set = (to: number) => {
  said = to;
  since = real.now();
};
const arm = (id: number) => {
  const timer = timers.get(id);
  if (!timer || stopped !== undefined) return;
  real.clearTimeout(timer.real);
  timer.real = real.setTimeout(
    () => {
      timers.delete(id);
      timer.run();
    },
    Math.max(0, (timer.due - now()) / rate),
  );
};
const armAll = () => {
  for (const id of timers.keys()) arm(id);
};

/** What moves on the page, and in the extension's pages that stand in it. */
const animations = (): Animation[] => [
  ...document.getAnimations(),
  ...[...document.querySelectorAll("iframe")].flatMap(
    (each) => each.contentDocument?.getAnimations() ?? [],
  ),
];
/** What lies over the page is not the page's: the bar, and the name a jump is made under. */
const isOver = (each: Animation) =>
  (each.effect as KeyframeEffect | null)?.target?.closest(".demo-bar, .demo-pane, .demo-card") !=
  null;
const still = () => {
  for (const each of animations())
    if (each.playState === "running" && !isOver(each)) {
      each.pause();
      paused.add(each);
    }
};

/** Everything stands still, or goes on. What the bar of the journey itself does is not held. */
export function hold(is: boolean): void {
  if (is === (stopped !== undefined)) return;
  setUniverseState({ held: is ? "still" : false });
  if (is) {
    stopped = now();
    for (const { real: id } of timers.values()) real.clearTimeout(id);
    still();
    // What an answer starts meanwhile stands still as well.
    watch = setInterval(still, 30);
    return;
  }
  clearInterval(watch);
  set(stopped as number);
  stopped = undefined;
  for (const each of paused) if (each.playState === "paused") each.play();
  paused.clear();
  armAll();
  const late = [...frames];
  frames.clear();
  for (const [id, run] of late) frame(run, id);
}

/** So many times as fast, so that no wait is one. What is really worked out takes as long as it does. */
const RUSH = 60;
let hurrying: ReturnType<typeof setInterval> | undefined;
const hurry = () => {
  for (const each of animations())
    if (!isOver(each) && each.effect?.getComputedTiming().endTime !== Infinity) each.finish();
};
export const isRushed = () => rate !== 1;
export function rush(is: boolean): void {
  if (is === isRushed()) return;
  set(now());
  rate = is ? RUSH : 1;
  // The sky takes nothing up of what nobody sees.
  setUniverseState({ held: is ? "unseen" : false });
  armAll();
  clearInterval(hurrying);
  if (!is) return;
  hurry();
  hurrying = setInterval(hurry, 8);
}

function frame(run: FrameRequestCallback, id = ++nth): number {
  if (stopped !== undefined) frames.set(id, run);
  else real.frame(() => (stopped !== undefined ? frames.set(id, run) : run(now())));
  return id;
}

/** Puts this clock in the place of the browser's. Gives what puts that one back. */
export function wind(): () => void {
  const page = window as unknown as Record<string, unknown>;
  page.setTimeout = (run: (...with_: unknown[]) => void, ms = 0, ...with_: unknown[]) => {
    const id = ++nth;
    timers.set(id, { run: () => run(...with_), due: now() + ms, real: 0 });
    arm(id);
    return id;
  };
  page.clearTimeout = (id: number) => {
    const timer = timers.get(id);
    real.clearTimeout(timer?.real ?? id);
    timers.delete(id);
  };
  page.requestAnimationFrame = (run: FrameRequestCallback) => frame(run);
  page.cancelAnimationFrame = (id: number) => (frames.delete(id), real.cancel(id));
  performance.now = now;
  // The time of day stands still with everything else: the timer goes by it.
  day = { date: real.date(), at: now() };
  Date.now = () => Math.round((day?.date ?? 0) + now() - (day?.at ?? 0));
  return () => {
    hold(false);
    rush(false);
    Object.assign(page, {
      setTimeout: real.setTimeout,
      clearTimeout: real.clearTimeout,
      requestAnimationFrame: real.frame,
      cancelAnimationFrame: real.cancel,
    });
    performance.now = real.now;
    Date.now = real.date;
    day = undefined;
  };
}
