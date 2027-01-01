/**
 * Cosmic events: particles and waves inside the same 3D scene as the galaxy. One spec per
 * event type (how long it lasts, where it starts, and the program that draws it), a pool of
 * effect slots, and the scheduler that staggers, caps and drops events. No GL here: programs
 * write into the `Stage`, and the engine uploads that once per frame.
 *
 * Nothing in this file allocates while an effect is playing. An effect's random numbers are
 * drawn again from its own seed on every frame, so they need no storage and never change.
 */
import type { CosmicEvent, CosmicEventType } from "../bus.ts";
import type { Camera } from "./camera.ts";
import { type Collision, COLLISION_S, MERGE_S } from "./collision.ts";
import { type Devices, type Star, starPosition } from "./devices.ts";
import { armAngle, PATTERN_SPEED, TARGET_STRIDE } from "./galaxy.ts";
import {
  bell,
  clamp01,
  easeIn,
  easeInOut,
  easeOut,
  hash32,
  lerp,
  random,
  reseed,
  TAU,
} from "./math.ts";
import { PALETTE, type Rgb, WHITE } from "./palette.ts";
import type { Neighbour } from "./surroundings.ts";
import type { Waves } from "./waves.ts";

export const PARTICLE_CAP = 12_000;

/** The particles of one frame. */
export class Particles {
  readonly position = new Float32Array(PARTICLE_CAP * 3);
  readonly color = new Float32Array(PARTICLE_CAP * 4);
  readonly size = new Float32Array(PARTICLE_CAP);
  count = 0;

  add(x: number, y: number, z: number, c: Rgb, intensity: number, size: number): void {
    const n = this.count;
    if (n >= PARTICLE_CAP || intensity <= 0.004 || size <= 0) return;
    this.position[n * 3] = x;
    this.position[n * 3 + 1] = y;
    this.position[n * 3 + 2] = z;
    this.color[n * 4] = c[0];
    this.color[n * 4 + 1] = c[1];
    this.color[n * 4 + 2] = c[2];
    this.color[n * 4 + 3] = intensity;
    this.size[n] = size;
    this.count = n + 1;
  }
}

/** What an effect's program may read and write for the frame it draws. */
export interface Stage {
  /** Scene time in seconds: where the galaxy's rotation is. */
  time: number;
  /** The clock in seconds, which a focus phase does not slow down. */
  now: number;
  targets: Float32Array;
  targetCount: number;
  camera: Camera;
  particles: Particles;
  waves: Waves;
  devices: Devices;
  /** Null where the sky has nothing around the galaxy. */
  neighbour: Neighbour | null;
  /** The neighbour falling into us; null with it. */
  collision: Collision | null;
  /** Extra light in the core. Effects raise it, the engine lets it fade. */
  boost: number;
  /** Added to the core's brightness this frame only. */
  core: number;
  /** Seconds since a flash set out through the other galaxies, or -1. */
  pulse: number;
}

export interface Effect {
  type: CosmicEventType;
  /** `performance.now()` at which it starts; later than "now" when it was staggered. */
  startAt: number;
  /** Seconds. */
  duration: number;
  /** Index of the arm star it lands on, or -1. */
  target: number;
  /** Where on screen it comes from, 0…1 across the viewport; NaN when nowhere in particular. */
  u: number;
  v: number;
  /** The device it happened on, or null for this one. */
  device: string | null;
  /** Event-specific size: a count, or the share of a goal a step covered. */
  amount: number;
  /** Drawn as the reduced-motion glow instead of its program. */
  glow: boolean;
  /** Stands in for a burst of task completions. */
  burst: boolean;
  /** The launch point, fixed in the world on the effect's first frame. */
  from: Float32Array;
  launched: boolean;
  /** The star of the device it was done on has answered for it. */
  acted: boolean;
  /** The same item plays the same way. */
  seed: number;
  /** One bit per thing that happens once in its course. */
  done: number;
}

export interface EffectSpec {
  /** Seconds. */
  duration: number;
  /** Lands on a real star on a major arm chosen by the item's id, or belongs to the whole disk. */
  target: "arm-star" | "disk";
  draw: (e: Effect, t: number, s: Stage) => void;
}

// Scratch space shared by the programs. Effects are drawn one at a time.
/** The star an effect lands on. */
const TO = new Float32Array(3);
/** Where it comes from. */
const FROM = new Float32Array(3);
const P = new Float32Array(3);

const hasOrigin = (e: Effect): boolean => e.u === e.u;
/** exp(-x), for light that fades. */
const fade = (x: number): number => Math.exp(-x);

/** Where a target star is right now. Arm stars turn rigidly with the pattern. */
export function targetPosition(s: Stage, index: number, out: Float32Array | number[]): void {
  if (index < 0 || s.targetCount === 0) {
    out[0] = out[1] = out[2] = 0;
    return;
  }
  const k = (index % s.targetCount) * TARGET_STRIDE;
  const a = s.targets[k] ?? 0;
  const theta = (s.targets[k + 1] ?? 0) + PATTERN_SPEED * s.time;
  out[0] = a * Math.cos(theta);
  out[1] = s.targets[k + 2] ?? 0;
  out[2] = a * Math.sin(theta);
}

/** The ridge of an arm at radius `a`; `arm` is 0 or π for the two major ones. */
function armPoint(s: Stage, a: number, arm: number, out: Float32Array): void {
  const th = armAngle(a) + arm + PATTERN_SPEED * s.time;
  out[0] = a * Math.cos(th);
  out[1] = 0;
  out[2] = a * Math.sin(th);
}

/**
 * Where it comes from, into FROM: the device's star, the place on screen the light came
 * from (just in front of the camera), or above the disk on the camera's side.
 */
