/**
 * The owner's devices in the sky: one small star each, in its own colour, on a wide circle
 * around the galaxy. What happens on a device comes from its star. No GL, no allocation
 * while drawing.
 */
import { clamp01, easeOut, lerp } from "./math.ts";
import { PALETTE, type Rgb } from "./palette.ts";

export interface DeviceStar {
  id: string;
  /** `sp_devices.star`: decides the colour and the place, the same on every device. */
  star: number;
  /** Connected right now. The others stay, dimmer. */
  online: boolean;
  /** The one this sky is on. */
  current?: boolean;
}

/** Where each star stands on the circle, in radians. docs/iphone-app.md lists the same table. */
const ANGLES = [0.45, 2.75, 4.65, 1.6, 3.7, 5.55, 0.98, 2.15] as const;
const RADIUS = 1.28;
const HEIGHT = 0.34;
/** A new star falls in from out there. */
const FAR = 5;
const HIGH = 3;
const ARRIVE_S = 1.8;
export const MAX_DEVICES = 12;
const DIM = 0.3;

export const starAngle = (star: number): number =>
  ANGLES[star % ANGLES.length]! + Math.floor(star / ANGLES.length) * 0.3;
export const starColour = (star: number): Rgb =>
  PALETTE.stars[star % PALETTE.stars.length] ?? PALETTE.sun;

export interface Star {
  id: string;
  angle: number;
  colour: Rgb;
  born: number;
  online: boolean;
  /** Eased towards `online`. */
  level: number;
  current: boolean;
  /** Something is being done on it: 1, and fading. */
  flare: number;
}

export class Devices {
  readonly stars: Star[] = [];
  private seen = false;

  /** The devices as they are now. The first list is simply there; a later one arrives. */
  set(list: readonly DeviceStar[], now: number): void {
    for (let i = this.stars.length - 1; i >= 0; i--)
      if (!list.some((d) => d.id === this.stars[i]!.id)) this.stars.splice(i, 1);
    for (const d of list.slice(0, MAX_DEVICES)) {
      const known = this.stars.find((s) => s.id === d.id);
      if (known) {
        known.online = d.online;
        known.current = d.current ?? false;
      } else
        this.stars.push({
          id: d.id,
          angle: starAngle(d.star),
          colour: starColour(d.star),
          born: this.seen ? now : -99,
          online: d.online,
          level: d.online ? 1 : DIM,
          current: d.current ?? false,
          flare: 0,
        });
    }
    if (list.length > 0) this.seen = true;
  }

  find(id: string | null): Star | null {
    if (id === null) return null;
    for (let i = 0; i < this.stars.length; i++) if (this.stars[i]!.id === id) return this.stars[i]!;
    return null;
  }

  /** Its star answers for what is done on it; without an id, that is this device. */
  act(id: string | null): void {
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i]!;
      if (id === null ? s.current : s.id === id) s.flare = 1;
    }
  }

  step(dt: number): void {
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i]!;
      s.flare *= Math.exp(-1.6 * dt);
      s.level = lerp(s.level, s.online ? 1 : DIM, 1 - Math.exp(-2.5 * dt));
    }
  }
}

/** Where a device's star is: `time` turns the circle slowly, `now` is for its arrival. */
export function starPosition(
  s: Star,
  time: number,
  now: number,
  out: Float32Array | number[],
): void {
  const th = s.angle + time * 0.02;
  const e = easeOut(clamp01((now - s.born) / ARRIVE_S));
  const r = lerp(FAR, RADIUS, e);
  out[0] = Math.cos(th) * r;
  out[1] = lerp(HIGH, HEIGHT, e);
  out[2] = Math.sin(th) * r;
}
