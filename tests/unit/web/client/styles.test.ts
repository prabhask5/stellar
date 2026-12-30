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

describe("fields", () => {
  // iOS and Safari ask to save whatever hides its own letters as the password of this address, and
  // the question lies over the whole app until it is answered.
  it("none hides its own letters", () => {
    const parts = path.join(ROOT, "apps/web");
    const files = ["app", "components"].flatMap((dir) =>
      readdirSync(path.join(parts, dir), { recursive: true, encoding: "utf8" })
        .filter((name) => /\.(tsx|css)$/.test(name))
        .map((name) => path.join(dir, name)),
    );
    expect(files.length).toBeGreaterThan(50);
    const hiding = files.filter((file) =>
      /type="password"|text-security/.test(readFileSync(path.join(parts, file), "utf8")),
    );
    expect(hiding).toEqual([]);
  });
});
