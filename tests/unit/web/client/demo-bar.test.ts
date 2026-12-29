// The demo's journeys as they are told, and their bar: how a journey is cut, how far it is, and how its
// line bends.
import { beforeAll, describe, expect, it } from "vitest";
import type { Journey } from "@web/components/demo/journeys";
import lengths from "@web/components/demo/lengths.json";
import { boxAt, farAt, partAt, pieces, type Shape } from "@web/components/demo/line";
import { goesBack, isHere, measure, partOf, partsOf } from "@web/components/demo/parts";

const MOMENTS: Parameters<typeof partsOf>[0] = [
  { part: "One", says: "a" },
  { says: "b" },
  { part: "Two", says: "c", only: "phone" },
  { part: "Three", says: "d" },
  { says: "e", only: "phone" },
];

describe("the parts of a journey", () => {
  it("begin where a moment names one, and are the moments up to the next", () => {
    expect(partsOf(MOMENTS, false)).toEqual([
      { name: "One", moments: [0, 1] },
      { name: "Two", moments: [2] },
      { name: "Three", moments: [3, 4] },
    ]);
  });

  it("have nothing on a computer of what only a phone has", () => {
    expect(partsOf(MOMENTS, true)).toEqual([
      { name: "One", moments: [0, 1] },
      { name: "Three", moments: [3] },
    ]);
  });

  it("are found by a moment", () => {
    const parts = partsOf(MOMENTS, false);
    expect([0, 1, 2, 3, 4].map((at) => partOf(parts, at))).toEqual([0, 0, 1, 2, 2]);
  });

  it("are as long on the line as they take, which fills with the time", () => {
    const { ends, far, into } = measure(partsOf(MOMENTS, false), [1000, 1000, 2000, 5000, 1000]);
    expect(ends).toEqual([0.2, 0.4, 1]);
    expect(far(0, 500)).toBe(0.05);
    expect(far(3, 2500)).toBe(0.65);
    // One that takes longer than it did when it was measured waits at its end.
    expect(far(3, 9000)).toBe(0.9);
    expect(into(1, 500)).toBe(1500);
    expect(into(3, 500)).toBe(500);
  });

  it("go back to the one before only right after their beginning, as in a music player", () => {
    expect([0, 2999, 3000, 60_000].map(goesBack)).toEqual([true, true, false, false]);
  });
});

describe("the journeys as they are", () => {
  let journeys: Journey[] = [];
  beforeAll(async () => {
    ({ JOURNEYS: journeys } = await import("@web/components/demo/journeys"));
  });
  const SIZES = ["phone", "computer"] as const;

  it.each(SIZES)("have four to eight parts each on a %s, with names of their own", (size) => {
    const isWide = size === "computer";
    const here = journeys.filter((each) => isHere(each, isWide));
    expect(new Set(here.map(({ name }) => name)).size).toBe(here.length);
    for (const { name, moments } of here) {
      const parts = partsOf(moments, isWide).map((each) => each.name);
      expect(parts.length, name).toBeGreaterThanOrEqual(4);
      expect(parts.length, name).toBeLessThanOrEqual(8);
      expect(new Set(parts).size, name).toBe(parts.length);
      expect(moments[0]?.part, name).toBeTruthy();
    }
  });

  it("say what happens in one short sentence or two, which has room in the bar", () => {
    const all = journeys.flatMap(({ moments }) => moments.map(({ says }) => says));
    expect(all.filter((says) => says.length > 76)).toEqual([]);
    expect(all.filter((says) => !/[.?]$/.test(says))).toEqual([]);
  });

  it.each(SIZES)("have been measured on a %s (pnpm demo:lengths)", (size) => {
    const measured = lengths[size] as Record<string, number[]>;
    const here = journeys.filter((each) => isHere(each, size === "computer"));
    expect(Object.fromEntries(here.map(({ name }) => [name, measured[name]?.length]))).toEqual(
      Object.fromEntries(here.map(({ name, moments }) => [name, moments.length])),
    );
  });
});

describe("the line", () => {
  const shape: Shape = {
    bar: { x: 8, y: 56, w: 386, h: 108 },
    ring: { x: 342, y: 116, w: 48, h: 48 },
    corner: 14,
  };
  const ends = [0.25, 0.5, 1];
  const points = (path: string) =>
    path
      .slice(1)
      .split("L")
      .map((each) => each.split(" ").map(Number) as [number, number]);

  it("is straight along the foot of the open bar, with a gap between two parts", () => {
    const [first, second] = pieces(shape, 0, ends, 0.3).map(({ all }) => points(all));
    const [from, to] = [first?.[0] as [number, number], first?.at(-1) as [number, number]];
    expect(from[1]).toBe(to[1]);
    expect(from[1]).toBe(56 + 97);
    expect(from[0]).toBeCloseTo(24 + 1.6, 1);
    expect((second?.[0]?.[0] as number) - to[0]).toBeCloseTo(3.2, 1);
  });

  it("is a circle around the middle of the ring when it is collapsed", () => {
    for (const { all } of pieces(shape, 1, ends, 0))
      for (const [x, y] of points(all)) expect(Math.hypot(x - 366, y - 140)).toBeCloseTo(19, 0);
  });

  it("never leaves its box on the way", () => {
    for (let e = 0; e <= 1; e += 0.05) {
      const box = boxAt(shape, e);
      for (const { all } of pieces(shape, e, ends, 1))
        for (const [x, y] of points(all)) {
          expect(x).toBeGreaterThanOrEqual(box.x);
          expect(x).toBeLessThanOrEqual(box.x + box.w);
          expect(y).toBeGreaterThanOrEqual(box.y);
          expect(y).toBeLessThanOrEqual(box.y + box.h);
        }
    }
  });

  it("is filled as far as the journey is", () => {
    const filled = pieces(shape, 0, ends, 0.375).map(({ done }) => done && points(done));
    expect(filled[2]).toBe("");
    expect((filled[1] as [number, number][]).at(-1)?.[0]).toBeCloseTo(24 + 354 * 0.375, 0);
  });

  it("is touched where a finger is", () => {
    expect(farAt(shape, 24)).toBe(0);
    expect(farAt(shape, 24 + 177)).toBe(0.5);
    expect(farAt(shape, 900)).toBe(0.999);
    expect([0, 0.3, 0.999].map((far) => partAt(ends, far))).toEqual([0, 1, 2]);
  });
});
