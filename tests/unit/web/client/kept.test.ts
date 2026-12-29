// What the server did not take, and words changed twice: nothing goes before the owner says so.
import { beforeEach, describe, expect, it } from "vitest";
import { keep, type Kept, letGo, onKept, readKept, whatIs, WORDS } from "@web/lib/client/kept";
import { useSync } from "@web/lib/client/sync-store";

const refused = (id: string, at = 1): Kept => ({
  id,
  kind: "refused",
  at,
  what: "A task",
  words: "Written",
  why: "No.",
  item: { id, at, op: { kind: "insert", table: "sp_tasks", row: {} } } as never,
});
const twice = (id: string): Kept => ({
  id,
  kind: "twice",
  at: 2,
  what: "A task",
  table: "sp_tasks",
  row: "r",
  column: "name",
  stands: "Now",
  other: "Before",
  mine: true,
});

beforeEach(() => {
  for (const { id } of readKept()) letGo(id);
});

describe("what is kept", () => {
  it("is counted by kind, told of, and there until it is let go", () => {
    let told = 0;
    const stop = onKept(() => told++);
    keep(refused("a"));
    keep(twice("b"));
    expect(useSync.getState()).toMatchObject({ refused: 1, twice: 1 });
    // The same one again is still one.
    keep(refused("a", 5));
    expect(readKept().map((each) => each.id)).toEqual(["a", "b"]);
    letGo("a");
    expect(useSync.getState()).toMatchObject({ refused: 0, twice: 1 });
    expect(told).toBe(4);
    stop();
  });

  it("is said in words a person has for it", () => {
    expect(whatIs("sp_tasks")).toBe("A task");
    expect(whatIs("sp_routine_logs")).toBe("A routine’s day");
    expect(whatIs(undefined)).toBe("A change");
    // Only words are kept twice: of ticks, dates and numbers the later one stands.
    expect([...WORDS].sort()).toEqual(["author", "description", "name", "text"]);
  });
});
