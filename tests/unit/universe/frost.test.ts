import { Frost, MAX_PANES, SCROLLS, STAYS } from "@stellar/universe/renderer/frost";
import { describe, expect, it } from "vitest";

type P = [x: number, y: number, w: number, h: number, kind?: number, wait?: number];
const say = (...panes: P[]) =>
  new Float32Array(
    panes.flatMap(([x, y, w, h, kind = SCROLLS, wait = 0]) => [x, y, w, h, 24, kind, wait]),
  );
const run = (f: Frost, ms: number) => {
  let changing = false;
  for (let t = 0; t < ms; t += 16) changing = f.step(16);
  return changing;
};

describe("the frosted glass", () => {
  it("frosts a card once it has waited its turn, and then rests", () => {
    const f = new Frost();
    f.set(say([0, 0, 200, 100, SCROLLS, 160]), 0, false);
    run(f, 160);
    expect(f.panes[0]!.level).toBe(0);
    expect(run(f, 400)).toBe(false);
    expect(f.panes[0]!.level).toBe(1);
  });

  it("goes with the page that scrolls, except for what stays", () => {
    const f = new Frost();
    f.set(say([0, 300, 200, 100], [0, 0, 80, 800, STAYS]), 0, true);
    f.scrollTo(120);
    expect(f.panes.map((p) => p.y)).toEqual([180, 0]);
  });

  it("clears where a card has gone", () => {
    const f = new Frost();
    f.set(say([0, 0, 200, 100]), 0, true);
    f.set(say(), 0, false);
    expect(run(f, 100)).toBe(true);
    run(f, 400);
    expect(f.panes).toHaveLength(0);
  });

  it("keeps a card that grows, and those it pushes down, as they are", () => {
    const f = new Frost();
    f.set(say([0, 0, 200, 100], [0, 120, 200, 60]), 0, true);
    for (let by = 10; by <= 200; by += 10)
      f.set(say([0, 0, 200, 100 + by], [0, 120 + by, 200, 60]), 0, false);
    expect(f.panes).toHaveLength(2);
    expect(f.panes.every((p) => p.level === 1 && !p.going)).toBe(true);
    expect(f.panes.map((p) => [p.y, p.height])).toEqual([
      [0, 300],
      [320, 60],
    ]);
  });

  it("has room for a new page while the last one is still leaving", () => {
    const f = new Frost();
    const page = (x: number) =>
      Array.from({ length: MAX_PANES - 4 }, (_, i): P => [x, i * 50, 100, 40]);
    f.set(say(...page(0)), 0, true);
    f.set(say(...page(500)), 0, false);
    expect(f.panes.length).toBeLessThanOrEqual(MAX_PANES);
    expect(f.panes.filter((p) => p.x === 500 && !p.going)).toHaveLength(MAX_PANES - 4);
  });
});
