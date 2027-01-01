// Plays the journeys. A journey is a list of moments that are done one after another, each by the hand
// and on the page there is. To get to a part in the middle, everything before it is really done, at once
// and under a card with the part's name; going back is the same, from the beginning.
import { flushSync } from "react-dom";
import { queryClient, keys, type FocusCache } from "@/lib/client/cache";
import { takeAnew } from "@/lib/client/anew";
import { isWide } from "@/lib/client/wide";
import { hold, isRushed, now as time, real, rush, wind } from "./clock";
import type { Browser } from "./extension";
import { type Ghost, makeGhost, quick } from "./ghost";
import { makeHands, Stopped } from "./hands";
import { type Hands, type Journey, JOURNEYS as ALL } from "./journeys";
import { minding } from "./keyboard";
import {
  goesBack,
  HOLD_MS,
  isHere,
  lengthsOf,
  type Measure,
  measure,
  type Part,
  partOf,
  partsOf,
  readingTime,
} from "./parts";
import { goTo, stand, well, wellAgain } from "./stand";

/** Those of this kind of device: what is only on a computer is not played on a phone. */
export const journeys = (): Journey[] => ALL.filter((each) => isHere(each, isWide()));

/** Where a journey is, for the tab when it is loaded again; and for a test, what went wrong in it. */
interface At {
  journey: number;
  moment: number;
  /** What could not be done, and how long each moment took. */
  missed: string[];
  took: number[];
}
const AT = "sp-demo-journey";
/** What a journey could not do and how long it took, once it has come to its end. */
const OVER = "sp-demo-over-";
/** How long each jump took, from the press to where it goes on. */
const JUMPS = "sp-demo-jumps";
/** Where the last one was stopped. */
const LEFT = "sp-demo-left";
export interface Left {
  journey: number;
  part: number;
}
const kept = <T>(key: string): T | null => {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
};
export const lastLeft = () => kept<Left>(LEFT);

/** The card lies there for so long at least: a part's name is read faster than a journey's. */
const PART_MS = 700;
const JOURNEY_MS = 1900;
/** The card is there, or gone (demo.css). */
const FADE_MS = 220;
const reallyRest = (ms: number) => new Promise<void>((done) => real.setTimeout(done, ms));

export interface Card {
  title: string;
  about: string;
}
export interface Playing {
  journey: number;
  moment: number;
  /** It stands still. */
  held: boolean;
  /** It is on its way somewhere, under a card. */
  going: boolean;
  card: Card | null;
  browser: Browser | null;
}

let playing: Playing | undefined;
let listeners: (() => void)[] = [];
let cuts: { parts: Part[]; measured: Measure } = {
  parts: [],
  measured: { ends: [], far: () => 0, into: () => 0 },
};
/** Ends the one that is on, in the middle of whatever its hand does. */
let mine = new AbortController();
/** When the moment that is on began, on the journey's own clock. */
let began = 0;
let goal: number | undefined;
let asked = { at: 0, card: 0 };
let unwind: (() => void) | undefined;
let ghost: Ghost | undefined;
let light: WakeLockSentinel | undefined;

const now = (change: Partial<Playing> | undefined) => {
  playing = change && ({ ...playing, ...change } as Playing);
  for (const each of listeners) each();
};
const cut = (journey: number) => {
  const { name, moments } = journeys()[journey] as Journey;
  const parts = partsOf(moments, isWide());
  cuts = { parts, measured: measure(parts, lengthsOf(name, moments, isWide())) };
};
const spent = () => (playing?.going ? 0 : (time() - began) / quick());

