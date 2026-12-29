import type { Pen } from "./opening";
import { dice, disc, glow, list, soften } from "./way";

/**
 * The pictures of the two pages where something is not right, 360 by 216: a place where a planet
 * should be, and a planet that came apart. Each is drawn from the time alone.
 */
export const TROUBLE = { width: 360, height: 216 };
const [cx, cy] = [180, 112];
const TAU = 6.2832;

function begin(x: Pen): void {
  x.globalAlpha = 1;
  x.globalCompositeOperation = "source-over";
  x.clearRect(0, 0, TROUBLE.width, TROUBLE.height);
}
function ball(x: Pen, px: number, py: number, s: number, light: string, dark: string): void {
  const g = x.createRadialGradient(px - s * 0.42, py - s * 0.42, s * 0.08, px, py, s * 1.06);
  g.addColorStop(0, "#fff");
  g.addColorStop(0.28, light);
  g.addColorStop(1, dark);
  x.fillStyle = g;
  disc(x, px, py, s);
}

// ── nothing here ────────────────────────────────────────────────────────────
const lostRoll = dice(41);
const LOST_DUST = list(420, () => [lostRoll() * TAU, 96 + lostRoll() * 58, lostRoll()] as const);
const around = (a: number, r: number): [number, number] => {
  const [px, py] = [Math.cos(a) * r, Math.sin(a) * r * 0.36];
  return [
    cx + px * Math.cos(-0.16) - py * Math.sin(-0.16),
    cy + px * Math.sin(-0.16) + py * Math.cos(-0.16),
  ];
};
/** Where the planet should be. */
const [gx, gy] = around(0.95, 126);

/** The way of the comet: it comes, goes round the empty place twice, finds nothing, and leaves. */
function search(k: number): [number, number] {
  const turn = (v: number): [number, number] => {
    const a = -2.2 + v * Math.PI * 4;
    return [gx + Math.cos(a) * 32, gy + Math.sin(a) * 25];
  };
  if (k < 0.32) {
    const e = k / 0.32;
    const [ex, ey] = turn(0);
    const f = 1 - (1 - e) ** 1.6;
    return [-30 + (ex + 30) * f, 22 + (ey - 22) * f - 26 * Math.sin(e * Math.PI)];
  }
  if (k < 0.74) return turn((k - 0.32) / 0.42);
  const e = (k - 0.74) / 0.26;
  const [ex, ey] = turn(1);
  return [ex + (400 - ex) * e * e, ey + (-20 - ey) * e];
}

