import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const sheets = ["apps/web/app", "packages/ui-tokens/css"].flatMap((dir) =>
  readdirSync(path.join(ROOT, dir))
    .filter((name) => name.endsWith(".css"))
    .map((name) => path.join(dir, name)),
);

describe("style sheets", () => {
  // Chrome takes a picture that comes out of a variable for a new one each time it looks at the
  // style, and paints the whole element again: for every card, in every frame of an animation.
  it.each(sheets)("%s keeps no picture in a variable", (file) => {
    const css = readFileSync(path.join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.match(/--[\w-]+\s*:[^;}]*url\(/g) ?? []).toEqual([]);
  });
});
