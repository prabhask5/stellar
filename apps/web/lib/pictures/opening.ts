/**
 * How Stellar opens: a spark becomes the star of its icon, a moon draws the orbit round it, and
 * the star opens onto the app. A moment is drawn from the time alone, so any frame can be drawn by
 * itself. What is inside the open star is left clear: the page is under it.
 */
/** What both kinds of canvas can do. */
export type Pen = Omit<OffscreenCanvasRenderingContext2D, "canvas">;

export const OPENING_MS = 2700;

const TAU = Math.PI * 2;
const TILT = (-22 * Math.PI) / 180;
const clamp = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far `t` is on its way from a to b. */
const part = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const out = (t: number) => 1 - (1 - clamp(t)) ** 3;
const inOut = (t: number) => ((t = clamp(t)), t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);
const back = (t: number) => ((t = clamp(t)), 1 + 2.9 * (t - 1) ** 3 + 1.9 * (t - 1) ** 2);
const grow = (a: number, b: number, t: number) => a * (b / a) ** t;
const random = (a: number, b = 1) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The icon it begins with is the night's drawing (assets/icon-night.svg), whose orbit is 440 across. Here
 * that is 336, and everything of it is in the same proportion.
 */
const PART = 336 / 440;
const ORBIT = [220 * PART, 82 * PART] as const;
/** The star of the icon. */
const STAR = 164 * PART;
const star = (pen: Pen): void => {
  const [r, near, far] = [STAR, 13 * PART, 56 * PART];
  pen.beginPath();
  pen.moveTo(0, -r);
  pen.bezierCurveTo(near, -far, far, -near, r, 0);
  pen.bezierCurveTo(far, near, near, far, 0, r);
  pen.bezierCurveTo(-near, far, -far, near, -r, 0);
  pen.bezierCurveTo(-far, -near, -near, -far, 0, -r);
};

/** The sky it all happens in. Alone, it is the picture that iOS shows before the app is there. */
export function drawOpeningSky(pen: Pen, W: number, H: number, cy = H * 0.46): void {
  const sky = pen.createRadialGradient(W / 2, cy, 0, W / 2, cy, Math.hypot(W, H) / 2);
  sky.addColorStop(0, "#2a1d6b");
  sky.addColorStop(0.55, "#120e33");
  sky.addColorStop(1, "#070615");
  pen.fillStyle = sky;
  pen.fillRect(0, 0, W, H);
}

const CLOUDS = [
  [0.2, 0.75, 0.62, "#6a3f9a"],
  [0.85, 0.22, 0.6, "#3a3f9e"],
  [0.62, 0.62, 0.42, "#9a4a6e"],
] as const;
const STARS = ["#fff", "#ffe6b8", "#b9b0ff", "#fff"] as const;

