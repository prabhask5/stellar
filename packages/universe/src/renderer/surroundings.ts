/**
 * Everything around the galaxy, generated once from fixed seeds: other galaxies, two
 * satellites with the streams the galaxy pulled out of them, the cosmic web you see from far
 * out, the beacon at the core, and the neighbour. No GL here; the engine uploads the arrays.
 *
 * The neighbour is the one part that is really simulated. It hangs far out, and a finished
 * goal brings it past on one closed orbit, while its stars and our own outer gas move under
 * the gravity of both. Its frame loop allocates nothing.
 */
import { clamp01, easeInOut, gauss, lerp, rng, TAU } from "./math.ts";
import { PALETTE, type Rgb } from "./palette.ts";

type V3 = [number, number, number];

const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Two directions in the plane whose normal is `n`. */
export function basis(normal: V3): [V3, V3] {
  const n = norm(normal);
  const u = norm(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n));
  return [u, cross(n, u)];
}
const mix = (a: Rgb, b: Rgb, t: number): V3 => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

// ── other galaxies ────────────────────────────────────────────────────────────

/** Floats per galaxy: centre 3, axes 3 + 3, scale, kind, seed, light, colour 3. */
export const GALAXY_STRIDE = 16;
const SPIRAL = 0;
const ELLIPTICAL = 1;
const RING = 2;
const IRREGULAR = 3;
const FAR_GALAXIES = 330;

/** One instance per galaxy. The first few are placed by hand, the rest are scattered. */
export function makeGalaxies(rand: () => number): Float32Array {
  const out: number[] = [];
  const { sky, rose, sun, lilac, sea } = PALETTE;
  const add = (
    centre: V3,
    normal: V3,
    scale: number,
    kind: number,
    seed: number,
    light: number,
    colour: Rgb,
  ) => {
    const [u, w] = basis(normal);
    out.push(...centre, ...u, ...w, scale, kind, seed, light, ...colour);
  };
  add([-3.9, 1.35, -3.6], [0.5, 0.75, 0.6], 1, SPIRAL, 0.35, 0.75, sky);
  add([3.5, 0.15, -4.3], [0.1, 0.99, 0.13], 1, SPIRAL, 0.8, 0.95, rose);
  add([-3.4, -1.7, -4.4], [0.75, 0.5, -0.1], 0.6, RING, 0.2, 0.6, rose);
  add([5, 2.6, 1.4], [0.7, 0.5, 0.4], 0.8, ELLIPTICAL, 0.1, 0.55, sun);
  add([-4.6, -0.7, 2.9], [0.8, 0.3, 0.5], 0.85, SPIRAL, 0.55, 0.8, lilac);
  add([1.6, -2.5, 4.4], [0.2, 0.7, 0.7], 0.7, SPIRAL, 0.15, 0.8, rose);
  // Two that are merging.
  add([-5.6, 1.62, -5.3], [0.3, 0.8, 0.4], 0.72, SPIRAL, 0.62, 0.7, rose);
  add([-5.05, 1.98, -5.55], [0.7, 0.2, 0.6], 0.55, SPIRAL, 0.9, 0.75, sky);
  const colours = [sky, rose, lilac, sea, sun];
  for (let i = 0; i < FAR_GALAXIES; i++) {
    const y = rand() * 2 - 1;
    const th = rand() * TAU;
    const d = 6.5 + 9 * Math.sqrt(rand());
    const q = Math.sqrt(1 - y * y);
    const kind = rand();
    const centre: V3 = [q * Math.cos(th) * d, y * d * 0.8, q * Math.sin(th) * d];
    const normal: V3 = [gauss(rand), gauss(rand), gauss(rand)];
    const scale = 0.1 + 0.34 * Math.pow(rand(), 2.4);
    const seed = rand();
    const light = 0.45 + 0.45 * rand();
    const colour = colours[Math.floor(rand() * 5)] ?? sky;
    add(
      centre,
      normal,
      scale,
      kind < 0.6 ? SPIRAL : kind < 0.87 ? ELLIPTICAL : IRREGULAR,
      seed,
      light,
      colour,
    );
  }
  return new Float32Array(out);
}

