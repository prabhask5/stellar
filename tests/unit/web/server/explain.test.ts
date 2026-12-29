import { describe, expect, it } from "vitest";
import { z } from "../../../../packages/shared/node_modules/zod/index.js";
import { explain, sentence } from "../../../../apps/web/lib/server/explain.ts";
import {
  zGoalCreate,
  zReorder,
  zSettingsUpdate,
  zTaskCreate,
} from "../../../../packages/shared/src/schemas.ts";

interface Schema {
  safeParse(value: unknown): { success: boolean; error?: unknown };
}
const said = (schema: Schema, value: unknown) => {
  const got = schema.safeParse(value);
  if (got.success) throw new Error("It was valid.");
  return explain(got.error as never);
};

describe("what is wrong with a request", () => {
  it("is a sentence somebody can read", () => {
    expect(said(zTaskCreate, {})).toBe("“name” is missing.");
    expect(said(zTaskCreate, { name: 7 })).toBe("“name” must be text.");
    expect(said(zTaskCreate, { name: "  " })).toBe("Give it a name.");
    expect(said(zTaskCreate, [])).toBe("The body must be an object.");
    expect(said(zTaskCreate, { name: "a", id: "nope" })).toBe("“id” must be an id (a UUID).");
    expect(said(zReorder, { id: crypto.randomUUID(), sort_order: "x" })).toBe(
      "“sort_order” must be a number.",
    );
    expect(said(z.object({ a: z.number().min(1) }), { a: 0 })).toBe("“a” must be at least 1.");
    expect(said(z.object({ a: z.enum(["x", "y"]) }), { a: 0 })).toBe(
      '“a” must be one of "x", "y".',
    );
    expect(said(z.strictObject({}), { b: 0 })).toBe('There is no "b" here.');
  });
  it("never shows the words of the library", () => {
    for (const schema of [zTaskCreate, zGoalCreate, zSettingsUpdate, zReorder])
      for (const value of [
        null,
        1,
        "x",
        [],
        { name: 1 },
        { name: "x".repeat(9999) },
        { week_start: 9 },
        { focus_goal: -1 },
      ]) {
        const got = schema.safeParse(value);
        if (got.success) continue;
        const words = explain(got.error as never);
        expect(words).toMatch(/^[“A-Z].*\.$/);
        expect(words).not.toMatch(/Invalid input|Too (small|big)|expected/);
      }
  });
  it("ends with a full stop, whoever wrote it", () => {
    expect(sentence("goal list not found")).toBe("Goal list not found.");
    expect(sentence("Is it there?")).toBe("Is it there?");
    expect(sentence("")).toBe("Something went wrong.");
  });
});