export function drawOpening(pen: Pen, ms: number, W: number, H: number): void {
  const x = pen;
  const cx = W / 2;
  const cy = mix(H * 0.46, H / 2, inOut(part(ms, 1450, 2300)));
  const k = Math.min(W, H, 620) / 440;
  const D = Math.hypot(W, H) / 2;
  const dive = inOut(part(ms, 1450, 2350));
  const zoom = grow(1, 8, dive);
  const born = part(ms, 300, 1050);
  x.globalCompositeOperation = "source-over";
  x.globalAlpha = 1;
  drawOpeningSky(x, W, H, cy);

  for (const [a, b, w, colour] of CLOUDS) {
    const m = 1 + 1.6 * inOut(part(ms, 1450, 2500));
    const [px, py] = [cx + (a - 0.5) * W * m, cy + (b - 0.5) * H * m];
    const cloud = x.createRadialGradient(px, py, 0, px, py, w * D * 1.5);
    cloud.addColorStop(0, `${colour}66`);
    cloud.addColorStop(1, `${colour}00`);
    x.globalAlpha = part(ms, 350, 1200);
    x.fillStyle = cloud;
    x.fillRect(0, 0, W, H);
  }

  // The stars around it are lit from the middle outwards, and become lines as one flies.
  const fast = Math.sin(Math.PI * part(ms, 1450, 2450));
  x.lineCap = "round";
  for (let i = 0; i < 420; i++) {
    const a = random(i) * TAU;
    const r0 = (0.07 + 0.95 * random(i, 2)) * D;
    const lit = clamp((born * 1.4 - r0 / D) * 5);
    if (!lit) continue;
    const r = r0 * grow(1, 6, dive);
    const tail = fast * r * 0.34 + 0.1;
    x.strokeStyle = STARS[i % 4]!;
    x.globalAlpha = lit * (0.35 + 0.6 * random(i, 4)) * (0.75 + 0.25 * Math.sin(ms / 170 + i));
    x.lineWidth = (0.9 + 2.4 * random(i, 3) ** 4) * (1 + dive);
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    x.lineTo(cx + Math.cos(a) * (r + tail), cy + Math.sin(a) * (r + tail));
    x.stroke();
  }

  const ring = part(ms, 330, 950);
  if (ring > 0 && ring < 1) {
    x.globalAlpha = (1 - ring) * 0.75;
    x.strokeStyle = "#ffe9c0";
    x.lineWidth = 6 * (1 - ring) + 0.5;
    x.beginPath();
    x.arc(cx, cy, out(ring) * 250 * k, 0, TAU);
    x.stroke();
  }

  const pop = back(part(ms, 240, 680));
  const spark = out(part(ms, 40, 200));
  const beat = 1 + 0.08 * Math.sin(Math.PI * part(ms, 1200, 1450));
  const size = ms < 240 ? 0.06 * spark : mix(0.06, 1, pop);
  const R = 190 * k * zoom * beat;
  const glow = x.createRadialGradient(cx, cy, 0, cx, cy, R);
  glow.addColorStop(0, "#ffe9c0f2");
  glow.addColorStop(0.35, "#f6c76e6b");
  glow.addColorStop(1, "#f6c76e00");
  x.globalAlpha = out(part(ms, 200, 620)) * (1 - 0.6 * dive);
  x.fillStyle = glow;
  x.fillRect(cx - R, cy - R, 2 * R, 2 * R);

  // Its light in four long rays, that breathe.
  const ray =
    out(part(ms, 300, 760)) *
    (1 - 0.35 * part(ms, 800, 1300)) *
    (1 + 0.5 * Math.sin(Math.PI * part(ms, 1180, 1460))) *
    (1 - dive);
  if (ray > 0.01)
    for (let i = 0; i < 4; i++) {
      const long = (i % 2 ? 330 : 430) * k * ray;
      const light = x.createLinearGradient(0, 0, long, 0);
      light.addColorStop(0, "#fff3d0");
      light.addColorStop(0.35, "#f6c76e88");
      light.addColorStop(1, "#f6c76e00");
      x.save();
      x.translate(cx, cy);
      x.rotate((i * Math.PI) / 2 + (1 - pop) * 0.9);
      x.globalAlpha = 0.85;
      x.fillStyle = light;
      x.beginPath();
      x.moveTo(0, -3.2 * k);
      x.lineTo(long, 0);
      x.lineTo(0, 3.2 * k);
      x.fill();
      x.restore();
    }

  // The orbit: half of it behind the star, half before it.
  const drawn = inOut(part(ms, 520, 1180));
  const turn = -2.6 + ms / 520 + dive * 2.4;
  const orbit = (front: boolean) => {
    x.save();
    x.translate(cx, cy);
    x.scale(k * zoom, k * zoom);
    x.rotate(TILT);
    if (drawn > 0) {
      x.globalAlpha = 1 - dive * 0.6;
      x.strokeStyle = "#9d8cff";
      x.lineWidth = 20 * PART;
      // Whole, its two halves only touch: seen through, round ends would lie over each other.
      const isWhole = drawn === 1;
      x.lineCap = isWhole ? "butt" : "round";
      for (let m = isWhole ? 0 : -4; m < (isWhole ? 1 : 5); m++) {
        const low = (front ? 0 : Math.PI) + m * TAU;
        const a = Math.max(isWhole ? -Infinity : turn - drawn * TAU, low);
        const b = Math.min(isWhole ? Infinity : turn, low + Math.PI);
        if (b <= a) continue;
        x.beginPath();
        x.ellipse(0, 0, ...ORBIT, 0, a, b);
        x.stroke();
      }
    }
    for (const [a, r, colour] of [
      [turn, 34 * PART, "#c3b8ff"],
      [turn + 2.88, 20 * PART, "#f5f3ff"],
    ] as const) {
      // Beside the star it is on the line, on both halves of it.
      if ((Math.sin(a) > 0 || Math.abs(Math.cos(a)) > 0.6) !== front) continue;
      x.globalAlpha = part(ms, 540, 720);
      x.fillStyle = colour;
      x.beginPath();
      x.arc(Math.cos(a) * ORBIT[0], Math.sin(a) * ORBIT[1], r * (1 + 0.35 * Math.sin(a)), 0, TAU);
      x.fill();
    }
    x.restore();
  };
  orbit(false);

  // The star comes closer than all else, and what is inside it is the page.
  const near = part(ms, 1450, 2660) ** 1.55;
  const open = part(ms, 1760, 2560);
  const big = k * size * beat * grow(1, D / k / 26, near);
  x.save();
  x.translate(cx, cy);
  x.rotate((1 - pop) * 0.9 + near * 0.35);
  x.scale(big, big);
  x.globalAlpha = ms < 240 ? spark : 1;
  const body = x.createLinearGradient(-0.6 * STAR, -STAR, 0.6 * STAR, STAR);
  body.addColorStop(0, "#ffe0a0");
  body.addColorStop(1, "#f6bd58");
  x.fillStyle = body;
  star(x);
  x.fill();
  if (open > 0) {
    const h = grow(0.08, 1, inOut(open) * 0.45 + open * 0.55);
    x.scale(h, h);
    x.fillStyle = "#fffaf0";
    star(x);
    x.fill();
    x.scale(0.94, 0.94);
    x.globalCompositeOperation = "destination-out";
    x.globalAlpha = clamp(open * 5);
    star(x);
    x.fill();
  }
  x.restore();
  if (dive < 0.97) orbit(true);
}