// ── the cosmic web ────────────────────────────────────────────────────────────

export interface OrbitPoints {
  orbit: Float32Array;
  props: Float32Array;
  count: number;
}

/** Clusters joined by filaments, in the star program's format. `glow` is the soft light in them. */
export function makeWeb(
  rand: () => number,
  count: number,
): { points: OrbitPoints; glow: OrbitPoints } {
  const nodes: V3[] = [];
  for (let i = 0; i < 130; i++) {
    const y = rand() * 2 - 1;
    const th = rand() * TAU;
    const q = Math.sqrt(1 - y * y);
    const d = 6 + 27 * Math.cbrt(rand());
    nodes.push([q * Math.cos(th) * d, y * d * 0.7, q * Math.sin(th) * d]);
  }
  interface Edge {
    a: V3;
    b: V3;
    length: number;
    bend: V3;
  }
  const edges: Edge[] = [];
  for (const a of nodes) {
    const near = nodes
      .map((b) => ({ b, d: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) }))
      .sort((x, y) => x.d - y.d)
      .slice(1, 4);
    for (const { b, d } of near)
      edges.push({ a, b, length: d, bend: [gauss(rand), gauss(rand), gauss(rand)] });
  }
  const cloud = (n: number, soft: boolean): OrbitPoints => {
    const orbit = new Float32Array(n * 4);
    const props = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      let p: V3;
      if (rand() < 0.3) {
        const c = nodes[Math.floor(rand() * nodes.length)]!;
        const s = 0.55;
        p = [c[0] + gauss(rand) * s, c[1] + gauss(rand) * s, c[2] + gauss(rand) * s];
      } else {
        const e = edges[Math.floor(rand() * edges.length)]!;
        const t = rand();
        const b = Math.sin(Math.PI * t) * e.length * 0.09;
        const s = 0.07 + 0.17 * Math.abs(gauss(rand));
        p = [
          lerp(e.a[0], e.b[0], t) + e.bend[0] * b + gauss(rand) * s,
          lerp(e.a[1], e.b[1], t) + e.bend[1] * b + gauss(rand) * s,
          lerp(e.a[2], e.b[2], t) + e.bend[2] * b + gauss(rand) * s,
        ];
      }
      const k = i * 4;
      orbit[k] = Math.hypot(p[0], p[2]);
      orbit[k + 1] = 1;
      orbit[k + 3] = Math.atan2(p[2], p[0]);
      props[k + 1] = p[1];
      props[k + 2] = rand();
      props[k + 3] = soft ? 0.7 + 1.1 * rand() : 0.025 + 0.06 * rand() ** 3;
      if (soft) props[k + 2] = rand() * 0.4;
    }
    return { orbit, props, count: n };
  };
  return { points: cloud(count, false), glow: cloud(5000, true) };
}

// ── satellites ────────────────────────────────────────────────────────────────

export interface Satellite {
  /** Offset 3 + how far behind on the orbit; size, light, colour mix, unused. */
  a: Float32Array;
  b: Float32Array;
  count: number;
  radius: number;
  speed: number;
  start: number;
  u: V3;
  v: V3;
  from: Rgb;
  to: Rgb;
}

