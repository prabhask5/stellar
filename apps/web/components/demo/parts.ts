// What a journey is cut into, and how long each piece of it is. Nothing here touches a page.
import lengths from "./lengths.json";

/** Something that only one of the two has: it is done on the phone, or on a computer. */
export type Only = "phone" | "computer";
interface Told {
  part?: string;
  says: string;
  hold?: number;
  only?: Only;
}
export interface Part {
  name: string;
  /** The moments it has, by their place in the journey. */
  moments: number[];
}
export const isHere = (it: { only?: Only }, isWide: boolean): boolean =>
  !it.only || (it.only === "computer") === isWide;

/** The parts of a journey. What the other kind of device has is in none of them. */
export function partsOf(moments: Told[], isWide: boolean): Part[] {
  const parts: Part[] = [];
  moments.forEach((moment, i) => {
    // (Two may begin the same one: each kind of device its own way.)
    if (moment.part && moment.part !== parts.at(-1)?.name)
      parts.push({ name: moment.part, moments: [] });
    if (isHere(moment, isWide)) parts.at(-1)?.moments.push(i);
  });
  return parts.filter((each) => each.moments.length > 0);
}
export const partOf = (parts: Part[], moment: number): number => {
  const next = parts.findIndex((each) => (each.moments[0] as number) > moment);
  return (next < 0 ? parts.length : Math.max(1, next)) - 1;
};

/** Long enough to read it, before anything happens. */
export const readingTime = (words: string) => Math.min(3000, 700 + words.length * 26);
export const HOLD_MS = 2000;

type Lengths = Record<Only, Record<string, number[]>>;
/**
 * How long each moment of a journey takes, in milliseconds: as it was measured (`pnpm demo:lengths`),
 * and guessed for one that is newer than that.
 */
export const lengthsOf = (name: string, moments: Told[], isWide: boolean): number[] => {
  const measured = (lengths as Lengths)[isWide ? "computer" : "phone"][name];
  return moments.map((moment, i) =>
    isHere(moment, isWide)
      ? (measured?.[i] ?? readingTime(moment.says) + 1500 + (moment.hold ?? HOLD_MS))
      : 0,
  );
};

export interface Measure {
  /** Where each part ends, from 0 to 1. */
  ends: number[];
  /** How far a journey is when a moment has gone on for so long. It never runs into the next one. */
  far: (moment: number, ms: number) => number;
  /** How long the part has gone on by then. */
  into: (moment: number, ms: number) => number;
}
export function measure(parts: Part[], each: number[]): Measure {
  const before = (moment: number) => each.slice(0, moment).reduce((sum, ms) => sum + ms, 0);
  const all = before(each.length);
  return {
    ends: parts.map((_, i) => before(parts[i + 1]?.moments[0] ?? each.length) / all),
    far: (moment, ms) => (before(moment) + Math.min(ms, each[moment] ?? 0)) / all,
    into: (moment, ms) =>
      before(moment) - before(parts[partOf(parts, moment)]?.moments[0] ?? 0) + ms,
  };
}

/** Back, as a music player does it: only right after the beginning is it the one before. */
const EARLY_MS = 3000;
export const goesBack = (into: number) => into < EARLY_MS;
