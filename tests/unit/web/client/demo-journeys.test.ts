// The journeys of the demo (apps/web/components/demo/journeys.ts) are how the owner looks at the
// whole app: whatever there is a scene for has to come up in one of them.
import { beforeAll, describe, expect, it } from "vitest";
import type { Journey, Step } from "@web/components/demo/journeys";
import type { Scene } from "@web/components/demo/scenes";

let journeys: Journey[] = [];
let scenes: Scene[] = [];
beforeAll(async () => {
  ({ JOURNEYS: journeys } = await import("@web/components/demo/journeys"));
  ({ SCENES: scenes } = await import("@web/components/demo/scenes"));
});

describe("the demo's journeys", () => {
  it.each(["phone", "computer"] as const)("pass everything there is to see on a %s", (device) => {
    const seen = new Set(
      journeys
        .filter((j) => !j.on || j.on === device)
        .flatMap((j): Step[] => j.steps.filter((s) => !s.on || s.on === device))
        .flatMap((s) => s.covers ?? []),
    );
    const missing = scenes.filter((s) => (!s.on || s.on === device) && !seen.has(s.id));
    expect(missing.map((s) => s.id)).toEqual([]);
  });

  it("name only what there is", () => {
    const ids = new Set(scenes.map((s) => s.id));
    const named = journeys.flatMap((j) => j.steps.flatMap((s) => s.covers ?? []));
    expect(named.filter((id) => !ids.has(id))).toEqual([]);
    expect(new Set(journeys.map((j) => j.id)).size).toBe(journeys.length);
  });

  it("say what is done in words that fit over a page", () => {
    const long = journeys.flatMap((j) => j.steps.map((s) => s.say)).filter((s) => s.length > 48);
    expect(long).toEqual([]);
  });
});
