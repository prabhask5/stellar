// The opening is drawn in two ways, with the graphics card and with a pen where there is none: they are
// the same film. Moment by moment, over a page that would show through.
import type * as Pen from "@web/lib/pictures/opening";
import type * as Card from "@web/lib/pictures/opening-gl";
import { build } from "esbuild";
import { fromRoot } from "../support/paths.ts";
import { expect, test } from "./support/helpers";

/**
 * Average difference per channel, 0…255: both round a slow gradient in their own way, and Firefox's
 * pen mixes one that fades out a little differently from the other two.
 */
const SAME = { chromium: 1, webkit: 1, firefox: 2 };
/** Part of the pixels that may differ by more than a tenth: the rim of what is round or slanted. */
const RIM = 0.004;

test("the graphics card draws the opening as the pen does", async ({ page, browserName }) => {
  const { outputFiles } = await build({
    stdin: {
      contents: `export { drawOpening, OPENING_MS } from "./apps/web/lib/pictures/opening.ts";
        export { drawerOf } from "./apps/web/lib/pictures/opening-gl.ts";`,
      resolveDir: fromRoot("."),
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Film",
  });
  await page.route("http://film.test/", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>${outputFiles[0]!.text}</script>`,
    }),
  );
  await page.goto("http://film.test/");
  const { width, height } = page.viewportSize()!;
  const all = await page.evaluate(
    ([W, H]) => {
      const { Film } = globalThis as unknown as { Film: typeof Pen & typeof Card };
      const canvas = () => Object.assign(document.createElement("canvas"), { width: W, height: H });
      const drawn = canvas();
      const pen = drawn.getContext("2d", { willReadFrequently: true })!;
      const carded = canvas();
      const gl = carded.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true })!;
      const draw = Film.drawerOf(gl);
      const page = canvas().getContext("2d", { willReadFrequently: true })!;
      const seen = (picture: HTMLCanvasElement) => {
        page.fillStyle = "#2f7d5a";
        page.fillRect(0, 0, W, H);
        page.drawImage(picture, 0, 0);
        return page.getImageData(0, 0, W, H).data;
      };
      const moments = [0, 120, 260, 420, 640, 900, 1250, 1500, 1700, 1850, 2000, 2200, 2400, 2700];
      return moments.map((ms) => {
        pen.clearRect(0, 0, W, H);
        Film.drawOpening(pen, ms, W, H);
        draw(ms, W, H, 1);
        const a = seen(drawn);
        const b = seen(carded);
        let [sum, far] = [0, 0];
        for (let i = 0; i < a.length; i += 4) {
          const off = [0, 1, 2].map((j) => Math.abs(a[i + j]! - b[i + j]!));
          sum += off[0]! + off[1]! + off[2]!;
          if (Math.max(...off) > 25) far++;
        }
        return { ms, average: sum / (W * H * 3), rim: far / (W * H), error: gl.getError() };
      });
    },
    [width, height] as const,
  );
  for (const { ms, average, rim, error } of all) {
    expect(error, `${ms} ms`).toBe(0);
    expect(average, `${ms} ms`).toBeLessThan(SAME[browserName]);
    expect(rim, `${ms} ms`).toBeLessThan(RIM);
  }
});
