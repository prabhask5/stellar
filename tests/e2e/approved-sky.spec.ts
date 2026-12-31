// The sky the owner approved, next to the sky the app draws: the same page, the same GPU,
// the same moments, compared picture by picture. `tests/approved/universe.js` is the approved
// one, as it was on the whiteboard; the other is the package's engine. Both run on a clock
// this test turns by hand, so every frame is exact.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { build } from "esbuild";
import { type CosmicEvent } from "@stellar/universe/bus";
import { viewAt, viewFor, type PageView } from "@stellar/universe/modes";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/helpers";

const W = 640;
const H = 400;
const screen = { width: W, height: H, nav: 110 };
const HOME = viewFor("/", screen);

/** Average difference per channel, 0…255, that two drawings of one frame may have. */
const SAME = 1.2;

async function open(page: Page): Promise<void> {
  const { outputFiles } = await build({
    stdin: {
      contents: `export { Engine } from "./packages/universe/src/renderer/engine.ts";`,
      resolveDir: fromRoot("."),
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Sky",
    loader: { ".json": "json" },
  });
  // Both choose an effect's random numbers from its type and item, not from the moment.
  const approved = readFileSync(fromRoot("tests/approved/universe.js"), "utf8").replace(
    /seed: hash32\(type \+ .*?\* 10\)\)/,
    "seed: hash32(String(e.id || e.date || type), hash32(type))",
  );
  expect(approved).toContain("hash32(String(e.id || e.date || type), hash32(type))");
  await page.route("http://sky.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><style>body{margin:0}canvas{display:block;width:${W}px;height:${H}px}</style>
        <script src="/approved.js"></script><script src="/engine.js"></script>`,
    }),
  );
  await page.route("http://sky.test/*.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: route.request().url().endsWith("approved.js") ? approved : outputFiles[0]!.text,
    }),
  );
  await page.addInitScript(() => {
    let now = 1000;
    const frames: FrameRequestCallback[] = [];
    performance.now = () => now;
    window.requestAnimationFrame = (f) => frames.push(f);
    (window as unknown as { tick: (ms: number) => void }).tick = (ms) => {
      now += ms;
      for (const f of frames.splice(0)) f(now);
    };
  });
  await page.goto("http://sky.test/");
}

interface Shot {
  at: number;
  difference: number;
  lit: number;
  /** Approved, then drawn by the app: attached to the report when they differ. */
  pictures: [string, string];
}

/** Plays both skies from the same start and compares them at the given moments (ms). */
function compare(
  page: Page,
  view: PageView,
  play: { event?: CosmicEvent; to?: PageView; focus?: boolean },
  moments: number[],
): Promise<Shot[]> {
  return page.evaluate(
    ({ view, play, moments, W, H }) => {
      const w = window as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      const counts = { stars: 110_000, haze: 14_000, knots: 420, dust: 3000, starLight: 0.55 };
      // New ones each time: an engine that is disposed of takes its context with it.
      const [ca, cb] = [
        document.createElement("canvas"),
        document.createElement("canvas"),
      ] as const;
      document.body.replaceChildren(ca, cb);
      const approved = w.StellarSky.create(ca, { ...counts, maxPixels: 1.7e6, keep: true });
      const devices = [
        { id: "mac", star: 0, online: true },
        { id: "phone", star: 1, online: true },
        { id: "ext", star: 2, online: true },
      ];
      [
        ["mac", "#ffd98f", 0.45],
        ["phone", "#a4e6c8", 2.75],
        ["ext", "#f3b0c8", 4.65],
      ].forEach(([id, col, at]) => {
        approved.device(id, { col, at });
        approved.deviceSettled(id);
      });
      // The engine asks for a context it does not keep; a test has to read it.
      const get = cb.getContext.bind(cb);
      cb.getContext = ((type: string, o: object) =>
        get(type as "webgl2", { ...o, preserveDrawingBuffer: true })) as typeof cb.getContext;
      const engine = new w.Sky.Engine(cb, () => {});
      const frame = (v: PageView, ms: number) => {
        approved.frame(v.framing, {
          ms,
          x: v.shiftX,
          y: v.shiftY,
          pitch: v.pitch,
          fill: v.fill,
          exposure: v.exposure,
        });
        approved.auto(v.interactive);
        if (v.yaw === null) return;
        if (approved.cam.move) approved.cam.move.yaw1 = v.yaw;
        else approved.cam.yaw = v.yaw;
      };
      frame(view, 0);
      engine.handle({
        type: "init",
        canvas: cb,
        width: W,
        height: H,
        dpr: 1,
        setting: "balanced",
        signals: { reducedMotion: false, saveData: false },
        page: view,
        focusing: false,
        devices,
        surroundings: true,
        visible: true,
      });
      const step = (dt: number) => {
        w.tick(dt * 1000);
        approved.step(dt, performance.now());
      };
      // Five frames in which it makes itself ready show nothing; its first one is a frame of no length.
      for (let i = 0; i < 5; i++) w.tick(0);
      for (let i = 0; i < 5; i++) step(0.04);
      const { event, to, focus } = play;
      if (to) {
        frame(to, to.ms);
        engine.handle({ type: "page", page: to });
      }
      if (focus) {
        approved.focus(true);
        engine.handle({ type: "focus", active: true });
      }
      if (event) {
        const { type, ...rest } = event;
        approved.event(type, rest);
        engine.handle({ type: "event", event });
      }
      // Off the round numbers, where adding up times decides which side of a moment a frame is on.
      step(0.013);
      const pixels = (c: HTMLCanvasElement) => {
        const flat = document.createElement("canvas");
        flat.width = W;
        flat.height = H;
        const ctx = flat.getContext("2d")!;
        ctx.drawImage(c, 0, 0);
        return ctx.getImageData(0, 0, W, H).data;
      };
      const out: Shot[] = [];
      let t = 0;
      for (const at of moments) {
        for (; t < at; t += 40) step(0.04);
        approved.draw();
        const [a, b] = [pixels(ca), pixels(cb)];
        let sum = 0;
        let lit = 0;
        for (let i = 0; i < a.length; i += 4) {
          for (let k = 0; k < 3; k++) sum += Math.abs(a[i + k]! - b[i + k]!);
          if (a[i]! + a[i + 1]! + a[i + 2]! > 60) lit++;
        }
        out.push({
          at,
          difference: sum / ((a.length / 4) * 3),
          lit: lit / (a.length / 4),
          pictures: [ca.toDataURL("image/jpeg", 0.9), cb.toDataURL("image/jpeg", 0.9)],
        });
      }
      engine.dispose();
      return out;
    },
    { view, play, moments, W, H },
  );
}

/** Fails with both pictures in the report. */
async function same(shot: Shot, what: string): Promise<void> {
  if (shot.difference >= SAME)
    for (const [i, name] of ["approved", "app"].entries())
      await test.info().attach(`${what} ${name}`, {
        body: Buffer.from(shot.pictures[i]!.split(",")[1]!, "base64"),
        contentType: "image/jpeg",
      });
  expect(shot.difference, what).toBeLessThan(SAME);
}

/** A goal that is reached is two galaxies colliding now, which the prototype did not have. */
const EVENTS: [CosmicEvent, number[]][] = [
  [{ type: "task_created", id: "t1" }, [600, 1400, 2400]],
  [{ type: "task_completed", id: "t1" }, [400, 920, 1600, 4000, 9000]],
  [{ type: "task_completed", id: "t2", device: "phone" }, [400, 1000]],
  [{ type: "task_uncompleted", id: "t1" }, [200, 800]],
  [{ type: "task_deleted", id: "t1" }, [600, 1600, 2400]],
  [{ type: "tasks_cleared" }, [800, 2400, 4000]],
  [{ type: "overdue_postponed", count: 4 }, [1200, 2600, 4000]],
  [{ type: "goal_progress", id: "g1", amount: 0.25 }, [600, 1600]],
  [{ type: "routine_checked", id: "r1" }, [400, 1000, 2000]],
  [{ type: "routine_day_complete", date: "2026-12-24" }, [1200, 2800, 4400]],
  [{ type: "event_arrived", id: "e1" }, [1600, 3000, 4400]],
  [{ type: "focus_break" }, [800, 2400]],
  [{ type: "focus_completed" }, [200, 1200, 4000]],
];

test.describe("the approved sky", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "one GPU is enough to compare on");
  test.beforeEach(({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the camera is the same on every screen");
    // Every frame is drawn twice, without a graphics card: slow, and that is not what is measured.
    test.setTimeout(240_000);
    return open(page);
  });

  test("every place the camera stands", async ({ page }) => {
    const places = ["/", "/tasks", "/goals", "/routines", "/focus", "/settings"].map((p) =>
      viewFor(p, screen),
    );
    const far = [viewFor("/", screen, "group"), viewFor("/", screen, "web")];
    for (const view of [...places, ...far, viewAt("group", 0.5, 0.09, { fill: 0.36 })]) {
      const [shot] = await compare(page, view, {}, [40]);
      expect(shot!.lit, JSON.stringify(view)).toBeGreaterThan(0.02);
      await same(shot!, `${view.framing} ${view.shiftX.toFixed(2)}`);
    }
  });

  test("the way from one page to another, and into a focus phase", async ({ page }) => {
    const ways: [PageView, { to: PageView; focus?: boolean }][] = [
      [HOME, { to: viewFor("/tasks", screen) }],
      [viewFor("/goals", screen), { to: viewFor("/routines", screen) }],
      [viewFor("/tasks", screen), { to: viewFor("/focus", screen), focus: true }],
    ];
    for (const [from, play] of ways)
      for (const shot of await compare(page, from, play, [240, 600, 1000, 1400]))
        await same(shot, `${from.framing} to ${play.to.framing} @${shot.at}`);
  });

  for (const [event, moments] of EVENTS)
    test(`${event.type}${"device" in event ? " on another device" : ""}`, async ({ page }) => {
      for (const shot of await compare(page, HOME, { event }, moments))
        await same(shot, `@${shot.at}`);
    });

  test("focus_started", async ({ page }) => {
    const shots = await compare(
      page,
      HOME,
      { event: { type: "focus_started" }, focus: true },
      [400, 1200, 2000, 4000],
    );
    for (const shot of shots) await same(shot, `@${shot.at}`);
  });
});
