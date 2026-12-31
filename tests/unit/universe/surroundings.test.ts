import { describe, expect, it } from "vitest";
import {
  Collision,
  COLLISION_S,
  HALO,
  LANDING_S,
  MERGE_S,
  pullOf,
} from "@stellar/universe/renderer/collision";
import { Devices, starAngle, starPosition } from "@stellar/universe/renderer/devices";
import { rng } from "@stellar/universe/renderer/math";
import {
  GALAXY_STRIDE,
  makeGalaxies,
  makeWeb,
  Neighbour,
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

describe("two galaxies that collide", () => {
  it("begin where the neighbour hangs, meet twice, and are one in the end", () => {
    const c = new Collision();
    const far = Math.hypot(...c.core);
    expect(c.on).toBe(false);
    c.step(1);
    expect(c.on).toBe(false);
    c.begin();
    const apart: number[] = [];
    for (let i = 0; i < MERGE_S / 0.04; i++) {
      c.step(0.04);
      if (i === 50) c.begin(); // One at a time: this changes nothing.
      apart.push(Math.hypot(...c.core));
    }
    expect(apart[0]).toBeCloseTo(far, 1);
    const near = apart.filter(
      (d, i) => i > 0 && d > 0.1 && d < apart[i - 1]! && d <= (apart[i + 1] ?? 0),
    );
    // Twice for the eye; what follows is the cores that find each other.
    expect(near.length).toBeGreaterThanOrEqual(2);
    expect(near[0]).toBeGreaterThan(0.2);
    expect(near[1]).toBeLessThan(near[0]!);
    // In between it swings out again.
    expect(Math.max(...apart.slice(70, 100))).toBeGreaterThan(0.8);
    expect(apart.at(-1)).toBeLessThan(0.12);
    expect(c.pull).toBeGreaterThan(0.9);
  });

  it("leave everything as it was", () => {
    const c = new Collision();
    c.begin();
    for (let i = 0; i < (COLLISION_S - 0.3) / 0.04; i++) c.step(0.04);
    // Just before the end nothing is left that could be seen to jump.
    expect(c.pull).toBeLessThan(0.01);
    expect(c.light).toBe(0);
    expect(Math.hypot(...c.core)).toBeLessThan(1e-3);
    // By then every star is back in its place.
    expect(c.landing).toBeGreaterThan(LANDING_S * 0.9);
    expect(c.standing).toBeGreaterThan(0.85);
    for (let i = 0; i < 20; i++) c.step(0.04);
    expect(c.on).toBe(false);
    expect(c.standing).toBe(1);
  });
});

describe("a collision at any frame rate", () => {
  const run = (dt: number) => {
    const c = new Collision();
    c.begin();
    let owed = 0;
    for (let i = 0; i < Math.round(5 / dt); i++) {
      c.step(dt);
      owed += c.owed;
      c.owed = 0;
    }
    return { core: [...c.core], owed };
  };

  it("has the same orbit, and gives the stars the same time", () => {
    const [smooth, slow] = [run(1 / 120), run(1 / 20)];
    for (let a = 0; a < 3; a++) expect(slow.core[a]).toBeCloseTo(smooth.core[a]!, 1);
    expect(slow.owed).toBeCloseTo(smooth.owed, 1);
  });

  it("holds a star on its circle where nothing else pulls", () => {
    // What the shader does with every star, with one of them.
    const speed = Math.sqrt(pullOf(HALO[0], 0.25)) * 0.5;
    const p = [0.5, 0];
    const v = [0, speed];
    for (let i = 0; i < 1000; i++) {
      const k = pullOf(HALO[0], p[0]! ** 2 + p[1]! ** 2) * 0.011;
      for (let a = 0; a < 2; a++) p[a]! += (v[a]! -= p[a]! * k) * 0.011;
    }
    expect(Math.hypot(...p)).toBeCloseTo(0.5, 1);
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

  it("flare for what is done on them, and this device for what is done here", () => {
    const d = new Devices();
    d.set(
      [
        { id: "mac", star: 0, online: true, current: true },
        { id: "phone", star: 1, online: true },
      ],
      0,
    );
    const flares = () => [d.find("mac")!.flare, d.find("phone")!.flare];
    d.act("phone");
    expect(flares()).toEqual([0, 1]);
    for (let i = 0; i < 100; i++) d.step(0.05);
    expect(d.find("phone")!.flare).toBeLessThan(0.01);
    d.act(null);
    expect(d.find("mac")!.flare).toBe(1);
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
