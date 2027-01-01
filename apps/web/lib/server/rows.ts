/**
 * The rows that the database answered with, or null where it was not the database that answered: a gateway
 * that is starting says 200 with nothing, or with something of its own, and supabase-js passes that on as
 * "no rows". What is taken for a missing row ends in "stopped" or "not there", so only a list counts.
 */
export function rowsOf<T extends { id: string }>(answer: {
  data: T[] | null;
  error: unknown;
  status: number;
}): T[] | null {
  const { data, error, status } = answer;
  return !error &&
    status === 200 &&
    Array.isArray(data) &&
    data.every((row) => typeof row?.id === "string")
    ? data
    : null;
}
