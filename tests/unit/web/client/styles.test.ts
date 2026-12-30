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

describe("the timer's ring", () => {
  // The app and the extension share it. A page's own ".head" once moved the light off its ring.
  const own = [
    ...sheets,
    "apps/extension/assets/base.css",
    "apps/extension/entrypoints/popup/style.css",
    "apps/extension/entrypoints/blocked/style.css",
  ];
  it.each(own)("%s has no names of its own for its parts", (file) => {
    const css = readFileSync(path.join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const parts = /\.(halo|corona|disc|ticks|track|arc|head)(?![\w-])/;
    const selectors = [...css.matchAll(/([^{};]+)\{/g)].flatMap((found) => found[1]!.split(","));
    expect(selectors.filter((one) => parts.test(one) && !one.includes(".sp-ring"))).toEqual([]);
  });
});

describe("on an iPhone", () => {
  // iOS loses what is in a layer now and then, for seconds. One that is taken away goes back into the
  // page, which is painted in tiles: a moment without it.
  it("each card has one layer, for good, and nothing else has any", () => {
    const css = readFileSync(path.join(ROOT, "apps/web/app/nebula.css"), "utf8");
    const block = (query: string) => css.split(`@supports ${query} {`)[1]!.split("\n}\n")[0]!;
    const there = block("(-webkit-touch-callout: none)").replace(/\s+/g, " ");
    expect(there).toContain(".sp-app .glass:not(.glass *) {");
    expect(there.match(/will-change/g)).toHaveLength(1);
    // What the others prepare while a page arrives is not for iOS.
    expect(css.replace(block("not (-webkit-touch-callout: none)"), "")).not.toMatch(
      /\[data-moving\][^{}]*\{[^}]*will-change/,
    );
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

describe("the demo", () => {
  // It is the live app: only where the data comes from is different (ARCHITECTURE.md, "Demo mode").
  it("has nothing in the style sheets of the app", () => {
    for (const file of sheets) {
      const css = readFileSync(path.join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, file).not.toMatch(/demo/i);
    }
  });

  it("is asked about by no component, but for where the data comes from", () => {
    const parts = path.join(ROOT, "apps/web/components");
    const asking = readdirSync(parts, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name) && !name.startsWith("demo/"))
      .filter((name) =>
        /isDemo|useDemo|data-demo/.test(readFileSync(path.join(parts, name), "utf8")),
      );
    expect(asking).toEqual(["shell/providers.tsx"]);
  });
});
