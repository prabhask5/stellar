// The icon in all its places: on plain black where a system puts it on its own ground, and with nothing
// behind it where the ground is known (apps/web/scripts/generate-pwa-assets.mjs).
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { manifest } from "@web/lib/manifest";
import { installable } from "@web/lib/page-metadata";
import { fromRoot } from "../../support/paths";

type Sharp = (file: string) => {
  ensureAlpha(): {
    raw(): {
      toBuffer(how: {
        resolveWithObject: true;
      }): Promise<{ data: Buffer; info: { width: number; height: number } }>;
    };
  };
};
const sharp = createRequire(fromRoot("apps/web/package.json"))("sharp") as Sharp;
const ICONS = fromRoot("apps/web/public/icons");

async function look(file: string) {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [
    ...data.subarray((y * info.width + x) * 4).subarray(0, 4),
  ];
  const [right, foot] = [info.width - 1, info.height - 1];
  return {
    size: `${info.width}x${info.height}`,
    corners: [pixel(0, 0), pixel(right, 0), pixel(0, foot), pixel(right, foot)],
    isSolid: data.every((value, i) => i % 4 !== 3 || value === 255),
    middle: pixel(info.width >> 1, info.height >> 1),
  };
}
const all = (colour: number[]) => Array.from({ length: 4 }, () => colour);

describe("the icon", () => {
  it.each(["home-180", "app-192", "app-512", "app-maskable-192", "app-maskable-512"])(
    "%s is the mark on plain black, with nothing transparent",
    async (name) => {
      const { isSolid, corners, middle } = await look(`${ICONS}/${name}.png`);
      expect(isSolid).toBe(true);
      expect(corners).toEqual(all([0, 0, 0, 255]));
      // The star: gold.
      expect(middle[0]).toBeGreaterThan(200);
      expect(middle[2]).toBeLessThan(160);
    },
  );

  it.each([
    `${ICONS}/tab-day.png`,
    `${ICONS}/tab-night.png`,
    ...[16, 32, 48, 128].map((size) => fromRoot(`apps/extension/public/icon/${size}.png`)),
  ])("%s has nothing behind it", async (file) => {
    const { corners, middle } = await look(file);
    expect(corners.map(([, , , alpha]) => alpha)).toEqual([0, 0, 0, 0]);
    expect(middle[3]).toBeGreaterThan(250);
  });

  it("is named only by what there is, in the size there is, and nothing is left that is not named", async () => {
    for (const demo of [false, true]) {
      const { icons = [], shortcuts = [] } = manifest(demo);
      const page = installable(demo).icons as {
        icon: { url: string; sizes: string; media: string }[];
        apple: { url: string; sizes: string }[];
      };
      const named = [
        ...icons,
        ...shortcuts.flatMap((each) => each.icons ?? []),
        ...[...page.icon, ...page.apple].map(({ url, sizes }) => ({ src: url, sizes })),
      ].map(({ src, sizes }) => ({ name: src.split("/").at(-1)!, sizes }));
      for (const { name, sizes } of named)
        expect((await look(`${ICONS}/${name}`)).size, name).toBe(sizes);
      expect([...new Set([...named.map(({ name }) => name), "badge-96.png"])].toSorted()).toEqual(
        readdirSync(ICONS).toSorted(),
      );
      expect(page.icon.map(({ url, media }) => [url.split("/").at(-1), media])).toEqual([
        ["tab-day.png", "(prefers-color-scheme: light)"],
        ["tab-night.png", "(prefers-color-scheme: dark)"],
      ]);
    }
  });
});