function source(e: Effect, s: Stage): Star | null {
  const star = s.devices.find(e.device);
  if (star) {
    starPosition(star, s.time, s.now, FROM);
    return star;
  }
  if (!e.launched) {
    e.launched = true;
    const c = s.camera;
    if (hasOrigin(e)) c.unproject(e.u, e.v, Math.min(1.6, c.distance * 0.22), e.from);
    else {
      e.from[0] = c.eye[0]! * 0.45;
      e.from[1] = c.eye[1]! * 0.45 + 0.35;
      e.from[2] = c.eye[2]! * 0.45;
    }
  }
  FROM.set(e.from);
  return null;
}

/** True once, on the first frame at or after `at`. */
function once(e: Effect, bit: number, at: number, t: number): boolean {
  if (t < at || (e.done & bit) !== 0) return false;
  e.done |= bit;
  return true;
}
const FIRST = 1;
const SECOND = 2;
const THIRD = 4;

/** A point on the arc from A to B at `u`, its middle lifted by `lift`. */
function arc(a: Float32Array, b: Float32Array, u: number, lift: number, out: Float32Array): void {
  const v = 1 - u;
  out[0] = v * v * a[0]! + v * u * (a[0]! + b[0]!) + u * u * b[0]!;
  out[1] = v * v * a[1]! + 2 * v * u * ((a[1]! + b[1]!) / 2 + lift) + u * u * b[1]!;
  out[2] = v * v * a[2]! + v * u * (a[2]! + b[2]!) + u * u * b[2]!;
}

/** A bright head with a fraying tail along the arc A → B, at progress `at` (0…1). */
function streak(
  s: Stage,
  a: Float32Array,
  b: Float32Array,
  at: number,
  lift: number,
  c: Rgb,
  light: number,
  length = 0.34,
  size = 0.02,
): void {
  for (let i = 0; i < 90; i++) {
    const f = i / 90;
    const u = at - f * length;
    if (u < 0) return;
    arc(a, b, u, lift, P);
    const j = f * 0.012;
    s.particles.add(
      P[0]! + Math.sin(i * 7.1) * j,
      P[1]! + Math.cos(i * 5.3) * j,
      P[2]! + Math.sin(i * 3.7) * j,
      c,
      light * (1 - f) ** 2 * (i ? 0.5 : 2.2),
      i ? size * (1 - 0.6 * f) : size * 2.4,
    );
  }
}

/** A straight ray of light, from a device's star to what it did. */
function beam(s: Stage, a: Float32Array, b: Float32Array, light: number, c: Rgb): void {
  if (light <= 0) return;
  for (let i = 0; i < 260; i++) {
    const u = i / 260;
    s.particles.add(
      lerp(a[0]!, b[0]!, u),
      lerp(a[1]!, b[1]!, u),
      lerp(a[2]!, b[2]!, u),
      c,
      0.16 * light,
      0.012,
    );
  }
}

/** A ring in the galactic plane. */
function ring(
  s: Stage,
  at: Float32Array,
  radius: number,
  c: Rgb,
  light: number,
  points: number,
  size: number,
): void {
  for (let i = 0; i < points; i++) {
    const a = (i / points) * TAU;
    s.particles.add(
      at[0]! + Math.cos(a) * radius,
      at[1]!,
      at[2]! + Math.sin(a) * radius,
      c,
      light,
      size,
    );
  }
}

/** A point of light with a white heart. */
function flash(s: Stage, at: Float32Array, c: Rgb, light: number, size = 0.12): void {
  s.particles.add(at[0]!, at[1]!, at[2]!, c, light, size);
  s.particles.add(at[0]!, at[1]!, at[2]!, WHITE, light * 1.2, size * 0.35);
}

/** How far a blast has come: fast at once, and slower with all it sweeps up (Sedov and Taylor's law). */
const blast = (f: number): number => clamp01(f) ** 0.4;

/**
 * How far something has turned that falls in and keeps its swing: with what is `left` of its way
 * out (1…0) it goes round faster and faster, as a skater does who draws the arms in.
 */
const swing = (left: number, by: number): number => by * (1 / (left + 0.13) - 1 / 1.13);

/** A shell of coloured gas that grows, thins and is gone. */
function remnant(
  s: Stage,
  at: Float32Array,
  t: number,
  duration: number,
  radius: number,
  c1: Rgb,
  c2: Rgb,
  seed: number,
): void {
  const f = t / duration;
  if (f >= 1) return;
  reseed(seed);
  const r = radius * blast(f);
  const light = (1 - f) ** 1.6 * clamp01(t * 3);
  for (let i = 0; i < 230; i++) {
    const y = random() * 2 - 1;
    const a = random() * TAU;
    const h = Math.sqrt(1 - y * y);
    const w = 0.78 + 0.32 * random();
    s.particles.add(
      at[0]! + h * Math.cos(a) * r * w,
      at[1]! + y * r * w * 0.7,
      at[2]! + h * Math.sin(a) * r * w,
      random() < 0.55 ? c1 : c2,
      light * 0.1,
      0.02 + r * 0.32 * random(),
    );
  }
}

const C = PALETTE;

