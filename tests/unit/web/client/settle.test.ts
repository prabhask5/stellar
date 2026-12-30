// An app from the Home Screen can start with a window that is a status bar too short. What makes iOS
// measure again runs before anything is painted.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { SETTLE_SCRIPT } from "@web/lib/settle-script";
import { fromRoot } from "../../../support/paths";

/** What the script does to a window that is so high on a screen of 402 by 874. */
function open(height: number, { installed = true, agent = "iPhone", landscape = false } = {}) {
  const at = { innerHeight: height };
  const classes = new Set<string>();
  const style: Record<string, string> = {};
  const told: Record<string, () => void> = {};
  const hear = (event: string, does: () => void) => void (told[event] = does);
  const names = [
    "navigator",
    "matchMedia",
    "screen",
    "document",
    "addEventListener",
    "setTimeout",
    "win",
  ];
  new Function(...names, `with(win){${SETTLE_SCRIPT}}`)(
    { userAgent: agent, standalone: installed },
    (query: string) => ({ matches: query.includes("standalone") ? installed : landscape }),
    { width: 402, height: 874 },
    {
      documentElement: {
        style: { setProperty: (name: string, value: string) => (style[name] = value) },
        classList: {
          toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
        },
      },
      addEventListener: hear,
    },
    hear,
    vi.fn(),
    at,
  );
  return { at, style, told, short: () => classes.has("sp-short-viewport") };
}

describe("a window that starts too short", () => {
  it("is made to be measured again, and left alone once it is right", () => {
    const page = open(812);
    expect(page.short()).toBe(true);
    expect(page.style["--screen-h"]).toBe("874px");
    page.at.innerHeight = 874;
    page.told.resize!();
    expect(page.short()).toBe(false);
  });

  it("is only looked for in an app on an iPhone or iPad, whichever way it is held", () => {
    expect(open(874).short()).toBe(false);
    expect(open(714, { installed: false }).short()).toBe(false);
    expect(open(700, { agent: "Android" }).short()).toBe(false);
    expect(open(402, { landscape: true }).short()).toBe(false);
    expect(open(380, { landscape: true }).short()).toBe(true);
  });

  it("comes before React, which is late on a slow first start", () => {
    const layout = readFileSync(fromRoot("apps/web/app/layout.tsx"), "utf8");
    expect(layout).toMatch(/__html: \[[^\]]*SETTLE_SCRIPT/);
  });
});
