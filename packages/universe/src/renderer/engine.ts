/**
 * The engine: owns the WebGL2 context and the frame loop. It is driven only by messages
 * (`protocol.ts`), so the same code runs in a worker on an OffscreenCanvas and, where that
 * is not possible, on the main thread.
 *
 * Three states, decided afresh every frame:
 *   live    the galaxy is redrawn: Home and Focus, any camera move, a focus event
 *   still   reduced motion: the galaxy is drawn once and no frame is requested
 *   waking  a still sky while an event plays: the cached galaxy plus the particles
 *
 * The frame loop allocates nothing: every array it touches exists before the first frame.
 */
import { type PageView, runState, scrollShare } from "../modes.ts";
import type { FromEngine, ProbeResult, ToEngine } from "../protocol.ts";
import { Collision } from "./collision.ts";
import { Tide, TIDE_FS, TIDE_OUT, TIDE_VS } from "./tide.ts";
import { Camera, FOV, nearestTurn } from "./camera.ts";
import { Devices, MAX_DEVICES, starPosition } from "./devices.ts";
import { drawDevices, EffectPlayer, Particles, type Stage } from "./effects.ts";
import { type Galaxy, generateGalaxy } from "./galaxy.ts";
import {
  beginProgram,
  createInstances,
  createPoints,
  createTarget,
  deletePoints,
  deleteTarget,
  finishPrograms,
  type GL,
  type PointBuffer,
  type Program,
  programsMade,
  type Target,
} from "./gl.ts";
import { Frost, STAYS } from "./frost.ts";
import { clamp, clamp01, easeInOut, lerp, rng } from "./math.ts";
import { PALETTE, type Rgb } from "./palette.ts";
import {
  bufferSize,
  chooseQuality,
  FrameProbe,
  gpuTierFromRenderer,
  QualityPlan,
  type QualitySetting,
  type QualityTier,
  restAfter,
  stepDown,
  TIERS,
} from "./quality.ts";
import {
  BLUR_FS,
  COMPOSITE_FS,
  COPY_FS,
  DOWN_FS,
  FX_FS,
  FROST_FS,
  FX_VS,
  GAL_FS,
  GAL_VS,
  GAS_FS,
  JET_VS,
  QUAD_VS,
  SAT_VS,
  STAR_FS,
  STAR_VS,
} from "./shaders.ts";
import {
  GALAXY_STRIDE,
  JET_POINTS,
  makeGalaxies,
  makeJet,
  makeSatellites,
  makeWeb,
  Neighbour,
  type Satellite,
} from "./surroundings.ts";
import { Waves } from "./waves.ts";

const FADE_MS = 300;
/** How fast the scene settles into and out of a focus phase, per second. */
const FOCUS_RATE = 1.5;
/** Light an event leaves in the core, per second. */
const BOOST_RATE = 1.6;
const GAS_LIGHT = 0.075;
/** How far the galaxy's centre moves on screen before the interface is told, in parts of it. */
const PLACE_STEP = 0.0015;
/** A little less than a 60th and a 30th of a second, as frames do not come exactly in time. */
const FASTEST_MS = 1000 / 60 - 4;
const RESTING_MS = 1000 / 30 - 4;
/** How long after the last sign of life the sky slows down. */
const BUSY_MS = 900;
/** So long a height stands still before the sky is drawn for it. */
const RESIZE_REST_MS = 140;
/** Steps of `warmUp`. */
const WARM = 5;
const BLACK: Rgb = [0, 0, 0];
const CENTRE = new Float32Array(3);
const NO_WAVES = new Float32Array(16);
/** Radii of the two blur rounds of the bloom, in its own pixels. */
const BLOOM_ROUNDS = [1, 2.4] as const;
/** CSS pixels of the glass's blur; what two rounds of ours make of one texel; and the rounds. */
const FROST_BLUR = 26;
const FROST_SIGMA = 4.42;
const FROST_ROUNDS = [1.4, 2.3] as const;

type Surface = (OffscreenCanvas | HTMLCanvasElement) & {
  addEventListener: (type: string, listener: (e: Event) => void) => void;
  removeEventListener: (type: string, listener: (e: Event) => void) => void;
};

type Schedule = (callback: (now: number) => void) => number;

interface Programs {
  star: Program;
  fx: Program;
  galaxies: Program;
  satellite: Program;
  jet: Program;
  gas: Program;
  down: Program;
  blur: Program;
  composite: Program;
  copy: Program;
  frost: Program;
  tide: Program;
}

interface Targets {
  scene: Target;
  half: Target;
  q1: Target;
  q2: Target;
  /** The galaxy's bloom as it was when a still sky was captured. */
  cache: Target;
  /** Event particles over a still sky. */
  fx: Target;
  gas: Target;
  /** The finished sky again, ever smaller, and blurred: what is behind the glass. */
  small: Target;
  smaller: Target;
  frost: Target;
  frost2: Target;
}

/** What is around the galaxy, on the GPU. */
interface Around {
  galaxies: { vao: WebGLVertexArrayObject; buffers: WebGLBuffer[]; count: number };
  web: PointBuffer;
  webCount: number;
  webGlow: PointBuffer;
  webGlowCount: number;
  satellites: { points: PointBuffer; orbit: Satellite }[];
  jet: PointBuffer;
  bodies: PointBuffer;
}

export class Engine {
  private readonly canvas: Surface;
  private readonly post: (message: FromEngine) => void;
  private readonly requestFrame: Schedule;
  private gl: GL;

  private programs!: Programs;
  /** How far it is with getting ready to draw (`warmUp`). */
  private warm = 0;
  private targets: Targets | null = null;
  /** The outgoing frame of a cross-fade. It outlives a resize, so it is kept apart. */
  private previous: Target | null = null;
  private black!: WebGLTexture;
  private quad!: WebGLVertexArrayObject;
  private stars: PointBuffer | null = null;
  private haze: PointBuffer | null = null;
  private knots: PointBuffer | null = null;
  private dust: PointBuffer | null = null;
  private sky: PointBuffer | null = null;
  private fxPoints: PointBuffer | null = null;
  private galaxy: Galaxy | null = null;
  private around: Around | null = null;
  /** The stars of a collision, for as long as there is one. */
  private tide: Tide | null = null;
  private surroundings = true;
  private hdr = false;
  private maxPointSize = 64;
  private gpuTier: 0 | 1 | 2 | 3 = 1;

  private readonly camera = new Camera();
  private readonly particles = new Particles();
  private readonly player = new EffectPlayer();
  private readonly stage: Stage;
  private readonly waves = new Waves();
  private readonly devices = new Devices();
  /** Of this frame's particles, how many are the sky's own (device stars, the neighbour's core). */
  private standing = 0;
  /** Centre and device stars on screen: as they are, and as the interface last heard. */
  private readonly place = new Float32Array(2 + MAX_DEVICES * 2);
  private readonly told = new Float32Array(2 + MAX_DEVICES * 2).fill(NaN);
  private readonly spot = new Float32Array(3);
  private readonly placeMessage: FromEngine = { type: "place", at: this.place };
  private plan = new QualityPlan("balanced");
  private probe = new FrameProbe(Infinity);
  private setting: QualitySetting = "auto";
  private still = false;