/** Gas streams together on an arm star, which lights up and blows its cloud away. */
function born(e: Effect, t: number, s: Stage): void {
  targetPosition(s, e.target, TO);
  const star = source(e, s);
  if (star) beam(s, FROM, TO, bell(t / 1.1), star.colour);
  if (t < 1.5) {
    reseed(e.seed);
    for (let i = 0; i < 170; i++) {
      const d = random() * 0.45;
      const u = easeInOut(clamp01(t - d));
      const th = random() * TAU + swing(1 - u, 0.72);
      const r = (0.07 + 0.2 * random()) * (1 - u);
      const far = 1 - u;
      const b = star ? 0 : far * 0.25;
      s.particles.add(
        lerp(TO[0]!, FROM[0]!, b) + Math.cos(th) * r,
        lerp(TO[1]!, FROM[1]!, b) + (random() - 0.5) * 0.14 * far,
        lerp(TO[2]!, FROM[2]!, b) + Math.sin(th) * r,
        random() < 0.5 ? C.sky : C.lilac,
        0.55 * bell(clamp01((t - d) / 1.1)),
        0.008 + 0.01 * random(),
      );
    }
  }
  if (once(e, FIRST, 1.25, t)) s.waves.add(TO[0]!, TO[2]!, C.sky, 0, 0.3, 1, 0.035, 0.8);
  const after = t - 1.25;
  if (after <= 0) return;
  flash(s, TO, C.sky, 1.5 * fade(after * 1.5));
  remnant(s, TO, after, 3.7, 0.1, C.sky, C.lilac, e.seed);
}

/**
 * A shooting star, then a supernova: a wave lifts the stars around it, light runs both ways
 * along its arm, and a coloured shell hangs there for a while.
 */
function supernova(e: Effect, t: number, s: Stage): void {
  const flight = 0.85;
  targetPosition(s, e.target, TO);
  const star = source(e, s);
  if (t < flight + 0.25) {
    const u = clamp01(t / flight);
    streak(
      s,
      FROM,
      TO,
      easeIn(u) * 0.35 + 0.65 * u,
      0.22,
      star ? star.colour : C.cream,
      1.2 * (1 - clamp01((t - flight) / 0.25)),
    );
  }
  if (once(e, FIRST, flight, t)) {
    s.waves.add(TO[0]!, TO[2]!, C.sun, 0, 0.75, 1.7, 0.05, 1.5);
    s.boost = Math.max(s.boost, 0.25);
  }
  const after = t - flight;
  if (after < 0) return;
  flash(s, TO, C.cream, 5 * fade(after * 2.6) + 0.9 * fade(after * 0.3), 0.15);
  if (after < 1.1)
    ring(s, TO, 0.02 + 0.2 * easeOut(after / 1.1), C.sun, 0.34 * (1 - after / 1.1), 280, 0.009);
  const a0 = Math.hypot(TO[0]!, TO[2]!);
  const arm = Math.atan2(TO[2]!, TO[0]!) - armAngle(a0) - PATTERN_SPEED * s.time;
  for (let i = 1; i < 15; i++) {
    const delay = 0.1 * i;
    if (after <= delay) break;
    const light = fade((after - delay) * 3.2);
    if (light <= 0.01) continue;
    for (let side = 1; side >= -1; side -= 2) {
      const r = a0 * (1 + side * i * 0.022);
      if (r >= 1.05) continue;
      armPoint(s, r, arm, P);
      flash(s, P, i % 3 ? C.sky : C.rose, 1.1 * light * (1 - i / 17), 0.055);
    }
  }
  remnant(s, TO, after, 11.5, 0.17, C.rose, C.sea, e.seed);
}

/** A flare at the arm star, then its light goes back where it came from. */
function takenBack(e: Effect, t: number, s: Stage): void {
  targetPosition(s, e.target, TO);
  const star = source(e, s);
  flash(s, TO, C.cream, 2 * fade(t * 4));
  streak(
    s,
    TO,
    FROM,
    easeInOut(clamp01(t - 0.15)),
    0.2,
    star ? star.colour : C.sky,
    0.8 * (1 - clamp01((t - 1.1) / 0.3)),
  );
}

/** The star flickers and everything around it spirals in, until a black hole has eaten it. */
function swallowed(e: Effect, t: number, s: Stage): void {
  targetPosition(s, e.target, TO);
  reseed(e.seed);
  flash(s, TO, C.ember, (t < 1.1 ? 1.6 : 0) * (0.7 + 0.3 * Math.sin(t * 38)), 0.09);
  for (let i = 0; i < 260; i++) {
    const d = random() * 0.9;
    const f = clamp01((t - d) / 1.7);
    // It loses height a little at first and then all at once, and the closer the faster it goes round.
    const left = Math.sqrt(1 - f);
    const r = (0.16 + 0.08 * random()) * left;
    const th = random() * TAU + 15 * (1 - Math.sqrt(left));
    if (f <= 0 || f >= 1) continue;
    s.particles.add(
      TO[0]! + Math.cos(th) * r,
      TO[1]! + (random() - 0.5) * 0.02,
      TO[2]! + Math.sin(th) * r,
      random() < 0.7 ? C.ember : C.sun,
      0.55 * bell(f),
      0.008 + 0.006 * random(),
    );
  }
  if (once(e, FIRST, 2.3, t)) s.waves.add(TO[0]!, TO[2]!, C.ember, 0, 0.28, 0.8, 0.03, 0.9);
  if (t > 2.3) flash(s, TO, C.ember, 2.4 * fade((t - 2.3) * 7), 0.1);
}

/** The comet's orbit: an ellipse round the core, how wide and how long, and where it comes and goes. */
const WIDE = 0.35;
const LONG = 0.76;
const COMES = 2.55;
const TILT = 0.36;
const PLACES = 256;
/**
 * How far round it is at equal steps of time. The line to the core sweeps equal areas in equal
 * times (Kepler), so it hangs far out and races past the core.
 */
