/**
 * The journeys, played: somebody uses the app and you watch. Nothing has to be touched. A
 * journey begins once, and everything in it follows from what came before, so the app is never
 * put back to an earlier page in the middle of it; between two journeys the sky has the screen
 * for a moment. A touch pauses it.
 */
import { bootWith } from "@/lib/client/demo-server";
import { here } from "@/lib/client/demo";
import { type Ghost, makeGhost } from "./ghost";
import { makeHands, Stopped } from "./hands";
import { chapters, type Journey, stepsOf } from "./journeys";
import { finish, isThere, start, stand, useStage } from "./runner";

const KEY = "sp-demo-film";
const SPEED = "sp-demo-speed";
/** How long what a step came to is looked at, unless the step says otherwise. */
const HOLD_MS = 1500;
const CHAPTER_MS = 2600;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Only the tests are in a hurry. */
const speed = (): number => Number(sessionStorage.getItem(SPEED)) || 1;

let showing: AbortController | null = null;
let ghost: Ghost | null = null;
let lock: WakeLockSentinel | null = null;
let goOn: (() => void)[] = [];

/** A phone that is not touched goes dark, unless it is asked not to. */
async function stayAwake(): Promise<void> {
  if (lock && !lock.released) return;
  lock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
}

const film = () => useStage.getState().film;
const say = (how: Partial<NonNullable<ReturnType<typeof film>>>) =>
  useStage.setState((s) => ({ film: s.film && { ...s.film, ...how } }));

/** Settles when the film may go on: not paused, and looked at. */
async function gate(): Promise<void> {
  while (document.hidden) await sleep(300);
  if (film()?.paused) await new Promise<void>((r) => goOn.push(r));
}

export function pauseFilm(paused: boolean): void {
  say({ paused });
  if (paused) return;
  const waiting = goOn;
  goOn = [];
  for (const go of waiting) go();
}

/** The sky alone, and what comes next. The journey's page is made ready behind it. */
async function chapter(journey: Journey, mine: AbortController): Promise<void> {
  say({ chapter: true, caption: "" });
  document.documentElement.dataset.chapter = "";
  await sleep(500 / speed());
  if (mine.signal.aborted) return;
  if (journey.boot) {
    // This one opens the app anew: the card is seen before that.
    await sleep(CHAPTER_MS / speed());
    if (!mine.signal.aborted) await leap(journey, 0, journey.boot, journey.at);
    return;
  }
  await Promise.all([stand(journey), sleep(CHAPTER_MS / speed())]);
}

/** Opens the app anew, and goes on there with step `step`. */
async function leap(
  journey: Journey,
  step: number,
  boot: NonNullable<Journey["boot"]>,
  at: string,
): Promise<never> {
  sessionStorage.setItem(KEY, JSON.stringify({ journey: journey.id, step, opened: true }));
  bootWith(boot);
  const to = here(at);
  if (window.location.pathname + window.location.search === to) window.location.reload();
  else window.location.assign(to);
  return new Promise(() => {});
}

async function roll(from: string, step = 0, opened = false): Promise<void> {
  const mine = new AbortController();
  showing?.abort();
  showing = mine;
  goOn = [];
  ghost ??= makeGhost(speed());
  useStage.setState({ scene: null, state: "playing" });
  const all = chapters();
  for (
    let n = Math.max(
      0,
      all.findIndex((j) => j.id === from),
    );
    n < all.length;
    n++
  ) {
    const journey = all[n]!;
    const steps = stepsOf(journey);
    useStage.setState({
      film: {
        journey: journey.id,
        step,
        of: steps.length,
        caption: "",
        paused: false,
        chapter: false,
      },
    });
    sessionStorage.setItem(KEY, JSON.stringify({ journey: journey.id, step }));
    void stayAwake();
    if (!isThere()) await leap(journey, step, journey.boot ?? { world: journey.world }, journey.at);
    if (step === 0 && !opened) {
      await chapter(journey, mine);
      if (mine.signal.aborted) return;
    }
    opened = false;
    if (!journey.dark || step > 0) delete document.documentElement.dataset.chapter;
    say({ chapter: false });
    const hands = makeHands(mine.signal, (overlay) => useStage.setState({ overlay }), {
      ghost,
      speed: speed(),
      gate,
    });
    try {
      await hands.wait(500);
      for (; step < steps.length; step++) {
        const now = steps[step]!;
        say({ step, caption: now.say });
        // A step that ends with the page itself is not begun again after it.
        // Any other way of opening the app anew begins the journey again.
        const next = now.leaves ? { step: step + 1, opened: true } : {};
        sessionStorage.setItem(KEY, JSON.stringify({ journey: journey.id, ...next }));
        if (now.leaves) bootWith(now.leaves);
        await hands.wait(now.before ?? 500);
        try {
          await now.go?.(hands);
        } catch (err) {
          if (err instanceof Stopped || mine.signal.aborted) return;
          console.error(`[demo] ${journey.id}, ${step + 1} (${now.say})`, err);
        }
        // The page is on its way out: what comes after it comes in the next one.
        if (now.leaves) await new Promise(() => {});
        await hands.wait(now.hold ?? HOLD_MS);
      }
    } catch {
      return; // It was stopped.
    }
    useStage.setState({ overlay: null });
    step = 0;
  }
  await end(mine);
}

async function end(mine: AbortController): Promise<void> {
  say({ chapter: true, caption: "", journey: "" });
  document.documentElement.dataset.chapter = "";
  await Promise.all([finish(), sleep(CHAPTER_MS / speed())]);
  if (!mine.signal.aborted) stopFilm();
}

/** From this journey to the last one, or all of them. */
export const playFilm = (from?: string): void => void roll(from ?? chapters()[0]!.id);

/** The journey after this one, or the one before it. */
export function skip(by: 1 | -1): void {
  const all = chapters();
  const at = all.findIndex((j) => j.id === film()?.journey);
  const next = all[at + by];
  if (next) void roll(next.id);
}

/** Leaves the app as it is right now, to be used by whoever stopped it. */
export function stopFilm(): void {
  showing?.abort();
  showing = null;
  goOn = [];
  ghost?.gone();
  ghost = null;
  sessionStorage.removeItem(KEY);
  delete document.documentElement.dataset.chapter;
  useStage.setState({ film: null, state: "shown" });
  void lock?.release().catch(() => {});
  lock = null;
}

/** When the demo opens. Some steps open the app anew, and the film goes on after that. */
export async function open(navigate: (path: string) => void): Promise<void> {
  let was: { journey?: string; step?: number; opened?: boolean } = {};
  try {
    was = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as typeof was;
  } catch {
    // ignored
  }
  await start(navigate, was.journey !== undefined);
  if (was.journey) await roll(was.journey, was.step, was.opened);
}
