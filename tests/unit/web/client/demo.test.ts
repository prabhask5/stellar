import { MIGRATIONS } from "@stellar/db";
import { demoPath, isDemoPath, plainPath } from "@web/lib/paths";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromRoot } from "../../../support/paths";

describe("the demo's addresses", () => {
  it.each([
    ["/", "/demo"],
    ["/tasks", "/demo/tasks"],
    ["/tasks?tab=all#x", "/demo/tasks?tab=all#x"],
    ["/?step=done", "/demo?step=done"],
  ])("%s is %s", (app, demo) => {
    expect(demoPath(app)).toBe(demo);
    expect(isDemoPath(demo.split(/[?#]/)[0]!)).toBe(true);
    expect(plainPath(demo.split(/[?#]/)[0]!)).toBe(app.split(/[?#]/)[0]);
  });
  it("leaves the app's own alone", () => {
    for (const path of ["/", "/tasks", "/demonstration"]) {
      expect(isDemoPath(path)).toBe(false);
      expect(plainPath(path)).toBe(path);
    }
  });
});

describe("the demo's stand-in for the server", () => {
  it("makes the tables that the real one makes", () => {
    // Read, not imported: the module needs a browser.
    const source = readFileSync(fromRoot("apps/web/lib/client/demo-server.ts"), "utf8");
    const list = /export const MIGRATIONS = \[([^\]]*)\]/.exec(source)![1]!;
    expect([...list.matchAll(/"(\w+)"/g)].map((m) => m[1])).toEqual(MIGRATIONS.map((m) => m.name));
  });
});