const ROUND = (() => {
  const at = (i: number) => -COMES + (2 * COMES * i) / 4000;
  const swept = new Float32Array(4001);
  for (let i = 1; i <= 4000; i++)
    swept[i] = swept[i - 1]! + 1 / (1 + LONG * Math.cos(at(i - 0.5))) ** 2;
  const out = new Float32Array(PLACES + 2);
  for (let k = 0, i = 0; k <= PLACES + 1; k++) {
    while (i < 4000 && swept[i]! < (swept[4000]! * k) / PLACES) i++;
    out[k] = at(i);
  }
  return out;
})();

/** Where the comet is at a share of its time. */
function cometAt(f: number, out: Float32Array): void {
  const k = clamp01(f) * PLACES;
  const i = Math.floor(k);
  const round = lerp(ROUND[i]!, ROUND[i + 1]!, k - i);
  const r = WIDE / (1 + LONG * Math.cos(round));
  const across = Math.sin(round + 0.5) * r;
  out[0] = Math.cos(round + 0.5) * r;
  out[1] = -across * Math.sin(TILT);
  out[2] = across * Math.cos(TILT);
}

/**
 * A comet falls in, races round the core and leaves, its tail longer with the count. The tail is what
 * it lost a while ago: the core's light has driven that outwards since, so it points away from it.
 */
function comet(e: Effect, t: number, s: Stage): void {
  const T = 4.6;
  const f = clamp01(t / T);
  const n = 460;
  const lost = 0.55 + Math.min(1, e.amount * 0.14);
  const light = bell(clamp01(f * 1.02)) ** 0.3;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const ago = k * lost;
    if (t < ago) break;
    cometAt((t - ago) / T, P);
    const r = Math.hypot(P[0]!, P[1]!, P[2]!);
    const driven = 1 + (0.34 * ago * ago) / (r * r + 0.05);
    const j = k * 0.05;
    s.particles.add(
      P[0]! * driven + Math.sin(i * 12.9) * j,
      P[1]! * driven + Math.sin(i * 7.7) * j,
      P[2]! * driven + Math.cos(i * 4.3) * j,
      i % 3 ? C.sky : C.sea,
      (i ? 0.62 : 5) * (1 - k) ** 2 * light,
      i ? 0.011 + 0.02 * k : 0.07,
    );
  }
  if (once(e, FIRST, 2.2, t)) {
    s.waves.add(0, 0, C.sky, 0, 1.2, 2, 0.08, 1);
    s.boost = 0.35;
  }
}

/** Light runs out along one arm, stronger with the step. */
function armLight(e: Effect, t: number, s: Stage): void {
  const strength = 0.5 + 1.4 * clamp01(e.amount * 3);
  const arm = e.target % 2 ? Math.PI : 0;
  const light = bell(clamp01(t / 2.7));
  for (let i = 0; i < 150; i++) {
    const a = 0.1 + 0.92 * clamp01(t / 2.2) - (i / 150) * 0.3;
    if (a < 0.08) break;
    armPoint(s, a, arm, P);
    const j = 0.012;
    s.particles.add(
      P[0]! + Math.sin(i * 9.1) * j,
      Math.sin(i * 5.7) * j,
      P[2]! + Math.cos(i * 3.1) * j,
      i % 4 ? C.rose : C.sun,
      strength * (1 - i / 150) ** 1.6 * light * (i ? 0.62 : 3),
      i ? 0.02 : 0.08,
    );
  }
}

/** Two of its passes, close enough for sparks: when. */
const CLOSE = [2.55, 4.6] as const;

/**
 * The great one: the neighbour falls into us. Each time the two are close, stars are born
 * where their gas meets; when the cores become one, the light of it crosses everything.
 */
function collide(e: Effect, t: number, s: Stage): void {
  if (once(e, FIRST, 0, t)) s.collision?.begin();
  const c = s.collision;
  if (!c?.on) return;
  const { core, light, born } = c;
  TO[0] = core[0]!;
  TO[1] = core[1]!;
  TO[2] = core[2]!;
  // Its heart, as bright as ours is large.
  s.particles.add(TO[0], TO[1], TO[2], C.bulge, 1.5 * light, 0.2);
  s.particles.add(TO[0], TO[1], TO[2], C.cream, 2.4 * light, 0.07);
  FROM.fill(0);
  if (t < MERGE_S) {
    for (let k = 0; k < CLOSE.length; k++)
      if (once(e, SECOND << k, CLOSE[k]!, t)) {
        s.boost = 0.5 + 0.3 * k;
        s.waves.add(TO[0], TO[2], k ? C.rose : C.sky, 0, 1.4, 2, 0.08, 1.3);
      }
  }
  // Stars are born all over both while they pull at each other, and for a while after.
  const after = t - MERGE_S;
  reseed(e.seed + Math.floor(t * 12));
  for (let i = 0; i < 34 * born; i++) {
    // Around either core, where the gas is thick, and between the two.
    const near = random();
    const th = random() * TAU;
    const far = 0.07 + 0.4 * random() ** 1.5;
    P[0] = TO[0] * near + Math.cos(th) * far;
    P[1] = TO[1] * near + (random() - 0.5) * 0.16;
    P[2] = TO[2] * near + Math.sin(th) * far;
    flash(
      s,
      P,
      random() < 0.5 ? C.rose : random() < 0.5 ? C.sky : C.sun,
      1.8 * born * random(),
      0.06,
    );
  }
  if (after < 0) return;
  if (once(e, SECOND << 2, 0, after)) {
    s.boost = 2.4;
    s.pulse = 0;
    s.waves.add(0, 0, C.cream, 0, 1.7, 2.4, 0.13, 2.4);
  }
  if (once(e, SECOND << 3, 0.35, after)) s.waves.add(0, 0, C.rose, 0, 1.7, 2.8, 0.1, 1.8);
  if (once(e, SECOND << 4, 0.8, after)) s.waves.add(0, 0, C.sky, 0, 1.7, 3.2, 0.1, 1.4);
  flash(s, FROM, C.cream, 16 * fade(after * 2.4), 0.5);
  remnant(s, FROM, after, 4.6, 1.5, C.rose, C.lilac, e.seed + 1);
  // What the merger throws out: fast at first, thinning, never coming back.
  reseed(e.seed + 2);
  const f = clamp01(after / 4.4);
  if (f >= 1) return;
  for (let i = 0; i < 900; i++) {
    const th = random() * TAU;
    const y = (random() - 0.5) * 1.1;
    const far = (0.25 + 1.9 * random() ** 1.6) * easeOut(f);
    const w = th + 0.9 * easeOut(f);
    s.particles.add(
      Math.cos(w) * far,
      y * far * 0.6,
      Math.sin(w) * far,
      i % 4 ? (i % 2 ? C.sun : C.cream) : C.rose,
      0.9 * (1 - f) ** 1.7,
      0.008 + 0.01 * random(),
    );
  }
}

