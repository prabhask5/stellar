// Takes the launch pictures: what iOS shows for a moment when the installed app starts, one for
// each iPhone size. iOS only takes a still, so it is a frame of the real galaxy, seen from where
// the app then begins (LAUNCH in packages/universe/src/modes.ts): the picture comes alive.
// Usage: node apps/web/scripts/generate-launch.mjs   (needs a Chrome; outputs are committed)
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { LAUNCH } from "../../../packages/universe/src/modes.ts";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const universe = resolve(web, "../../packages/universe");
const splash = resolve(web, "public/splash");

// iPhone portrait screens: CSS width × height × device pixel ratio.
const SCREENS = [
  [440, 956, 3], // 16/17/18 Pro Max
  [430, 932, 3], // 14 Pro Max, 15/16 Plus, 15 Pro Max
  [428, 926, 3], // 12/13 Pro Max, 14 Plus
  [420, 912, 3], // iPhone Air
  [414, 896, 3], // XS Max, 11 Pro Max
  [414, 896, 2], // XR, 11
  [402, 874, 3], // 16 Pro, 17, 17 Pro, 18 Pro
  [393, 852, 3], // 14 Pro, 15, 15 Pro, 16
  [390, 844, 3], // 12, 13, 14
  [375, 812, 3], // X, XS, 11 Pro, 12/13 mini
  [414, 736, 3], // 8 Plus
  [375, 667, 2], // SE (2nd, 3rd), 8
  [320, 568, 2], // SE (1st)
];

rmSync(splash, { recursive: true, force: true });
mkdirSync(splash, { recursive: true });
const scratch = mkdtempSync(join(tmpdir(), "launch-"));
execFileSync("node", [join(universe, "scripts/build-worker.mjs"), join(scratch, "engine.js")]);
const engine = readFileSync(join(scratch, "engine.js"), "utf8");
rmSync(scratch, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.PW_CHROME,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const meta = [];
for (const [width, height, dpr] of SCREENS) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  await page.setContent(
    '<body style="margin:0;background:#000"><canvas style="display:block;width:100vw;height:100vh">',
  );
  // Its clock is ours: the same frame every time.
  await page.addScriptTag({
    content: `let now = 1000, queue = [];
      performance.now = () => now;
      window.requestAnimationFrame = (f) => queue.push(f);
      window.pass = (ms) => { for (let i = 0; i < ms; i += 25) { now += 25; const q = queue; queue = []; for (const f of q) f(now); } };`,
  });
  await page.addScriptTag({ content: engine });
  await page.evaluate(
    ([width, height, dpr, view]) => {
      const canvas = document.querySelector("canvas");
      const context = canvas.getContext.bind(canvas);
      canvas.getContext = (kind, options) =>
        context(kind, { ...options, preserveDrawingBuffer: true });
      const engine = new globalThis.StellarEngine(canvas, () => {});
      engine.handle({
        type: "init",
        canvas,
        width,
        height,
        dpr,
        setting: "cinematic",
        signals: { reducedMotion: false, saveData: false, phone: false },
        page: view,
        focusing: false,
        devices: [],
        surroundings: true,
        visible: true,
      });
      globalThis.pass(150);
    },
    [width, height, dpr, LAUNCH],
  );
  const file = `iphone-${width}x${height}@${dpr}x.jpg`;
  await sharp(await page.screenshot())
    .jpeg({ quality: 76, mozjpeg: true })
    .toFile(join(splash, file));
  await page.close();
  meta.push({
    url: `/splash/${file}`,
    media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
  });
}
await browser.close();
writeFileSync(resolve(web, "lib/splash.generated.json"), `${JSON.stringify(meta, null, 2)}\n`);
console.info(`took ${meta.length} launch pictures`);
