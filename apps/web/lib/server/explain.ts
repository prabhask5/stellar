import type { z } from "zod";

/** What zod expected, in words for whoever reads the answer. */
const KINDS: Record<string, string> = {
  string: "text",
  number: "a number",
  int: "a whole number",
  boolean: "true or false",
  array: "a list",
  object: "an object",
  record: "an object",
  date: "a date",
  null: "null",
};
const FORMS: Record<string, string> = {
  uuid: "an id (a UUID)",
  guid: "an id (a UUID)",
  datetime: "a moment in ISO 8601, like 2026-12-25T10:00:00Z",
  date: "a date like 2026-12-25",
  time: "a time like 09:30",
  url: "an address",
  regex: "in the right form",
};

const listed = (values: readonly unknown[]): string =>
  values.map((v) => JSON.stringify(v)).join(", ");

/** Everything the API answers with can be shown to somebody: a capital, and a full stop. */
export function sentence(text: string): string {
  const words = text.trim();
  if (!words) return "Something went wrong.";
  return words[0]!.toUpperCase() + words.slice(1) + (/[.!?…]$/.test(words) ? "" : ".");
}

/** The first thing that is wrong with a request, as a sentence. */
export function explain(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "The request was not valid.";
  // The schema has words of its own for it.
  if (issue.message.endsWith(".")) return issue.message;
  const it = issue.path.length ? `“${issue.path.join(".")}”` : "The body";
  switch (issue.code) {
    case "invalid_type":
      if (/received undefined$/.test(issue.message)) return `${it} is missing.`;
      return `${it} must be ${KINDS[issue.expected] ?? issue.expected}.`;
    case "too_small":
      if (issue.origin === "string" || issue.origin === "array")
        return issue.minimum === 1
          ? `${it} can’t be empty.`
          : `${it} is too short: it needs at least ${issue.minimum}.`;
      return `${it} must be ${issue.inclusive === false ? "more than" : "at least"} ${issue.minimum}.`;
    case "too_big":
      if (issue.origin === "string")
        return `${it} is too long: at most ${issue.maximum} characters.`;
      if (issue.origin === "array") return `${it} has too many: at most ${issue.maximum}.`;
      return `${it} must be ${issue.inclusive === false ? "less than" : "at most"} ${issue.maximum}.`;
    case "invalid_format":
      return `${it} must be ${FORMS[issue.format] ?? "in the right form"}.`;
    case "invalid_value":
      return issue.values.length === 1
        ? `${it} must be ${listed(issue.values)}.`
        : `${it} must be one of ${listed(issue.values)}.`;
    case "unrecognized_keys":
      return `There is no ${listed(issue.keys)} here.`;
    default:
      return `${it} is not something this understands.`;
  }
}