function smallStar(e: Effect, t: number, s: Stage): void {
  targetPosition(s, e.target, TO);
  const star = source(e, s);
  if (t < 0.8)
    streak(s, FROM, TO, easeInOut(t / 0.7), 0.16, star ? star.colour : C.sea, 0.9, 0.28, 0.014);
  if (once(e, FIRST, 0.7, t)) s.waves.add(TO[0]!, TO[2]!, C.sea, 0, 0.34, 1.1, 0.035, 1);
  const after = t - 0.7;
  if (after <= 0) return;
  flash(s, TO, C.sea, 2 * fade(after * 2));
  if (after < 1) ring(s, TO, 0.14 * easeOut(after), C.sea, 0.35 * (1 - after), 80, 0.008);
}

const SHOWER = [C.sea, C.cream, C.sky, C.rose] as const;

/** Meteors rain on the disk, each with a ring where it lands. */
function meteorShower(e: Effect, t: number, s: Stage): void {
  reseed(e.seed);
  for (let i = 0; i < 46; i++) {
    const start = random() * 3.6;
    const th = random() * TAU;
    const r = 0.15 + 0.85 * Math.sqrt(random());
    const flight = 0.7 + 0.5 * random();
    const f = (t - start) / flight;
    const c = e.burst ? C.cream : SHOWER[i % 4]!;
    TO[0] = Math.cos(th) * r;
    TO[1] = 0;
    TO[2] = Math.sin(th) * r;
    if (f > 0 && f < 1.15) {
      for (let j = 0; j < 64; j++) {
        const u = f - j * 0.0052;
        if (u < 0) break;
        if (u > 1) continue;
        s.particles.add(
          lerp(TO[0]! + 0.7, TO[0]!, u),
          1.25 * (1 - u * (0.55 + 0.45 * u)),
          lerp(TO[2]! - 0.5, TO[2]!, u),
          c,
          0.85 * (1 - j / 64) ** 2 * (j ? 0.42 : 2.4),
          j ? 0.0105 : 0.032,
        );
      }
    }
    const after = t - start - flight;
    if (after > 0 && after < 1.6) {
      flash(s, TO, c, 1.6 * fade(after * 3), 0.07);
      ring(s, TO, 0.12 * easeOut(after / 1.6), c, 0.16 * (1 - after / 1.6), 90, 0.007);
    }
  }
  if (once(e, FIRST, 3.6, t)) s.waves.add(0, 0, C.sea, 0, 1.5, 2.4, 0.1, 1.3);
}

const ARMS = [0, Math.PI] as const;
const CLEARED = [C.sky, C.lilac, C.cream] as const;

/** Both arms light up from the core outwards. */
function armsOfLight(e: Effect, t: number, s: Stage): void {
  if (once(e, FIRST, 0.2, t)) s.waves.add(0, 0, C.sky, 0, 1.5, 3.6, 0.12, 1.6);
  for (let k = 0; k < 2; k++)
    for (let i = 0; i < 200; i++) {
      const a = 0.1 + (i / 200) * 0.92;
      const d = a * 2.6;
      const light = clamp01((t - d) * 2.5) * fade(Math.max(0, t - d) * 0.75);
      if (light < 0.01) continue;
      armPoint(s, a, ARMS[k]!, P);
      s.particles.add(
        P[0]!,
        P[1]! + 0.012 * Math.sin(i),
        P[2]!,
        CLEARED[i % 3]!,
        0.8 * light,
        0.034,
      );
    }
}

/** Two dead stars spiral together, and space itself rings. */
function merger(e: Effect, t: number, s: Stage): void {
  const D = 2.9;
  TO[0] = 0.34;
  TO[1] = 0.42;
  TO[2] = 0.12;
  if (t < D) {
    const f = t / D;
    // What they lose to the waves they make: slow for long, and then ever faster (Peters' law).
    const r = 0.13 * (1 - f) ** 0.25;
    const th = -58 * (1 - f) ** 0.625;
    for (let i = 0; i < 40; i++)
      for (let k = 0; k < 2; k++) {
        const a = th + ARMS[k]! - i * Math.min(0.14, 0.03 / (1.04 - f) ** 0.375);
        s.particles.add(
          TO[0]! + Math.cos(a) * r,
          TO[1]!,
          TO[2]! + Math.sin(a) * r,
          k ? C.sky : C.sun,
          (i ? 0.5 : 3.2) * (1 - i / 40) ** 2,
          i ? 0.013 : 0.05,
        );
      }
  }
  if (once(e, FIRST, D, t)) {
    s.boost = 0.6;
    s.waves.add(0, 0, C.cream, 0, 1.6, 2.2, 0.07, 1.7);
  }
  if (once(e, SECOND, D + 0.45, t)) s.waves.add(0, 0, C.lilac, 0, 1.6, 2.4, 0.07, 1.3);
  if (once(e, THIRD, D + 0.9, t)) s.waves.add(0, 0, C.sky, 0, 1.6, 2.6, 0.07, 1);
  const after = t - D;
  if (after <= 0) return;
  flash(s, TO, C.cream, 9 * fade(after * 2.2), 0.24);
  remnant(s, TO, after, 4, 0.3, C.sun, C.lilac, 3);
}

