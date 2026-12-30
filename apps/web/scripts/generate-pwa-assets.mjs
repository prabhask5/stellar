// Generates every icon from the two drawings of it, the day's and the night's (assets/icon-*.svg): the
// Home Screen's, the manifest's, the browser tab's, the extension's, and the badge of a notification.
// The launch pictures are generate-launch.mjs.
// Usage: node scripts/generate-pwa-assets.mjs   (outputs are committed)
//
// A new drawing gets new file names: browsers and proxies keep what an address had.
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const icons = resolve(web, "public/icons");
const extension = resolve(web, "../extension/public/icon");
for (const dir of [icons, extension]) mkdirSync(dir, { recursive: true });
/** Drawn four times as large as the drawing is, and then made smaller. */
const LARGE = 2048;
const drawing = (name) =>
  sharp(readFileSync(resolve(web, `assets/icon-${name}.svg`)), { density: (72 * LARGE) / 512 })
    .resize(LARGE, LARGE)
    .png()
    .toBuffer();
const [day, night] = [await drawing("day"), await drawing("night")];
const save = (picture, file) => picture.png({ compressionLevel: 9 }).toFile(file);
let made = 0;

/**
 * On plain black, and nothing of it transparent: iOS fills that with black, and so it doesn't depend
 * on iOS. `share`: how much of the width the drawing's own square takes.
 */
async function onBlack(size, share, name) {
  const inner = Math.round(size * share);
  const art = await sharp(night).resize(inner, inner).toBuffer();
  const ground = sharp({ create: { width: size, height: size, channels: 3, background: "#000" } });
  const at = Math.round((size - inner) / 2);
  await save(
    sharp(
      await ground
        .composite([{ input: art, left: at, top: at }])
        .png()
        .toBuffer(),
    ).removeAlpha(),
    resolve(icons, `${name}-${size}.png`),
  );
  made++;
}
await onBlack(180, 0.84, "home");
for (const size of [192, 512]) {
  await onBlack(size, 0.84, "app");
  // A launcher may cut a circle out of it.
  await onBlack(size, 0.66, "app-maskable");
}

/** The mark alone, with nothing behind it: cut out, square again, and with a little room around it. */
async function alone(art) {
  const { data, info } = await sharp(art)
    .trim({ background: "#0000", threshold: 1 })
    .toBuffer({ resolveWithObject: true });
  const side = Math.round(Math.max(info.width, info.height) / 0.92);
  const [x, y] = [side - info.width, side - info.height];
  return sharp(data)
    .extend({
      left: Math.floor(x / 2),
      right: Math.ceil(x / 2),
      top: Math.floor(y / 2),
      bottom: Math.ceil(y / 2),
      background: "#0000",
    })
    .png()
    .toBuffer();
}
const [dayAlone, nightAlone] = [await alone(day), await alone(night)];
await save(sharp(dayAlone).resize(96, 96), resolve(icons, "tab-day.png"));
await save(sharp(nightAlone).resize(96, 96), resolve(icons, "tab-night.png"));
for (const size of [16, 32, 48, 128])
  await save(sharp(dayAlone).resize(size, size), resolve(extension, `${size}.png`));

// Android draws the badge of a notification in one colour: the star alone.
const badge = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path d="M48 10c4.5 25 13 33.5 38 38-25 4.5-33.5 13-38 38-4.5-25-13-33.5-38-38 25-4.5 33.5-13 38-38Z" fill="#fff"/></svg>',
);
await save(sharp(badge, { density: 300 }).resize(96, 96), resolve(icons, "badge-96.png"));
console.info(`generated ${made + 7} icons`);
