/**
 * Two galaxies collide: the great event, for a goal that is reached. The neighbour falls in,
 * passes close by, swings out on what is left of its orbit, comes back and merges with ours.
 *
 * It is a simulation. Each galaxy is a halo of matter with a pull (`HALO`), and the two fall
 * around each other by it; what a core drags along brakes it (dynamical friction), so the orbit
 * shrinks until they are one. Every star falls in both pulls at once, on the graphics card
 * (tide.ts). The tails, the bridge between the two and the shells at the end are drawn by
 * nobody: they are what gravity makes of two disks.
 *
 * This file has the two cores and the clock of it. Pure state, no GL, and `step` allocates nothing.
 */
import { clamp01, easeInOut } from "./math.ts";
import { basis, NEIGHBOUR_AT, NEIGHBOUR_NORMAL } from "./surroundings.ts";

/** When the two cores are one, and when all of it is over, in seconds. */
export const MERGE_S = 6.4;
export const COLLISION_S = 11;
/** When the stars begin to find their way back into the spiral, and how long the last one takes. */
export const LANDS_S = 7.8;
export const LANDING_S = 3.1;
/** The neighbour takes this long to become the one that falls in, and to be there again. */
const TAKE_OVER_S = 0.7;
const RETURN_S = 2.5;

/**
 * What pulls: the square of the speed stars go round at, how soft the middle is, and where it
 * ends. Ours, and the one that comes in, which has half the mass.
 */
export const HALO = [
  [1.5, 0.1, 1.3],
  [0.75, 0.07, 0.8],
] as const;
/** The size of the other disk, beside ours. */
export const OTHER_SIZE = 0.55;
/** How it begins: how fast it goes past and falls in. And what brakes it. */
const PAST = 0.306;
const FALLS = 0.98;
const FRICTION = 0.1225;
/** The orbit is worked out in steps of its own, so that it is the same at every frame rate. */
const STEP_S = 1 / 240;

/** What a halo pulls with, as a factor of the way to it. The same as `pull` in tide.ts. */
export function pullOf(halo: readonly [number, number, number], r2: number): number {
  const [v2, soft, ends] = halo;
  return v2 / ((r2 + soft * soft) * Math.sqrt(1 + r2 / (ends * ends)));
}

const [START, SPEED] = (() => {
  const length = Math.hypot(...NEIGHBOUR_AT);
  const a = NEIGHBOUR_AT.map((v) => v / length) as [number, number, number];
  // Across, and a little out of the plane of our disk.
  const up = [-0.42, 1, 0.36] as const;
  const b = [
    up[1] * a[2] - up[2] * a[1],
    up[2] * a[0] - up[0] * a[2],
    up[0] * a[1] - up[1] * a[0],
  ] as const;
  const l = Math.hypot(...b);
  return [NEIGHBOUR_AT, a.map((v, i) => (b[i]! / l) * PAST - v * FALLS)] as const;
})();

export class Collision {
  /** The other core, in the world: ours stays where it is. */
  readonly core = new Float32Array(START);
  private readonly speed = new Float32Array(3);
  /**
   * How our core falls towards the other, and the other towards ours. Each disk is simulated
   * around its own core, and what the core does itself its stars do not see.
   */
  readonly falls = [new Float32Array(3), new Float32Array(3)] as const;
  /** How the other disk lies in the world: a matrix, column by column. */
  readonly turned = TURNED;
  /** Light of the one that comes in, and of the neighbour whose place it takes: 0…1. */
  light = 0;
  standing = 1;
  /** How strongly the two are at each other: 0…1. */
  pull = 0;
  /** How brightly new stars burn: where gas meets gas, and for a while after. */
  born = 0;
  /** Seconds since it began, or -1. */
  since = -1;
  /**
   * How much time of the stars has gone by that they were not moved for yet. Theirs begins
   * slowly: the spiral is still one when the other arrives.
   */
  owed = 0;
  private rest = 0;

  get on(): boolean {
    return this.since >= 0;
  }

  /** Seconds since the stars began to land, or -1. */
  get landing(): number {
    return this.since >= LANDS_S ? this.since - LANDS_S : -1;
  }

  /** Nothing happens while one is already on its way. */
  begin(): void {
    if (this.on) return;
    this.since = this.rest = this.owed = 0;
    this.core.set(START);
    this.speed.set(SPEED);
    this.write();
  }

  step(dt: number): void {
    if (!this.on) return;
    for (this.rest += dt; this.rest >= STEP_S; this.rest -= STEP_S) this.fall();
    if (this.since >= COLLISION_S) {
      this.since = -1;
      this.pull = this.born = this.light = this.owed = 0;
      this.standing = 1;
      return;
    }
    this.write();
  }

  /** One small step of the two cores. */
  private fall(): void {
    const t = this.since;
    this.since += STEP_S;
    if (t < LANDS_S) this.owed += STEP_S * easeInOut(clamp01((t - 0.2) / 2.2));
    const { core, speed } = this;
    if (t >= MERGE_S) {
      // One by now: what is left of the swing dies down.
      for (let a = 0; a < 3; a++) core[a]! *= 1 - STEP_S * 8;
      return;
    }
    const h = STEP_S * clamp01(t / 0.8);
    const r2 = core[0]! ** 2 + core[1]! ** 2 + core[2]! ** 2;
    const both = pullOf(HALO[0], r2) + pullOf(HALO[1], r2);
    const brake = FRICTION / (r2 + 0.09);
    for (let a = 0; a < 3; a++) {
      speed[a]! -= (core[a]! * both + speed[a]! * brake) * h;
      core[a]! += speed[a]! * h;
    }
  }

  private write(): void {
    const t = this.since;
    const { core } = this;
    const r2 = core[0]! ** 2 + core[1]! ** 2 + core[2]! ** 2;
    const [ours, others] = this.falls;
    const toOther = pullOf(HALO[1], r2);
    const toOurs = pullOf(HALO[0], r2);
    for (let a = 0; a < 3; a++) {
      ours[a] = core[a]! * toOther;
      others[a] = -core[a]! * toOurs;
    }
    const after = Math.max(0, t - MERGE_S);
    this.pull = (0.3 / (r2 + 0.3)) * clamp01(t / 1.2) * Math.exp(-after * 1.5);
    this.born = t < MERGE_S ? clamp01((this.pull - 0.25) * 1.5) : Math.exp(-after * 0.8);
    this.standing = Math.max(
      1 - clamp01(t / TAKE_OVER_S),
      clamp01((t - (COLLISION_S - RETURN_S)) / RETURN_S),
    );
    // Its stars are ours in the end, and fade into the spiral they land in.
    this.light = clamp01(t / TAKE_OVER_S) * (1 - easeInOut(clamp01((after - 0.6) / 3.2)));
  }
}

const TURNED = (() => {
  const l = Math.hypot(...NEIGHBOUR_NORMAL);
  const [u, w] = basis(NEIGHBOUR_NORMAL);
  return new Float32Array([...u, ...NEIGHBOUR_NORMAL.map((v) => v / l), ...w]);
})();