/** Whoever pressed the button on another device: its star reaches for the core. */
function toCore(e: Effect, t: number, s: Stage): void {
  if (e.device === null || t > 1.3) return;
  const star = source(e, s);
  if (star) beam(s, FROM, ORIGIN, 1.6 * bell(t / 1.3), star.colour);
}
const ORIGIN = new Float32Array(3);

/** One breath of light around the core, on its way in or out. */
function breath(e: Effect, s: Stage, r: number, light: number, colour: Rgb): void {
  reseed(e.seed);
  for (let i = 0; i < 360; i++) {
    const th = random() * TAU + 0.5 * r;
    const at = r * (0.94 + 0.12 * random());
    s.particles.add(
      Math.cos(th) * at,
      (random() - 0.5) * 0.04,
      Math.sin(th) * at,
      colour,
      light * (0.4 + 0.6 * random()),
      0.01,
    );
  }
}

/** The timer holds its breath: the light draws back to the core. */
function focusPause(e: Effect, t: number, s: Stage): void {
  toCore(e, t, s);
  if (once(e, FIRST, 0.1, t)) s.waves.add(0, 0, C.lilac, 0.95, 0.04, 1.5, 0.1, 1);
  const f = clamp01(t / 2.2);
  s.core -= 0.35 * bell(f);
  if (f < 1) breath(e, s, lerp(0.95, 0.13, easeOut(f)), 0.6 * bell(f), C.lilac);
}

/** And lets it out again. */
function focusResume(e: Effect, t: number, s: Stage): void {
  toCore(e, t, s);
  if (once(e, FIRST, 0.1, t)) {
    s.boost = 0.55;
    s.waves.add(0, 0, C.sun, 0, 1.15, 1.7, 0.09, 1.3);
  }
  const f = clamp01(t / 2);
  if (f < 1) breath(e, s, lerp(0.13, 1.05, easeOut(f)), 0.6 * bell(f), C.sun);
}

/** Stopped early: what was gathered in the core drifts out over the disk as embers. */
function focusEnd(e: Effect, t: number, s: Stage): void {
  toCore(e, t, s);
  if (once(e, FIRST, 0, t)) s.waves.add(0, 0, C.ember, 0, 1.3, 2.6, 0.12, 0.8);
  reseed(e.seed);
  for (let i = 0; i < 240; i++) {
    const th = random() * TAU;
    const f = clamp01((t - random() * 0.6) / 3);
    const r = (0.15 + 0.85 * random()) * easeOut(f);
    s.particles.add(
      Math.cos(th + 0.7 * f) * r,
      0.12 * bell(f) * random(),
      Math.sin(th + 0.7 * f) * r,
      random() < 0.6 ? C.ember : C.lilac,
      0.55 * bell(f),
      0.011,
    );
  }
}

/** Anything that has no event of its own: one star on an arm glints, and rings once. */
function glint(e: Effect, t: number, s: Stage): void {
  targetPosition(s, e.target, TO);
  const star = source(e, s);
  const colour = star ? star.colour : C.cream;
  const lands = star ? 0.7 : 0.1;
  if (star && t < 1) streak(s, FROM, TO, easeInOut(clamp01(t / 0.8)), 0.2, colour, 0.9, 0.3, 0.015);
  if (once(e, FIRST, lands, t)) s.waves.add(TO[0]!, TO[2]!, colour, 0, 0.3, 1.1, 0.04, 0.5);
  const after = t - lands;
  if (after <= 0) return;
  flash(s, TO, colour, 2.2 * fade(after * 2.6), 0.1);
  if (after < 1.1)
    ring(s, TO, 0.12 * easeOut(after / 1.1), colour, 0.4 * (1 - after / 1.1), 90, 0.008);
}

/** Everything is drawn in to the core, which answers with a wave and lights its beacon. */
function focusStart(e: Effect, t: number, s: Stage): void {
  toCore(e, t, s);
  if (once(e, FIRST, 0, t)) s.waves.add(0, 0, C.sun, 1.5, 0.02, 1.4, 0.12, 1.1);
  if (once(e, SECOND, 1.35, t)) {
    s.boost = 1.1;
    s.waves.add(0, 0, C.sun, 0, 1.6, 2.2, 0.08, 1.6);
  }
  if (t >= 1.5) return;
  reseed(e.seed);
  for (let i = 0; i < 420; i++) {
    const th = random() * TAU;
    const d = random() * 0.5;
    const f = clamp01(t - d);
    // Let go of, it falls: slowly at first, and with all its swing.
    const left = (1 - f * f) ** (2 / 3);
    const r = (0.9 * random() + 0.25) * left;
    const turned = th + swing(left, 0.6);
    if (f <= 0 || f >= 1) continue;
    s.particles.add(
      Math.cos(turned) * r,
      (random() - 0.5) * 0.12 * left,
      Math.sin(turned) * r,
      random() < 0.5 ? C.sun : C.lilac,
      0.5 * bell(f),
      0.01,
    );
  }
}