function satellite(
  seed: number,
  body: number,
  stream: number,
  size: number,
  orbit: { radius: number; normal: V3; speed: number; start: number; from: Rgb; to: Rgb },
): Satellite {
  const q = rng(seed);
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < body; i++) {
    const w = i < body * 0.45 ? 0.4 : 1;
    a.push(gauss(q) * size * w, gauss(q) * size * 0.55 * w, gauss(q) * size * w, gauss(q) * 0.012);
    b.push(0.003 + 0.005 * q() ** 3, 0.2, q(), 0);
  }
  for (let i = 0; i < 260; i++) {
    a.push(gauss(q) * size * 0.8, gauss(q) * size * 0.4, gauss(q) * size * 0.8, 0);
    b.push(0.06, 0.0045, q(), 0);
  }
  for (let i = 0; i < stream; i++) {
    const t = q() ** 1.3;
    const s = 0.012 + 0.055 * t;
    a.push(gauss(q) * s, gauss(q) * s, gauss(q) * s, 0.08 + t * 2.5);
    b.push(0.004 + 0.004 * q(), 0.2 * (1 - t) ** 1.2, 0.3 + 0.7 * q(), 0);
  }
  const [u, v] = basis(orbit.normal);
  const { radius, speed, start, from, to } = orbit;
  return {
    a: new Float32Array(a),
    b: new Float32Array(b),
    count: a.length / 4,
    radius,
    speed,
    start,
    u,
    v,
    from,
    to,
  };
}

export function makeSatellites(): Satellite[] {
  const { sky, rose, cream } = PALETTE;
  return [
    satellite(11, 1500, 2600, 0.052, {
      radius: 1.62,
      normal: [0.55, 0.8, 0.2],
      speed: 0.046,
      start: 5.1,
      from: sky,
      to: rose,
    }),
    satellite(12, 800, 1500, 0.034, {
      radius: 1.32,
      normal: [-0.6, 0.7, 0.35],
      speed: -0.06,
      start: 1,
      from: sky,
      to: cream,
    }),
  ];
}

export const JET_POINTS = 3000;
export function makeJet(): Float32Array {
  const q = rng(5);
  const a = new Float32Array(JET_POINTS * 4);
  for (let i = 0; i < JET_POINTS; i++) {
    a[i * 4] = q();
    a[i * 4 + 1] = q();
    a[i * 4 + 2] = q();
    a[i * 4 + 3] = q() < 0.5 ? 1 : -1;
  }
  return a;
}

// ── the neighbour ─────────────────────────────────────────────────────────────

/** Where it hangs when nothing has called it. */
const FAR_AT: V3 = [0.2, -0.24, -3.05];
const NEAREST = 0.92;
/** One pass, there and back, in seconds. */
export const PASS_S = 17;
const SOFTENING = 0.1;
const P = norm(FAR_AT);
const Q = norm(cross([-0.3, 1, 0.5], P));
const R0 = Math.hypot(FAR_AT[0], FAR_AT[1], FAR_AT[2]);
const AXIS = (R0 + NEAREST) / 2;
const ECCENTRICITY = (R0 - NEAREST) / (2 * AXIS);
/** The mass that makes the orbit take exactly `PASS_S`, and the neighbour's share of it. */
const MASS = (4 * Math.PI ** 2 * AXIS ** 3) / PASS_S ** 2;
const MASS_NEIGHBOUR = MASS * 0.32;

/** Its centre at `s` (0…1) of one orbit, from Kepler's equation. */
export function neighbourAt(s: number, out: Float32Array): void {
  const M = Math.PI + TAU * s;
  let E = M;
  for (let i = 0; i < 6; i++)
    E -= (E - ECCENTRICITY * Math.sin(E) - M) / (1 - ECCENTRICITY * Math.cos(E));
  const x = -AXIS * (Math.cos(E) - ECCENTRICITY);
  const y = -AXIS * Math.sqrt(1 - ECCENTRICITY * ECCENTRICITY) * Math.sin(E);
  out[0] = P[0] * x + Q[0] * y;
  out[1] = P[1] * x + Q[1] * y;
  out[2] = P[2] * x + Q[2] * y;
}

const circular = (r: number, mass: number): number =>
  Math.sqrt((mass * r * r) / (r * r + SOFTENING * SOFTENING) ** 1.5);

/** Idle orbits move a few pixels a minute: this many updates a second are plenty. */
const IDLE_STEP_S = 1 / 15;

