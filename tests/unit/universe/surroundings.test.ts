import { describe, expect, it } from "vitest";
import { Devices, starAngle, starPosition } from "@stellar/universe/renderer/devices";
import { rng } from "@stellar/universe/renderer/math";
import {
  GALAXY_STRIDE,
  makeGalaxies,
  makeWeb,
  Neighbour,
  neighbourAt,
} from "@stellar/universe/renderer/surroundings";
import { MAX_WAVES, Waves } from "@stellar/universe/renderer/waves";

describe("what is around the galaxy", () => {
  it("is the same universe every time", () => {
    const a = makeGalaxies(rng(77123));
    expect(a).toEqual(makeGalaxies(rng(77123)));
    expect(a.length / GALAXY_STRIDE).toBeGreaterThan(300);
    expect(a.every(Number.isFinite)).toBe(true);
  });

  it("has a web with as many points as the tier can afford", () => {
    const { points, glow } = makeWeb(rng(1), 500);
    expect(points.count).toBe(500);
    expect(points.orbit).toHaveLength(2000);
    expect(glow.props.every(Number.isFinite)).toBe(true);
  });
});

describe("the neighbour", () => {
  it("goes round one closed orbit that passes close by", () => {
    const [start, middle, end] = [0, 0.5, 1].map((s) => {
      const p = new Float32Array(3);
      neighbourAt(s, p);
      return p;
    }) as [Float32Array, Float32Array, Float32Array];
    for (let i = 0; i < 3; i++) expect(end[i]).toBeCloseTo(start[i]!, 4);
    expect(Math.hypot(...middle)).toBeLessThan(1);
    expect(Math.hypot(...start)).toBeGreaterThan(3);
  });

  it("is called once at a time, and never loses a star to infinity", () => {
    const n = new Neighbour(300);
    n.step(0.04);
    expect(n.passing).toBe(false);
    n.pass();
    for (let i = 0; i < 100; i++) n.step(0.04);
    const before = n.progress;
    expect(before).toBeGreaterThan(0);
    n.pass();
    expect(n.progress).toBe(before);
    for (let i = 0; i < 800; i++) n.step(0.04);
    expect(n.passing).toBe(false);
    expect(n.position.every((v) => Math.abs(v) < 60)).toBe(true);
  });

  it("does not upload anything while nothing moved enough to see", () => {
    const n = new Neighbour(20);
    n.step(0.016);
    n.moved = false;
    n.step(0.016);
    expect(n.moved).toBe(false);
    for (let i = 0; i < 5; i++) n.step(0.016);
    expect(n.moved).toBe(true);
  });
});

describe("device stars", () => {
  const at = (d: Devices, id: string, now: number) => {
    const p = [0, 0, 0];
    starPosition(d.find(id)!, 0, now, p);
    return Math.hypot(p[0]!, p[2]!);
  };

  it("are simply there at first, and fall in when a new one signs in", () => {
    const d = new Devices();
    d.set([{ id: "mac", star: 0, online: true }], 10);
    expect(at(d, "mac", 10)).toBeCloseTo(1.28, 5);
    const both = [
      { id: "mac", star: 0, online: true },
      { id: "phone", star: 1, online: true },
    ];
    d.set(both, 20);
    expect(at(d, "phone", 20)).toBeCloseTo(5, 5);
    expect(at(d, "phone", 22)).toBeCloseTo(1.28, 5);
    d.set(both.slice(1), 30);
    expect(d.find("mac")).toBeNull();
  });

  it("dim while the device is away", () => {
    const d = new Devices();
    d.set([{ id: "mac", star: 0, online: true }], 0);
    d.set([{ id: "mac", star: 0, online: false }], 0);
    for (let i = 0; i < 100; i++) d.step(0.05);
    expect(d.find("mac")!.level).toBeCloseTo(0.3, 2);
  });

  it("stand apart, however many there are", () => {
    const turn = Math.PI * 2;
    const angles = Array.from({ length: 12 }, (_, i) => starAngle(i) % turn).sort((a, b) => a - b);
    angles.forEach((a, i) => {
      if (i) expect(a - angles[i - 1]!).toBeGreaterThan(0.05);
    });
  });
});

describe("waves", () => {
  it("run out, and a fifth takes the place of the oldest", () => {
    const w = new Waves();
    for (let i = 0; i < MAX_WAVES + 1; i++) w.add(i, 0, [1, 1, 1], 0, 1, 1, 0.05, 1);
    w.step(0.5);
    expect(w.count).toBe(MAX_WAVES);
    expect([0, 1, 2, 3].map((i) => w.shape[i * 4])).toEqual([1, 2, 3, 4]);
    w.step(0.6);
    expect(w.count).toBe(0);
    expect(w.shape.every((v) => v === 0)).toBe(true);
  });
});
