/** How long out of sight before the app asks, in minutes, and how that is said. */
export const AFTER: readonly [minutes: number, label: string][] = [
  [0, "At once"],
  [1, "A minute"],
  [5, "Five minutes"],
  [60, "An hour"],
];
/** What switching the lock on begins with. */
export const DEFAULT_AFTER = 5;