export const player = {
  /** Whoever wants to know when something about it has changed. */
  listen(to: () => void): () => void {
    listeners.push(to);
    return () => {
      listeners = listeners.filter((each) => each !== to);
    };
  },
  now: () => playing,
  parts: () => cuts.parts,
  ends: () => cuts.measured.ends,
  /** How far it is just now, from 0 to 1. */
  far: () => (playing ? cuts.measured.far(player.at(), spent()) : 0),
  /** The moment that is on, or that it is on its way to. */
  at: () => goal ?? playing?.moment ?? 0,
  part: () => partOf(cuts.parts, player.at()),
  /** Whether going back goes to the one before, and does not begin this one again. */
  isEarly: (what: "part" | "journey") => {
    if (!playing) return true;
    return (what === "part" || player.part() === 0) && goesBack(player.into());
  },
  into: () => (playing ? cuts.measured.into(player.at(), spent()) : 0),

  /** Begins one, from its beginning or from one of its parts. */
  start(journey: number, part = 0): void {
    sessionStorage.removeItem(LEFT);
    cut(journey);
    void begin(journey, part > 0 ? cuts.parts[part]?.moments[0] : undefined);
  },
  /** Goes to a part of this one. */
  goTo(part: number): void {
    const to = cuts.parts[part]?.moments[0];
    if (!playing || to === undefined) return;
    if (part === 0 || to <= playing.moment)
      return void begin(playing.journey, part === 0 ? undefined : to);
    // It is further on: what is between is done from here.
    asked = { at: real.now(), card: real.now() };
    const wasGoing = goal !== undefined;
    goal = to;
    hold(false);
    now({ going: true, held: false, card: cardOf(playing.journey, to) });
    if (wasGoing) return;
    const { signal } = mine;
    // Nothing is seen of it: the card is there first.
    void reallyRest(FADE_MS).then(() => !signal.aborted && goal !== undefined && rush(true));
  },
  back(what: "part" | "journey"): void {
    if (!playing) return;
    const by = player.isEarly(what) ? 1 : 0;
    if (what === "part") player.goTo(Math.max(0, player.part() - by));
    else player.start(Math.max(0, playing.journey - by));
  },
  on(what: "part" | "journey"): void {
    if (!playing) return;
    if (what === "part") player.goTo(Math.min(cuts.parts.length - 1, player.part() + 1));
    else if (playing.journey + 1 < journeys().length) player.start(playing.journey + 1);
  },
  /** Everything stands still, or goes on. */
  stand(is: boolean): void {
    if (!playing) return;
    if (!playing.going) hold(is);
    now({ held: is });
    void stayLight();
  },
  /** Ends it, and leaves one where one is. */
  stop(): void {
    if (!playing) return;
    const left: Left = { journey: playing.journey, part: player.part() };
    end();
    sessionStorage.setItem(LEFT, JSON.stringify(left));
  },
  /** Goes on with what was on when the tab was loaded again: from the beginning of its part. */
  resume(): void {
    const at = kept<At>(AT);
    if (!at || !journeys()[at.journey]) return;
    cut(at.journey);
    player.start(at.journey, partOf(cuts.parts, at.moment));
  },
  leave(): void {
    mine.abort();
    letTimeGo();
    playing = undefined;
  },
};

const cardOf = (journey: number, to: number | undefined): Card => {
  const all = journeys();
  const { name, about } = all[journey] as Journey;
  if (to === undefined) return { title: name, about: `${journey + 1} of ${all.length}\n${about}` };
  const part = partOf(cuts.parts, to);
  return {
    title: (cuts.parts[part] as Part).name,
    about: `Part ${part + 1} of ${cuts.parts.length}\n${name}`,
  };
};

/** The phone does not go dark while it is only looked at. */
async function stayLight(): Promise<void> {
  if (light && !light.released) return;
  light = await navigator.wakeLock?.request("screen").catch(() => undefined);
}

/** The browser's own clock is back, and the timer goes on by it. */
function letTimeGo(): void {
  const off = Date.now() - real.date();
  unwind?.();
  unwind = undefined;
  document.removeEventListener("click", noFile, true);
  const focus = queryClient.getQueryData<FocusCache>(keys.focus);
  const moved = (at: string | null) => at && new Date(Date.parse(at) - off).toISOString();
  if (focus && off)
    queryClient.setQueryData<FocusCache>(keys.focus, {
      ...focus,
      state: {
        ...focus.state,
        phase_started_at: moved(focus.state.phase_started_at),
        phase_ends_at: moved(focus.state.phase_ends_at),
      },
    });
}

/** Puts the journey's clock in, and whatever else is different while somebody only watches. */
/** A file is taken out as far as the message says. Safari would ask about it, over everything. */
const noFile = (e: Event): void => {
  if ((e.target as Element | null)?.closest?.("a[download]")) e.preventDefault();
};
/** A phone on its side asks to be turned, and nothing is seen of the journey: it waits. (It would not find its way
    either: so wide a page is laid out as a computer's.) */
const SIDE = matchMedia(
  "(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)",
);
let waitsForTurn = false;
function turned(): void {
  if (SIDE.matches ? !playing || playing.held : !waitsForTurn) return;
  waitsForTurn = SIDE.matches;
  player.stand(waitsForTurn);
}
function windUp(): void {
  if (unwind) return;
  document.addEventListener("click", noFile, true);
  SIDE.addEventListener("change", turned);
  const back = wind();
  const unmind = minding();
  // Safari lets a page copy only when a finger has pressed. (And what the owner has copied stays.)
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: () => Promise.resolve() },
    configurable: true,
  });
  // Where the app would load itself anew, the app is made anew and the page stays.
  takeAnew((path) => {
    well();
    if (path) goTo(path);
  });
  ghost ??= makeGhost();
  unwind = () => {
    SIDE.removeEventListener("change", turned);
    waitsForTurn = false;
    unmind();
    Reflect.deleteProperty(navigator, "clipboard");
    takeAnew(undefined);
    ghost?.gone();
    ghost = undefined;
    back();
  };
}