export class Neighbour {
  readonly count: number;
  /** World positions, uploaded when `moved`. */
  readonly position: Float32Array;
  readonly color: Float32Array;
  readonly size: Float32Array;
  readonly core = new Float32Array(FAR_AT);
  /** The positions changed since the engine last uploaded them. */
  moved = true;

  private readonly stars: number;
  private readonly velocity: Float32Array;
  /** Radius, phase, height and angular speed of each body's own circle. */
  private readonly home: Float32Array;
  private readonly nu: V3;
  private readonly nw: V3;
  private readonly coreVelocity = new Float32Array(3);
  private readonly previous = new Float32Array(3);
  private readonly at = new Float32Array(3);
  private readonly speed = new Float32Array(3);
  private time = 0;
  private waited = Infinity;
  /** Seconds since a pass began, or -1. */
  private since = -1;
  /** How far along the orbit, 0…1. */
  private along = 0;
  /** After a pass everything drifts back to its own circle; 1 = it has. */
  private settled = 1;

  constructor(stars: number) {
    this.stars = stars;
    const gas = Math.round(stars * 0.45);
    const n = (this.count = stars + gas);
    this.position = new Float32Array(n * 3);
    this.velocity = new Float32Array(n * 3);
    this.home = new Float32Array(n * 4);
    this.color = new Float32Array(n * 4);
    this.size = new Float32Array(n);
    [this.nu, this.nw] = basis([0.3, 0.8, 0.52]);
    const { lilac, rose, sky, bulge, hii, cream } = PALETTE;
    const q = rng(909);
    for (let i = 0; i < n; i++) {
      const mine = i >= stars;
      let r: number;
      let th: number;
      let h: number;
      if (mine) {
        r = 0.72 + 0.62 * q() ** 1.4;
        th = q() * TAU;
        h = gauss(q) * 0.02;
      } else {
        r = 0.045 - 0.13 * Math.log(1 - q() * 0.95);
        const arm = q() < 0.62;
        th = arm
          ? Math.log(r / 0.04) / 0.34 + (q() < 0.5 ? 0 : Math.PI) + gauss(q) * 0.3
          : q() * TAU;
        h = gauss(q) * 0.008;
      }
      this.home[i * 4] = r;
      this.home[i * 4 + 1] = th;
      this.home[i * 4 + 2] = h;
      this.home[i * 4 + 3] = circular(r, mine ? MASS : MASS_NEIGHBOUR) / r;
      const c = mine
        ? mix(lilac, q() < 0.35 ? rose : sky, q())
        : r < 0.1
          ? bulge
          : mix(sky, q() < 0.12 ? hii : cream, q());
      this.color[i * 4] = c[0];
      this.color[i * 4 + 1] = c[1];
      this.color[i * 4 + 2] = c[2];
      this.color[i * 4 + 3] = mine ? 0.0085 : 0.34 + (r < 0.1 ? 0.12 : 0);
      this.size[i] = mine ? (q() < 0.3 ? 0.006 : 0.06 + 0.07 * q()) : 0.0045 + 0.007 * q() ** 3;
    }
  }

  get passing(): boolean {
    return this.since >= 0;
  }

  /** How far through a pass, 0…1. */
  get progress(): number {
    return this.along;
  }

  /** The core's distance from ours. */
  get distance(): number {
    return Math.hypot(this.core[0]!, this.core[1]!, this.core[2]!);
  }

  /** Call it past. Nothing happens while it is already on its way. */
  pass(): void {
    if (this.since >= 0) return;
    this.since = 0;
    this.along = 0;
    this.settled = 1;
  }

