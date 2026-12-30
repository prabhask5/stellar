// What the database says is never shown: only what it means.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { refusal } from "@web/lib/client/refusal";

const folder = join(import.meta.dirname, "../../../../packages/db/migrations");
const sql = readdirSync(folder)
  .filter((file) => file.endsWith(".sql"))
  .map((file) => readFileSync(join(folder, file), "utf8"))
  .join("\n");
/** What the owner can write in: a change of anything else is not theirs to put right. */
const WRITTEN = /^sp_(tasks|task_lists|goals|goal_lists|routines|routine_logs|events|quotes)_/;

describe("why a change was not taken", () => {
  const rules = [...new Set([...sql.matchAll(/constraint (sp_\w+_chk) check/g)].map((m) => m[1]!))];
  it.each(rules.filter((rule) => WRITTEN.test(rule)))("%s has words of its own", (rule) => {
    const words = refusal(`new row for relation "x" violates check constraint "${rule}"`);
    expect(words).toMatch(/^[A-Z][^_"]+\.$/);
    if (!/type|owner/.test(rule)) expect(words).not.toBe("Your server did not take it.");
  });
  it("says of anything else only that it was not taken", () => {
    expect(refusal('null value in column "user_id" violates not-null constraint')).toBe(
      "Your server did not take it.",
    );
    expect(refusal("")).toBe("Your server did not take it.");
    expect(refusal("It was deleted on another device.")).toBe("It was deleted on another device.");
  });
});
