// Makes the launch pictures: what iOS shows for a moment when the installed app starts, one for
// each iPhone size. iOS only takes a still, so it is the sky that the opening begins with
// (`drawOpeningSky` in lib/pictures/opening.ts): the spark appears in the picture itself.
// Usage: node apps/web/scripts/generate-launch.mjs   (outputs are committed)
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";

const web = resolve(import.meta.dirname, "..");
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

/** The same gradient as the opening's; a unit test holds the two together. */
const sky = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <radialGradient id="s" gradientUnits="userSpaceOnUse" cx="${w / 2}" cy="${h * 0.46}" r="${Math.hypot(w, h) / 2}">
    <stop offset="0" stop-color="#2a1d6b"/><stop offset="0.55" stop-color="#120e33"/><stop offset="1" stop-color="#070615"/>
  </radialGradient>
  <rect width="100%" height="100%" fill="url(#s)"/>
</svg>`;

rmSync(splash, { recursive: true, force: true });
mkdirSync(splash, { recursive: true });
const meta = [];
for (const [width, height, dpr] of SCREENS) {
  const file = `iphone-${width}x${height}@${dpr}x.png`;
  await sharp(Buffer.from(sky(width * dpr, height * dpr)))
    .png({ compressionLevel: 9 })
    .toFile(join(splash, file));
  meta.push({
    url: `/splash/${file}`,
    media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
  });
}
writeFileSync(resolve(web, "lib/splash.generated.json"), `${JSON.stringify(meta, null, 2)}\n`);
console.info(`made ${meta.length} launch pictures`);