  private cssWidth = 1;
  private cssHeight = 1;
  /** Another size is waited for, and from when on it counts. */
  private resizing = false;
  private resizeAt = 0;
  private dpr = 1;
  private width = 1;
  private height = 1;
  private scale = 1;

  private page!: PageView;
  /** The page's scroll, in clip space. */
  private scrolled = 0;
  private visible = true;
  private focusTarget = 0;
  private focusLevel = 0;
  private time = 0;
  private coreBoost = 1;

  /** A still sky's galaxy is in `scene` and `cache`, ready to be composited. */
  private captured = false;
  /** The frame on screen is out of date and one more must be drawn, even when the sky is still. */
  private dirty = true;
  /** The last composite read the event particles too. */
  private lastHadFx = false;
  private lastLive = false;
  private fadeStart = -1;
  private scheduled = false;
  private lastTick = 0;
  private lost = false;
  private disposed = false;

  private frames = 0;
  private startedAt = 0;
  private announced = false;
  private frameMs = 0;
  /** The pause before the frame that comes next: a slow device's interface gets its turn. */
  private rest = 0;
  private workMs = 0;
  private readonly sample = new Uint8Array(32 * 32 * 4);

  private readonly onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
  };
  private readonly onRestored = () => this.restore();
  private readonly tickBound = (now: number) => this.tick(now);
  private readonly frost = new Frost();
  /** The interface has been told that the glass is frosted here. */
  private frosting = false;
  /** Until then something is going on that wants every frame the screen can show. */
  private busyUntil = 0;

  /** Its own time stands still while it is held: how long it has been, and since when. */
  private stood = 0;
  private held: { how: "still" | "unseen"; since: number } | null = null;
  private clock(): number {
    return (this.held?.since ?? performance.now()) - this.stood;
  }

  private readonly askBound = () => void this.requestFrame(this.tickBound);

  constructor(canvas: OffscreenCanvas | HTMLCanvasElement, post: (message: FromEngine) => void) {
    this.canvas = canvas as Surface;
    this.post = post;
    const raf = (globalThis as { requestAnimationFrame?: Schedule }).requestAnimationFrame;
    this.requestFrame = raf
      ? raf.bind(globalThis)
      : (callback) => setTimeout(() => callback(performance.now()), 16) as unknown as number;
    const gl = (canvas as OffscreenCanvas).getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    }) as GL | null;
    if (!gl) throw new Error("universe: no WebGL2");
    this.gl = gl;
    this.stage = {
      time: 0,
      targets: new Float32Array(4),
      targetCount: 0,
      camera: this.camera,
      particles: this.particles,
      waves: this.waves,
      devices: this.devices,
      neighbour: null,
      collision: null,
      now: 0,
      boost: 0,
      core: 0,
      pulse: -1,
    };
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
  }

  // ── messages ──────────────────────────────────────────────────────────────

  handle(message: ToEngine): void {
    if (this.disposed) return;
    if (message.type !== "probe") this.busyUntil = this.clock() + BUSY_MS;
    switch (message.type) {
      case "init": {
        this.startedAt = this.clock();
        this.cssWidth = message.width;
        this.cssHeight = message.height;
        this.dpr = message.dpr;
        this.visible = message.visible;
        // Whatever comes next is a first frame, not the continuation of the last one.
        this.lastLive = false;
        this.setting = message.setting;
        this.page = message.page;
        this.surroundings = message.surroundings;
        this.setDevices(message.devices);
        this.focusTarget = this.focusLevel = message.focusing ? 1 : 0;
        this.readGpu();
        const choice = chooseQuality(message.setting, {
          ...message.signals,
          gpuTier: this.gpuTier,
        });
        this.plan = new QualityPlan(choice.tier);
        this.still = choice.still;
        this.player.still = choice.still;
        this.build();
        this.standAt(this.page);
        this.startProbe();
        this.invalidate();
        return;
      }
      case "resize": {
        if (
          message.width === this.cssWidth &&
          message.height === this.cssHeight &&
          message.dpr === this.dpr
        )
          return;
        // A bar of the browser that folds away changes the height many times in a row: the
        // picture stretches with it, and is drawn anew once the height stands still.
        this.resizeAt =
          message.width === this.cssWidth && message.dpr === this.dpr
            ? this.clock() + RESIZE_REST_MS
            : 0;
        this.resizing = true;
        this.cssWidth = message.width;
        this.cssHeight = message.height;
        this.dpr = message.dpr;
        if (this.resizeAt > 0) setTimeout(() => this.invalidate(), RESIZE_REST_MS + 1);
        else this.invalidate();
        return;
      }
      case "page":
        this.setPage(message.page);
        return;
      case "panes":
        this.frost.set(message.panes, message.y, !this.frosting);
        return;
      case "scroll":
        this.frost.scrollTo(message.y);
        this.scrolled = message.by * 2 * scrollShare(this.page);
        // While the camera is on its way, it arrives at the place for no scroll at all.
        if (this.camera.busy || !scrollShare(this.page)) return;
        this.camera.shiftY = this.page.shiftY + this.scrolled;
        // A still sky does not follow: it would have to be drawn again on every step.
        if (!this.still) this.wake();
        return;
      case "devices":
        this.setDevices(message.devices);
        if (this.still) this.invalidate();
        return;
      case "surroundings":
        if (message.on === this.surroundings) return;
        this.beginFade();
        this.surroundings = message.on;
        this.buildAround();
        this.invalidate();
        return;
      case "quality": {
        this.setting = message.setting;
        const choice = chooseQuality(message.setting, {
          ...message.signals,
          gpuTier: this.gpuTier,
        });
        if (choice.tier === this.plan.current && choice.still === this.still) return;
        // The owner chose this in Settings: it is its own boundary, covered by a cross-fade.
        this.beginFade();
        this.plan.request(choice.tier);
        this.still = choice.still;
        this.player.still = choice.still;
        this.atBoundary();
        this.settle();
        this.post({ type: "quality", tier: this.plan.current, still: this.still });
        this.invalidate();
        return;
      }
      case "focus":
        this.focusTarget = message.active ? 1 : 0;
        if (this.still) this.focusLevel = this.focusTarget;
        this.invalidate();
        return;
      case "event": {
        if (this.held?.how === "unseen") return;
        const origin =
          message.u === undefined || message.v === undefined
            ? null
            : { u: message.u, v: message.v };
        this.player.offer(message.event, origin, this.stage.targetCount, this.clock());
        this.wake();
        return;
      }
      case "input": {
        if (!this.page.interactive || this.still) return;
        const now = this.clock();
        const input = message.input;
        if (input.type === "grab") this.camera.grab(now);
        else if (input.type === "drag") this.camera.drag(input.dx, input.dy, now);
        else if (input.type === "release") this.camera.release(now);
        else if (input.type === "zoom") this.camera.zoomBy(input.factor, now);
        else this.camera.reset(now, this.page, this.page.yaw ?? undefined);
        this.wake();
        return;
      }
      case "visible":
        if (message.visible === this.visible) return;
        this.visible = message.visible;
        // Whatever comes next is a first frame, not the continuation of the last one.
        this.lastLive = false;
        // Coming back: draw one frame whatever the mode. Safari can hand back a blank canvas.
        if (this.visible) this.invalidate();
        return;
      case "hold":
        this.hold(message.how);
        return;
      case "probe":
        this.post({ type: "probe", id: message.id, ...this.inspect() });
        return;
      case "dispose":
        this.dispose();
        return;
    }
  }

  private hold(how: false | "still" | "unseen"): void {
    if (how === (this.held?.how ?? false)) return;
    const now = performance.now();
    if (this.held) {
      this.stood += now - this.held.since;
      const unseen = this.held.how === "unseen";
      this.held = null;
      if (unseen && !how) this.standAt(this.page);
    }
    if (how) this.held = { how, since: now };
    // The first frame after it is no long one.
    this.lastLive = false;
    if (!how) this.invalidate();
  }

  /** The camera at a place, with no way there. */
  private standAt(page: PageView): void {
    this.scrolled = 0;
    this.camera.snap(page, page.shiftX, page.shiftY);
    if (page.yaw !== null) this.camera.yaw = page.yaw;
  }

  private setDevices(list: Parameters<Devices["set"]>[0]): void {
    this.devices.set(list, this.stage.now);
    this.post({ type: "stars", ids: this.devices.stars.map((s) => s.id) });
    this.told.fill(NaN);
  }

  private setPage(next: PageView): void {
    const from = this.page;
    this.page = next;
    this.scrolled = 0;
    const sameView = next.framing === from.framing && next.pitch === from.pitch;
    if (next.ms <= 0 && sameView && this.plan.waiting === null) {
      // Only the layout moved (a resize): the galaxy follows, and what the owner did with
      // their own hand stays.
      if (this.still) this.beginFade();
      this.camera.fill = next.fill;
      this.camera.shiftX = next.shiftX;
      this.camera.shiftY = next.shiftY;
      this.invalidate();
      return;
    }
    if (this.still || this.plan.waiting !== null) {
      // A still sky does not travel, and a new tier cannot appear mid-flight: the new view
      // fades in over the old one.
      this.beginFade();
      this.atBoundary();
      this.standAt(next);
    } else {
      const yaw = next.yaw === null ? this.camera.yaw : nearestTurn(next.yaw, this.camera.yaw);
      this.camera.moveTo(next, next.ms, next.shiftX, next.shiftY, yaw);
    }
    this.invalidate();
  }

  /** A mode change or a navigation: the only place a waiting tier is taken. */
  private atBoundary(): void {
    if (this.plan.takeAtBoundary() === null) return;
    this.rebuildGalaxy();
    this.resize();
    this.startProbe();
    this.post({ type: "quality", tier: this.plan.current, still: this.still });
  }

  /** After a change of stillness: nothing may be left half-way. */
  private settle(): void {
    if (!this.still) return;
    this.focusLevel = this.focusTarget;
    this.standAt(this.page);
    this.player.clear();
    this.waves.clear();
    this.stage.boost = 0;
  }

  /** The probe has its verdict on Auto's choice. */
  private judge(): void {
    if (this.probe.verdict === "down") {
      // Too heavy here. Nothing changes on screen now; the lower tier waits for a boundary.
      const lower = stepDown(this.plan.current);
      this.plan.request(lower);
      this.post({ type: "suggest", tier: lower });
    } else if (this.probe.verdict === "stop") {
      // A few frames a second: this device cannot afford motion. The sky goes still now,
      // under a cross-fade, because every further frame is taken from the interface.
      this.beginFade();
      this.plan.request("low");
      this.still = true;
      this.player.still = true;
      this.settle();
      this.post({ type: "suggest", tier: "low", still: true });
      this.post({ type: "quality", tier: this.plan.current, still: true });
      this.invalidate();
    }
  }

  private startProbe(): void {
    const judged = this.setting === "auto" && !this.still;
    this.probe = new FrameProbe(TIERS[this.plan.current].frameBudgetMs, judged);
  }

  // ── resources ─────────────────────────────────────────────────────────────

  private readGpu(): void {
    const gl = this.gl;
    let renderer = String(gl.getParameter(gl.RENDERER) ?? "");
    // Some engines answer RENDERER with the real GPU and warn about the extension; the
    // others mask it and need the extension. Ask for the extension only when masked.
    if (/^(webkit webgl|mozilla)?$/i.test(renderer.trim())) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? renderer);
    }
    this.gpuTier = gpuTierFromRenderer(renderer, Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)));
  }

  private build(): void {
    const gl = this.gl;
    this.warm = 0;
    this.programs = {
      star: beginProgram(gl, STAR_VS, STAR_FS),
      fx: beginProgram(gl, FX_VS, FX_FS),
      galaxies: beginProgram(gl, GAL_VS, GAL_FS),
      satellite: beginProgram(gl, SAT_VS, FX_FS),
      jet: beginProgram(gl, JET_VS, FX_FS),
      gas: beginProgram(gl, QUAD_VS, GAS_FS),
      down: beginProgram(gl, QUAD_VS, DOWN_FS),
      blur: beginProgram(gl, QUAD_VS, BLUR_FS),
      composite: beginProgram(gl, QUAD_VS, COMPOSITE_FS),
      copy: beginProgram(gl, QUAD_VS, COPY_FS),
      frost: beginProgram(gl, QUAD_VS, FROST_FS),
      tide: beginProgram(gl, TIDE_VS, TIDE_FS, TIDE_OUT),
    };
    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.black = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.black);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
    this.maxPointSize = Math.min(256, range?.[1] ?? 64);
    this.hdr = gl.getExtension("EXT_color_buffer_float") !== null;
    this.fxPoints = createPoints(
      gl,
      [
        [this.particles.position, 3],
        [this.particles.color, 4],
        [this.particles.size, 1],
      ],
      gl.DYNAMIC_DRAW,
    );
    this.rebuildGalaxy();
    this.resize();
    gl.disable(gl.DEPTH_TEST);
  }

  private rebuildGalaxy(): void {
    const gl = this.gl;
    for (const p of [this.stars, this.haze, this.knots, this.dust, this.sky]) deletePoints(gl, p);
    const g = generateGalaxy(TIERS[this.plan.current]);
    this.stars = createPoints(gl, [
      [g.stars.orbit, 4],
      [g.stars.props, 4],
    ]);
    this.haze = createPoints(gl, [
      [g.haze.orbit, 4],
      [g.haze.props, 4],
    ]);
    this.knots = createPoints(gl, [
      [g.knots.orbit, 4],
      [g.knots.props, 4],
    ]);
    this.dust = createPoints(gl, [
      [g.dust.orbit, 4],
      [g.dust.props, 4],
    ]);
    this.sky = createPoints(gl, [
      [g.sky.orbit, 4],
      [g.sky.props, 4],
    ]);
    this.galaxy = g;
    this.stage.targets = g.targets;
    this.stage.targetCount = g.targetCount;
    this.buildAround();
  }

  /** What is around the galaxy, or nothing when the owner turned it off. */
  private buildAround(): void {
    const gl = this.gl;
    const old = this.around;
    this.endTide();
    if (old) {
      for (const p of [
        old.web,
        old.webGlow,
        old.jet,
        old.bodies,
        ...old.satellites.map((s) => s.points),
      ])
        deletePoints(gl, p);
      for (const b of old.galaxies.buffers) gl.deleteBuffer(b);
      gl.deleteVertexArray(old.galaxies.vao);
    }
    this.around = null;
    this.stage.neighbour = null;
    this.stage.collision = null;
    this.captured = false;
    if (!this.surroundings) return;
    const tier = TIERS[this.plan.current];
    // One generator for both, so the same universe comes out on every device.
    const rand = rng(77123);
    const galaxies = makeGalaxies(rand);
    const { points, glow } = makeWeb(rand, tier.web);
    const layer = (l: { orbit: Float32Array; props: Float32Array }) =>
      createPoints(gl, [
        [l.orbit, 4],
        [l.props, 4],
      ]);
    const neighbour = new Neighbour(tier.bodies);
    neighbour.step(0);
    this.stage.neighbour = neighbour;
    this.stage.collision = new Collision();
    this.around = {
      galaxies: createInstances(gl, galaxies, GALAXY_STRIDE, [3, 3, 3, 4, 3]),
      web: layer(points),
      webCount: points.count,
      webGlow: layer(glow),
      webGlowCount: glow.count,
      satellites: makeSatellites().map((orbit) => ({
        orbit,
        points: createPoints(gl, [
          [orbit.a, 4],
          [orbit.b, 4],
        ]),
      })),
      jet: createPoints(gl, [[makeJet(), 4]]),
      bodies: createPoints(
        gl,
        [
          [neighbour.position, 3],
          [neighbour.color, 4],
          [neighbour.size, 1],
        ],
        gl.DYNAMIC_DRAW,
      ),
    };
    neighbour.moved = false;
  }

  private resize(): void {
    this.resizing = false;
    const gl = this.gl;
    const size = bufferSize(
      this.cssWidth,
      this.cssHeight,
      this.dpr,
      TIERS[this.plan.current].maxPixels,
    );
    this.width = size.width;
    this.height = size.height;
    this.scale = size.scale;
    this.canvas.width = size.width;
    this.canvas.height = size.height;
    const old = this.targets;
    if (old) for (const t of Object.values(old)) deleteTarget(gl, t);
    const w = size.width;
    const h = size.height;
    const half = (n: number) => Math.max(1, n >> 1);
    const quarter = (n: number) => Math.max(1, n >> 2);
    let scene = createTarget(gl, w, h, this.hdr);
    if (!scene && this.hdr) {
      // The extension is there but the framebuffer is not complete: 8 bits it is.
      this.hdr = false;
      scene = createTarget(gl, w, h, false);
    }
    const make = (tw: number, th: number, hdr: boolean): Target => {
      const t = createTarget(gl, tw, th, hdr);
      if (!t) throw new Error("universe: no render target");
      return t;
    };
    if (!scene) throw new Error("universe: no render target");
    this.targets = {
      scene,
      half: make(half(w), half(h), this.hdr),
      q1: make(quarter(w), quarter(h), this.hdr),
      q2: make(quarter(w), quarter(h), this.hdr),
      cache: make(quarter(w), quarter(h), this.hdr),
      fx: make(w, h, this.hdr),
      gas: make(quarter(w), quarter(h), this.hdr),
      small: make(half(w), half(h), this.hdr),
      smaller: make(quarter(w), quarter(h), this.hdr),
      frost: make(half(quarter(w)), half(quarter(h)), this.hdr),
      frost2: make(half(quarter(w)), half(quarter(h)), this.hdr),
    };
    this.captured = false;
  }

  private restore(): void {
    if (this.disposed) return;
    this.lost = false;
    this.targets = null;
    this.previous = null;
    this.fadeStart = -1;
    this.stars = this.haze = this.knots = this.dust = this.sky = this.fxPoints = null;
    this.around = null;
    this.tide = null;
    try {
      this.build();
    } catch {
      this.post({ type: "failed", reason: "restore" });
      return;
    }
    this.invalidate();
  }

  // ── the frame loop ────────────────────────────────────────────────────────

  /** Something on screen is out of date: draw at least one more frame. */
  private invalidate(): void {
    this.captured = false;
    this.dirty = true;
    this.wake();
  }

  private wake(): void {
    if (this.scheduled || this.disposed || !this.visible || this.held) return;
    this.scheduled = true;
    if (this.rest > 0) setTimeout(this.askBound, this.rest);
    else this.requestFrame(this.tickBound);
  }

  /**
   * The shortest time between two frames. Never more than 60 a second, on a screen of 120
   * either. A galaxy that only turns, too slowly to tell, is drawn every other time: the
   * rest of the graphics card is the interface's.
   */
  private pace(now: number): number {
    const resting =
      now > this.busyUntil &&
      this.probe.verdict !== "pending" &&
      !this.camera.busy &&
      this.fadeStart < 0 &&
      this.player.idle &&
      this.stage.pulse < 0 &&
      !this.stage.collision?.on &&
      this.focusLevel === this.focusTarget;
    return resting ? RESTING_MS : FASTEST_MS;
  }

  private get live(): boolean {
    return !this.still;
  }

  private tick(at: number): void {
    this.scheduled = false;
    if (this.disposed || !this.visible || this.held) return;
    const now = at - this.stood;
    const gl = this.gl;
    if (this.lost || gl.isContextLost()) {
      // Safari does not always send the restored event to a worker: look again shortly.
      if (!gl.isContextLost() && this.lost) this.restore();
      else {
        this.lost = true;
        setTimeout(() => this.wake(), 500);
      }
      return;
    }
    if (!this.targets) return;
    if (this.warm < WARM) {
      try {
        if (!this.warmUp()) return this.wake();
      } catch (error) {
        this.post({ type: "failed", reason: String(error) });
        return;
      }
    }
    const began = this.clock();
    const live = this.live;
    const gap = now - this.lastTick;
    if (live && this.lastLive && gap < this.pace(began)) return this.wake();
    // The first frame after a pause is not a long frame. A slow device still gets real
    // time (up to half a second a frame), so a camera move takes as long there as anywhere.
    const dt = this.lastLive && live ? clamp(gap / 1000, 0, 0.5) : 0;
    // Here and nowhere earlier: a canvas that gets a size is empty until something is drawn.
    if (this.resizing && began >= this.resizeAt) this.resize();
    // What the frame before took is the gap without the pause after it.
    const took = Math.max(0, gap - this.rest);
    this.rest = dt > 0 ? restAfter(took) : 0;
    this.lastTick = now;

    const stage = this.stage;
    const { neighbour, collision } = stage;
    if (live) {
      if (this.focusLevel !== this.focusTarget) {
        const next = lerp(this.focusLevel, this.focusTarget, 1 - Math.exp(-FOCUS_RATE * dt));
        this.focusLevel = Math.abs(next - this.focusTarget) < 0.002 ? this.focusTarget : next;
      }
      // A focus phase turns the galaxy at half speed.
      this.time += dt * lerp(1, 0.5, this.focusLevel);
      stage.now += dt;
      stage.boost *= Math.exp(-BOOST_RATE * dt);
      if (stage.pulse >= 0) {
        stage.pulse += dt;
        if (stage.pulse > 9) stage.pulse = -1;
      }
      neighbour?.step(dt);
      collision?.step(dt);
      this.devices.step(dt);
    }
    this.camera.push = stage.boost * 0.12;
    this.camera.update(
      dt,
      now,
      this.width,
      this.height,
      this.focusLevel,
      live && this.page.interactive,
    );

    // First what always stands in the sky, then what is happening.
    stage.time = this.time;
    stage.core = 0;
    this.particles.count = 0;
    if (neighbour) {
      const x = neighbour.core[0]!;
      const y = neighbour.core[1]!;
      const z = neighbour.core[2]!;
      const there = collision?.standing ?? 1;
      this.particles.add(x, y, z, PALETTE.bulge, 0.75 * there, 0.16);
      this.particles.add(x, y, z, PALETTE.cream, 1.2 * there, 0.05);
    }
    drawDevices(stage);
    this.standing = this.particles.count;
    const playing = this.player.draw(stage, this.clock()) > 0;
    const hasFx = this.particles.count > this.standing;
    if (live) this.waves.step(dt);
    this.coreBoost = Math.max(0.2, 1 + 0.3 * this.focusLevel + stage.boost + stage.core);
    this.tell();

    let drew = true;
    if (live) {
      this.captured = false;
      this.renderScene(this.particles.count);
      this.bloom(this.targets.scene, this.targets.q1);
      this.lastHadFx = false;
      this.composite(null, false);
      this.frost.step(dt * 1000);
      this.frostPanes();
    } else {
      const needsCapture = !this.captured;
      if (needsCapture) {
        this.renderScene(this.standing);
        this.bloom(this.targets.scene, this.targets.cache);
        this.captured = true;
      }
      // A still sky is only redrawn when something changed under it.
      if (needsCapture || hasFx || this.lastHadFx || this.dirty || this.fadeStart >= 0 || playing) {
        if (hasFx) this.renderParticles();
        this.lastHadFx = hasFx;
        this.composite(null, true);
      } else drew = false;
    }

    let fading = false;
    if (this.fadeStart >= 0) {
      if (this.fadeStart === 0) this.fadeStart = now;
      const f = (now - this.fadeStart) / FADE_MS;
      if (f >= 1) this.fadeStart = -1;
      else {
        this.drawPrevious(1 - easeInOut(f));
        fading = true;
      }
    }
    if (!this.frosts) this.sayFrost(false);
    this.dirty = false;
    this.lastLive = live;

    if (drew) {
      this.frames++;
      if (live && dt > 0) {
        this.frameMs = this.frameMs === 0 ? took : this.frameMs * 0.95 + took * 0.05;
        if (this.probe.frame(took)) this.judge();
      }
      const work = this.clock() - began;
      this.workMs = this.workMs === 0 ? work : this.workMs * 0.95 + work * 0.05;
      if (!this.announced) {
        this.announced = true;
        this.post({
          type: "ready",
          tier: this.plan.current,
          still: this.still,
          hdr: this.hdr,
          firstFrameMs: this.clock() - this.startedAt,
        });
      }
    }

    if (live || playing || fading || !this.player.idle) this.wake();
  }

  /**
   * Before its first frame a card makes its programs, and makes itself ready for each when that is
   * first drawn with. All in one go it stops everything else on the screen, so it is a part of the
   * picture at a time, where none of it is seen. True when that is done.
   */
  private warmUp(): boolean {
    const { targets } = this;
    if (!targets) return false;
    if (this.warm === 0) {
      const programs = Object.values(this.programs) as Program[];
      if (!programsMade(this.gl, programs)) return false;
      finishPrograms(this.gl, programs);
    } else if (this.warm === 1) this.renderGas(targets.gas);
    else if (this.warm === 2) this.renderScene(0);
    else if (this.warm === 3) this.bloom(targets.scene, targets.q1);
    else {
      // The glass is for later, and is no pause then either.
      this.composite(targets.small, false);
      this.pass(this.programs.frost, null, targets.frost.texture);
      this.gl.enable(this.gl.BLEND);
      this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA);
      this.gl.uniform4f(this.programs.frost.uniforms.uBox ?? null, -9, -9, 0, 0);
      this.drawQuad();
      this.gl.disable(this.gl.BLEND);
      // Not a frame to be seen: the canvas is as clear as before.
      this.gl.clearColor(0, 0, 0, 0);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    }
    return ++this.warm >= WARM;
  }

  /** Tells the interface where the galaxy's centre and the device stars are, when that changed. */
  private tell(): void {
    const { place, told, devices } = this;
    this.camera.project(CENTRE, place, 0);
    const n = devices.stars.length;
    for (let i = 0; i < n; i++) {
      starPosition(devices.stars[i]!, this.time, this.stage.now, this.spot);
      this.camera.project(this.spot, place, 2 + i * 2);
    }
    let moved = !(Math.abs(place[0]! - told[0]!) + Math.abs(place[1]! - told[1]!) <= PLACE_STEP);
    for (let i = 2; i < 2 + n * 2 && !moved; i++)
      moved = !(Math.abs(place[i]! - told[i]!) <= PLACE_STEP * 4);
    if (!moved) return;
    told.set(place);
    this.post(this.placeMessage);
  }

  // ── drawing ───────────────────────────────────────────────────────────────

  private drawLayer(
    points: PointBuffer,
    count: number,
    light: number,
    time: number,
    tint: Rgb | null = null,
    /** How far the outer stars lean towards lilac. */
    lilac = 0,
    /** Nearer than this, points fade: the web has no galaxy of ours in it. */
    near = 0,
    dust = false,
    /** Where its points are instead, in a collision. */
    vao: WebGLVertexArrayObject = points.vao,
  ): void {
    const gl = this.gl;
    const u = this.programs.star.uniforms;
    gl.uniform1f(u.uT ?? null, time);
    gl.uniform1f(u.uBright ?? null, light);
    gl.uniform1f(u.uKind ?? null, tint ? 1 : 0);
    gl.uniform1f(u.uDust ?? null, dust ? 1 : 0);
    gl.uniform1f(u.uLilac ?? null, lilac);
    gl.uniform1f(u.uNear ?? null, near);
    if (tint) gl.uniform3f(u.uTint ?? null, tint[0], tint[1], tint[2]);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  private colour(at: WebGLUniformLocation | null | undefined, c: Rgb): void {
    this.gl.uniform3f(at ?? null, c[0], c[1], c[2]);
  }

  private setView(program: Program): void {
    const gl = this.gl;
    const u = program.uniforms;
    gl.useProgram(program.program);
    gl.uniformMatrix4fv(u.uV ?? null, false, this.camera.view);
    gl.uniformMatrix4fv(u.uPr ?? null, false, this.camera.projection);
    gl.uniform2f(u.uShift ?? null, this.camera.shiftX, this.camera.shiftY);
    gl.uniform1f(u.uPx ?? null, this.camera.pxScale);
    // Never smaller than about a CSS pixel and a half, whatever the render scale.
    gl.uniform1f(u.uMinPx ?? null, 1.6 * this.scale);
    gl.uniform1f(u.uMaxPx ?? null, this.maxPointSize);
  }

  /**
   * The sky into the scene target, back to front: gas, other galaxies, the galaxy itself
   * (additive light, then dust that takes light away), its neighbour and satellites, the
   * beacon, and the first `particles` of this frame's particles.
   */
  private renderScene(particles: number): void {
    const gl = this.gl;
    const g = this.galaxy;
    const t = this.targets;
    this.fall();
    if (!g || !t || !this.stars || !this.haze || !this.knots || !this.dust || !this.sky) return;
    const tier = TIERS[this.plan.current];
    const around = this.around;
    const neighbour = this.stage.neighbour;
    gl.disable(gl.BLEND);
    this.renderGas(t.gas);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.scene.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (around) this.drawGalaxies(around);

    const star = this.programs.star;
    const u = star.uniforms;
    this.setView(star);
    this.colour(u.uYoung, PALETTE.young);
    this.colour(u.uDisk, PALETTE.disk);
    this.colour(u.uBulge, PALETTE.bulge);
    this.colour(u.uLil, PALETTE.lilac);
    // From far out the stars of our own sky give way to the web.
    const out = clamp01((this.camera.distance - 3.4) / 5);
    this.stand(null, 0);
    gl.uniform4fv(u.uW ?? null, NO_WAVES);
    gl.uniform4fv(u.uWc ?? null, this.waves.look);
    this.drawLayer(this.sky, g.sky.count, 0.5 * (1 - out), 0);
    if (around && out > 0.01) {
      this.drawLayer(around.web, around.webCount, 0.55 * out, 0, null, 0.62, 11);
      this.drawLayer(around.webGlow, around.webGlowCount, 0.017 * out, 0, PALETTE.lilac, 0, 15);
    }
    const collision = this.stage.collision?.on ? this.stage.collision : null;
    const tide = collision ? this.tide : null;
    if (collision && tide && collision.light > 0.005)
      this.drawIntruder(collision, tide, tier.starLight);
    gl.uniform4fv(u.uW ?? null, this.waves.shape);
    if (collision && tide) this.stand(collision, 0);
    const haze = 0.03 * Math.sqrt(22_000 / g.haze.count);
    const { stars, dust, knots, time } = this;
    const far = tide?.layer(0, 0);
    this.drawLayer(this.haze, g.haze.count, haze, time, null, 0.62, 0, false, far);
    const near = tide?.layer(0, 1);
    this.drawLayer(stars, g.stars.count, tier.starLight, time, null, 0.12, 0, false, near);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    const dark = tide?.layer(0, 3);
    this.drawLayer(dust, g.dust.count, PALETTE.dust * 0.5, time, BLACK, 0, 0, true, dark);
    gl.blendFunc(gl.ONE, gl.ONE);
    const pink = tide?.layer(0, 2);
    this.drawLayer(knots, g.knots.count, 0.13, time, PALETTE.hii, 0, 0, false, pink);

    if (around && neighbour) {
      const fx = this.programs.fx;
      this.setView(fx);
      gl.uniform1f(fx.uniforms.uGain ?? null, this.stage.collision?.standing ?? 1);
      gl.bindVertexArray(around.bodies.vao);
      if (neighbour.moved) {
        neighbour.moved = false;
        gl.bindBuffer(gl.ARRAY_BUFFER, around.bodies.buffers[0] ?? null);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, neighbour.position);
      }
      gl.drawArrays(gl.POINTS, 0, neighbour.count);
      this.drawSatellites(around);
      const beacon = clamp01(this.focusLevel * 0.95 + this.stage.boost * 0.5);
      if (beacon > 0.01) this.drawJet(around, beacon);
    }
    this.drawParticles(0, particles);
    gl.disable(gl.BLEND);
  }

  /** Before a frame of a collision: its stars fall a little further. */
  private fall(): void {
    const { collision } = this.stage;
    const { galaxy: g, stars, haze, knots, dust, tide } = this;
    if (!collision?.on || !g || !stars || !haze || !knots || !dust) {
      if (tide) this.endTide();
      return;
    }
    if (tide) tide.step(collision, this.time);
    else {
      const all = (points: PointBuffer, count: number) => ({ points, count });
      // The other galaxy is some of our own stars again: as rich as what is there.
      this.tide = new Tide(
        this.gl,
        this.programs.tide,
        [
          all(haze, g.haze.count),
          all(stars, g.stars.count),
          all(knots, g.knots.count),
          all(dust, g.dust.count),
        ],
        [
          all(haze, Math.floor(g.haze.count * 0.9)),
          all(stars, Math.floor(g.stars.count * 0.4)),
          all(knots, g.knots.count),
        ],
      );
      this.tide.begin(collision, this.time);
    }
  }

  private endTide(): void {
    this.tide?.dispose();
    this.tide = null;
  }

  /** What is drawn next are the stars of our disk (0) or of the other one (1) in a collision. */
  private stand(c: Collision | null, galaxy: 0 | 1): void {
    const gl = this.gl;
    const u = this.programs.star.uniforms;
    const landing = c?.landing ?? -1;
    // Those that land are kept where they are in the world, the others around their own core.
    const own = c && galaxy === 1 && landing < 0 ? c.core : CENTRE;
    gl.uniform3f(u.uAt ?? null, own[0]!, own[1]!, own[2]!);
    if (!c) gl.uniform4f(u.uSim ?? null, 0, 0, 0, 0);
    else {
      const since = Math.max(0, landing);
      gl.uniform4f(u.uSim ?? null, landing < 0 ? 1 : 2, since, this.tide?.landedAt ?? 0, c.born);
    }
  }

  /** The other galaxy of a collision, in cooler colours. */
  private drawIntruder(other: Collision, tide: Tide, starLight: number): void {
    const g = this.galaxy;
    if (!g || !this.stars || !this.haze || !this.knots) return;
    const u = this.programs.star.uniforms;
    this.stand(other, 1);
    this.colour(u.uYoung, PALETTE.sky);
    this.colour(u.uDisk, PALETTE.lilac);
    this.colour(u.uLil, PALETTE.rose);
    const light = other.light;
    const { time, haze, stars, knots } = this;
    const glow = 0.04 * Math.sqrt(22_000 / g.haze.count) * light;
    let vao = tide.layer(1, 0);
    this.drawLayer(haze, Math.floor(g.haze.count * 0.9), glow, time, null, 0.5, 0, false, vao);
    const many = Math.floor(g.stars.count * 0.4);
    vao = tide.layer(1, 1);
    this.drawLayer(stars, many, starLight * light * 1.7, time, null, 0.35, 0, false, vao);
    vao = tide.layer(1, 2);
    this.drawLayer(knots, g.knots.count, 0.16 * light, time, PALETTE.sea, 0, 0, false, vao);
    this.stand(null, 0);
    this.colour(u.uYoung, PALETTE.young);
    this.colour(u.uDisk, PALETTE.disk);
    this.colour(u.uLil, PALETTE.lilac);
  }

  private renderGas(into: Target): void {
    const gl = this.gl;
    const program = this.programs.gas;
    const u = program.uniforms;
    const a = this.camera.axes;
    const tan = Math.tan(FOV / 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
    gl.viewport(0, 0, into.width, into.height);
    gl.useProgram(program.program);
    gl.uniform3f(u.uRight ?? null, a[0]!, a[1]!, a[2]!);
    gl.uniform3f(u.uUp ?? null, a[3]!, a[4]!, a[5]!);
    gl.uniform3f(u.uBack ?? null, a[6]!, a[7]!, a[8]!);
    gl.uniform2f(u.uTan ?? null, tan * this.camera.aspect, tan);
    gl.uniform2f(u.uShift ?? null, this.camera.shiftX, this.camera.shiftY);
    gl.uniform1f(u.uAmt ?? null, this.around ? GAS_LIGHT * (1 - 0.35 * this.focusLevel) : 0);
    this.drawQuad();
  }

  private drawGalaxies(around: Around): void {
    const gl = this.gl;
    const program = this.programs.galaxies;
    const u = program.uniforms;
    const t = this.stage.pulse;
    this.setView(program);
    // The front of a flash on its way out, and how strong it still is.
    if (t < 0) gl.uniform4f(u.uPulse ?? null, -99, 0.9, 0, 0);
    else {
      const front = 0.6 + t * 2.1 + t * t * 0.12;
      gl.uniform4f(u.uPulse ?? null, front, 0.9, 1.3 * (1 - clamp01((t - 6.5) / 2.5)), 0);
    }
    gl.uniform1f(u.uT ?? null, this.time);
    gl.uniform1f(u.uGain ?? null, 1.1);
    gl.bindVertexArray(around.galaxies.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, around.galaxies.count);
  }

  private drawSatellites(around: Around): void {
    const gl = this.gl;
    const program = this.programs.satellite;
    const u = program.uniforms;
    this.setView(program);
    gl.uniform1f(u.uGain ?? null, 1);
    for (let i = 0; i < around.satellites.length; i++) {
      const { orbit, points } = around.satellites[i]!;
      gl.uniform1f(u.uTh ?? null, orbit.start + orbit.speed * this.time);
      gl.uniform1f(u.uR ?? null, orbit.radius);
      gl.uniform3f(u.uU ?? null, orbit.u[0], orbit.u[1], orbit.u[2]);
      gl.uniform3f(u.uVv ?? null, orbit.v[0], orbit.v[1], orbit.v[2]);
      this.colour(u.uC1, orbit.from);
      this.colour(u.uC2, orbit.to);
      gl.bindVertexArray(points.vao);
      gl.drawArrays(gl.POINTS, 0, orbit.count);
    }
  }

  private drawJet(around: Around, light: number): void {
    const gl = this.gl;
    const program = this.programs.jet;
    const u = program.uniforms;
    this.setView(program);
    gl.uniform1f(u.uT ?? null, this.stage.now);
    gl.uniform1f(u.uOn ?? null, light);
    gl.uniform1f(u.uLen ?? null, 0.3 + 0.62 * light);
    this.colour(u.uC1, PALETTE.cream);
    this.colour(u.uC2, PALETTE.lilac);
    gl.bindVertexArray(around.jet.vao);
    gl.drawArrays(gl.POINTS, 0, JET_POINTS);
  }

  /** Particles `from` … `to` of this frame. */
  private drawParticles(from: number, to: number): void {
    const gl = this.gl;
    const n = to - from;
    const points = this.fxPoints;
    if (n <= 0 || !points) return;
    this.setView(this.programs.fx);
    gl.uniform1f(this.programs.fx.uniforms.uGain ?? null, 1);
    gl.bindVertexArray(points.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, points.buffers[0] ?? null);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particles.position, from * 3, n * 3);
    gl.bindBuffer(gl.ARRAY_BUFFER, points.buffers[1] ?? null);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particles.color, from * 4, n * 4);
    gl.bindBuffer(gl.ARRAY_BUFFER, points.buffers[2] ?? null);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.particles.size, from, n);
    gl.drawArrays(gl.POINTS, 0, n);
  }

  /** The particles alone, over a still sky, with their own bloom. */
  private renderParticles(): void {
    const gl = this.gl;
    const t = this.targets;
    if (!t) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fx.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.drawParticles(this.standing, this.particles.count);
    gl.disable(gl.BLEND);
    this.bloom(t.fx, t.q1);
  }

  private pass(program: Program, target: Target | null, source: WebGLTexture): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null);
    gl.viewport(0, 0, target ? target.width : this.width, target ? target.height : this.height);
    gl.useProgram(program.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform1i(program.uniforms.uSrc ?? null, 0);
  }

  private drawQuad(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Half → quarter downsample, then two rounds of a separable blur, ending in `into`. */
  private bloom(source: Target, into: Target): void {
    const t = this.targets;
    if (!t || !TIERS[this.plan.current].bloom) return;
    const gl = this.gl;
    const { down, blur } = this.programs;
    this.pass(down, t.half, source.texture);
    gl.uniform2f(down.uniforms.uTx ?? null, 1 / source.width, 1 / source.height);
    gl.uniform1f(down.uniforms.uThr ?? null, this.hdr ? 0.9 : 0.6);
    this.drawQuad();
    this.pass(down, t.q1, t.half.texture);
    gl.uniform2f(down.uniforms.uTx ?? null, 1 / t.half.width, 1 / t.half.height);
    gl.uniform1f(down.uniforms.uThr ?? null, 0);
    this.drawQuad();
    for (let i = 0; i < BLOOM_ROUNDS.length; i++) {
      const w = BLOOM_ROUNDS[i]!;
      this.pass(blur, t.q2, t.q1.texture);
      gl.uniform2f(blur.uniforms.uDir ?? null, w / t.q1.width, 0);
      this.drawQuad();
      const last = i === BLOOM_ROUNDS.length - 1;
      this.pass(blur, last ? into : t.q1, t.q2.texture);
      gl.uniform2f(blur.uniforms.uDir ?? null, 0, w / t.q1.height);
      this.drawQuad();
    }
  }

  /**
   * The finished frame, to the screen or into a target. `frozen` reads the galaxy's cached
   * bloom and, when an event is playing, its particles; a live frame has them in the scene.
   */
  private composite(into: Target | null, frozen: boolean): void {
    const gl = this.gl;
    const t = this.targets;
    if (!t) return;
    const program = this.programs.composite;
    const u = program.uniforms;
    const bloom = TIERS[this.plan.current].bloom;
    const fx = frozen && this.lastHadFx;
    this.pass(program, into, t.scene.texture);
    gl.uniform1i(u.uScene ?? null, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloom ? (frozen ? t.cache.texture : t.q1.texture) : this.black);
    gl.uniform1i(u.uBloom ?? null, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, fx ? t.fx.texture : this.black);
    gl.uniform1i(u.uFx ?? null, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, fx && bloom ? t.q1.texture : this.black);
    gl.uniform1i(u.uFxBloom ?? null, 3);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, t.gas.texture);
    gl.uniform1i(u.uGas ?? null, 4);

    // Where the galaxy's centre is on screen, for the analytic core glow.
    const view = this.camera.view;
    const pr = this.camera.projection;
    const vz = -(view[14] ?? -1);
    const cx = ((pr[0] ?? 1) * (view[12] ?? 0)) / vz + this.camera.shiftX;
    const cy = ((pr[5] ?? 1) * (view[13] ?? 0)) / vz + this.camera.shiftY;
    gl.uniform2f(u.uCore ?? null, cx * 0.5 + 0.5, cy * 0.5 + 0.5);
    gl.uniform2f(u.uRes ?? null, this.width, this.height);
    gl.uniform1f(u.uCoreR ?? null, (this.camera.pxScale * 0.32) / Math.max(0.3, vz));
    gl.uniform1f(u.uCoreB ?? null, 0.45 * this.coreBoost);
    gl.uniform3f(u.uCoreC ?? null, PALETTE.core[0], PALETTE.core[1], PALETTE.core[2]);
    gl.uniform3f(u.uBg ?? null, PALETTE.bg[0], PALETTE.bg[1], PALETTE.bg[2]);
    // Without bloom the stars lose their glow; a touch more exposure keeps the galaxy present.
    gl.uniform1f(u.uExp ?? null, this.camera.exposure * (bloom ? 1 : 1.15));
    gl.uniform1f(u.uBl ?? null, bloom ? 0.85 : 0);
    this.drawQuad();
  }

  /** Only a sky that moves: over a still one the browser blurs once, and keeps it. */
  private get frosts(): boolean {
    return this.live && TIERS[this.plan.current].bloom;
  }

  /** Blurs a small copy of the finished sky and lays it where the glass is. */
  private frostPanes(): void {
    const t = this.targets;
    const panes = this.frost.panes;
    if (!t || !this.frosts || panes.length === 0) return;
    const gl = this.gl;
    const { down, blur, frost } = this.programs;
    this.composite(t.small, false);
    for (const [from, to] of [
      [t.small, t.smaller],
      [t.smaller, t.frost],
    ] as const) {
      this.pass(down, to, from.texture);
      gl.uniform2f(down.uniforms.uTx ?? null, 1 / from.width, 1 / from.height);
      gl.uniform1f(down.uniforms.uThr ?? null, 0);
      this.drawQuad();
    }
    // Two rounds of the blur add up to the glass's own (`glass.blur` in the tokens).
    const spread = (FROST_BLUR * this.scale) / 8 / FROST_SIGMA;
    for (const round of FROST_ROUNDS) {
      this.pass(blur, t.frost2, t.frost.texture);
      gl.uniform2f(blur.uniforms.uDir ?? null, (round * spread) / t.frost.width, 0);
      this.drawQuad();
      this.pass(blur, t.frost, t.frost2.texture);
      gl.uniform2f(blur.uniforms.uDir ?? null, 0, (round * spread) / t.frost.height);
      this.drawQuad();
    }
    this.pass(frost, null, t.frost.texture);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.SCISSOR_TEST);
    const s = this.scale;
    for (const p of panes) {
      if (p.level <= 0 || p.y > this.cssHeight || p.y + p.height < 0) continue;
      const x = p.x * s;
      const y = this.height - (p.y + p.height) * s;
      const w = p.width * s;
      const h = p.height * s;
      gl.scissor(Math.floor(x) - 1, Math.floor(y) - 1, Math.ceil(w) + 2, Math.ceil(h) + 2);
      gl.uniform4f(frost.uniforms.uBox ?? null, x + w / 2, y + h / 2, w / 2, h / 2);
      gl.uniform3f(frost.uniforms.uHow ?? null, p.radius * s, p.level, p.kind === STAYS ? 1 : 1.35);
      this.drawQuad();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    this.sayFrost(true);
  }

  private sayFrost(on: boolean): void {
    if (on === this.frosting) return;
    this.frosting = on;
    this.post({ type: "frost", on });
  }

  /** Keeps what is on screen now as the outgoing side of a cross-fade. */
  private beginFade(): void {
    if (!this.targets || !this.announced || this.lost) return;
    if (
      !this.previous ||
      this.previous.width !== this.width ||
      this.previous.height !== this.height
    ) {
      deleteTarget(this.gl, this.previous);
      this.previous = createTarget(this.gl, this.width, this.height, false);
    }
    if (!this.previous) return;
    this.composite(this.previous, !this.lastLive);
    // Stamped on the first frame that draws it, so a slow rebuild does not eat the fade.
    this.fadeStart = 0;
  }

  private drawPrevious(alpha: number): void {
    const gl = this.gl;
    if (!this.previous) return;
    const copy = this.programs.copy;
    this.pass(copy, null, this.previous.texture);
    gl.uniform1f(copy.uniforms.uAlpha ?? null, alpha);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.drawQuad();
    gl.disable(gl.BLEND);
  }

  // ── inspection (tests and the PR's measurements) ──────────────────────────

  private inspect(): ProbeResult {
    const gl = this.gl;
    let lit = 0;
    if (this.targets && !this.lost && !gl.isContextLost()) {
      // Redraw what is on screen and read it back in the same task: the only reliable way
      // to see a canvas whose buffer lives in a worker.
      this.composite(null, !this.lastLive);
      const view = this.camera.view;
      const pr = this.camera.projection;
      const vz = -(view[14] ?? -1);
      const cx = (((pr[0] ?? 1) * (view[12] ?? 0)) / vz + this.camera.shiftX) * 0.5 + 0.5;
      const cy = (((pr[5] ?? 1) * (view[13] ?? 0)) / vz + this.camera.shiftY) * 0.5 + 0.5;
      const x = clamp(Math.round(cx * this.width) - 16, 0, Math.max(0, this.width - 32));
      const y = clamp(Math.round(cy * this.height) - 16, 0, Math.max(0, this.height - 32));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(x, y, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, this.sample);
      for (let i = 0; i < this.sample.length; i += 4) {
        if ((this.sample[i] ?? 0) + (this.sample[i + 1] ?? 0) + (this.sample[i + 2] ?? 0) > 48)
          lit++;
      }
      // The read consumed the frame: put it back for the compositor.
      this.composite(null, !this.lastLive);
    }
    return {
      frames: this.frames,
      state: runState({
        visible: this.visible,
        still: this.still,
        playing: !this.player.idle,
      }),
      framing: this.page.framing,
      judged: this.probe.verdict !== "pending",
      pending: this.scheduled,
      software: this.gpuTier === 0,
      tier: this.plan.current,
      still: this.still,
      effects: this.player.effects().length,
      taken: this.player.taken,
      devices: this.devices.stars.length,
      colliding: this.stage.collision?.on ?? false,
      core: [this.place[0]!, this.place[1]!],
      lit,
      frameMs: this.frameMs,
      workMs: this.workMs,
    };
  }

  /** The tier on screen, for the host's bookkeeping. */
  get tier(): QualityTier {
    return this.plan.current;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
