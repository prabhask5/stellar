import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  COSMIC_EVENT_TYPES,
  cosmicLog,
  emitCosmic,
  noticed,
  onCosmic,
  resetCosmicBus,
  setConductor,
} from "@stellar/universe/bus";
import { fromRoot } from "../../support/paths.ts";

describe("event bus", () => {
  beforeEach(() => resetCosmicBus());

  it("replays recent events to a late listener and then delivers live", () => {
    const seen: string[] = [];
    emitCosmic({ type: "focus_completed" });
    const off = onCosmic((e) => seen.push(e.type));
    expect(seen).toEqual(["focus_completed"]);
    emitCosmic({ type: "focus_started" });
    expect(seen).toEqual(["focus_completed", "focus_started"]);
    off();
    emitCosmic({ type: "focus_break" });
    expect(seen).toHaveLength(2);
  });

  it("answers a change that says nothing more about itself, and only that one", async () => {
    noticed("t1");
    noticed("t1");
    await Promise.resolve();
    expect(cosmicLog()).toEqual(["changed"]);
    // A task that is completed is changed, too.
    noticed("t1");
    emitCosmic({ type: "task_completed", id: "t1" });
    await Promise.resolve();
    expect(cosmicLog()).toEqual(["changed", "task_completed"]);
  });

  it("keeps only a short backlog", () => {
    for (let i = 0; i < 60; i++) emitCosmic({ type: "task_created", id: String(i) });
    const seen: string[] = [];
    onCosmic((e) => "id" in e && seen.push(e.id));
    expect(seen).toHaveLength(24);
    expect(seen.at(-1)).toBe("59");
  });

  it("logs every emitted type in order, for the end-to-end tests", () => {
    emitCosmic({ type: "task_completed", id: "a" });
    emitCosmic({ type: "task_uncompleted", id: "a" });
    expect(cosmicLog()).toEqual(["task_completed", "task_uncompleted"]);
  });

  it("knows the nineteen events of the catalog", () => {
    expect(COSMIC_EVENT_TYPES).toHaveLength(19);
    expect(new Set(COSMIC_EVENT_TYPES).size).toBe(19);
  });

  it("imports nothing at run time, so emitting never pulls in the renderer", () => {
    for (const file of ["bus.ts", "state.ts"]) {
      const source = readFileSync(fromRoot("packages/universe/src", file), "utf8");
      const runtimeImports = [...source.matchAll(/^import\s+(?!type\b).*$/gm)].map((m) => m[0]);
      expect(runtimeImports, file).toEqual([]);
    }
  });
});

describe("the conductor", () => {
  it("decides when an event reaches the sky, and is out of the way again when it leaves", () => {
    resetCosmicBus();
    const heard: string[] = [];
    onCosmic((e) => heard.push(e.type));
    let release = () => {};
    setConductor((event, deliver) => {
      release = () => deliver(event);
    });
    emitCosmic({ type: "task_completed", id: "t1" });
    // Logged when it happened, played when the light has arrived.
    expect(cosmicLog()).toEqual(["task_completed"]);
    expect(heard).toEqual([]);
    release();
    expect(heard).toEqual(["task_completed"]);
    setConductor(null);
    emitCosmic({ type: "task_deleted", id: "t1" });
    expect(heard).toEqual(["task_completed", "task_deleted"]);
  });
});
