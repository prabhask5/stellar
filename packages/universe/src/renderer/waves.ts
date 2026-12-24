/**
 * Up to four waves of light crossing the disk at once. The star shader lifts and brightens
 * what one passes. The slots and the uniform arrays exist before the first frame.
 */
import { bell, clamp01, easeInOut, easeOut, lerp } from "./math.ts";
import { type Rgb, WHITE } from "./palette.ts";

export const MAX_WAVES = 4;

interface Wave {
  x: number;
  z: number;
  colour: Rgb;
  from: number;
  to: number;
  seconds: number;
  width: number;
  strength: number;
  t: number;
}

export class Waves {
  /** Per wave: centre x and z, radius, strength. */
  readonly shape = new Float32Array(MAX_WAVES * 4);
  /** Per wave: colour, width. */
  readonly look = new Float32Array(MAX_WAVES * 4).fill(1);
  private readonly slots: Wave[] = [];
  private running = 0;

  constructor() {
    for (let i = 0; i < MAX_WAVES; i++)
      this.slots.push({
        x: 0,
        z: 0,
        colour: WHITE,
        from: 0,
        to: 1,
        seconds: 1,
        width: 0.06,
        strength: 0,
        t: 0,
      });
  }

  /** A wave from radius `from` to `to` around a point on the disk. A fifth replaces the oldest. */
  add(
    x: number,
    z: number,
    colour: Rgb,
    from: number,
    to: number,
    seconds: number,
    width: number,
    strength: number,
  ): void {
    if (this.running === MAX_WAVES) this.drop(0);
    const w = this.slots[this.running]!;
    this.running++;
    w.x = x;
    w.z = z;
    w.colour = colour;
    w.from = from;
    w.to = to;
    w.seconds = seconds;
    w.width = width;
    w.strength = strength;
    w.t = 0;
  }

  /** Takes a slot out of the running ones, keeping their order. */
  private drop(index: number): void {
    const w = this.slots[index]!;
    for (let i = index; i < this.running - 1; i++) this.slots[i] = this.slots[i + 1]!;
    this.slots[this.running - 1] = w;
    this.running--;
  }

  step(dt: number): void {
    for (let i = this.running - 1; i >= 0; i--) {
      const w = this.slots[i]!;
      w.t += dt;
      if (w.t > w.seconds) this.drop(i);
    }
    this.shape.fill(0);
    for (let i = 0; i < this.running; i++) {
      const w = this.slots[i]!;
      const f = clamp01(w.t / w.seconds);
      const k = i * 4;
      this.shape[k] = w.x;
      this.shape[k + 1] = w.z;
      // One that closes in gathers speed; one that spreads loses it.
      this.shape[k + 2] = lerp(w.from, w.to, w.from > w.to ? easeInOut(f) : easeOut(f));
      this.shape[k + 3] = w.strength * bell(Math.min(1, f * 0.9 + 0.1)) * (1 - f * 0.4);
      this.look[k] = w.colour[0];
      this.look[k + 1] = w.colour[1];
      this.look[k + 2] = w.colour[2];
      this.look[k + 3] = w.width * (1 + f);
    }
  }

  get count(): number {
    return this.running;
  }

  clear(): void {
    this.running = 0;
    this.shape.fill(0);
  }
}
