import type { CollectionTable } from "./cache";
import { type Twice, whatIs, WORDS } from "./kept";
import type { Op, QueuedOp } from "./outbox";

const same = (a: unknown, b: unknown): boolean =>
  a === b ||
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null) ||
  // A time may be written in two ways.
  (typeof a === "string" &&
    typeof b === "string" &&
    /^\d{4}-\d\d-\d\d[T ]/.test(a) &&
    Date.parse(a) === Date.parse(b));

/**
 * Two devices changed a row that neither knew of. Gives what of our change still has to be
 * written, and the words that both of them wrote.
 */
export function merge(
  item: QueuedOp & { op: Extract<Op, { kind: "update" | "update_singleton" }> },
  now: Record<string, unknown>,
): { patch: Record<string, unknown>; twice: Twice[] } {
  const { patch: wanted, was, table } = item.op;
  const later = item.at >= Date.parse(String(now.updated_at ?? 0));
  const patch: Record<string, unknown> = {};
  const twice: Twice[] = [];
  for (const [column, mine] of Object.entries(wanted)) {
    const theirs = now[column];
    if (same(mine, theirs)) continue;
    // Only we changed it. (An operation from before there was a `was` goes by the time alone.)
    if (was && column in was && same(was[column], theirs)) {
      patch[column] = mine;
      continue;
    }
    if (later) patch[column] = mine;
    if (WORDS.has(column) && (theirs || mine))
      twice.push({
        id: `${item.id}:${column}`,
        kind: "twice",
        at: item.at,
        what: whatIs(table),
        table: table as CollectionTable,
        row: "id" in item.op ? item.op.id : "",
        column,
        stands: String((later ? mine : theirs) ?? ""),
        other: String((later ? theirs : mine) ?? ""),
        mine: !later,
      });
  }
  return { patch, twice };
}
