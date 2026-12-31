/**
 * The opening, drawn by the graphics card: the same moments as with a pen (`momentOf`), to the pixel. In
 * a worker Safari paints with the processor alone, and a screen like a MacBook's took it a tenth of a
 * second a picture.
 */
import {
  arcsOf,
  drawOpening,
  FAR,
  isBeforeIt,
  MANY,
  momentOf,
  NEAR,
  ORBIT,
  PART,
  type Pen,
  STAR,
  starAt,
  STARS,
  TILT,
} from "./opening";

type Gl = WebGL2RenderingContext;
type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const all = hex.length === 4 ? hex.replace(/[\da-f]/gi, "$&$&") : hex;
  return [1, 3, 5].map((i) => parseInt(all.slice(i, i + 2), 16) / 255) as Rgb;
};

const HEAD = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uDense;
`;
/** A corner of the screen, or of a box in the units of what is in it. */
const PLACE = `
uniform vec4 uAt; // where its middle is, how large it is, how far it is turned
vec4 place(vec2 p) {
  float c = cos(uAt.w), s = sin(uAt.w);
  vec2 q = uAt.xy + uAt.z * vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  return vec4(q.x / uSize.x * 2. - 1., 1. - q.y / uSize.y * 2., 0., 1.);
}`;

const SKY_VS = `${HEAD}
out vec2 v;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.;
  v = p * uSize;
  gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., 0., 1.);
}`;
const SKY_FS = `${HEAD}
in vec2 v;
out vec4 o;
uniform vec3 uMiddle, uClouds[3], uTints[3];
uniform float uCloudy;
void main() {
  float t = distance(v, uMiddle.xy) / uMiddle.z;
  vec3 c = t < .55
    ? mix(vec3(42., 29., 107.), vec3(18., 14., 51.), t / .55)
    : mix(vec3(18., 14., 51.), vec3(7., 6., 21.), min(1., (t - .55) / .45));
  c /= 255.;
  for (int i = 0; i < 3; i++)
    c = mix(c, uTints[i], .4 * max(0., 1. - distance(v, uClouds[i].xy) / uClouds[i].z) * uCloudy);
  o = vec4(c, 1.);
}`;

const LINE_VS = `${HEAD}
layout(location = 0) in vec4 aEnds;
layout(location = 1) in vec2 aLook; // half its width, and how light it is
layout(location = 2) in vec3 aTint;
out vec2 p;
flat out vec3 far;
flat out vec4 tint;
void main() {
  vec2 d = aEnds.zw - aEnds.xy;
  float len = length(d), more = aLook.x + 1. / uDense;
  vec2 along = d / len;
  p = vec2(mix(-more, len + more, float(gl_VertexID & 1)), mix(-more, more, float(gl_VertexID >> 1)));
  vec2 q = aEnds.xy + along * p.x + vec2(-along.y, along.x) * p.y;
  far = vec3(len, aLook.x, 0.);
  tint = vec4(aTint, aLook.y);
  gl_Position = vec4(q.x / uSize.x * 2. - 1., 1. - q.y / uSize.y * 2., 0., 1.);
}`;
const LINE_FS = `${HEAD}
in vec2 p;
flat in vec3 far;
flat in vec4 tint;
out vec4 o;
void main() {
  float d = length(vec2(p.x - clamp(p.x, 0., far.x), p.y)) - far.y;
  float a = tint.a * clamp(.5 - d * uDense, 0., 1.);
  o = vec4(tint.rgb * a, a);
}`;

/** A piece of the orbit: a band along it, with a round end on each side unless they meet another. */
const STEPS = 72;
const ARC_VS = `${HEAD}${PLACE}
uniform vec4 uArc; // from, to, half its width, whether its ends are round
uniform vec2 uRadii;
out vec2 p;
void main() {
  int step = gl_VertexID >> 1;
  float more = uArc.z + 1. / (uAt.z * uDense);
  float t = mix(uArc.x, uArc.y, clamp(float(step - 1) / ${STEPS}., 0., 1.));
  vec2 on = vec2(cos(t), sin(t)) * uRadii;
  vec2 along = normalize(vec2(-sin(t), cos(t)) * uRadii);
  float end = step == 0 ? -1. : step == ${STEPS + 2} ? 1. : 0.;
  p = vec2(end * uArc.w * more, (gl_VertexID & 1) == 0 ? -more : more);
  gl_Position = place(on + along * p.x + vec2(-along.y, along.x) * p.y);
}`;
const ARC_FS = `${HEAD}
uniform vec4 uAt, uTint, uArc;
in vec2 p;
out vec4 o;
void main() {
  float a = uTint.a * clamp(.5 - (length(p) - uArc.z) * uAt.z * uDense, 0., 1.);
  o = vec4(uTint.rgb * a, a);
}`;

const SHAPE_VS = `${HEAD}${PLACE}
uniform vec4 uBox;
out vec2 p;
void main() {
  p = mix(uBox.xy, uBox.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = place(p);
}`;
/** Points along one side of the star, from its point to half way to the next. */
const SIDE = 256;
const SHAPE_FS = `${HEAD}
uniform vec4 uAt, uTint;
uniform vec4 uWhat; // which shape, and what it has to know
uniform sampler2D uSide;
in vec2 p;
out vec4 o;
float side(float x) {
  float at = clamp(x / uWhat.w, 0., 1.) * ${SIDE - 1}.;
  int i = min(int(at), ${SIDE - 2});
  return mix(texelFetch(uSide, ivec2(i, 0), 0).r, texelFetch(uSide, ivec2(i + 1, 0), 0).r, at - float(i));
}
void main() {
  float one = uAt.z * uDense;
  vec4 c = uTint;
  int what = int(uWhat.x);
  if (what == 0) { // a disc
    c.a *= clamp(.5 - (length(p) - uWhat.y) * one, 0., 1.);
  } else if (what == 1) { // a ring
    float r = length(p);
    c.a *= clamp(min(r * one + .5, (uWhat.y + uWhat.z) * one) - max(r * one - .5, (uWhat.y - uWhat.z) * one), 0., 1.);
  } else if (what == 2) { // the glow
    float t = min(1., length(p) / uWhat.y);
    vec4 middle = vec4(246., 199., 110., 107.) / 255.;
    vec4 g = t < .35
      ? mix(vec4(255., 233., 192., 242.) / 255., middle, t / .35)
      : mix(middle, vec4(middle.rgb, 0.), (t - .35) / .65);
    c = vec4(g.rgb, g.a * c.a);
  } else if (what == 3) { // a ray
    float t = clamp(p.x / uWhat.y, 0., 1.);
    vec4 middle = vec4(246., 199., 110., 136.) / 255.;
    vec4 g = t < .35
      ? mix(vec4(255., 243., 208., 255.) / 255., middle, t / .35)
      : mix(middle, vec4(middle.rgb, 0.), (t - .35) / .65);
    float half_ = uWhat.z * (1. - t) * one, y = p.y * one;
    c = vec4(g.rgb, g.a * c.a * clamp(p.x * one + .5, 0., 1.)
      * clamp(min(y + .5, half_) - max(y - .5, -half_), 0., 1.));
  } else { // the star: its body, what is open of it, or what is clear
    vec2 q = abs(p);
    float lo = min(q.x, q.y), hi = max(q.x, q.y), end = uWhat.w, step = end / ${SIDE - 1}.;
    float a = side(lo), b = lo < step ? side(lo + step) : side(lo - step);
    float slope = lo >= end ? 1. : abs(b - a) / step;
    float beyond = max(0., lo - end);
    float near = (hi + beyond - a) / sqrt(1. + slope * slope);
    // At a point of it both of its sides are within one pixel.
    float steep = (side(0.) - side(step)) / step;
    float far = (hi - ${STAR.toFixed(4)} - steep * lo) / sqrt(1. + steep * steep);
    c.a *= clamp(clamp(.5 - near * one, 0., 1.) + clamp(.5 - far * one, 0., 1.) - 1., 0., 1.);
    if (what == 4) {
      // Its gold runs from one corner to the other.
      vec2 from = vec2(-.6, -1.) * ${STAR.toFixed(4)}, way = -2. * from;
      c.rgb = mix(vec3(255., 224., 160.), vec3(246., 189., 88.), clamp(dot(p - from, way) / dot(way, way), 0., 1.)) / 255.;
    }
  }
  o = vec4(c.rgb * c.a, c.a);
}`;

/** How far out the side of the star is, for as many places on it: |y| by |x|, as far as they are the same. */
function sideOfStar(): { side: Float32Array<ArrayBuffer>; end: number } {
  const at = (t: number, a: number, b: number, c: number, d: number) =>
    (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  const across = (t: number) => at(t, 0, NEAR, FAR, STAR);
  const end = across(0.5);
  const side = Float32Array.from({ length: SIDE }, (_, i) => {
    let [low, high] = [0, 0.5];
    for (let n = 0; n < 40; n++) {
      const t = (low + high) / 2;
      if (across(t) < (end * i) / (SIDE - 1)) low = t;
      else high = t;
    }
    return at(low, STAR, FAR, NEAR, 0);
  });
  return { side, end };
}

/**
 * Draws the opening onto this canvas, a moment at a time: with the graphics card, or with a pen where
 * there is none that is any faster.
 */
export function drawsOpening(
  surface: HTMLCanvasElement | OffscreenCanvas,
  width: number,
  height: number,
  dense: number,
): (ms: number) => void {
  // What both kinds can do is the same; TypeScript does not know that everywhere.
  const canvas = surface as OffscreenCanvas;
  const card = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    failIfMajorPerformanceCaveat: true,
  }) as Gl | null;
  if (card) {
    const draw = drawerOf(card);
    // Every kind of shape once before the first is seen: a card makes itself ready for each when it first
    // draws it, and that would be a pause in the middle of the film.
    for (const ms of [700, 2200]) draw(ms, width, height, dense);
    return (ms) => draw(ms, width, height, dense);
  }
  const pen = canvas.getContext("2d") as Pen;
  pen.setTransform(dense, 0, 0, dense, 0, 0);
  return (ms) => {
    pen.clearRect(0, 0, width, height);
    drawOpening(pen, ms, width, height);
  };
}

export function drawerOf(gl: Gl): (ms: number, W: number, H: number, dense: number) => void {
  const sources = [
    [SKY_VS, SKY_FS],
    [LINE_VS, LINE_FS],
    [ARC_VS, ARC_FS],
    [SHAPE_VS, SHAPE_FS],
  ] as const;
  // All of them are begun before the first is asked after: they are made side by side.
  const made = sources.map((pair) => {
    const program = gl.createProgram();
    pair.forEach((source, i) => {
      const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    return program;
  });
  const [sky, line, arc, shape] = made.map((program) => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "opening");
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      program,
      at: (name: string) => {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
        return places.get(name)!;
      },
    };
  }) as [Made, Made, Made, Made];

  const { side, end } = sideOfStar();
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, SIDE, 1, 0, gl.RED, gl.FLOAT, side);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const nothing = gl.createVertexArray();
  const lines = gl.createVertexArray();
  const data = new Float32Array(MANY * 9);
  gl.bindVertexArray(lines);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  (
    [
      [0, 4, 0],
      [1, 2, 16],
      [2, 3, 24],
    ] as const
  ).forEach(([place, many, from]) => {
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, many, gl.FLOAT, false, 36, from);
    gl.vertexAttribDivisor(place, 1);
  });
  const tints = STARS.map(rgb);

  return (ms, W, H, dense) => {
    const at = momentOf(ms, W, H);
    const { cx, cy, k, dive, zoom } = at;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    for (const { program, at: of } of [sky, line, arc, shape]) {
      gl.useProgram(program);
      gl.uniform2f(of("uSize"), W, H);
      gl.uniform1f(of("uDense"), dense);
    }
    gl.disable(gl.BLEND);
    gl.useProgram(sky.program);
    gl.bindVertexArray(nothing);
    gl.uniform3f(sky.at("uMiddle"), cx, cy, at.D);
    gl.uniform3fv(
      sky.at("uClouds"),
      at.clouds.flatMap(({ x, y, r }) => [x, y, r]),
    );
    gl.uniform3fv(
      sky.at("uTints"),
      at.clouds.flatMap(({ colour }) => rgb(colour)),
    );
    gl.uniform1f(sky.at("uCloudy"), at.cloudy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    let many = 0;
    for (let i = 0; i < MANY; i++) {
      const one = starAt(i, ms, at);
      if (!one) continue;
      const [x, y, x2, y2, wide, alpha] = one;
      data.set([x, y, x2, y2, wide / 2, alpha, ...tints[i % 4]!], many++ * 9);
    }
    if (many > 0) {
      gl.useProgram(line.program);
      gl.bindVertexArray(lines);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, many * 9);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, many);
      gl.bindVertexArray(nothing);
    }

    /** One shape in its box: a disc, a ring, the glow, a ray, the star's gold, or the star in one colour. */
    const draw = (
      what: 0 | 1 | 2 | 3 | 4 | 5,
      [x, y, scale, turn]: readonly [number, number, number, number],
      box: readonly [number, number, number, number],
      [r, g, b]: Rgb,
      alpha: number,
      a = 0,
      c = 0,
    ) => {
      gl.useProgram(shape.program);
      gl.uniform4f(shape.at("uAt"), x, y, scale, turn);
      gl.uniform4f(shape.at("uBox"), ...box);
      gl.uniform4f(shape.at("uTint"), r, g, b, alpha);
      gl.uniform4f(shape.at("uWhat"), what, a, c, end);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const round = (r: number) => [-r, -r, r, r] as const;
    const one = 1 / dense;

    if (at.ring) {
      const { r, wide, alpha } = at.ring;
      draw(1, [cx, cy, 1, 0], round(r + wide / 2 + one), rgb("#ffe9c0"), alpha, r, wide / 2);
    }
    draw(2, [cx, cy, 1, 0], round(at.glow.r), [1, 1, 1], at.glow.alpha, at.glow.r);
    for (const { long, turn } of at.rays)
      draw(
        3,
        [cx, cy, 1, turn],
        [-one, -3.2 * k - one, long, 3.2 * k + one],
        [1, 1, 1],
        0.85,
        long,
        3.2 * k,
      );

    const orbit = (front: boolean) => {
      const scale = k * zoom;
      const place = [cx, cy, scale, TILT] as const;
      gl.useProgram(arc.program);
      gl.uniform4f(arc.at("uAt"), ...place);
      gl.uniform4f(arc.at("uTint"), ...rgb("#9d8cff"), 1 - dive * 0.6);
      gl.uniform2f(arc.at("uRadii"), ...ORBIT);
      for (const [a, b] of arcsOf(at, front)) {
        gl.uniform4f(arc.at("uArc"), a, b, 10 * PART, at.drawn === 1 ? 0 : 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, (STEPS + 3) * 2);
      }
      for (const [a, r, colour] of at.moons) {
        if (isBeforeIt(a) !== front) continue;
        const [c, s] = [Math.cos(TILT), Math.sin(TILT)];
        const [x, y] = [Math.cos(a) * ORBIT[0], Math.sin(a) * ORBIT[1]];
        const R = r * (1 + 0.35 * Math.sin(a));
        const there = [
          cx + scale * (c * x - s * y),
          cy + scale * (s * x + c * y),
          scale,
          0,
        ] as const;
        draw(0, there, round(R + one / scale), rgb(colour), at.moonlit, R);
      }
    };
    orbit(false);
    const { scale, turn, alpha } = at.star;
    if (scale > 0) {
      const star = (what: 4 | 5, by: number, tint: Rgb, light: number) => {
        const s = scale * by;
        draw(what, [cx, cy, s, turn], round(STAR + one / s), tint, light);
      };
      star(4, 1, [1, 1, 1], alpha);
      if (at.hole) {
        star(5, at.hole.scale, rgb("#fffaf0"), alpha);
        gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
        star(5, at.hole.scale * 0.94, [0, 0, 0], at.hole.alpha);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    if (dive < 0.97) orbit(true);
  };
}
interface Made {
  program: WebGLProgram;
  at: (name: string) => WebGLUniformLocation;
}
