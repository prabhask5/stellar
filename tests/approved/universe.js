var StellarBase = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // base.ts
  var base_exports = {};
  __export(base_exports, {
    Camera: () => Camera,
    FOV: () => FOV,
    FRAMINGS: () => FRAMINGS,
    PATTERN_SPEED: () => PATTERN_SPEED,
    TARGET_STRIDE: () => TARGET_STRIDE,
    TAU: () => TAU,
    armAngle: () => armAngle,
    bell: () => bell,
    clamp: () => clamp,
    clamp01: () => clamp01,
    easeIn: () => easeIn,
    easeInOut: () => easeInOut,
    easeOut: () => easeOut,
    gauss: () => gauss,
    generateGalaxy: () => generateGalaxy,
    hash32: () => hash32,
    lerp: () => lerp,
    linearRgb: () => linearRgb,
    lookAtOrigin: () => lookAtOrigin,
    perspective: () => perspective,
    rng: () => rng
  });

  // math.ts
  var TAU = Math.PI * 2;
  var clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  var clamp01 = (x) => clamp(x, 0, 1);
  var lerp = (a, b, t) => a + (b - a) * t;
  var easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
  var easeIn = (t) => Math.pow(clamp01(t), 3);
  var easeInOut = (t) => {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  };
  var bell = (t) => Math.sin(Math.PI * clamp01(t));
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = s + 1831565813 >>> 0;
      let t = s;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function gauss(rand) {
    let u = 0;
    let v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  }
  function hash32(input, seed = 0) {
    let h = (2166136261 ^ seed) >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= h >>> 16;
    h = Math.imul(h, 2246822507) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 3266489909) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
  }
  function linearRgb(hex) {
    const channel = (i) => {
      const c = parseInt(hex.slice(1 + i, 3 + i), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return [channel(0), channel(2), channel(4)];
  }
  function perspective(out, fovY, aspect, near, far) {
    const t = 1 / Math.tan(fovY / 2);
    const nf = 1 / (near - far);
    out.fill(0);
    out[0] = t / aspect;
    out[5] = t;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
  }
  function lookAtOrigin(out, axes, ex, ey, ez) {
    const zl = Math.hypot(ex, ey, ez) || 1;
    const zx = ex / zl;
    const zy = ey / zl;
    const zz = ez / zl;
    let xx = zz;
    let xz = -zx;
    const xl = Math.hypot(xx, xz) || 1;
    xx /= xl;
    xz /= xl;
    const yx = zy * xz;
    const yy = zz * xx - zx * xz;
    const yz = -zy * xx;
    out[0] = xx;
    out[1] = yx;
    out[2] = zx;
    out[3] = 0;
    out[4] = 0;
    out[5] = yy;
    out[6] = zy;
    out[7] = 0;
    out[8] = xz;
    out[9] = yz;
    out[10] = zz;
    out[11] = 0;
    out[12] = -(xx * ex + xz * ez);
    out[13] = -(yx * ex + yy * ey + yz * ez);
    out[14] = -(zx * ex + zy * ey + zz * ez);
    out[15] = 1;
    axes[0] = xx;
    axes[1] = 0;
    axes[2] = xz;
    axes[3] = yx;
    axes[4] = yy;
    axes[5] = yz;
    axes[6] = zx;
    axes[7] = zy;
    axes[8] = zz;
  }

  // galaxy.ts
  var GALAXY_SEED = 20261125;
  var ARM_PITCH = Math.tan(13 * Math.PI / 180);
  var ARM_START = 0.06;
  var PATTERN_SPEED = 0.018;
  var SHARED = 6e4;
  var MAX_TARGETS = 2048;
  var BULGE_SHARE = 0.13;
  var ARM_SHARE = 0.61;
  var armAngle = (a) => Math.log(Math.max(a, ARM_START) / ARM_START) / ARM_PITCH;
  var fieldSpeed = (a) => PATTERN_SPEED + 0.05 * Math.exp(-a / 0.09);
  var TARGET_STRIDE = 4;
  function layer(count) {
    return { orbit: new Float32Array(count * 4), props: new Float32Array(count * 4), count };
  }
  function put(l, i, a, ratio, tilt, theta, omega, height, temp, size) {
    const k = i * 4;
    l.orbit[k] = a;
    l.orbit[k + 1] = ratio;
    l.orbit[k + 2] = tilt;
    l.orbit[k + 3] = theta;
    l.props[k] = omega;
    l.props[k + 1] = height;
    l.props[k + 2] = temp;
    l.props[k + 3] = size;
  }
  function generateGalaxy(counts, seed = GALAXY_SEED) {
    const N = counts.stars;
    const stars = layer(N);
    const census = { bulge: 0, bar: 0, arm: 0, majorArm: 0, field: 0 };
    const armStars = [];
    const hotArm = [];
    const bulgeStars = [];
    const rand = rng(seed);
    for (let i = 0; i < N; i++) {
      const r0 = rand();
      let size = 18e-4 + 34e-4 * Math.pow(rand(), 3);
      if (r0 < BULGE_SHARE) {
        const a2 = Math.abs(gauss(rand)) * 0.07 + 4e-3;
        const bar = rand() < 0.45;
        const theta = rand() * TAU;
        const height2 = gauss(rand) * 0.035 * (bar ? 0.5 : 1);
        const temp = 0.78 + 0.22 * rand();
        put(
          stars,
          i,
          a2,
          bar ? 0.38 : 0.85,
          0.5,
          theta,
          bar ? PATTERN_SPEED : fieldSpeed(a2),
          height2,
          temp,
          size
        );
        if (bar) census.bar++;
        else census.bulge++;
        if (i < SHARED) bulgeStars.push(i);
        continue;
      }
      const a = -0.32 * Math.log(1 - rand() * (1 - Math.exp(-1.1 / 0.32))) + 0.05;
      const height = gauss(rand) * (8e-3 + 0.02 * Math.exp(-a / 0.15));
      if (r0 < BULGE_SHARE + ARM_SHARE) {
        const pick = rand();
        const side = rand() < 0.5;
        const major = pick < 0.8;
        const arm = major ? side ? 0 : Math.PI : side ? Math.PI / 2 : -Math.PI / 2;
        const spread = (major ? 0.2 : 0.32) * (0.6 + 0.8 * a) * gauss(rand);
        let temp = 0.3 + 0.45 * rand();
        const onRidge = major && Math.abs(spread) < 0.12 && a > 0.18;
        const young = onRidge && rand() < 0.35;
        if (young) {
          temp = 0.04 + 0.2 * rand();
          size *= 1.6;
        }
        put(stars, i, a, 1, 0, armAngle(a) + arm + spread, PATTERN_SPEED, height, temp, size);
        census.arm++;
        if (major) census.majorArm++;
        if (onRidge && i < SHARED) {
          armStars.push(i);
          if (Math.abs(spread) < 0.07 && a > 0.22 && a < 0.95) hotArm.push(i);
        }
      } else {
        put(stars, i, a, 1, 0, rand() * TAU, fieldSpeed(a), height, 0.4 + 0.45 * rand(), size);
        census.field++;
      }
    }
    const so = stars.orbit;
    const sp = stars.props;
    const knots = layer(counts.knots);
    {
      const r = rng(seed ^ 1715004);
      const seeds = Math.max(1, Math.min(hotArm.length, Math.ceil(counts.knots / 5)));
      for (let k = 0; k < counts.knots; k++) {
        const i = (hotArm[Math.floor(r() * seeds)] ?? 0) * 4;
        put(
          knots,
          k,
          (so[i] ?? 0.4) * (1 + gauss(r) * 0.03),
          1,
          0,
          (so[i + 3] ?? 0) + gauss(r) * 0.06,
          PATTERN_SPEED,
          (sp[i + 1] ?? 0) * 0.5,
          1,
          0.01 + 0.028 * Math.pow(r(), 2)
        );
      }
    }
    const haze = layer(counts.haze);
    {
      const r = rng(seed ^ 2833485);
      for (let k = 0; k < counts.haze; k++) {
        const u = r();
        const from = u < 0.68 ? armStars : u < 0.82 ? bulgeStars : null;
        const i = (from && from.length > 0 ? from[Math.floor(r() * from.length)] ?? 0 : Math.floor(r() * Math.min(N, SHARED))) * 4;
        put(
          haze,
          k,
          (so[i] ?? 0) * (1 + gauss(r) * 0.01),
          so[i + 1] ?? 1,
          so[i + 2] ?? 0,
          (so[i + 3] ?? 0) + gauss(r) * 0.02,
          sp[i] ?? PATTERN_SPEED,
          sp[i + 1] ?? 0,
          sp[i + 2] ?? 0.5,
          0.022 + 0.028 * r()
        );
      }
    }
    const dust = layer(counts.dust);
    {
      const r = rng(seed ^ 3951966);
      const seedCount = Math.max(1, Math.round(counts.dust * 0.24));
      const seedA = new Float32Array(seedCount);
      const seedTheta = new Float32Array(seedCount);
      for (let s = 0; s < seedCount; s++) {
        const a = 0.1 + 0.85 * Math.pow(r(), 0.8);
        const arm = r() < 0.5 ? 0 : Math.PI;
        seedA[s] = a;
        seedTheta[s] = armAngle(a) + arm - (0.07 + 0.05 * a) + gauss(r) * 0.06;
      }
      for (let k = 0; k < counts.dust; k++) {
        const s = Math.floor(r() * seedCount);
        const a = (seedA[s] ?? 0.4) * (1 + gauss(r) * 0.012);
        put(
          dust,
          k,
          a,
          1,
          0,
          (seedTheta[s] ?? 0) + gauss(r) * 0.025,
          PATTERN_SPEED,
          gauss(r) * 5e-3,
          1,
          0.02 + 0.04 * r()
        );
      }
    }
    const SKY = 5e3;
    const sky = layer(SKY);
    {
      const r = rng(seed ^ 5070447);
      for (let k = 0; k < SKY; k++) {
        const y = r() * 2 - 1;
        const radius = Math.sqrt(1 - y * y) * 14;
        put(sky, k, radius, 1, 0, r() * TAU, 0, y * 14, 0.3 + 0.4 * r(), 0.025 + 0.05 * r() * r());
      }
    }
    const targetCount = Math.min(MAX_TARGETS, hotArm.length);
    const targets = new Float32Array(Math.max(1, targetCount) * TARGET_STRIDE);
    for (let t = 0; t < targetCount; t++) {
      const i = (hotArm[t] ?? 0) * 4;
      const a = so[i] ?? 0.4;
      const theta = so[i + 3] ?? 0;
      targets[t * TARGET_STRIDE] = a;
      targets[t * TARGET_STRIDE + 1] = theta;
      targets[t * TARGET_STRIDE + 2] = sp[i + 1] ?? 0;
      targets[t * TARGET_STRIDE + 3] = theta - armAngle(a);
    }
    return { stars, haze, knots, dust, sky, targets, targetCount, census };
  }

  // camera.ts
  var FOV = 0.9;
  var NEAR = 0.02;
  var FAR = 160;
  var PITCH_MIN = 0.08;
  var PITCH_MAX = 1.45;
  var ZOOM_MIN = 0.028;
  var ZOOM_MAX = 5;
  var INERTIA_DECAY = 5;
  var AUTO_ORBIT_AFTER_MS = 4e3;
  var AUTO_ORBIT_SPEED = 0.025;
  var HOME_YAW = 0.6;
  var FRAMINGS = {
    // About 35° above the plane, the galaxy across 85% of the short side.
    home: { pitch: 0.61, fill: 0.85, exposure: 1 },
    // Closer and lower: a more dramatic angle for the timer.
    focus: { pitch: 0.36, fill: 1.15, exposure: 0.72 },
    // Behind content: wide and slightly dimmer.
    page: { pitch: 0.74, fill: 0.78, exposure: 0.62 }
  };
  var FOCUS_DOLLY = 0.82;
  var Camera = class {
    constructor() {
      __publicField(this, "yaw", HOME_YAW);
      __publicField(this, "pitch", FRAMINGS.home.pitch);
      __publicField(this, "fill", FRAMINGS.home.fill);
      __publicField(this, "exposure", FRAMINGS.home.exposure);
      /** The owner's zoom on Home; 1 is the framing as designed, larger is closer. */
      __publicField(this, "zoom", 1);
      /** Where the galaxy's centre sits, in clip space (0, 0 = the middle of the viewport). */
      __publicField(this, "shiftX", 0);
      __publicField(this, "shiftY", 0);
      /** Extra push-in from an event (the focus wave), 0…1, eased by the effect itself. */
      __publicField(this, "push", 0);
      __publicField(this, "view", new Float32Array(16));
      __publicField(this, "projection", new Float32Array(16));
      /** Right, up and back axes of the camera in world space. */
      __publicField(this, "axes", new Float32Array(9));
      __publicField(this, "eye", new Float32Array(3));
      /** Pixels per world unit at distance 1. */
      __publicField(this, "pxScale", 1);
      __publicField(this, "distance", 2.4);
      __publicField(this, "aspect", 1);
      __publicField(this, "spinYaw", 0);
      __publicField(this, "spinPitch", 0);
      __publicField(this, "held", false);
      __publicField(this, "lastInputAt", -Infinity);
      __publicField(this, "lastDragAt", 0);
      __publicField(this, "move", null);
    }
    /** Jump to a framing with no animation. */
    snap(framing, shiftX = 0, shiftY = 0) {
      this.move = null;
      this.pitch = framing.pitch;
      this.fill = framing.fill;
      this.exposure = framing.exposure;
      this.zoom = 1;
      this.shiftX = shiftX;
      this.shiftY = shiftY;
      this.spinYaw = this.spinPitch = 0;
    }
    /** Ease to a framing. The yaw stays where it is unless one is given. */
    moveTo(framing, durationMs, shiftX = 0, shiftY = 0, yaw = this.yaw) {
      if (durationMs <= 0) {
        this.snap(framing, shiftX, shiftY);
        this.yaw = yaw;
        return;
      }
      this.spinYaw = this.spinPitch = 0;
      this.move = {
        t: 0,
        duration: durationMs / 1e3,
        yaw0: this.yaw,
        yaw1: yaw,
        pitch0: this.pitch,
        pitch1: framing.pitch,
        fill0: this.fill,
        fill1: framing.fill,
        exposure0: this.exposure,
        exposure1: framing.exposure,
        zoom0: this.zoom,
        zoom1: 1,
        shiftX0: this.shiftX,
        shiftX1: shiftX,
        shiftY0: this.shiftY,
        shiftY1: shiftY
      };
    }
    /** Double tap on Home: back to the designed view, the short way round. */
    reset(nowMs) {
      const turns = Math.round((this.yaw - HOME_YAW) / (Math.PI * 2));
      this.moveTo(FRAMINGS.home, 700, this.shiftX, this.shiftY, HOME_YAW + turns * Math.PI * 2);
      this.lastInputAt = nowMs;
    }
    grab(nowMs) {
      this.move = null;
      this.held = true;
      this.spinYaw = this.spinPitch = 0;
      this.lastInputAt = this.lastDragAt = nowMs;
    }
    drag(dxPx, dyPx, nowMs) {
      this.move = null;
      const dYaw = -dxPx * 5e-3;
      const dPitch = dyPx * 4e-3;
      this.yaw += dYaw;
      this.pitch = clamp(this.pitch + dPitch, PITCH_MIN, PITCH_MAX);
      const dt = Math.max(1 / 240, (nowMs - this.lastDragAt) / 1e3);
      this.spinYaw = lerp(this.spinYaw, clamp(dYaw / dt, -6, 6), 0.5);
      this.spinPitch = lerp(this.spinPitch, clamp(dPitch / dt, -4, 4), 0.5);
      this.lastInputAt = this.lastDragAt = nowMs;
    }
    release(nowMs) {
      this.held = false;
      if (nowMs - this.lastDragAt > 90) this.spinYaw = this.spinPitch = 0;
      this.lastInputAt = nowMs;
    }
    zoomBy(factor, nowMs) {
      this.move = null;
      this.zoom = clamp(this.zoom * factor, ZOOM_MIN, ZOOM_MAX);
      this.lastInputAt = nowMs;
    }
    /** True while the camera is still changing by itself (a move or leftover spin). */
    get busy() {
      return this.move !== null || Math.abs(this.spinYaw) > 1e-3 || Math.abs(this.spinPitch) > 1e-3;
    }
    /**
     * Advances the camera and rebuilds its matrices. `focus` is 0…1, how far into a focus
     * phase the scene is; `autoOrbit` lets the view drift once the owner has been idle a while.
     */
    update(dt, nowMs, width, height, focus, autoOrbit) {
      const m = this.move;
      if (m) {
        m.t = Math.min(1, m.t + dt / m.duration);
        const e = easeInOut(m.t);
        this.yaw = lerp(m.yaw0, m.yaw1, e);
        this.pitch = lerp(m.pitch0, m.pitch1, e);
        this.fill = lerp(m.fill0, m.fill1, e);
        this.exposure = lerp(m.exposure0, m.exposure1, e);
        this.zoom = lerp(m.zoom0, m.zoom1, e);
        this.shiftX = lerp(m.shiftX0, m.shiftX1, e);
        this.shiftY = lerp(m.shiftY0, m.shiftY1, e);
        if (m.t >= 1) this.move = null;
      } else if (!this.held) {
        if (this.spinYaw !== 0 || this.spinPitch !== 0) {
          this.yaw += this.spinYaw * dt;
          this.pitch = clamp(this.pitch + this.spinPitch * dt, PITCH_MIN, PITCH_MAX);
          const decay = Math.exp(-INERTIA_DECAY * dt);
          this.spinYaw *= decay;
          this.spinPitch *= decay;
          if (Math.abs(this.spinYaw) < 1e-3) this.spinYaw = 0;
          if (Math.abs(this.spinPitch) < 1e-3) this.spinPitch = 0;
        }
        if (autoOrbit && nowMs - this.lastInputAt > AUTO_ORBIT_AFTER_MS)
          this.yaw += dt * AUTO_ORBIT_SPEED;
      }
      const short = Math.min(width, height);
      const tan = Math.tan(FOV / 2);
      const fit = height / (tan * this.fill * Math.max(1, short));
      this.distance = fit / this.zoom * lerp(1, FOCUS_DOLLY, clamp(focus, 0, 1)) * (1 - 0.22 * this.push);
      this.aspect = width / Math.max(1, height);
      const d = this.distance;
      const cp = Math.cos(this.pitch);
      this.eye[0] = cp * Math.sin(this.yaw) * d;
      this.eye[1] = Math.sin(this.pitch) * d;
      this.eye[2] = cp * Math.cos(this.yaw) * d;
      lookAtOrigin(this.view, this.axes, this.eye[0], this.eye[1], this.eye[2]);
      perspective(this.projection, FOV, this.aspect, NEAR, FAR);
      this.pxScale = height / 2 / tan;
    }
    /**
     * The world point `depth` in front of the camera that appears at a viewport position
     * (0…1 from the top left), into `out`. Events use it to start where the owner tapped.
     */
    unproject(u, v, depth, out) {
      const tan = Math.tan(FOV / 2);
      const nx = u * 2 - 1 - this.shiftX;
      const ny = 1 - v * 2 - this.shiftY;
      let dx = nx * tan * this.aspect;
      let dy = ny * tan;
      let dz = -1;
      const l = Math.hypot(dx, dy, dz);
      dx /= l;
      dy /= l;
      dz /= l;
      const a = this.axes;
      out[0] = this.eye[0] + (a[0] * dx + a[3] * dy + a[6] * dz) * depth;
      out[1] = this.eye[1] + (a[1] * dx + a[4] * dy + a[7] * dz) * depth;
      out[2] = this.eye[2] + (a[2] * dx + a[5] * dy + a[8] * dz) * depth;
    }
  };
  return __toCommonJS(base_exports);
})();
/* The upgraded sky for Stellar Planner. The galaxy, its camera and its maths (StellarBase) are the
   app's own, unchanged. New here: everything around the galaxy, and events that the whole universe
   answers. Plain WebGL2, no library. */
{
const { generateGalaxy, armAngle, PATTERN_SPEED, TARGET_STRIDE, Camera, FRAMINGS, rng, gauss, hash32, clamp01, clamp, lerp, easeOut, easeIn, easeInOut, bell, linearRgb, TAU } = StellarBase;
const rgb = linearRgb;
const COL = { bg: rgb("#04030c"), young: rgb("#a9bcff"), disk: rgb("#fff1dc"), bulge: rgb("#ffc58a"), hii: rgb("#ff6f9c"), core: rgb("#ffd6a0"),
  lilac: rgb("#c3b2ff"), rose: rgb("#ffb3c8"), sea: rgb("#a8ecd9"), sky: rgb("#a9cbff"), sun: rgb("#ffd9a0"), cream: rgb("#fff4dc"), ember: rgb("#ff7a55"), white: [1, 1, 1] };
FRAMINGS.group = { pitch: 0.42, fill: 0.235, exposure: 1.05 };
FRAMINGS.web = { pitch: 0.5, fill: 0.062, exposure: 1.1 };

const H = "#version 300 es\nprecision highp float;\n";
/* Up to four waves cross the disk; stars rise and brighten as one passes. */
const STAR_VS = H + `layout(location=0) in vec4 aO; layout(location=1) in vec4 aP;
uniform mat4 uV,uPr; uniform vec2 uShift; uniform float uT,uPx,uMinPx,uMaxPx,uBright,uKind,uLilac,uNear,uDust; uniform vec3 uYoung,uDisk,uBulge,uTint,uLil;
uniform vec4 uW[4]; uniform vec4 uWc[4]; out vec3 vC; out float vA;
void main(){ bool ell=aO.y<1.0; float turn=aP.x*uT; float th=aO.w+(ell?0.0:turn), tl=aO.z+(ell?turn:0.0), a=aO.x, b=a*aO.y;
 vec2 q=vec2(a*cos(th),b*sin(th)); float c=cos(tl),s=sin(tl); vec3 p=vec3(q.x*c-q.y*s,aP.y,q.x*s+q.y*c);
 vC=uKind>.5?uTint:(aP.z<.5?mix(uYoung,uDisk,aP.z*2.0):mix(uDisk,uBulge,aP.z*2.0-1.0));
 vC=mix(vC,uLil,uLilac*smoothstep(.25,1.0,a));
 float gain=0.0; for(int i=0;i<4;i++){ if(uW[i].w<=0.0) continue; float d=(length(p.xz-uW[i].xy)-uW[i].z)/uWc[i].w; float g=exp(-d*d)*uW[i].w; p.y+=g*.028; gain+=g; vC=mix(vC,uWc[i].rgb,min(.7,g*.6)); }
 vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=aP.w*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px; vA=uBright*min(1.0,e*e)*(1.0+(uDust>.5?0.0:gain*3.4))*(uNear>0.0?smoothstep(uNear*.4,uNear,-v.z):1.0); }`;
const STAR_FS = H + `in vec3 vC; in float vA; uniform float uDust; out vec4 o;
void main(){ vec2 d=gl_PointCoord*2.0-1.0; float r2=dot(d,d); if(r2>1.0) discard; float f=exp(-r2*4.5)*(1.0-r2);
 o=uDust>.5?vec4(0.0,0.0,0.0,f*vA):vec4(vC*f*vA,1.0); }`;
const FX_VS = H + `layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol; layout(location=2) in float aSize;
uniform mat4 uV,uPr; uniform vec2 uShift; uniform float uPx,uMinPx,uMaxPx,uGain; out vec3 vC;
void main(){ vec4 v=uV*vec4(aPos,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=aSize*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px; vC=aCol.rgb*aCol.a*uGain*min(4.0,e*e); }`;
const FX_FS = H + `in vec3 vC; out vec4 o; void main(){ vec2 d=gl_PointCoord*2.0-1.0; float r2=dot(d,d); if(r2>1.0) discard;
 o=vec4(vC*(exp(-r2*5.0)*(1.0-r2)+.6*exp(-r2*40.0)),1.0); }`;
/* A satellite and the stream it leaves behind: points on one tilted orbit. */
const SAT_VS = H + `layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; uniform mat4 uV,uPr; uniform vec2 uShift;
uniform float uPx,uMinPx,uMaxPx,uTh,uR,uGain; uniform vec3 uU,uVv,uC1,uC2; out vec3 vC;
void main(){ float th=uTh-aA.w; vec3 p=(uU*cos(th)+uVv*sin(th))*uR+aA.xyz; vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=aB.x*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px; vC=mix(uC1,uC2,aB.z)*aB.y*uGain*min(1.0,e*e); }`;
/* The beacon at the core during focus: matter thrown out along the poles. */
const JET_VS = H + `layout(location=0) in vec4 aA; uniform mat4 uV,uPr; uniform vec2 uShift; uniform float uPx,uMinPx,uMaxPx,uT,uOn,uLen; uniform vec3 uC1,uC2; out vec3 vC;
void main(){ float f=fract(aA.x+uT*(.07+.10*aA.z)); float r=(.003+.15*pow(f,1.15))*sqrt(aA.z)*(.55+.45*sin(aA.y*40.0)); float an=aA.y*6.2832+f*5.0+uT*.35;
 vec3 p=vec3(cos(an)*r,aA.w*pow(f,.85)*uLen,sin(an)*r); vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w;
 float want=(.010+.085*f*(.3+.7*aA.z))*uPx/max(.05,-v.z), px=clamp(want,uMinPx,uMaxPx), e=want/px; gl_PointSize=px;
 vC=mix(uC1,uC2,smoothstep(0.0,.6,f))*uOn*pow(1.0-f,2.2)*.075*min(1.0,e*e); }`;
/* Other galaxies: one quad each, turned in space, drawn from its shape. They light up as the wave passes. */
const GAL_VS = H + `layout(location=0) in vec2 aQ; layout(location=1) in vec3 aC; layout(location=2) in vec3 aU; layout(location=3) in vec3 aW; layout(location=4) in vec4 aK; layout(location=5) in vec3 aCol;
uniform mat4 uV,uPr; uniform vec2 uShift; uniform vec4 uPulse; uniform float uT,uGain; out vec2 vQ; out vec4 vK; out vec3 vC; out float vL;
void main(){ vec3 p=aC+(aU*aQ.x+aW*aQ.y)*aK.x; vec4 v=uV*vec4(p,1.0); gl_Position=uPr*v; gl_Position.xy+=uShift*gl_Position.w; vQ=aQ; vK=aK; vC=aCol;
 float d=length(aC); float g=exp(-pow((d-uPulse.x)/uPulse.y,2.0))*uPulse.z; float after=uPulse.z*smoothstep(0.0,1.5,uPulse.x-d)*exp(-max(0.0,uPulse.x-d)*.35); vL=aK.w*uGain*(1.0+9.0*g+3.2*after); }`;
const GAL_FS = H + `in vec2 vQ; in vec4 vK; in vec3 vC; in float vL; uniform float uT; out vec4 o;
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.0),f.x),f.y); }
void main(){ float r=length(vQ); if(r>1.0) discard; float a=atan(vQ.y,vQ.x)+uT*.006; float k=vK.y; float edge=pow(1.0-r,1.4); vec3 warm=vec3(1.0,.80,.58); vec3 c;
 if(k<.5){ float s=log(max(r,.03))*(2.6+1.6*vK.z); float arm=pow(.5+.5*cos((a-s)*2.0),3.0); float g=n(vec2(cos(a),sin(a))*r*16.0+vK.z*40.0); float g2=n(vec2(cos(a),sin(a))*r*38.0+vK.z*90.0);
  c=warm*(1.5*exp(-r*r*70.0)+.34*exp(-r*7.0))+vC*(arm*(.35+.9*g)*(.6+.8*g2)*exp(-r*3.0)*.62+.09*exp(-r*3.2)); c+=vec3(1.0,.38,.55)*smoothstep(.66,.9,g*arm)*exp(-r*2.6)*.22; }
 else if(k<1.5){ c=mix(vC,warm,.65)*(1.1*exp(-r*r*46.0)+.4*exp(-r*5.4)); }
 else if(k<2.5){ float ring=exp(-pow((r-.62)*6.5,2.0)); float g=n(vec2(cos(a),sin(a))*5.0+vK.z*50.0); float g2=n(vQ*22.0); c=warm*1.1*exp(-r*r*70.0)+mix(vC,vec3(.66,.78,1.0),g)*ring*(.12+.75*g*g2*1.6)+warm*.07*exp(-r*3.0); }
 else { vec2 q=vQ*2.2; float g=n(q*2.4+vK.z*30.0); float g2=n(q*6.0+vK.z*70.0); c=vC*exp(-r*3.0)*(g*g*1.3+.5*g2*g)*.8; }
 o=vec4(c*edge*vL,1.0); }`;
/* Faint pastel gas far behind everything. Drawn small and enlarged. */
const GAS_FS = H + `in vec2 vUv; uniform vec3 uRight,uUp,uBack; uniform vec2 uTan,uShift; uniform float uAmt,uT; out vec4 o;
float h(vec3 p){ p=fract(p*.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+1.0),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=.5; } return s; }
void main(){ vec2 q=vUv*2.0-1.0-uShift; vec3 d=normalize(uRight*q.x*uTan.x+uUp*q.y*uTan.y-uBack);
 vec3 w=vec3(fbm(d*1.6+3.0),fbm(d*1.6+11.0),fbm(d*1.6+21.0)); float a=fbm(d*2.1+w*1.5), b=fbm(d*1.7+w*1.2+31.0), c=fbm(d*2.6+w+57.0);
 float wisp=1.0-abs(2.0*fbm(d*3.4+w*2.4)-1.0); wisp=pow(smoothstep(.62,1.0,wisp),1.6); float veil=.35+.65*wisp;
 vec3 g=vec3(.42,.34,.78)*pow(smoothstep(.46,.82,a),1.8)+vec3(1.0,.42,.44)*pow(smoothstep(.45,.80,b),1.7)*.85+vec3(.20,.56,.58)*pow(smoothstep(.46,.78,c),1.7)*.55;
 g*=veil*(1.0-.6*smoothstep(.42,.66,fbm(d*6.0+w*2.0+5.0))); o=vec4(g*uAmt,1.0); }`;
const QUAD_VS = H + `layout(location=0) in vec2 aPos; out vec2 vUv; void main(){ vUv=aPos*.5+.5; gl_Position=vec4(aPos,0.0,1.0); }`;
const DOWN_FS = H + `in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTx; uniform float uThr; out vec4 o; void main(){ vec3 c=.25*(texture(uSrc,vUv+uTx*vec2(-1,-1)).rgb+texture(uSrc,vUv+uTx*vec2(1,-1)).rgb+texture(uSrc,vUv+uTx*vec2(-1,1)).rgb+texture(uSrc,vUv+uTx*vec2(1,1)).rgb); float l=max(c.r,max(c.g,c.b)); o=vec4(c*max(0.0,l-uThr)/max(l,1e-4),1.0); }`;
const BLUR_FS = H + `in vec2 vUv; uniform sampler2D uSrc; uniform vec2 uDir; out vec4 o; void main(){ vec3 c=texture(uSrc,vUv).rgb*.2270; c+=(texture(uSrc,vUv+uDir*1.3846).rgb+texture(uSrc,vUv-uDir*1.3846).rgb)*.3162; c+=(texture(uSrc,vUv+uDir*3.2308).rgb+texture(uSrc,vUv-uDir*3.2308).rgb)*.0703; o=vec4(c,1.0); }`;
const COMP_FS = H + `in vec2 vUv; uniform sampler2D uScene,uBloom,uGas; uniform vec2 uCore,uRes; uniform float uCoreR,uCoreB,uExp,uDim; uniform vec3 uCoreC,uBg; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.0,1.0); }
void main(){ vec3 c=texture(uScene,vUv).rgb+texture(uBloom,vUv).rgb*.85+texture(uGas,vUv).rgb; vec2 d=(vUv-uCore)*uRes; float r2=dot(d,d)/(uCoreR*uCoreR);
 c+=uCoreC*uCoreB*(.9*exp(-r2*9.0)+.35*exp(-r2*1.6)+.08*exp(-r2*.25)); c=aces(c*uExp+uBg)*uDim; vec2 q=vUv-.5; c*=1.0-.35*dot(q,q); c=pow(c,vec3(1.0/2.2));
 c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.0; o=vec4(c,1.0); }`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + src.slice(0, 200));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name.replace("[0]", "")] = gl.getUniformLocation(p, name); }
  return { p, u };
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const basis = (n) => { n = norm(n); const u = norm(cross(Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], n)); return [u, cross(n, u)]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/* The neighbour. It hangs far out, and a finished goal brings it past on one closed orbit. */
const FAR_AT = [0.2, -0.24, -3.05], NEAR = 0.92, PASS_S = 17;
const orbitAxis = (() => { const p = norm(FAR_AT); return { p, q: norm(cross([-0.3, 1, 0.5], p)), r0: Math.hypot(...FAR_AT) }; })();
const oA = (orbitAxis.r0 + NEAR) / 2, oE = (orbitAxis.r0 - NEAR) / (2 * oA), GM = (4 * Math.PI ** 2 * oA ** 3) / PASS_S ** 2, GC = GM * 0.32, SOFT = 0.1;
function neighbourAt(s, out) {
  const M = Math.PI + TAU * s; let E = M; for (let i = 0; i < 6; i++) E -= (E - oE * Math.sin(E) - M) / (1 - oE * Math.cos(E));
  const x = -oA * (Math.cos(E) - oE), y = -oA * Math.sqrt(1 - oE * oE) * Math.sin(E), { p, q } = orbitAxis;
  for (let k = 0; k < 3; k++) out[k] = p[k] * x + q[k] * y; return out;
}