/** The core relaxes; light settles on the disk like snow. */
function focusBreak(e: Effect, t: number, s: Stage): void {
  toCore(e, t, s);
  if (once(e, FIRST, 0, t)) s.waves.add(0, 0, C.lilac, 1.4, 0.05, 3, 0.16, 0.7);
  reseed(e.seed);
  for (let i = 0; i < 200; i++) {
    const th = random() * TAU;
    const r = random();
    const f = clamp01((t - random() * 1.2) / 2.6);
    s.particles.add(
      Math.cos(th) * r,
      0.5 * (1 - f),
      Math.sin(th) * r,
      random() < 0.5 ? C.lilac : C.rose,
      0.4 * bell(f),
      0.011,
    );
  }
}

const SHELL = [C.cream, C.sun, C.rose, C.lilac] as const;

/** The core flashes; its light crosses the galaxy and reaches the others one by one. */
function focusComplete(e: Effect, t: number, s: Stage): void {
  if (once(e, FIRST, 0, t)) {
    s.boost = 2.4;
    s.pulse = 0;
    s.waves.add(0, 0, C.cream, 0, 1.8, 2, 0.13, 2.4);
  }
  if (once(e, SECOND, 0.5, t)) s.waves.add(0, 0, C.rose, 0, 1.8, 2.4, 0.1, 1.4);
  const f = clamp01(t / 3.4);
  if (f >= 1) return;
  reseed(e.seed);
  const out = 3.4 * easeOut(f);
  const light = 0.5 * (1 - f) ** 1.5;
  for (let i = 0; i < 1100; i++) {
    const y = random() * 2 - 1;
    const a = random() * TAU;
    const h = Math.sqrt(1 - y * y);
    const r = out * (0.9 + 0.12 * random());
    s.particles.add(h * Math.cos(a) * r, y * r, h * Math.sin(a) * r, SHELL[i & 3]!, light, 0.015);
  }
}

/** A device's star flares where it stands, and its colour washes over the rim of the disk. */
function joined(e: Effect, t: number, s: Stage): void {
  const star = s.devices.find(e.device);
  if (!star) return;
  if (once(e, FIRST, 1.6, t)) s.waves.add(0, 0, star.colour, 1.35, 0.6, 1.4, 0.08, 0.9);
  if (t <= 1.5) return;
  starPosition(star, s.time, s.now, P);
  flash(s, P, star.colour, 3 * fade((t - 1.5) * 2.4), 0.14);
}

export const EFFECTS: Record<CosmicEventType, EffectSpec> = {
  task_created: { duration: 5, target: "arm-star", draw: born },
  task_completed: { duration: 13, target: "arm-star", draw: supernova },
  task_uncompleted: { duration: 1.4, target: "arm-star", draw: takenBack },
  task_deleted: { duration: 3.2, target: "arm-star", draw: swallowed },
  tasks_cleared: { duration: 6, target: "disk", draw: armsOfLight },
  overdue_postponed: { duration: 5.2, target: "disk", draw: comet },
  goal_progress: { duration: 2.8, target: "arm-star", draw: armLight },
  goal_completed: { duration: COLLISION_S, target: "disk", draw: collide },
  routine_checked: { duration: 3.4, target: "arm-star", draw: smallStar },
  routine_day_complete: { duration: 6.5, target: "disk", draw: meteorShower },
  event_arrived: { duration: 7, target: "disk", draw: merger },
  focus_started: { duration: 3.4, target: "disk", draw: focusStart },
  focus_paused: { duration: 2.4, target: "disk", draw: focusPause },
  focus_resumed: { duration: 2.4, target: "disk", draw: focusResume },
  focus_break: { duration: 4, target: "disk", draw: focusBreak },
  focus_completed: { duration: 8.5, target: "disk", draw: focusComplete },
  focus_ended: { duration: 3.8, target: "disk", draw: focusEnd },
  changed: { duration: 2.4, target: "arm-star", draw: glint },
  device_joined: { duration: 2.6, target: "disk", draw: joined },
};

/** Nobody does these; they come about. */
const BY_ITSELF: ReadonlySet<CosmicEventType> = new Set([
  "tasks_cleared",
  "event_arrived",
  "focus_completed",
  "device_joined",
]);

/** The reduced-motion stand-in for every event: a brief soft glow where it started. */
export const GLOW_SECONDS = 0.4;

function glow(e: Effect, t: number, s: Stage): void {
  const f = t / e.duration;
  if (hasOrigin(e)) {
    e.device = null;
    source(e, s);
    // Sized in screen terms: the launch point sits at a fixed share of the camera distance.
    const size = s.camera.distance * 0.03;
    s.particles.add(FROM[0]!, FROM[1]!, FROM[2]!, C.cream, 3.2 * bell(f), size);
    return;
  }
  // Nothing was tapped: the core itself breathes once.
  s.core += 0.9 * bell(f);
}

/** The devices' own stars, each with two thin rays that turn. */
export function drawDevices(s: Stage): void {
  const stars = s.devices.stars;
  for (let k = 0; k < stars.length; k++) {
    const star = stars[k]!;
    starPosition(star, s.time, s.now, P);
    const th = s.now * 1.1 + star.angle * 3;
    const light =
      (0.75 + 0.25 * Math.sin(s.now * 2.4 + star.angle)) * star.level + 1.6 * star.flare;
    flash(s, P, star.colour, 1.2 * light, 0.045 + 0.05 * star.flare);
    const cx = Math.cos(th) * 0.005;
    const cz = Math.sin(th) * 0.005;
    for (let i = 1; i < 40; i++) {
      const ray = 0.2 * (1 - i / 40) ** 2 * star.level;
      for (let side = 1; side >= -1; side -= 2) {
        const d = side * i;
        s.particles.add(
          P[0]! + cx * d,
          P[1]! + 0.00175 * d,
          P[2]! + cz * d,
          star.colour,
          ray,
          0.008 + i * 0.0005,
        );
      }
    }
  }
}

