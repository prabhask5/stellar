/**
 * How Stellar opens: a spark becomes the star of its icon, a moon draws the orbit round it, and
 * the star opens onto the app. A moment is drawn from the time alone, so any frame can be drawn by
 * itself. What is inside the open star is left clear: the page is under it.
 */
/** What both kinds of canvas can do. */
export type Pen = Omit<OffscreenCanvasRenderingContext2D, "canvas">;

export const OPENING_MS = 2700;

export const TAU = Math.PI * 2;
export const TILT = (-22 * Math.PI) / 180;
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
export const PART = 336 / 440;
export const ORBIT = [220 * PART, 82 * PART] as const;
/** The star of the icon, and how its sides are bent: from a point of it (0, STAR) to the next (STAR, 0). */
export const STAR = 164 * PART;
export const [NEAR, FAR] = [13 * PART, 56 * PART] as const;
const star = (pen: Pen): void => {
  const [r, near, far] = [STAR, NEAR, FAR];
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
export const STARS = ["#fff", "#ffe6b8", "#b9b0ff", "#fff"] as const;
export const MANY = 420;

/** All that there is to know of a moment. It is drawn from this: here with a pen, and in opening-gl.ts by the graphics card. */
export function momentOf(ms: number, W: number, H: number) {
  const cx = W / 2;
  const cy = mix(H * 0.46, H / 2, inOut(part(ms, 1450, 2300)));
  const k = Math.min(W, H, 620) / 440;
  const D = Math.hypot(W, H) / 2;
  const dive = inOut(part(ms, 1450, 2350));
  const zoom = grow(1, 8, dive);
  const born = part(ms, 300, 1050);
  const m = 1 + 1.6 * inOut(part(ms, 1450, 2500));
  const clouds = CLOUDS.map(([a, b, w, colour]) => ({
    x: cx + (a - 0.5) * W * m,
    y: cy + (b - 0.5) * H * m,
    r: w * D * 1.5,
    colour,
  }));
  const ring = part(ms, 330, 950);
  const pop = back(part(ms, 240, 680));
  const spark = out(part(ms, 40, 200));
  const beat = 1 + 0.08 * Math.sin(Math.PI * part(ms, 1200, 1450));
  const size = ms < 240 ? 0.06 * spark : mix(0.06, 1, pop);
  // Its light in four long rays, that breathe.
  const ray =
    out(part(ms, 300, 760)) *
    (1 - 0.35 * part(ms, 800, 1300)) *
    (1 + 0.5 * Math.sin(Math.PI * part(ms, 1180, 1460))) *
    (1 - dive);
  const drawn = inOut(part(ms, 520, 1180));
  const turn = -2.6 + ms / 520 + dive * 2.4;
  // The star comes closer than all else, and what is inside it is the page.
  const near = part(ms, 1450, 2660) ** 1.55;
  const open = part(ms, 1760, 2560);
  return {
    cx,
    cy,
    k,
    D,
    dive,
    zoom,
    clouds,
    cloudy: part(ms, 350, 1200),
    // The stars around it are lit from the middle outwards, and become lines as one flies.
    fast: Math.sin(Math.PI * part(ms, 1450, 2450)),
    born,
    /** A ring that runs out from it, while it does. */
    ring:
      ring > 0 && ring < 1
        ? { r: out(ring) * 250 * k, wide: 6 * (1 - ring) + 0.5, alpha: (1 - ring) * 0.75 }
        : null,
    glow: { r: 190 * k * zoom * beat, alpha: out(part(ms, 200, 620)) * (1 - 0.6 * dive) },
    rays:
      ray > 0.01
        ? [0, 1, 2, 3].map((i) => ({
            long: (i % 2 ? 330 : 430) * k * ray,
            turn: (i * Math.PI) / 2 + (1 - pop) * 0.9,
          }))
        : [],
    drawn,
    turn,
    moons: [
      [turn, 34 * PART, "#c3b8ff"],
      [turn + 2.88, 20 * PART, "#f5f3ff"],
    ] as const,
    moonlit: part(ms, 540, 720),
    star: {
      scale: k * size * beat * grow(1, D / k / 26, near),
      turn: (1 - pop) * 0.9 + near * 0.35,
      alpha: ms < 240 ? spark : 1,
    },
    /** How large what is open of the star is, against the star, and how clear. */
    hole:
      open > 0
        ? { scale: grow(0.08, 1, inOut(open) * 0.45 + open * 0.55), alpha: clamp(open * 5) }
        : null,
  };
}
export type Moment = ReturnType<typeof momentOf>;

/** One of the stars around it: where its line begins and ends, how wide it is, how light, and its colour. */
export function starAt(
  i: number,
  ms: number,
  { born, D, dive, fast, cx, cy }: Moment,
): readonly [x: number, y: number, x2: number, y2: number, wide: number, alpha: number] | null {
  const a = random(i) * TAU;
  const r0 = (0.07 + 0.95 * random(i, 2)) * D;
  const lit = clamp((born * 1.4 - r0 / D) * 5);
  if (!lit) return null;
  const r = r0 * grow(1, 6, dive);
  const tail = fast * r * 0.34 + 0.1;
  return [
    cx + Math.cos(a) * r,
    cy + Math.sin(a) * r,
    cx + Math.cos(a) * (r + tail),
    cy + Math.sin(a) * (r + tail),
    (0.9 + 2.4 * random(i, 3) ** 4) * (1 + dive),
    lit * (0.35 + 0.6 * random(i, 4)) * (0.75 + 0.25 * Math.sin(ms / 170 + i)),
  ];
}

/** The pieces of the orbit behind the star, or before it: from one angle to another. */
export function arcsOf({ drawn, turn }: Moment, front: boolean): readonly [number, number][] {
  const arcs: [number, number][] = [];
  if (!(drawn > 0)) return arcs;
  const isWhole = drawn === 1;
  for (let m = isWhole ? 0 : -4; m < (isWhole ? 1 : 5); m++) {
    const low = (front ? 0 : Math.PI) + m * TAU;
    const a = Math.max(isWhole ? -Infinity : turn - drawn * TAU, low);
    const b = Math.min(isWhole ? Infinity : turn, low + Math.PI);
    if (b > a) arcs.push([a, b]);
  }
  return arcs;
}
/** Beside the star a moon is on the line, on both halves of it. */
export const isBeforeIt = (a: number): boolean => Math.sin(a) > 0 || Math.abs(Math.cos(a)) > 0.6;

export function drawOpening(pen: Pen, ms: number, W: number, H: number): void {
  const x = pen;
  const at = momentOf(ms, W, H);
  const { cx, cy, k, dive, zoom } = at;
  x.globalCompositeOperation = "source-over";
  x.globalAlpha = 1;
  drawOpeningSky(x, W, H, cy);

  for (const { x: px, y: py, r, colour } of at.clouds) {
    const cloud = x.createRadialGradient(px, py, 0, px, py, r);
    cloud.addColorStop(0, `${colour}66`);
    cloud.addColorStop(1, `${colour}00`);
    x.globalAlpha = at.cloudy;
    x.fillStyle = cloud;
    x.fillRect(0, 0, W, H);
  }

  x.lineCap = "round";
  for (let i = 0; i < MANY; i++) {
    const one = starAt(i, ms, at);
    if (!one) continue;
    x.strokeStyle = STARS[i % 4]!;
    x.globalAlpha = one[5];
    x.lineWidth = one[4];
    x.beginPath();
    x.moveTo(one[0], one[1]);
    x.lineTo(one[2], one[3]);
    x.stroke();
  }

  if (at.ring) {
    x.globalAlpha = at.ring.alpha;
    x.strokeStyle = "#ffe9c0";
    x.lineWidth = at.ring.wide;
    x.beginPath();
    x.arc(cx, cy, at.ring.r, 0, TAU);
    x.stroke();
  }

  const R = at.glow.r;
  const glow = x.createRadialGradient(cx, cy, 0, cx, cy, R);
  glow.addColorStop(0, "#ffe9c0f2");
  glow.addColorStop(0.35, "#f6c76e6b");
  glow.addColorStop(1, "#f6c76e00");
  x.globalAlpha = at.glow.alpha;
  x.fillStyle = glow;
  x.fillRect(cx - R, cy - R, 2 * R, 2 * R);

  for (const { long, turn } of at.rays) {
    const light = x.createLinearGradient(0, 0, long, 0);
    light.addColorStop(0, "#fff3d0");
    light.addColorStop(0.35, "#f6c76e88");
    light.addColorStop(1, "#f6c76e00");
    x.save();
    x.translate(cx, cy);
    x.rotate(turn);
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
  const orbit = (front: boolean) => {
    x.save();
    x.translate(cx, cy);
    x.scale(k * zoom, k * zoom);
    x.rotate(TILT);
    x.globalAlpha = 1 - dive * 0.6;
    x.strokeStyle = "#9d8cff";
    x.lineWidth = 20 * PART;
    // Whole, its two halves only touch: seen through, round ends would lie over each other.
    x.lineCap = at.drawn === 1 ? "butt" : "round";
    for (const [a, b] of arcsOf(at, front)) {
      x.beginPath();
      x.ellipse(0, 0, ...ORBIT, 0, a, b);
      x.stroke();
    }
    for (const [a, r, colour] of at.moons) {
      if (isBeforeIt(a) !== front) continue;
      x.globalAlpha = at.moonlit;
      x.fillStyle = colour;
      x.beginPath();
      x.arc(Math.cos(a) * ORBIT[0], Math.sin(a) * ORBIT[1], r * (1 + 0.35 * Math.sin(a)), 0, TAU);
      x.fill();
    }
    x.restore();
  };
  orbit(false);

  x.save();
  x.translate(cx, cy);
  x.rotate(at.star.turn);
  x.scale(at.star.scale, at.star.scale);
  x.globalAlpha = at.star.alpha;
  const body = x.createLinearGradient(-0.6 * STAR, -STAR, 0.6 * STAR, STAR);
  body.addColorStop(0, "#ffe0a0");
  body.addColorStop(1, "#f6bd58");
  x.fillStyle = body;
  star(x);
  x.fill();
  if (at.hole) {
    x.scale(at.hole.scale, at.hole.scale);
    x.fillStyle = "#fffaf0";
    star(x);
    x.fill();
    x.scale(0.94, 0.94);
    x.globalCompositeOperation = "destination-out";
    x.globalAlpha = at.hole.alpha;
    star(x);
    x.fill();
  }
  x.restore();
  if (dive < 0.97) orbit(true);
}