/** Opens a journey: a card with its name comes over the sky, and the app is made anew under it. */
async function begin(journey: number, to?: number): Promise<void> {
  mine.abort();
  mine = new AbortController();
  const { signal } = mine;
  const next = journeys()[journey] as Journey;
  goal = to ?? 0;
  cut(journey);
  hold(false);
  asked = { at: real.now(), card: real.now() };
  now({
    journey,
    moment: goal,
    held: false,
    going: true,
    card: cardOf(journey, to),
    browser: playing?.browser ?? null,
  });
  keepAt({ journey, moment: goal, missed: [], took: [] });
  void stayLight();
  await reallyRest(FADE_MS);
  if (signal.aborted) return;
  windUp();
  rush(true);
  now({ browser: null });
  await stand(next, () => !signal.aborted);
  if (!signal.aborted) await play(journey, signal);
}

const keepAt = (change: Partial<At>) =>
  sessionStorage.setItem(AT, JSON.stringify({ ...kept<At>(AT), ...change }));

async function play(journey: number, signal: AbortSignal): Promise<void> {
  const { name, moments, ready } = journeys()[journey] as Journey;
  const hands: Hands = makeHands(signal, ghost as Ghost, {
    browser: (browser) => now({ browser }),
  });
  const missed = (what: string, why: unknown) => {
    keepAt({ missed: [...(kept<At>(AT)?.missed ?? []), `${name}, "${what}": ${String(why)}`] });
    console.error(`[demo] ${name}, "${what}"`, why);
  };
  try {
    await hands.find({ css: "main" });
    await ready?.(hands);
  } catch (error) {
    if (error instanceof Stopped || signal.aborted) return;
    missed("its beginning", error);
  }
  try {
    for (const [at, moment] of moments.entries()) {
      if (!isHere(moment, isWide())) continue;
      if (goal !== undefined && at >= goal) {
        await arrive(signal, at);
        if (signal.aborted) return;
      }
      if (goal === undefined) began = time();
      flushSync(() => now({ moment: at }));
      keepAt({ moment: at });
      await hands.wait(moment.atOnce ? 0 : readingTime(moment.says));
      try {
        // On the way to a later part only what is left of it matters.
        await (goal === undefined ? moment.does : (moment.passed ?? moment.does))?.(hands);
      } catch (error) {
        if (error instanceof Stopped || signal.aborted) return;
        missed(moment.says, error);
      }
      await hands.wait(moment.hold ?? HOLD_MS);
      if (goal === undefined) {
        const took = kept<At>(AT)?.took ?? [];
        took[at] = Math.round(spent());
        keepAt({ took });
      }
    }
  } catch (error) {
    if (error instanceof Stopped) return;
    throw error;
  }
  if (goal !== undefined) await arrive(signal, moments.length - 1);
  if (signal.aborted) return;
  const { missed: not = [], took = [] } = kept<At>(AT) ?? {};
  const each = moments.map((_, i) => took[i] ?? 0);
  sessionStorage.setItem(`${OVER}${journey}`, JSON.stringify({ missed: not, took: each }));
  if (journey + 1 < journeys().length) return begin(journey + 1);
  end();
  window.dispatchEvent(new Event(ENDED));
}
/** The last journey has come to its end. */
export const ENDED = "sp-demo-ended";

/** It is where it was going: the card goes away, and it goes on from here as it is meant. */
async function arrive(signal: AbortSignal, moment: number): Promise<void> {
  const isBeginning = moment === firstOf();
  // Two frames, in which the page is drawn as it is by now and the sky is told of it.
  for (let i = 0; i < 2; i++) await new Promise((done) => real.frame(done));
  if (isRushed()) rush(false);
  if (!isBeginning)
    sessionStorage.setItem(
      JUMPS,
      JSON.stringify([
        ...(kept<object[]>(JUMPS) ?? []),
        {
          journey: playing?.journey,
          part: player.part() + 1,
          ms: Math.round(real.now() - asked.at),
        },
      ]),
    );
  const least = (isBeginning ? JOURNEY_MS : PART_MS) * Math.min(1, quick() * 2);
  await reallyRest(Math.max(0, least - (real.now() - asked.card)));
  if (signal.aborted) return;
  // Asked to go further meanwhile: the card has the new name already.
  if (goal !== undefined && goal > moment) return rush(true);
  goal = undefined;
  began = time();
  now({ moment, going: false, card: null });
  keepAt({ moment });
  if (playing?.held) hold(true);
  await reallyRest(FADE_MS);
}
const firstOf = () => cuts.parts[0]?.moments[0] ?? 0;

function end(): void {
  mine.abort();
  goal = undefined;
  hold(false);
  rush(false);
  letTimeGo();
  wellAgain();
  sessionStorage.removeItem(AT);
  sessionStorage.removeItem(LEFT);
  (document.activeElement as HTMLElement | null)?.blur();
  void light?.release().catch(() => {});
  light = undefined;
  now(undefined);
}
