import { describe, expect, it } from "vitest";
import {
  type RunInput,
  runState,
  type Screen,
  scrollShare,
  viewFor,
} from "@stellar/universe/modes";

const base: RunInput = { visible: true, still: false, playing: false };

const desk: Screen = { width: 1280, height: 800, nav: 220 };
const phone: Screen = { width: 390, height: 844, nav: 0 };
/** The galaxy's centre, back in parts of the screen from the top left. */
const at = (v: { shiftX: number; shiftY: number }) => [(v.shiftX + 1) / 2, (1 - v.shiftY) / 2];

describe("where the camera stands", () => {
  it("lets the owner turn the sky on Home only", () => {
    expect(viewFor("/", desk).interactive).toBe(true);
    for (const path of ["/tasks", "/goals", "/routines", "/focus", "/settings", "/anything"])
      expect(viewFor(path, desk).interactive, path).toBe(false);
  });

  it("puts the galaxy in the middle of what the navigation leaves free on Home", () => {
    expect(at(viewFor("/", desk))[0]).toBeCloseTo((220 + 1280) / 2 / 1280, 5);
    expect(at(viewFor("/", phone))[0]).toBeCloseTo(0.5, 5);
  });

  it("keeps it out of the words' way behind content", () => {
    for (const path of ["/tasks", "/goals", "/routines", "/settings"]) {
      // On a phone at the top edge, behind the title's empty side.
      const [x, y] = at(viewFor(path, phone));
      expect(x, path).toBeGreaterThan(0.75);
      expect(y, path).toBeLessThan(0.15);
      expect(scrollShare(viewFor(path, desk)), path).toBeGreaterThan(0);
    }
    expect(scrollShare(viewFor("/", desk))).toBe(0);
    // The eclipse goes with the timer it is around.
    expect(scrollShare(viewFor("/focus", desk))).toBe(1);
  });

  it("stands right behind the timer's ring on Focus", () => {
    const [x, y] = at(viewFor("/focus", { ...desk, ring: { x: 0.33, y: 0.4 } }));
    expect(x).toBeCloseTo(0.33, 5);
    expect(y).toBeCloseTo(0.4, 5);
  });

  it("goes further out for the neighbours, and furthest for everything", () => {
    for (const screen of [desk, phone]) {
      const fill = (reach?: "group" | "web") => viewFor("/", screen, reach).fill;
      expect(fill("group")).toBeLessThan(fill() / 2);
      expect(fill("web")).toBeLessThan(fill("group") / 2);
    }
  });
});

describe("run state", () => {
  it("draws continuously, with or without an event", () => {
    expect(runState(base)).toBe("live");
    expect(runState({ ...base, playing: true })).toBe("live");
  });

  it("is still under reduced motion: nothing is drawn while idle", () => {
    expect(runState({ ...base, still: true })).toBe("still");
  });

  it("wakes a still sky for an event's glow, and rests again after", () => {
    expect(runState({ ...base, still: true, playing: true })).toBe("waking");
    expect(runState({ ...base, still: true, playing: false })).toBe("still");
  });

  it("stops entirely while the tab is hidden", () => {
    expect(runState({ ...base, visible: false })).toBe("hidden");
    expect(runState({ visible: false, still: true, playing: true })).toBe("hidden");
  });
});