const FX_CAP = 12000;
function create(canvas, opts = {}) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.keep });
  if (!gl) return null;
  const o = Object.assign({ stars: 110000, haze: 14000, knots: 420, dust: 3000, starLight: 0.55, maxPixels: 1.5e6, universe: true }, opts);
  const hdr = !!gl.getExtension("EXT_color_buffer_float"); gl.getExtension("OES_texture_float_linear");
  const maxPt = Math.min(256, gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]);
  const P = { star: program(gl, STAR_VS, STAR_FS), fx: program(gl, FX_VS, FX_FS), sat: program(gl, SAT_VS, FX_FS), jet: program(gl, JET_VS, FX_FS), gal: program(gl, GAL_VS, GAL_FS),
    gas: program(gl, QUAD_VS, GAS_FS), down: program(gl, QUAD_VS, DOWN_FS), blur: program(gl, QUAD_VS, BLUR_FS), comp: program(gl, QUAD_VS, COMP_FS) };
  const points = (arrays, usage) => { const vao = gl.createVertexArray(), buffers = []; gl.bindVertexArray(vao);
    arrays.forEach(([data, size], i) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0); buffers.push(b); });
    gl.bindVertexArray(null); return { vao, buffers, n: arrays[0][0].length / arrays[0][1] }; };
  const quad = points([[new Float32Array([-1, -1, 3, -1, -1, 3]), 2]]);

  const g = generateGalaxy(o), L = {};
  for (const k of ["stars", "haze", "knots", "dust", "sky"]) L[k] = points([[g[k].orbit, 4], [g[k].props, 4]]);

  /* ── what surrounds it ── */
  const r = rng(77123);
  const galaxies = [];
  const addGal = (c, n, scale, kind, seed, light, col) => { const [u, w] = basis(n); galaxies.push([...c, ...u, ...w, scale, kind, seed, light, ...col]); };
  addGal([-3.9, 1.35, -3.6], [0.5, 0.75, 0.6], 1.0, 0, 0.35, 0.75, COL.sky);          // a face-on spiral
  addGal([3.5, 0.15, -4.3], [0.10, 0.99, 0.13], 1.0, 0, 0.8, 0.95, COL.rose);         // nearly edge-on
  addGal([-3.4, -1.7, -4.4], [0.75, 0.5, -0.1], 0.6, 2, 0.2, 0.6, COL.rose);            // a ring galaxy
  addGal([5.0, 2.6, 1.4], [0.7, 0.5, 0.4], 0.8, 1, 0.1, 0.55, COL.sun);               // an elliptical
  addGal([-4.6, -0.7, 2.9], [0.8, 0.3, 0.5], 0.85, 0, 0.55, 0.8, COL.lilac);
  addGal([1.6, -2.5, 4.4], [0.2, 0.7, 0.7], 0.7, 0, 0.15, 0.8, COL.rose);
  addGal([-5.6, 1.62, -5.3], [0.3, 0.8, 0.4], 0.72, 0, 0.62, 0.7, COL.rose);          // two that are merging
  addGal([-5.05, 1.98, -5.55], [0.7, 0.2, 0.6], 0.55, 0, 0.9, 0.75, COL.sky);
  for (let i = 0; i < 330; i++) { const y = r() * 2 - 1, th = r() * TAU, d = 6.5 + 9 * Math.sqrt(r()), q = Math.sqrt(1 - y * y), k = r();
    addGal([q * Math.cos(th) * d, y * d * 0.8, q * Math.sin(th) * d], [gauss(r), gauss(r), gauss(r)], 0.1 + 0.34 * Math.pow(r(), 2.4), k < 0.6 ? 0 : k < 0.87 ? 1 : 3, r(), 0.45 + 0.45 * r(), [COL.sky, COL.rose, COL.lilac, COL.sea, COL.sun][Math.floor(r() * 5)]); }
  const galVao = gl.createVertexArray(); gl.bindVertexArray(galVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(galaxies.flat()), gl.STATIC_DRAW);
  [[1, 3, 0], [2, 3, 3], [3, 3, 6], [4, 4, 9], [5, 3, 13]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 64, off * 4); gl.vertexAttribDivisor(loc, 1); });
  gl.bindVertexArray(null);

  /* The cosmic web: clusters joined by filaments, seen when you pull all the way out. */
  const [web, webGlow] = (() => { const nodes = [];
    for (let i = 0; i < 130; i++) { const y = r() * 2 - 1, th = r() * TAU, q = Math.sqrt(1 - y * y), d = 6 + 27 * Math.cbrt(r()); nodes.push([q * Math.cos(th) * d, y * d * 0.7, q * Math.sin(th) * d]); }
    const edges = []; nodes.forEach((a, i) => nodes.map((b, j) => [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), j]).sort((x, y) => x[0] - y[0]).slice(1, 4).forEach(([d, j]) => edges.push([a, nodes[j], d, gauss(r), gauss(r), gauss(r)])));
    const cloud = (N, soft) => { const orbit = new Float32Array(N * 4), props = new Float32Array(N * 4); for (let i = 0; i < N; i++) { let p; if (r() < 0.3) { const c = nodes[Math.floor(r() * nodes.length)], s = 0.55; p = [c[0] + gauss(r) * s, c[1] + gauss(r) * s, c[2] + gauss(r) * s]; }
      else { const e = edges[Math.floor(r() * edges.length)], t = r(), b = Math.sin(Math.PI * t) * e[2] * 0.09, s = 0.07 + 0.17 * Math.abs(gauss(r)); p = [0, 1, 2].map((k) => lerp(e[0][k], e[1][k], t) + e[3 + k] * b + gauss(r) * s); }
      const k = i * 4; orbit[k] = Math.hypot(p[0], p[2]); orbit[k + 1] = 1; orbit[k + 3] = Math.atan2(p[2], p[0]); props[k + 1] = p[1]; props[k + 2] = r(); props[k + 3] = soft ? 0.7 + 1.1 * r() : 0.025 + 0.06 * r() ** 3; if (soft) props[k + 2] = r() * 0.4; }
    return points([[orbit, 4], [props, 4]]); }; return [cloud(o.web || 30000, false), cloud(5000, true)]; })();

  /* Two satellites with the streams the galaxy has pulled out of them. */
  const satCloud = (seed, body, stream, size) => { const q = rng(seed), A = [], B = []; for (let i = 0; i < body; i++) { const w = i < body * 0.45 ? 0.4 : 1; A.push(gauss(q) * size * w, gauss(q) * size * 0.55 * w, gauss(q) * size * w, gauss(q) * 0.012); B.push(0.003 + 0.005 * q() ** 3, 0.2, q(), 0); }
    for (let i = 0; i < 260; i++) { A.push(gauss(q) * size * 0.8, gauss(q) * size * 0.4, gauss(q) * size * 0.8, 0); B.push(0.06, 0.0045, q(), 0); }
    for (let i = 0; i < stream; i++) { const t = q() ** 1.3, s = 0.012 + 0.055 * t; A.push(gauss(q) * s, gauss(q) * s, gauss(q) * s, 0.08 + t * 2.5); B.push(0.004 + 0.004 * q(), 0.2 * (1 - t) ** 1.2, 0.3 + 0.7 * q(), 0); } return points([[new Float32Array(A), 4], [new Float32Array(B), 4]]); };
  const sats = [ { v: satCloud(11, 1500, 2600, 0.052), R: 1.62, n: [0.55, 0.8, 0.2], w: 0.046, t0: 5.1, c1: COL.sky, c2: COL.rose }, { v: satCloud(12, 800, 1500, 0.034), R: 1.32, n: [-0.6, 0.7, 0.35], w: -0.06, t0: 1.0, c1: COL.sky, c2: COL.cream } ];
  sats.forEach((s) => { [s.u, s.q] = basis(s.n); });
  const jet = (() => { const q = rng(5), a = new Float32Array(3000 * 4); for (let i = 0; i < 3000; i++) { a[i * 4] = q(); a[i * 4 + 1] = q(); a[i * 4 + 2] = q(); a[i * 4 + 3] = q() < 0.5 ? 1 : -1; } return points([[a, 4]]); })();

  /* Bodies that really move under gravity: the neighbour's stars and our own outer gas. */
  const NB = o.bodies || 9000, NG = Math.round(NB * 0.45), N = NB + NG;
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), home = new Float32Array(N * 4), col = new Float32Array(N * 4), size = new Float32Array(N);
  const [nu, nw] = basis([0.30, 0.80, 0.52]), core = [...FAR_AT], coreV = [0, 0, 0], prev = [0, 0, 0];
  const speed = (R, m) => Math.sqrt((m * R * R) / (R * R + SOFT * SOFT) ** 1.5);
  { const q = rng(909); for (let i = 0; i < N; i++) { const mine = i >= NB; let R, th, h = 0;
      if (mine) { R = 0.72 + 0.62 * q() ** 1.4; th = q() * TAU; h = gauss(q) * 0.02; } else { R = 0.045 + -0.13 * Math.log(1 - q() * 0.95); const arm = q() < 0.62; th = arm ? (Math.log(R / 0.04) / 0.34) + (q() < 0.5 ? 0 : Math.PI) + gauss(q) * 0.3 : q() * TAU; h = gauss(q) * 0.008; }
      home[i * 4] = R; home[i * 4 + 1] = th; home[i * 4 + 2] = h; home[i * 4 + 3] = speed(R, mine ? GM : GC) / R;
      const c = mine ? mix3(COL.lilac, q() < 0.35 ? COL.rose : COL.sky, q()) : R < 0.1 ? COL.bulge : mix3(COL.sky, q() < 0.12 ? COL.hii : COL.cream, q()); col.set([...c, mine ? 0.0085 : 0.34 + (R < 0.1 ? 0.12 : 0)], i * 4); size[i] = mine ? (q() < 0.3 ? 0.006 : 0.06 + 0.07 * q()) : 0.0045 + 0.007 * q() ** 3; } }
  const bodies = points([[pos, 3], [col, 4], [size, 1]], gl.DYNAMIC_DRAW);
  let simT = 0, pass = -1, settle = 1; const homePos = [0, 0, 0], homeVel = [0, 0, 0];
  const place = (i, t) => { const k = i * 4, R = home[k], th = home[k + 1] + home[k + 3] * t, c = Math.cos(th), s = Math.sin(th), v = R * home[k + 3], h = home[k + 2];
    if (i >= NB) { homePos[0] = R * c; homePos[1] = h; homePos[2] = R * s; homeVel[0] = -v * s; homeVel[1] = 0; homeVel[2] = v * c; }
    else for (let a = 0; a < 3; a++) { homePos[a] = core[a] + (nu[a] * c + nw[a] * s) * R; homeVel[a] = coreV[a] + (-nu[a] * s + nw[a] * c) * v; } };
  function bodiesStep(dt) {
    if (pass < 0 && settle >= 1) { simT += dt * 0.05; for (let i = 0; i < N; i++) { place(i, simT); pos[i * 3] = homePos[0]; pos[i * 3 + 1] = homePos[1]; pos[i * 3 + 2] = homePos[2]; } return; }
    if (pass >= 0) { const n = Math.max(1, Math.ceil(dt / 0.017)), h = dt / n;
      if (pass === 0) for (let i = 0; i < N; i++) { place(i, simT); vel.set(homeVel, i * 3); }
      for (let s = 0; s < n; s++) { const rate = 0.05 + 0.95 * easeInOut(clamp01(pass * 1.1)); prev[0] = core[0]; prev[1] = core[1]; prev[2] = core[2]; pass += h; passS = Math.min(1, passS + (h * rate) / PASS_S); neighbourAt(passS, core);
        const d = h * rate; simT += d; for (let a = 0; a < 3; a++) coreV[a] = (core[a] - prev[a]) / d;
        for (let i = 0, k = 0; i < N; i++, k += 3) { const x = pos[k], y = pos[k + 1], z = pos[k + 2], h2 = x * x + y * y + z * z + SOFT * SOFT, fh = -GM / (h2 * Math.sqrt(h2)), a = x - core[0], b = y - core[1], c = z - core[2], c2 = a * a + b * b + c * c + SOFT * SOFT, fc = -GC / (c2 * Math.sqrt(c2));
          vel[k] += (x * fh + a * fc) * d; vel[k + 1] += (y * fh + b * fc) * d; vel[k + 2] += (z * fh + c * fc) * d; pos[k] += vel[k] * d; pos[k + 1] += vel[k + 1] * d; pos[k + 2] += vel[k + 2] * d; }
        if (passS >= 1) { pass = -1; settle = 0; coreV.fill(0); neighbourAt(0, core); break; } } return; }
    settle = Math.min(1, settle + dt / 9); simT += dt * 0.05; const k = settle >= 1 ? 1 : 1 - Math.exp(-dt * (0.25 + settle * 3.2)); for (let i = 0; i < N; i++) { place(i, simT); const j = i * 3; pos[j] += (homePos[0] - pos[j]) * k; pos[j + 1] += (homePos[1] - pos[j + 1]) * k; pos[j + 2] += (homePos[2] - pos[j + 2]) * k; } }
  let passS = 0;

  /* ── momentary light ── */
  const fxP = new Float32Array(FX_CAP * 3), fxC = new Float32Array(FX_CAP * 4), fxS = new Float32Array(FX_CAP); let fxN = 0;
  const fx = points([[fxP, 3], [fxC, 4], [fxS, 1]], gl.DYNAMIC_DRAW);
  const add = (x, y, z, c, i, s) => { if (fxN >= FX_CAP || i < 0.004) return; const n = fxN++; fxP[n * 3] = x; fxP[n * 3 + 1] = y; fxP[n * 3 + 2] = z; fxC[n * 4] = c[0]; fxC[n * 4 + 1] = c[1]; fxC[n * 4 + 2] = c[2]; fxC[n * 4 + 3] = i; fxS[n] = s; };
  const waves = []; const wave = (x, z, col, { r0 = 0, r1 = 1.4, s = 1.6, w = 0.06, k = 1, inward = false } = {}) => { if (waves.length > 3) waves.shift(); waves.push({ x, z, col, r0, r1, s, w, k, inward, t: 0 }); };
  const cam = new Camera(); cam.snap(FRAMINGS.home); let W = 1, HH = 1, scale = 1, T, time = 0, focus = 0, focusTo = 0, boost = 0, exposureMul = 1, framing = "home";
  const pulse = { t: -1 }, effects = [], devices = new Map();
  const target = (id, out = [0, 0, 0]) => { const k = (hash32(String(id)) % g.targetCount) * TARGET_STRIDE, a = g.targets[k], th = g.targets[k + 1] + PATTERN_SPEED * time; out[0] = a * Math.cos(th); out[1] = g.targets[k + 2]; out[2] = a * Math.sin(th); return out; };
  const armPoint = (a, arm) => { const th = armAngle(a) + arm + PATTERN_SPEED * time; return [a * Math.cos(th), 0, a * Math.sin(th)]; };
  const devicePos = (d) => { const th = d.at + time * 0.02, e = easeOut(clamp01((now - d.born) / 1.8)), R = lerp(5, d.R, e), y = lerp(3, d.h, e); return [Math.cos(th) * R, y, Math.sin(th) * R]; };
  let now = 0;
  const arc = (a, b, u, lift) => { const v = 1 - u; return [0, 1, 2].map((k) => v * v * a[k] + 2 * v * u * ((a[k] + b[k]) / 2 + (k === 1 ? lift : 0)) + u * u * b[k]); };
  const streak = (a, b, e, lift, c, k, len = 0.34, size = 0.02) => { for (let i = 0; i < 90; i++) { const f = i / 90, u = e - f * len; if (u < 0) break; const p = arc(a, b, u, lift), j = f * 0.012; add(p[0] + Math.sin(i * 7.1) * j, p[1] + Math.cos(i * 5.3) * j, p[2] + Math.sin(i * 3.7) * j, c, k * (1 - f) ** 2 * (i ? 0.5 : 2.2), i ? size * (1 - 0.6 * f) : size * 2.4); } };
  const ring = (c, R, col, k, n = 120, size = 0.012, tilt = 0) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU; add(c[0] + Math.cos(a) * R, c[1] + Math.sin(a) * R * tilt, c[2] + Math.sin(a) * R * Math.sqrt(1 - tilt * tilt), col, k, size); } };
  const flash = (p, c, k, s = 0.12) => { add(p[0], p[1], p[2], c, k, s); add(p[0], p[1], p[2], COL.white, k * 1.2, s * 0.35); };
  /* A shell of coloured gas that grows, thins and is gone. */
  const remnant = (p, t, dur, R, c1, c2, seed) => { const f = t / dur; if (f >= 1) return; const q = rng(seed), rad = R * easeOut(f), k = (1 - f) ** 1.6 * clamp01(t * 3); for (let i = 0; i < 230; i++) { const y = q() * 2 - 1, a = q() * TAU, s = Math.sqrt(1 - y * y), w = 0.78 + 0.32 * q(); add(p[0] + s * Math.cos(a) * rad * w, p[1] + y * rad * w * 0.7, p[2] + s * Math.sin(a) * rad * w, q() < 0.55 ? c1 : c2, k * 0.10, 0.02 + rad * 0.32 * q()); } };
  const once = (e, name, at, t, fn) => { if (t >= at && !e[name]) { e[name] = 1; fn(); } };
  const from = (e) => { if (e.device && devices.has(e.device)) return devicePos(devices.get(e.device)); if (!e.f) { e.f = [0, 0, 0]; if (e.u != null) cam.unproject(e.u, e.v, Math.min(1.6, cam.distance * 0.22), e.f); else e.f = [cam.eye[0] * 0.45, cam.eye[1] * 0.45 + 0.35, cam.eye[2] * 0.45]; } return e.f; };
  const tint = (e, c) => (e.device && devices.has(e.device) ? devices.get(e.device).col : c);

  const FX = {
    task_created: [5, (e, t) => { const p = target(e.id), a = from(e), q = rng(e.seed); if (e.device) beamTo(a, p, bell(t / 1.1), tint(e, COL.sky));
      if (t < 1.5) for (let i = 0; i < 170; i++) { const d = q() * 0.45, u = easeInOut(clamp01((t - d) / 1.0)), th = q() * TAU + u * 5, rr = (0.07 + 0.2 * q()) * (1 - u); const far = 1 - u, b = e.device ? 0 : far * 0.25; add(lerp(p[0], a[0], b) + Math.cos(th) * rr, lerp(p[1], a[1], b) + (q() - 0.5) * 0.14 * far, lerp(p[2], a[2], b) + Math.sin(th) * rr, q() < 0.5 ? COL.sky : COL.lilac, 0.55 * bell(clamp01((t - d) / 1.1)), 0.008 + 0.01 * q()); }
      once(e, "a", 1.25, t, () => wave(p[0], p[2], COL.sky, { r1: 0.3, s: 1, w: 0.035, k: 0.8 })); const s = t - 1.25; if (s > 0) { flash(p, COL.sky, 1.5 * Math.exp(-s * 1.5)); remnant(p, s, 3.7, 0.1, COL.sky, COL.lilac, e.seed); } }],
    task_completed: [13, (e, t) => { const p = target(e.id), a = from(e), D = 0.85; if (t < D + 0.25) streak(a, p, easeIn(clamp01(t / D)) * 0.35 + 0.65 * clamp01(t / D), 0.22, tint(e, COL.cream), 1.2 * (1 - clamp01((t - D) / 0.25)));
      once(e, "a", D, t, () => { wave(p[0], p[2], COL.sun, { r1: 0.75, s: 1.7, w: 0.05, k: 1.5 }); boost = Math.max(boost, 0.25); }); const s = t - D; if (s < 0) return;
      flash(p, COL.cream, 5 * Math.exp(-s * 2.6) + 0.9 * Math.exp(-s * 0.3), 0.15); if (s < 1.1) ring(p, 0.02 + 0.2 * easeOut(s / 1.1), COL.sun, 0.34 * (1 - s / 1.1), 280, 0.009);
      const a0 = Math.hypot(p[0], p[2]), arm = Math.atan2(p[2], p[0]) - armAngle(a0) - PATTERN_SPEED * time; for (let i = 1; i < 15; i++) { const d = 0.10 * i, k = Math.exp(-((s - d) * 3.2)) * (s > d ? 1 : 0); if (k > 0.01) for (const sg of [1, -1]) { const rr = a0 * (1 + sg * i * 0.022); if (rr < 1.05) flash(armPoint(rr, arm), i % 3 ? COL.sky : COL.rose, 1.1 * k * (1 - i / 17), 0.055); } }
      remnant(p, s, 11.5, 0.17, COL.rose, COL.sea, e.seed); }],
    task_uncompleted: [1.4, (e, t) => { const p = target(e.id), a = from(e); flash(p, COL.cream, 2 * Math.exp(-t * 4)); streak(p, a, easeInOut(clamp01((t - 0.15) / 1)), 0.2, COL.sky, 0.8 * (1 - clamp01((t - 1.1) / 0.3))); }],
    task_deleted: [3.2, (e, t) => { const p = target(e.id), q = rng(e.seed); const grow = bell(clamp01(t / 1.6)); flash(p, COL.ember, (t < 1.1 ? 1.6 : 0) * (0.7 + 0.3 * Math.sin(t * 38)), 0.09); for (let i = 0; i < 260; i++) { const d = q() * 0.9, f = clamp01((t - d) / 1.7), R = (0.16 + 0.08 * q()) * (1 - easeIn(f)), th = q() * TAU + 13 * f * f + 2 * f; if (f <= 0 || f >= 1) continue; add(p[0] + Math.cos(th) * R, p[1] + (q() - 0.5) * 0.02, p[2] + Math.sin(th) * R, q() < 0.7 ? COL.ember : COL.sun, 0.55 * bell(f), 0.008 + 0.006 * q()); } once(e, "a", 2.3, t, () => wave(p[0], p[2], COL.ember, { r1: 0.28, s: 0.8, w: 0.03, k: 0.9 })); if (t > 2.3) flash(p, COL.ember, 2.4 * Math.exp(-(t - 2.3) * 7), 0.1); return grow; }],
    overdue_postponed: [5.2, (e, t) => { const f = clamp01(t / 4.6), at = (u) => { const th = -2.5 + u * 5.6, R = 0.3 / (1 + 0.86 * Math.cos(-2.5 + u * 5.0)) * 1.1; return [Math.cos(th) * R, 0.24 * Math.cos(u * 5) , Math.sin(th) * R]; }; const u = easeInOut(f) * 0.55 + f * 0.45, n = 380, len = 0.12 + Math.min(0.22, (e.count || 3) * 0.03);
      for (let i = 0; i < n; i++) { const s = i / n, w = u - s * len; if (w < 0) break; const p = at(w), j = s * 0.06; add(p[0] + Math.sin(i * 12.9) * j, p[1] + Math.sin(i * 7.7) * j, p[2] + Math.cos(i * 4.3) * j, i % 3 ? COL.sky : COL.sea, (i ? 0.62 : 5) * (1 - s) ** 2 * bell(clamp01(f * 1.04)) ** 0.3 , i ? 0.011 + 0.02 * s : 0.07); }
      once(e, "a", 2.2, t, () => { wave(0, 0, COL.sky, { r1: 1.2, s: 2, w: 0.08, k: 1 }); boost = 0.35; }); }],
    goal_progress: [2.8, (e, t) => { const k = 0.5 + 1.4 * clamp01((e.amount || 0.1) * 3), arm = hash32(String(e.id)) % 2 ? Math.PI : 0; for (let i = 0; i < 150; i++) { const a = 0.1 + 0.92 * clamp01(t / 2.2) - (i / 150) * 0.3; if (a < 0.08) break; const p = armPoint(a, arm), j = 0.012; add(p[0] + Math.sin(i * 9.1) * j, p[1] + Math.sin(i * 5.7) * j, p[2] + Math.cos(i * 3.1) * j, i % 4 ? COL.rose : COL.sun, k * (1 - i / 150) ** 1.6 * bell(clamp01(t / 2.7)) * (i ? 0.62 : 3), i ? 0.02 : 0.08); } }],
    goal_completed: [PASS_S + 6, (e, t) => { once(e, "p", 0, t, () => { if (pass < 0) { pass = 0; passS = 0; settle = 1; } }); once(e, "a", 0.15, t, () => wave(0, 0, COL.rose, { r1: 1.3, s: 2.2, w: 0.09, k: 1.4 }));
      if (pass > 0) { const d = Math.hypot(...core), k = clamp01((1.75 - d) / 0.8); e.k = Math.max(e.k || 0, k); if (k > 0.55) once(e, "b", 0, t, () => { wave(0, 0, COL.sun, { r1: 1.5, s: 3, w: 0.1, k: 1.8 }); boost = 0.9; }); if (k > 0) { const q = rng(e.seed + Math.floor(t * 9)); for (let i = 0; i < 26 * k; i++) flash(armPoint(0.3 + 0.7 * q(), q() < 0.5 ? 0 : Math.PI), q() < 0.6 ? COL.rose : COL.sky, 1.7 * k * q(), 0.07); } } }],
    routine_checked: [3.4, (e, t) => { const p = target(e.id), a = from(e); if (t < 0.8) streak(a, p, easeInOut(t / 0.7), 0.16, tint(e, COL.sea), 0.9, 0.28, 0.014); once(e, "a", 0.7, t, () => wave(p[0], p[2], COL.sea, { r1: 0.34, s: 1.1, w: 0.035, k: 1 })); const s = t - 0.7; if (s > 0) { flash(p, COL.sea, 2 * Math.exp(-s * 2)); if (s < 1) ring(p, 0.14 * easeOut(s), COL.sea, 0.35 * (1 - s), 80, 0.008); } }],
    routine_day_complete: [6.5, (e, t) => { const q = rng(e.seed); for (let i = 0; i < 46; i++) { const d = q() * 3.6, th = q() * TAU, R = 0.15 + 0.85 * Math.sqrt(q()), sp = 0.7 + 0.5 * q(), f = (t - d) / sp, b = [Math.cos(th) * R, 0, Math.sin(th) * R], a = [b[0] + 0.7, 1.25, b[2] - 0.5], c = [COL.sea, COL.cream, COL.sky, COL.rose][i % 4]; if (f > 0 && f < 1.15) for (let j = 0; j < 64; j++) { const u = f - j * 0.0052; if (u < 0 || u > 1) continue; add(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u), c, 0.85 * (1 - j / 64) ** 2 * (j ? 0.42 : 2.4), j ? 0.0105 : 0.032); } const s = t - d - sp; if (s > 0 && s < 1.6) { flash(b, c, 1.6 * Math.exp(-s * 3), 0.07); ring(b, 0.12 * easeOut(s / 1.6), c, 0.16 * (1 - s / 1.6), 90, 0.007); } } once(e, "a", 3.6, t, () => wave(0, 0, COL.sea, { r1: 1.5, s: 2.4, w: 0.1, k: 1.3 })); }],
    tasks_cleared: [6, (e, t) => { once(e, "a", 0.2, t, () => wave(0, 0, COL.sky, { r1: 1.5, s: 3.6, w: 0.12, k: 1.6 })); for (const arm of [0, Math.PI]) for (let i = 0; i < 200; i++) { const a = 0.1 + (i / 200) * 0.92, d = a * 2.6, k = clamp01((t - d) * 2.5) * Math.exp(-Math.max(0, t - d) * 0.75); if (k < 0.01) continue; const p = armPoint(a, arm); add(p[0], p[1] + 0.012 * Math.sin(i), p[2], [COL.sky, COL.lilac, COL.cream][i % 3], 0.8 * k, 0.034); } }],
    event_arrived: [7, (e, t) => { /* two dead stars spiral together, and space itself rings */ const p = [0.34, 0.42, 0.12], D = 2.9; if (t < D) { const f = t / D, R = 0.13 * (1 - f) ** 0.5, th = 14 / (1.06 - f) ** 0.8; for (let i = 0; i < 40; i++) for (const s of [0, Math.PI]) { const a = th + s - i * 0.07 * (1 + f); add(p[0] + Math.cos(a) * R, p[1], p[2] + Math.sin(a) * R, s ? COL.sky : COL.sun, (i ? 0.5 : 3.2) * (1 - i / 40) ** 2, i ? 0.013 : 0.05); } } once(e, "a", D, t, () => { boost = 0.6; wave(0, 0, COL.cream, { r1: 1.6, s: 2.2, w: 0.07, k: 1.7 }); }); once(e, "b", D + 0.45, t, () => wave(0, 0, COL.lilac, { r1: 1.6, s: 2.4, w: 0.07, k: 1.3 })); once(e, "c", D + 0.9, t, () => wave(0, 0, COL.sky, { r1: 1.6, s: 2.6, w: 0.07, k: 1 })); const s = t - D; if (s > 0) { flash(p, COL.cream, 9 * Math.exp(-s * 2.2), 0.24); remnant(p, s, 4, 0.3, COL.sun, COL.lilac, 3); } }],
    focus_started: [3.4, (e, t) => { once(e, "a", 0, t, () => { focusTo = 1; wave(0, 0, COL.sun, { r0: 1.5, r1: 0.02, s: 1.4, w: 0.12, k: 1.1 }); }); once(e, "b", 1.35, t, () => { boost = 1.1; wave(0, 0, COL.sun, { r1: 1.6, s: 2.2, w: 0.08, k: 1.6 }); }); const q = rng(e.seed); if (t < 1.5) for (let i = 0; i < 420; i++) { const th = q() * TAU, d = q() * 0.5, f = clamp01((t - d) / 1), R = lerp(0.9 * q() + 0.25, 0, easeIn(f)); if (f > 0 && f < 1) add(Math.cos(th + 3 * f) * R, (q() - 0.5) * 0.12 * (1 - f), Math.sin(th + 3 * f) * R, q() < 0.5 ? COL.sun : COL.lilac, 0.5 * bell(f), 0.01); } }],
    focus_break: [4, (e, t) => { once(e, "a", 0, t, () => { focusTo = 0; wave(0, 0, COL.lilac, { r0: 1.4, r1: 0.05, s: 3, w: 0.16, k: 0.7 }); }); const q = rng(e.seed); for (let i = 0; i < 200; i++) { const th = q() * TAU, R = q() * 1.0, f = clamp01((t - q() * 1.2) / 2.6); add(Math.cos(th) * R, 0.5 * (1 - f), Math.sin(th) * R, q() < 0.5 ? COL.lilac : COL.rose, 0.4 * bell(f), 0.011); } }],
    focus_completed: [8.5, (e, t) => { once(e, "a", 0, t, () => { boost = 2.4; focusTo = 0; pulse.t = 0; wave(0, 0, COL.cream, { r1: 1.8, s: 2, w: 0.13, k: 2.4 }); }); once(e, "b", 0.5, t, () => wave(0, 0, COL.rose, { r1: 1.8, s: 2.4, w: 0.1, k: 1.4 })); const q = rng(e.seed), f = clamp01(t / 3.4); for (let i = 0; i < 1100; i++) { const y = q() * 2 - 1, a = q() * TAU, s = Math.sqrt(1 - y * y), R = 3.4 * easeOut(f) * (0.9 + 0.12 * q()); add(s * Math.cos(a) * R, y * R, s * Math.sin(a) * R, [COL.cream, COL.sun, COL.rose, COL.lilac][i & 3], 0.5 * (1 - f) ** 1.5, 0.015); } }],
    device_joined: [2.6, (e, t) => { const d = devices.get(e.device); if (!d) return; const p = devicePos(d); once(e, "a", 1.6, t, () => wave(0, 0, d.col, { r0: 1.35, r1: 0.6, s: 1.4, w: 0.08, k: 0.9 })); if (t > 1.5) flash(p, d.col, 3 * Math.exp(-(t - 1.5) * 2.4), 0.14); }],
  };
  const beamTo = (a, b, k, c) => { if (k <= 0) return; for (let i = 0; i < 260; i++) { const u = i / 260; add(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u), c, 0.16 * k, 0.012); } };

  function target2(w, h, f) { const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fb, w, h }; }
  function resize(cw = canvas.clientWidth, ch = canvas.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1)) { const s = Math.min(dpr, Math.sqrt(o.maxPixels / Math.max(1, cw * ch))); W = Math.max(2, Math.round(cw * s)); HH = Math.max(2, Math.round(ch * s)); scale = s; canvas.width = W; canvas.height = HH;
    if (T) for (const t of Object.values(T)) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } T = { scene: target2(W, HH), half: target2(W >> 1 || 1, HH >> 1 || 1), q1: target2(W >> 2 || 1, HH >> 2 || 1), q2: target2(W >> 2 || 1, HH >> 2 || 1), gas: target2(W >> 2 || 1, HH >> 2 || 1) }; }
  const view = (p) => { gl.useProgram(p.p); const u = p.u; gl.uniformMatrix4fv(u.uV, false, cam.view); gl.uniformMatrix4fv(u.uPr, false, cam.projection); gl.uniform2f(u.uShift, cam.shiftX, cam.shiftY); if (u.uPx) { gl.uniform1f(u.uPx, cam.pxScale); gl.uniform1f(u.uMinPx, 1.6 * scale); gl.uniform1f(u.uMaxPx, maxPt); } };
  const layer = (l, light, t, tint, dust, lil = 0, near = 0) => { const u = P.star.u; gl.uniform1f(u.uNear, near); gl.uniform1f(u.uT, t); gl.uniform1f(u.uBright, light); gl.uniform1f(u.uKind, tint ? 1 : 0); gl.uniform1f(u.uDust, dust ? 1 : 0); gl.uniform1f(u.uLilac, lil); if (tint) gl.uniform3fv(u.uTint, tint); gl.bindVertexArray(l.vao); gl.drawArrays(gl.POINTS, 0, l.n); };
  const into = (p, t, src) => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : W, t ? t.h : HH); gl.useProgram(p.p); if (src) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(p.u.uSrc || p.u.uScene, 0); } };
  const tri = () => { gl.bindVertexArray(quad.vao); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const wv = new Float32Array(16), wc = new Float32Array(16);

  function step(dt, clockMs) { now += dt; dt = clamp(dt, 0, 0.1); time += dt * lerp(1, 0.5, focus) * (pass >= 0 ? 1 + 9 * bell(clamp01(passS)) : 1); focus = Math.abs(focus - focusTo) < 0.002 ? focusTo : lerp(focus, focusTo, 1 - Math.exp(-1.5 * dt)); boost *= Math.exp(-1.6 * dt);
    if (pulse.t >= 0) { pulse.t += dt; if (pulse.t > 9) pulse.t = -1; }
    if (o.universe) bodiesStep(dt); fxN = 0; cam.push = boost * 0.12; cam.update(dt, clockMs, W, HH, focus, auto);
    for (let i = effects.length - 1; i >= 0; i--) { const e = effects[i], t = now - e.at; if (t < 0) continue; const [d, draw] = FX[e.type]; if (t > d) { effects.splice(i, 1); continue; } draw(e, t); }
    for (const d of devices.values()) { const p = devicePos(d), th = now * 1.1 + d.at * 3, k = 0.75 + 0.25 * Math.sin(now * 2.4 + d.at); flash(p, d.col, 1.2 * k, 0.045); for (let i = 1; i < 40; i++) for (const s of [1, -1]) add(p[0] + Math.cos(th) * s * i * 0.005, p[1] + 0.35 * s * i * 0.005, p[2] + Math.sin(th) * s * i * 0.005, d.col, 0.2 * (1 - i / 40) ** 2, 0.008 + i * 0.0005); }
    wv.fill(0); wc.fill(1); for (let i = waves.length - 1; i >= 0; i--) { const w = waves[i]; w.t += dt; if (w.t > w.s) waves.splice(i, 1); } waves.forEach((w, i) => { const f = w.t / w.s; wv.set([w.x, w.z, lerp(w.r0, w.r1, w.r0 > w.r1 ? easeInOut(f) : easeOut(f)), w.k * bell(Math.min(1, f * 0.9 + 0.1)) * (1 - f * 0.4)], i * 4); wc.set([...w.col, w.w * (1 + f)], i * 4); }); }

  function draw() { gl.disable(gl.DEPTH_TEST); const dist = cam.distance, out = clamp01((dist - 3.4) / 5);
    /* gas, quarter size */ gl.disable(gl.BLEND); into(P.gas, T.gas); { const a = cam.axes, tn = Math.tan(0.45), u = P.gas.u; gl.uniform3f(u.uRight, a[0], a[1], a[2]); gl.uniform3f(u.uUp, a[3], a[4], a[5]); gl.uniform3f(u.uBack, a[6], a[7], a[8]); gl.uniform2f(u.uTan, tn * cam.aspect, tn); gl.uniform2f(u.uShift, cam.shiftX, cam.shiftY); gl.uniform1f(u.uAmt, o.universe ? (o.gas || 0.075) * (1 - 0.35 * focus) : 0); tri(); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.fb); gl.viewport(0, 0, W, HH); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    if (o.universe) { view(P.gal); const R = pulse.t < 0 ? -99 : 0.6 + pulse.t * 2.1 + pulse.t * pulse.t * 0.12; gl.uniform4f(P.gal.u.uPulse, R, 0.9, pulse.t < 0 ? 0 : 1.3 * (1 - clamp01((pulse.t - 6.5) / 2.5)), 0); gl.uniform1f(P.gal.u.uT, time); gl.uniform1f(P.gal.u.uGain, 1.1); gl.bindVertexArray(galVao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, galaxies.length); }
    view(P.star); { const u = P.star.u; gl.uniform3fv(u.uYoung, COL.young); gl.uniform3fv(u.uDisk, COL.disk); gl.uniform3fv(u.uBulge, COL.bulge); gl.uniform3fv(u.uLil, COL.lilac); gl.uniform4fv(u.uW, new Float32Array(16)); gl.uniform4fv(u.uWc, wc);
      layer(L.sky, 0.5 * (1 - out), 0, null, false); if (o.universe && out > 0.01) { layer(web, 0.55 * out, 0, null, false, 0.62, 11); layer(webGlow, 0.017 * out, 0, COL.lilac, false, 0, 15); }; gl.uniform4fv(u.uW, wv);
      layer(L.haze, 0.03 * Math.sqrt(22000 / g.haze.count), time, null, false, 0.62); layer(L.stars, o.starLight, time, null, false, 0.12); gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); layer(L.dust, 0.275, time, [0, 0, 0], true); gl.blendFunc(gl.ONE, gl.ONE); layer(L.knots, 0.13, time, COL.hii, false); }
    if (o.universe) { view(P.fx); gl.uniform1f(P.fx.u.uGain, pass >= 0 ? 1 + 1.3 * bell(clamp01(passS)) : 1); gl.bindVertexArray(bodies.vao); gl.bindBuffer(gl.ARRAY_BUFFER, bodies.buffers[0]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos); gl.drawArrays(gl.POINTS, 0, N);
      add(core[0], core[1], core[2], COL.bulge, 0.75, 0.16); add(core[0], core[1], core[2], COL.cream, 1.2, 0.05);
      view(P.sat); for (const s of sats) { const u = P.sat.u; gl.uniform1f(u.uTh, s.t0 + s.w * time); gl.uniform1f(u.uR, s.R); gl.uniform1f(u.uGain, 1); gl.uniform3fv(u.uU, s.u); gl.uniform3fv(u.uVv, s.q); gl.uniform3fv(u.uC1, s.c1); gl.uniform3fv(u.uC2, s.c2); gl.bindVertexArray(s.v.vao); gl.drawArrays(gl.POINTS, 0, s.v.n); } }
    const jetOn = o.universe ? clamp01(focus * 0.95 + boost * 0.5) : 0; if (jetOn > 0.01) { view(P.jet); const u = P.jet.u; gl.uniform1f(u.uT, now); gl.uniform1f(u.uOn, jetOn); gl.uniform1f(u.uLen, 0.30 + 0.62 * jetOn); gl.uniform3fv(u.uC1, COL.cream); gl.uniform3fv(u.uC2, COL.lilac); gl.bindVertexArray(jet.vao); gl.drawArrays(gl.POINTS, 0, jet.n); }
    if (fxN) { view(P.fx); gl.uniform1f(P.fx.u.uGain, 1); gl.bindVertexArray(fx.vao); [[fxP, 3], [fxC, 4], [fxS, 1]].forEach(([a, n], i) => { gl.bindBuffer(gl.ARRAY_BUFFER, fx.buffers[i]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a, 0, fxN * n); }); gl.drawArrays(gl.POINTS, 0, fxN); }
    gl.disable(gl.BLEND);
    into(P.down, T.half, T.scene); gl.uniform2f(P.down.u.uTx, 1 / W, 1 / HH); gl.uniform1f(P.down.u.uThr, hdr ? 0.9 : 0.6); tri(); into(P.down, T.q1, T.half); gl.uniform2f(P.down.u.uTx, 1 / T.half.w, 1 / T.half.h); gl.uniform1f(P.down.u.uThr, 0); tri();
    for (const w of [1, 2.4]) { into(P.blur, T.q2, T.q1); gl.uniform2f(P.blur.u.uDir, w / T.q1.w, 0); tri(); into(P.blur, T.q1, T.q2); gl.uniform2f(P.blur.u.uDir, 0, w / T.q1.h); tri(); }
    into(P.comp, null, T.scene); const u = P.comp.u; gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.q1.tex); gl.uniform1i(u.uBloom, 1); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.gas.tex); gl.uniform1i(u.uGas, 2);
    const v = cam.view, pr = cam.projection, vz = -v[14]; gl.uniform2f(u.uCore, ((pr[0] * v[12]) / vz + cam.shiftX) * 0.5 + 0.5, ((pr[5] * v[13]) / vz + cam.shiftY) * 0.5 + 0.5); gl.uniform2f(u.uRes, W, HH); gl.uniform1f(u.uCoreR, (cam.pxScale * 0.32) / Math.max(0.3, vz)); gl.uniform1f(u.uCoreB, 0.45 * (1 + 0.3 * focus + boost)); gl.uniform3fv(u.uCoreC, COL.core); gl.uniform3fv(u.uBg, COL.bg); gl.uniform1f(u.uExp, cam.exposure); gl.uniform1f(u.uDim, exposureMul); tri(); }

  let raf = 0, last = 0, auto = false; const loop = (t) => { raf = requestAnimationFrame(loop); const dt = last ? (t - last) / 1000 : 0; last = t; step(dt, t); draw(); if (api.onframe) api.onframe(dt); };
  const api = { cam, quality(px) { o.maxPixels = px; resize(); }, step, draw, resize, FRAMINGS, start() { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } }, stop() { cancelAnimationFrame(raf); raf = 0; },
    auto(on) { auto = on; }, dim(x) { exposureMul = x; }, focus(on) { focusTo = on ? 1 : 0; }, setFocus(x) { focus = focusTo = x; },
    frame(name, { ms = 1400, x = 0, y = 0, ...more } = {}) { framing = name; cam.moveTo({ ...FRAMINGS[name], ...more }, ms, x, y); },
    device(id, d) { devices.set(id, { born: now, at: 0, R: 1.28, h: 0.34, col: COL.sun, ...d, ...(d.col ? { col: rgb(d.col) } : {}) }); }, deviceSettled(id) { devices.get(id).born = -99; }, removeDevice(id) { devices.delete(id); }, devices,
    project(p) { const v = cam.view, m = cam.projection, x = v[0] * p[0] + v[4] * p[1] + v[8] * p[2] + v[12], y = v[1] * p[0] + v[5] * p[1] + v[9] * p[2] + v[13], z = v[2] * p[0] + v[6] * p[1] + v[10] * p[2] + v[14]; return { x: ((m[0] * x) / -z + cam.shiftX) * 0.5 + 0.5, y: 0.5 - ((m[5] * y) / -z + cam.shiftY) * 0.5, front: z < 0 }; },
    where: (id) => (devices.has(id) ? devicePos(devices.get(id)) : id === "neighbour" ? core : target(id)), galaxies,
    event(type, e = {}) { effects.push({ type, at: now + (e.delay || 0), seed: hash32(type + (e.id || "") + effects.length + Math.floor(now * 10)), ...e }); if (effects.length > 24) effects.shift(); }, get playing() { return effects.length; }, get passing() { return pass >= 0; }, get now() { return now; } };
  resize(); return api;
}
window.StellarSky = { create, colors: COL, events: ["task_created", "task_completed", "task_uncompleted", "task_deleted", "overdue_postponed", "goal_progress", "goal_completed", "routine_checked", "routine_day_complete", "tasks_cleared", "event_arrived", "focus_started", "focus_break", "focus_completed", "device_joined"] };
}
