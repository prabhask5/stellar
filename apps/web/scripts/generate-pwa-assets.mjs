// Generates the icons from one SVG (assets/icon.svg): app icons, the maskable icon, the Apple
// touch icon and the notification badge. The launch pictures are generate-launch.mjs.
// Usage: node scripts/generate-pwa-assets.mjs   (outputs are committed)
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const icon = readFileSync(resolve(web, "assets/icon.svg"));
const out = (p) => resolve(web, "public", p);
mkdirSync(out("icons"), { recursive: true });

const VOID = "#070615";

async function png(svg, size, file) {
  await sharp(svg, { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(out(file));
}

await png(icon, 192, "icons/icon-192.png");
await png(icon, 512, "icons/icon-512.png");
await png(icon, 180, "icons/apple-touch-icon.png");
await png(icon, 32, "icons/favicon-32.png");

// Maskable: the artwork sits inside the central 80% safe zone on a full-bleed background.
for (const size of [192, 512]) {
  const inner = Math.round(size * 0.74);
  const art = await sharp(icon, { density: 300 }).resize(inner, inner).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: VOID } })
    .composite([{ input: art, gravity: "centre" }])
    .png({ compressionLevel: 9 })
    .toFile(out(`icons/maskable-${size}.png`));
}

// Monochrome badge for Android notifications.
const badge = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path d="M48 10c4.5 25 13 33.5 38 38-25 4.5-33.5 13-38 38-4.5-25-13-33.5-38-38 25-4.5 33.5-13 38-38Z" fill="#fff"/></svg>',
);
await sharp(badge, { density: 300 }).resize(96, 96).png().toFile(out("icons/badge-96.png"));
console.info("generated 7 icons");