  /** Where body `i` belongs on its own circle, and how fast it goes there. */
  private place(i: number): void {
    const k = i * 4;
    const r = this.home[k]!;
    const w = this.home[k + 3]!;
    const th = this.home[k + 1]! + w * this.time;
    const h = this.home[k + 2]!;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const v = r * w;
    if (i >= this.stars) {
      this.at[0] = r * c;
      this.at[1] = h;
      this.at[2] = r * s;
      this.speed[0] = -v * s;
      this.speed[1] = 0;
      this.speed[2] = v * c;
      return;
    }
    for (let a = 0; a < 3; a++) {
      this.at[a] = this.core[a]! + (this.nu[a]! * c + this.nw[a]! * s) * r;
      this.speed[a] = this.coreVelocity[a]! + (-this.nu[a]! * s + this.nw[a]! * c) * v;
    }
  }

  step(dt: number): void {
    if (this.since >= 0) this.gravity(dt);
    else if (this.settled < 1) this.settle(dt);
    else {
      this.time += dt * 0.05;
      this.waited += dt;
      if (this.waited < IDLE_STEP_S) return;
      this.waited = 0;
      const p = this.position;
      for (let i = 0; i < this.count; i++) {
        this.place(i);
        p[i * 3] = this.at[0]!;
        p[i * 3 + 1] = this.at[1]!;
        p[i * 3 + 2] = this.at[2]!;
      }
    }
    this.moved = true;
  }

  private gravity(dt: number): void {
    const { position: p, velocity: v, core, previous, coreVelocity } = this;
    if (this.since === 0) {
      for (let i = 0; i < this.count; i++) {
        this.place(i);
        for (let a = 0; a < 3; a++) {
          p[i * 3 + a] = this.at[a]!;
          v[i * 3 + a] = this.speed[a]!;
        }
      }
    }
    const steps = Math.max(1, Math.ceil(dt / 0.017));
    const h = dt / steps;
    const soft = SOFTENING * SOFTENING;
    for (let s = 0; s < steps; s++) {
      // It starts from almost standing still, as everything out there seems to.
      const rate = 0.05 + 0.95 * easeInOut(clamp01(this.since * 1.1));
      previous.set(core);
      this.since += h;
      this.along = Math.min(1, this.along + (h * rate) / PASS_S);
      neighbourAt(this.along, core);
      const d = h * rate;
      this.time += d;
      if (d > 0) for (let a = 0; a < 3; a++) coreVelocity[a] = (core[a]! - previous[a]!) / d;
      const cx = core[0]!;
      const cy = core[1]!;
      const cz = core[2]!;
      for (let i = 0, k = 0; i < this.count; i++, k += 3) {
        const x = p[k]!;
        const y = p[k + 1]!;
        const z = p[k + 2]!;
        const r2 = x * x + y * y + z * z + soft;
        const ours = -MASS / (r2 * Math.sqrt(r2));
        const a = x - cx;
        const b = y - cy;
        const c = z - cz;
        const q2 = a * a + b * b + c * c + soft;
        const theirs = -MASS_NEIGHBOUR / (q2 * Math.sqrt(q2));
        const vx = v[k]! + (x * ours + a * theirs) * d;
        const vy = v[k + 1]! + (y * ours + b * theirs) * d;
        const vz = v[k + 2]! + (z * ours + c * theirs) * d;
        v[k] = vx;
        v[k + 1] = vy;
        v[k + 2] = vz;
        p[k] = x + vx * d;
        p[k + 1] = y + vy * d;
        p[k + 2] = z + vz * d;
      }
      if (this.along >= 1) {
        this.since = -1;
        this.settled = 0;
        coreVelocity.fill(0);
        neighbourAt(0, core);
        return;
      }
    }
  }

  private settle(dt: number): void {
    this.settled = Math.min(1, this.settled + dt / 9);
    this.time += dt * 0.05;
    const k = this.settled >= 1 ? 1 : 1 - Math.exp(-dt * (0.25 + this.settled * 3.2));
    const p = this.position;
    for (let i = 0; i < this.count; i++) {
      this.place(i);
      for (let a = 0; a < 3; a++) p[i * 3 + a]! += (this.at[a]! - p[i * 3 + a]!) * k;
    }
  }
}