export function drawLost(x: Pen, ms: number): void {
  const t = ms / 1000;
  const shown = Math.min(1, ms / 800);
  begin(x);
  x.globalCompositeOperation = "lighter";
  x.globalAlpha = shown;
  glow(x, cx, cy, 120, "120,80,210", 0.22);
  for (const [a0, r, c] of LOST_DUST) {
    const [px, py] = around(a0 + t * 0.05, r);
    x.globalAlpha = shown * (0.12 + 0.3 * c);
    x.fillStyle = c > 0.6 ? "#ffd9a0" : "#b9a8ff";
    x.fillRect(px, py, 0.8 + c, 0.8 + c);
  }
  const ring = (r: number, front: boolean, alpha: number) => {
    x.fillStyle = "#cfc4ff";
    x.globalAlpha = shown * alpha;
    for (let i = 0; i < 64; i++) {
      const [px, py] = around((front ? 0 : Math.PI) + (i / 64) * Math.PI, r);
      if (r === 126 && Math.hypot(px - gx, py - gy) < 27) continue;
      disc(x, px, py, front ? 1.05 : 0.75);
    }
  };
  const planets = (
    [
      [62, 5.5, "#9fc6ff", "#27356f", 5.4],
      [92, 7.5, "#ffb59e", "#7c3040", 9.5],
    ] as const
  ).map(([r, s, light, dark, year], i) => {
    const a = i * 2.4 + (t / year) * TAU;
    return { r, s, light, dark, a, z: Math.sin(a) };
  });
  const planet = ({ a, r, s, z, light, dark }: (typeof planets)[number]) => {
    x.globalCompositeOperation = "source-over";
    x.globalAlpha = shown;
    ball(x, ...around(a, r), s * (1 + 0.2 * z), light, dark);
  };
  ring(62, false, 0.24);
  ring(92, false, 0.24);
  ring(126, false, 0.26);
  for (const each of planets) if (each.z < 0) planet(each);

  x.globalCompositeOperation = "lighter";
  const breath = 1 + 0.05 * Math.sin(t * 2.1);
  x.globalAlpha = shown;
  glow(x, cx, cy, 66 * breath, "246,180,90", 0.5);
  glow(x, cx, cy, 30 * breath, "255,214,140", 0.85);
  x.globalCompositeOperation = "source-over";
  ball(x, cx, cy, 12, "#ffe7b3", "#f6b95e");
  x.globalCompositeOperation = "lighter";
  ring(62, true, 0.42);
  ring(92, true, 0.42);
  ring(126, true, 0.46);
  for (const each of planets) if (each.z >= 0) planet(each);

  // The empty place: a ring of dashes that turns and breathes.
  const p = 0.5 + 0.5 * Math.sin(t * 2.2);
  x.globalCompositeOperation = "lighter";
  x.globalAlpha = shown * (0.35 + 0.3 * p);
  glow(x, gx, gy, 40, "246,199,110", 0.3);
  x.save();
  x.translate(gx, gy);
  x.rotate(t * 0.35);
  x.globalCompositeOperation = "source-over";
  x.globalAlpha = shown * (0.65 + 0.35 * p);
  x.strokeStyle = "#f6c76e";
  x.lineWidth = 2;
  x.lineCap = "round";
  x.setLineDash([5.5, 5.808]);
  x.beginPath();
  x.arc(0, 0, 18, 0, TAU);
  x.stroke();
  x.restore();

  const u = (t % 7) / 5.2;
  if (u < 1) comet(x, u, shown);
  soften(x, TROUBLE.width, TROUBLE.height, 34, 24);
}

/** It comes from outside the picture and leaves it again. */
function comet(x: Pen, u: number, shown: number): void {
  x.globalCompositeOperation = "lighter";
  for (let i = 0; i < 64; i++) {
    const w = 1 - i / 64;
    x.globalAlpha = shown * w * w * 0.55;
    x.fillStyle = i < 12 ? "#fff3d0" : "#ffcf87";
    disc(x, ...search(u - i * 0.0026), 2.7 * w + 0.3);
  }
  const [hx, hy] = search(u);
  x.globalAlpha = shown;
  glow(x, hx, hy, 20, "255,226,170", 0.95);
  x.fillStyle = "#fff";
  disc(x, hx, hy, 2.4);
}

// ── it came apart ───────────────────────────────────────────────────────────
const brokeRoll = dice(97);
const SIZE = 51;
/** From top to bottom; the same line cuts both halves. */
const CRACK = [
  [8, -66],
  [-7, -44],
  [9, -27],
  [-11, -8],
  [7, 9],
  [-9, 28],
  [6, 45],
  [-5, 66],
] as const;
const BITS = list(46, () => ({
  y: (brokeRoll() - 0.5) * 104,
  d: brokeRoll(),
  s: 1 + brokeRoll() * 2.6,
  v: 0.4 + brokeRoll(),
  o: brokeRoll() * TAU,
  side: brokeRoll() < 0.5 ? -1 : 1,
  k: brokeRoll(),
}));
const BELT = list(520, () => [brokeRoll() * TAU, 86 + brokeRoll() * 52, brokeRoll()] as const);
const STRIPES = [
  [-34, 9, "#fff"],
  [-14, 14, "#7a4fd0"],
  [10, 8, "#ffe0ac"],
  [27, 12, "#4a2f86"],
] as const;
const crack = (x: Pen) => CRACK.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));

