// What is seen before the app: the picture iOS shows, the opening that goes on from it, and how large
// the wide picture is.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawOpening, drawOpeningSky, OPENING_MS, type Pen } from "@web/lib/pictures/opening";
import { drawBroke, drawLost, TROUBLE } from "@web/lib/pictures/trouble";
import { drawWay, WAY } from "@web/lib/pictures/way";
import { fromRoot } from "../../../support/paths";

/** A canvas that writes down what is done with it. */
function pen() {
  const stops: [number, string][] = [];
  const done: string[] = [];
  const at = { depth: 0 };
  const known: Record<string, unknown> = {
    createRadialGradient: () => ({
      addColorStop: (where: number, colour: string) => void stops.push([where, colour]),
    }),
    createLinearGradient: (...line: number[]) => {
      done.push(`edge ${line.join(" ")}`);
      return { addColorStop: () => {} };
    },
    save: () => void at.depth++,
    restore: () => void at.depth--,
  };
  const all = new Proxy(known, {
    get: (of, name: string) =>
      name in of ? of[name] : (...args: unknown[]) => void done.push(`${name} ${args.join(" ")}`),
    set: (of, name: string, value) => ((of[name] = value), true),
  });
  return { pen: all as unknown as Pen, stops, done, at };
}

describe("the opening", () => {
  it("goes on from the picture that iOS shows while the app starts", () => {
    const { pen: x, stops } = pen();
    drawOpeningSky(x, 402, 874);
    const made = readFileSync(fromRoot("apps/web/scripts/generate-launch.mjs"), "utf8");
    const same = [...made.matchAll(/<stop offset="([\d.]+)" stop-color="(#\w+)"/g)].map((m) => [
      Number(m[1]),
      m[2],
    ]);
    expect(same).toHaveLength(3);
    expect(stops).toEqual(same);
    expect(made).toContain('cy="${h * 0.46}"');
  });

  it("is drawn from the time alone, at any moment and size, and leaves the canvas as it was", () => {
    for (const [w, h] of [
      [320, 568],
      [402, 874],
      [1440, 900],
    ] as const)
      for (let ms = 0; ms <= OPENING_MS; ms += 90) {
        const [one, two] = [pen(), pen()];
        drawOpening(one.pen, ms, w, h);
        drawOpening(two.pen, ms, w, h);
        expect(one.done).toEqual(two.done);
        expect(one.at.depth).toBe(0);
        expect(one.done.join(" ")).not.toContain("NaN");
      }
  });
});

describe("the picture for a slow start", () => {
  it("has the shape that the page keeps for it, and is drawn at any moment", () => {
    expect(readFileSync(fromRoot("apps/web/app/nebula.css"), "utf8")).toContain(
      `aspect-ratio: ${WAY.width} / ${WAY.height}`,
    );
    const { pen: x, done, at } = pen();
    for (let ms = 0; ms < 12_000; ms += 400) drawWay(x, ms);
    expect(done.join(" ")).not.toContain("NaN");
    expect(at.depth).toBe(0);
    // Its light is wider than it is high, and is not cut off above and below.
    expect(done).toContain("edge 0 0 0 60");
    expect(done).toContain(`edge 0 ${WAY.height} 0 ${WAY.height - 60}`);
  });
});

describe("the pictures of the two pages where something is not right", () => {
  it("are drawn at any moment, and what leaves the picture is never cut off", () => {
    const { width: w, height: h } = TROUBLE;
    for (let ms = 0; ms < 9000; ms += 300) {
      const [lost, broke] = [pen(), pen()];
      drawLost(lost.pen, ms);
      drawBroke(broke.pen, ms);
      for (const { done, at } of [lost, broke]) {
        expect(done.join(" ")).not.toContain("NaN");
        expect(at.depth).toBe(0);
      }
      // All four sides fade, last of all.
      const edges = lost.done.filter((what) => what.startsWith("edge"));
      expect(edges).toEqual([
        "edge 0 0 34 0",
        `edge ${w} 0 ${w - 34} 0`,
        "edge 0 0 0 24",
        `edge 0 ${h} 0 ${h - 24}`,
      ]);
      expect(lost.done.at(-1)).toBe(`fillRect 0 0 ${w} ${h}`);
    }
  });
});
