import type { Pen } from "./opening";

/**
 * What is seen while the whole app is on its way: planets round their sun, from the side, and a
 * comet that flies by. A strip of 640 by 210, drawn from the time alone.
 */
export const WAY = { width: 640, height: 210 };
const { width: W, height: H } = WAY;
const [cx, cy] = [W / 2, H / 2 + 2];
const FLAT = 0.27;
const TILT = -0.075;
const TAU = 6.283;

/** Always the same numbers, from the same seed. */
export const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const list = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));

export function glow(x: Pen, px: number, py: number, r: number, rgb: string, alpha: number): void {
  const g = x.createRadialGradient(px, py, 0, px, py, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g;
  x.fillRect(px - r, py - r, 2 * r, 2 * r);
}
export function disc(x: Pen, px: number, py: number, r: number): void {
  x.beginPath();
  x.arc(px, py, Math.max(0, r), 0, 7);
  x.fill();
}

const roll = dice(77);
const STARS = list(
  150,
  () => [roll() * W, roll() * H, roll() * 1.1 + 0.25, roll() * 6.3, roll()] as const,
);
const DUST = list(1500, () => {
  const a = roll() * TAU;
  const r = 70 + roll() ** 0.8 * 230;
  return [a, r * (1 + (roll() - 0.5) * 0.1), roll(), (roll() - 0.5) * (4 + r * 0.03)] as const;
});
/** Its orbit, its size, its light and dark side, how long its year is, where it begins, and a ring. */
const PLANETS = [
  [92, 5, "#f5d9a4", "#8a5b34", 5200, 0, false],
  [150, 8.5, "#9fc6ff", "#27356f", 9000, 2.1, false],
  [214, 12.5, "#d9b6ff", "#4a2f86", 14500, 4.2, true],
  [284, 7, "#ffb59e", "#7c3040", 21000, 1.1, false],
] as const;

const at = (a: number, r: number, z = 0): [number, number] => {
  const px = Math.cos(a) * r;
  const py = Math.sin(a) * r * FLAT + z;
  return [
    cx + px * Math.cos(TILT) - py * Math.sin(TILT),
    cy + px * Math.sin(TILT) + py * Math.cos(TILT),
  ];
};

export function drawWay(x: Pen, ms: number): void {
  const t = ms / 1000;
  const shown = Math.min(1, ms / 900);
  x.clearRect(0, 0, W, H);
  x.globalCompositeOperation = "source-over";
  for (const [sx, sy, r, p, c] of STARS) {
    x.globalAlpha = (0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.3 + p))) * shown;
    x.fillStyle = c > 0.8 ? "#ffdfae" : c > 0.6 ? "#bcd0ff" : "#fff";
    x.fillRect(sx, sy, r, r);
  }
  x.globalCompositeOperation = "lighter";
  x.globalAlpha = shown;
  glow(x, cx, cy, 190, "120,80,210", 0.2);

  const planets = PLANETS.map(([r, s, light, dark, year, from, ring]) => {
    const a = from + (ms / year) * TAU;
    return { a, r, s, light, dark, ring, z: Math.sin(a), p: at(a, r) };
  });
  for (const [a0, r, c, z] of DUST) {
    const a = a0 + ((t * 9) / r ** 1.02) * 1.1;
    const [px, py] = at(a, r, z);
    const front = Math.sin(a);
    x.globalAlpha = shown * (0.14 + 0.34 * c) * (0.65 + 0.35 * front);
    x.fillStyle = r < 120 ? "#ffd9a0" : r < 200 ? "#c9a8ff" : "#8fa6ff";
    const s = 0.7 + c * 0.9 + front * 0.3;
    x.fillRect(px, py, s, s);
  }
  const orbit = (r: number, front: boolean) => {
    x.fillStyle = "#cfc4ff";
    x.globalAlpha = shown * (front ? 0.42 : 0.2);
    for (let i = 0; i < 90; i++)
      disc(x, ...at((front ? 0 : Math.PI) + (i / 90) * Math.PI, r), front ? 0.95 : 0.7);
  };
  const planet = ({
    a,
    r,
    s: size,
    light,
    dark,
    ring,
    z,
    p: [px, py],
  }: (typeof planets)[number]) => {
    const s = size * (1 + 0.22 * z);
    x.globalCompositeOperation = "lighter";
    x.fillStyle = light;
    // The trail it leaves.
    for (let i = 1; i < 44; i++) {
      x.globalAlpha = shown * 0.32 * (1 - i / 44) ** 2;
      disc(x, ...at(a - i * 0.013 * (200 / r + 0.4), r), s * 0.62 * (1 - i / 44));
    }
    x.globalCompositeOperation = "source-over";
    const [dx, dy] = [cx - px, (cy - py) * 2];
    const l = Math.hypot(dx, dy) || 1;
    const half = (near: boolean) => {
      const [from, to] = near ? [0, Math.PI] : [Math.PI, 2 * Math.PI];
      x.save();
      x.translate(px, py);
      x.rotate(-0.34);
      x.strokeStyle = "#f0d9b0";
      for (const [w, alpha, rx, ry] of [
        [2.4, 0.9, 1.95, 0.55],
        [1, 0.5, 2.35, 0.68],
      ] as const) {
        x.lineWidth = w;
        x.globalAlpha = shown * alpha;
        x.beginPath();
        x.ellipse(0, 0, s * rx, s * ry, 0, from, to);
        x.stroke();
      }
      x.restore();
    };
    if (ring) half(false);
    // Lit from the sun's side.
    const [lx, ly] = [px + (dx / l) * s * 0.55, py + (dy / l) * s * 0.55];
    const ball = x.createRadialGradient(lx, ly, s * 0.1, px, py, s * 1.05);
    ball.addColorStop(0, "#fff");
    ball.addColorStop(0.3, light);
    ball.addColorStop(1, dark);
    x.globalAlpha = shown;
    x.fillStyle = ball;
    disc(x, px, py, s);
    if (ring) half(true);
  };

  x.globalCompositeOperation = "lighter";
  for (const [r] of PLANETS) orbit(r, false);
  const byDepth = [...planets].sort((a, b) => a.z - b.z);
  for (const each of byDepth) if (each.z < 0) planet(each);

  x.globalCompositeOperation = "lighter";
  x.globalAlpha = shown;
  const breath = 1 + 0.05 * Math.sin(t * 2.1);
  glow(x, cx, cy, 96 * breath, "246,180,90", 0.5);
  glow(x, cx, cy, 42 * breath, "255,214,140", 0.85);
  x.globalCompositeOperation = "source-over";
  const sun = x.createRadialGradient(cx, cy, 0, cx, cy, 19);
  sun.addColorStop(0, "#fffdf4");
  sun.addColorStop(0.6, "#ffe2a6");
  sun.addColorStop(1, "#f6b95e");
  x.fillStyle = sun;
  disc(x, cx, cy, 18 * Math.min(1, shown * 1.1));

  x.globalCompositeOperation = "lighter";
  for (const [r] of PLANETS) orbit(r, true);
  for (const each of byDepth) if (each.z >= 0) planet(each);

  // The comet, from one side to the other.
  const c = (ms % 5200) / 3000;
  if (c < 1) {
    const path = (u: number): [number, number] => [
      -60 + u * 780,
      34 + Math.sin(u * 2.4) * 62 + (u - 0.5) * 30,
    ];
    x.globalCompositeOperation = "lighter";
    for (let i = 0; i < 90; i++) {
      const [qx, qy] = path(c - i * 0.0021);
      const w = 1 - i / 90;
      x.globalAlpha = w * w * 0.55;
      x.fillStyle = i < 16 ? "#fff3d0" : "#ffcf87";
      disc(x, qx, qy + Math.sin(i * 12.9 + ms * 0.01) * i * 0.012, 2.6 * w + 0.3);
    }
    const [hx, hy] = path(c);
    x.globalAlpha = 1;
    glow(x, hx, hy, 20, "255,226,170", 0.95);
    x.fillStyle = "#fff";
    disc(x, hx, hy, 2.4);
  }
  // All its edges fade into the sky: the light of the sun is wider than the strip is high.
  soften(x, W, H, 70, 60);
}

/** The edges of a picture fade into what is behind it, so nothing that leaves it is cut off. */
export function soften(x: Pen, w: number, h: number, sides: number, ends: number): void {
  x.globalAlpha = 1;
  x.globalCompositeOperation = "destination-out";
  const edge = (fromX: number, fromY: number, toX: number, toY: number) => {
    const end = x.createLinearGradient(fromX, fromY, toX, toY);
    end.addColorStop(0, "#000");
    end.addColorStop(1, "transparent");
    x.fillStyle = end;
    x.fillRect(0, 0, w, h);
  };
  if (sides) {
    edge(0, 0, sides, 0);
    edge(w, 0, w - sides, 0);
  }
  if (ends) {
    edge(0, 0, 0, ends);
    edge(0, h, 0, h - ends);
  }
  x.globalCompositeOperation = "source-over";
}