export function drawBroke(x: Pen, ms: number): void {
  const t = ms / 1000;
  const shown = Math.min(1, ms / 500);
  begin(x);
  // It opens with a jolt, then the halves drift and pull at each other.
  const jolt = ms < 420 ? 0 : 1 - (1 - Math.min(1, (ms - 420) / 520)) ** 3;
  const open = jolt * (10 + 3.2 * Math.sin(t * 1.25));
  const turn = jolt * (0.075 + 0.022 * Math.sin(t * 1.25 + 0.5));
  const shake = ms > 420 && ms < 900 ? (1 - (ms - 420) / 480) * 3.5 * Math.sin(ms * 0.09) : 0;
  const belt = (front: boolean) => {
    x.globalCompositeOperation = "lighter";
    for (const [a0, r, c] of BELT) {
      const a = a0 + t * 0.13;
      if (Math.sin(a) > 0 !== front) continue;
      const [px, py] = [Math.cos(a) * r, Math.sin(a) * r * 0.24];
      x.globalAlpha = shown * (0.2 + 0.5 * c) * (front ? 1 : 0.6);
      x.fillStyle = c > 0.7 ? "#ffe0ac" : "#c3b0ff";
      const s = 0.8 + c * 1.1;
      x.fillRect(
        cx + px * Math.cos(-0.3) - py * Math.sin(-0.3),
        cy + px * Math.sin(-0.3) + py * Math.cos(-0.3),
        s,
        s,
      );
    }
    x.globalCompositeOperation = "source-over";
  };
  x.globalCompositeOperation = "lighter";
  x.globalAlpha = shown;
  glow(x, cx, cy, 106, "150,95,235", 0.32);
  belt(false);

  // The heart of it, seen through the gap.
  const heart = 0.8 + 0.2 * Math.sin(t * 3.1);
  x.globalCompositeOperation = "lighter";
  x.globalAlpha = jolt;
  x.save();
  x.translate(cx, cy);
  x.scale(0.5, 1);
  x.translate(-cx, -cy);
  glow(x, cx, cy, 74, "255,170,80", 0.75 * heart);
  x.restore();
  glow(x, cx, cy, 34, "255,236,190", 0.95 * heart);

  // What flies out of it.
  x.globalCompositeOperation = "source-over";
  for (const q of BITS) {
    const c = (t * 0.16 * q.v + q.k) % 1;
    x.save();
    x.translate(cx + q.side * (2 + c * (78 + 52 * q.d)), cy + q.y * (0.5 + c * 0.6) - c * 9 * q.d);
    x.rotate(q.o + t * q.v);
    x.globalAlpha = jolt * Math.max(0, Math.sin(Math.min(1, c * 1.05) * Math.PI));
    x.fillStyle = q.d > 0.55 ? "#ffd68c" : "#a888e8";
    x.beginPath();
    x.moveTo(-q.s, -q.s * 0.5);
    x.lineTo(q.s * 0.5, -q.s);
    x.lineTo(q.s, q.s * 0.6);
    x.lineTo(-q.s * 0.4, q.s);
    x.fill();
    x.restore();
  }

  for (const side of [-1, 1]) {
    x.save();
    x.globalCompositeOperation = "source-over";
    x.globalAlpha = shown;
    x.translate(cx + side * open + shake, cy + side * open * 0.12);
    x.rotate(side * turn);
    x.beginPath();
    crack(x);
    x.lineTo(side * 90, 66);
    x.lineTo(side * 90, -66);
    x.closePath();
    x.clip();
    ball(x, 0, 0, SIZE, "#b99af0", "#2b1a58");
    x.beginPath();
    x.arc(0, 0, SIZE, 0, 7);
    x.clip();
    x.save();
    x.rotate(-0.3);
    x.globalAlpha = shown * 0.3;
    for (const [y, h, colour] of STRIPES) {
      x.fillStyle = colour;
      x.beginPath();
      x.ellipse(0, y, SIZE * 1.1, h / 2, 0, 0, 7);
      x.fill();
    }
    x.restore();
    x.globalCompositeOperation = "lighter";
    x.lineJoin = "round";
    x.globalAlpha = jolt * heart;
    for (const [w, colour] of [
      [9, "rgba(255,150,60,.28)"],
      [4, "rgba(255,196,110,.6)"],
      [1.5, "#fff3d6"],
    ] as const) {
      x.strokeStyle = colour;
      x.lineWidth = w;
      x.beginPath();
      crack(x);
      x.stroke();
    }
    x.restore();
  }
  belt(true);
}