/** Staggering, caps and drops (the "coalescing" rules). */
export const STAGGER_MS = 120;
export const MAX_PER_TYPE = 6;
export const MAX_WAIT_MS = 1500;
/** What an effect leaves behind (a cloud, a collision that settles) crowds out nothing. */
export const CROWD_S = 2.6;
const POOL = 40;

export type Offer = "played" | "staggered" | "shower" | "dropped";

function emptyEffect(): Effect {
  return {
    type: "task_created",
    startAt: 0,
    duration: 0,
    target: -1,
    u: NaN,
    v: NaN,
    device: null,
    amount: 0,
    glow: false,
    burst: false,
    from: new Float32Array(3),
    launched: false,
    acted: false,
    seed: 0,
    done: 0,
  };
}

function idOf(event: CosmicEvent): string {
  if ("id" in event) return event.id;
  if (event.type === "routine_day_complete") return event.date;
  if (event.type === "device_joined") return event.device;
  return event.type;
}

function amountOf(event: CosmicEvent): number {
  if (event.type === "overdue_postponed") return Math.max(1, event.count);
  if (event.type === "goal_progress") return clamp01(event.amount);
  return 0;
}

/** Where on screen an event comes from, as a share of the viewport. */
export interface Origin {
  u: number;
  v: number;
}

export class EffectPlayer {
  private readonly pool: Effect[] = [];
  private readonly active: Effect[] = [];
  private readonly lastStart = new Map<CosmicEventType, number>();
  /** Reduced motion: every event is the short glow. */
  still = false;
  /** How many events were taken up since the start, for whoever cannot watch every moment. */
  taken = 0;

  constructor() {
    for (let i = 0; i < POOL; i++) this.pool.push(emptyEffect());
  }

  /** How many effects of a type are at their height or waiting to start. */
  private countOf(type: CosmicEventType, now: number): number {
    let n = 0;
    for (let i = 0; i < this.active.length; i++) {
      const e = this.active[i]!;
      if (e.type === type && now < e.startAt + CROWD_S * 1000) n++;
    }
    return n;
  }

  /**
   * Offers an event. The same type again within the stagger starts 120 ms after the one
   * before it; a seventh at once is dropped, unless it is a task completion, where the
   * burst becomes one meteor shower. Nothing waits longer than 1.5 s.
   */
  offer(event: CosmicEvent, origin: Origin | null, targetCount: number, now: number): Offer {
    this.prune(now);
    let type = event.type;
    let burst = false;
    if (this.countOf(type, now) >= MAX_PER_TYPE) {
      if (type !== "task_completed") return "dropped";
      for (let i = 0; i < this.active.length; i++) if (this.active[i]!.burst) return "dropped";
      type = "routine_day_complete";
      burst = true;
    }
    const last = this.lastStart.get(type);
    const startAt = last === undefined ? now : Math.max(now, last + STAGGER_MS);
    if (startAt - now > MAX_WAIT_MS) return "dropped";
    const slot = this.pool.pop() ?? this.oldest();
    if (!slot) return "dropped";

    const spec = EFFECTS[type];
    const id = idOf(event);
    slot.type = type;
    slot.startAt = startAt;
    slot.glow = this.still;
    slot.duration = this.still ? GLOW_SECONDS : spec.duration;
    slot.burst = burst;
    slot.amount = amountOf(event);
    slot.launched = false;
    slot.acted = false;
    slot.done = 0;
    slot.device = "device" in event ? (event.device ?? null) : null;
    slot.target = spec.target === "arm-star" && targetCount > 0 ? hash32(id) % targetCount : -1;
    slot.u = origin ? origin.u : NaN;
    slot.v = origin ? origin.v : NaN;
    slot.seed = hash32(id, hash32(type));
    this.active.push(slot);
    this.lastStart.set(type, startAt);
    this.taken++;
    if (burst) return "shower";
    return startAt > now ? "staggered" : "played";
  }

  /** Every slot is taken: the effect that is furthest past its height gives way. */
  private oldest(): Effect | null {
    let at = -1;
    for (let i = 0; i < this.active.length; i++)
      if (at < 0 || this.active[i]!.startAt < this.active[at]!.startAt) at = i;
    if (at < 0) return null;
    const e = this.active[at]!;
    this.active[at] = this.active[this.active.length - 1]!;
    this.active.pop();
    return e;
  }

  private prune(now: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i]!;
      if (now >= e.startAt + e.duration * 1000) {
        // Swap with the last one: no array is created, and order does not matter.
        this.active[i] = this.active[this.active.length - 1]!;
        this.active.pop();
        this.pool.push(e);
      }
    }
  }

  /** Draws every running effect into the stage. Returns how many are alive. */
  draw(stage: Stage, now: number): number {
    this.prune(now);
    for (let i = 0; i < this.active.length; i++) {
      const e = this.active[i]!;
      const t = (now - e.startAt) / 1000;
      if (t < 0) continue;
      if (!e.acted) {
        e.acted = true;
        if (!e.glow && (e.device !== null || !BY_ITSELF.has(e.type))) stage.devices.act(e.device);
      }
      if (e.glow) glow(e, t, stage);
      else EFFECTS[e.type].draw(e, t, stage);
    }
    return this.active.length;
  }

  get idle(): boolean {
    return this.active.length === 0;
  }

  effects(): readonly Effect[] {
    return this.active;
  }

  clear(): void {
    while (this.active.length > 0) this.pool.push(this.active.pop()!);
    this.lastStart.clear();
  }
}
