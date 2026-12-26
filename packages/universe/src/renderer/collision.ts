/**
 * Two galaxies collide: the great event, for a goal that is reached. The neighbour falls in,
 * passes close by, swings out on what is left of its orbit, comes back and merges with ours.
 * Both are drawn from the very same stars (`STAR_VS` in shaders.ts), so what comes in is as
 * rich as what is there; the pull of each on the other is worked out in the shader from the few
 * numbers kept here. Pure state, no GL, and `step` allocates nothing.
 */
import { clamp01, easeInOut, lerp } from "./math.ts";
import { basis, NEIGHBOUR_AT, NEIGHBOUR_NORMAL } from "./surroundings.ts";

/** When the two cores are one, and when all of it is over, in seconds. */
export const MERGE_S = 6.4;
export const COLLISION_S = 11;
/** The neighbour takes this long to become the one that falls in, and to be there again. */
const TAKE_OVER_S = 0.7;
const RETURN_S = 2.5;

/** How far apart the cores are, at which second. */
const APART = [
  [0, Math.hypot(...NEIGHBOUR_AT)],
  [2.6, 0.72],
  [3.7, 1.18],
  [4.9, 0.5],
  [5.5, 0.6],
  [MERGE_S, 0],
] as const;

export function apart(t: number): number {
  for (let i = 1; i < APART.length; i++) {
    const [from, was] = APART[i - 1]!;
    const [to, then] = APART[i]!;
    if (t < to) return lerp(was, then, easeInOut(clamp01((t - from) / (to - from))));
  }
  return 0;
}

const [E1, E2] = (() => {
  const length = Math.hypot(...NEIGHBOUR_AT);
  const a = NEIGHBOUR_AT.map((v) => v / length) as [number, number, number];
  // Across, and a little out of the plane of our disk.
  const up = [-0.42, 1, 0.36] as const;
  const b: [number, number, number] = [
    up[1] * a[2] - up[2] * a[1],
    up[2] * a[0] - up[0] * a[2],
    up[0] * a[1] - up[1] * a[0],
  ];
  const l = Math.hypot(...b);
  return [a, b.map((v) => v / l) as [number, number, number]] as const;
})();

export class Collision {
  /** The other core, in the world. */
  readonly core = new Float32Array(NEIGHBOUR_AT);
  /** Which way the pull goes. Kept when the cores meet and there is no way any more. */
  readonly towards = new Float32Array(E1);
  /** How the other disk lies in the world: a matrix, column by column. */
  readonly turned = new Float32Array(9);
  scale = 0.5;
  /** Light of the one that comes in, and of the neighbour whose place it takes: 0…1. */
  light = 0;
  standing = 1;
  /** How strongly each pulls at the other, and how far the outer stars have been wound back. */
  pull = 0;
  twist = 0;
  /** Seconds since it began, or -1. */
  since = -1;
  private angle = 0;

  get on(): boolean {
    return this.since >= 0;
  }

  /** Nothing happens while one is already on its way. */
  begin(): void {
    if (this.on) return;
    this.since = 0;
    this.angle = 0;
    this.twist = 0;
    this.write();
  }

  step(dt: number): void {
    if (!this.on) return;
    const before = this.since;
    this.since += dt;
    if (this.since >= COLLISION_S) {
      this.since = -1;
      this.pull = this.twist = this.light = 0;
      this.standing = 1;
      return;
    }
    const d = apart(this.since);
    if (before < MERGE_S) {
      this.angle += dt * Math.min(4.5, 1.05 / Math.max(d, 0.12) ** 1.3);
      this.twist += dt * this.pull * 0.8;
    } else this.twist *= Math.exp(-dt * 0.8);
    this.write();
  }

  private write(): void {
    const t = this.since;
    const d = apart(t);
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    for (let a = 0; a < 3; a++) {
      const way = E1[a]! * c + E2[a]! * s;
      this.towards[a] = way;
      this.core[a] = way * d;
    }
    const after = Math.max(0, t - MERGE_S);
    this.pull = (0.3 / (d * d + 0.3)) * clamp01(t / 1.2) * Math.exp(-after * 1.5);
    this.standing = Math.max(
      1 - clamp01(t / TAKE_OVER_S),
      clamp01((t - (COLLISION_S - RETURN_S)) / RETURN_S),
    );
    this.light = clamp01(t / TAKE_OVER_S) * (1 - easeInOut(clamp01(after / 2.4)));
    // Once merged, its stars find their way into our disk while they fade.
    const settled = easeInOut(clamp01(after / 2));
    this.scale = lerp(lerp(0.46, 0.8, easeInOut(clamp01(t / 2.6))), 1.05, settled);
    this.turn(settled);
  }

  /** The neighbour's own tilt, slowly rolling, and our own once it has settled. */
  private turn(settled: number): void {
    const roll = this.since * 0.22;
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const m = this.turned;
    for (let a = 0; a < 3; a++) {
      m[a] = lerp(U[a]! * c + W[a]! * s, a === 0 ? 1 : 0, settled);
      m[3 + a] = lerp(NORMAL[a]!, a === 1 ? 1 : 0, settled);
      m[6 + a] = lerp(W[a]! * c - U[a]! * s, a === 2 ? 1 : 0, settled);
    }
  }
}

const NORMAL = (() => {
  const l = Math.hypot(...NEIGHBOUR_NORMAL);
  return NEIGHBOUR_NORMAL.map((v) => v / l);
})();
const [U, W] = basis(NEIGHBOUR_NORMAL);
