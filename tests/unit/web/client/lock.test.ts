// The lock's rule, as the app knows it and as the script before the first paint does, and its waits.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  countFailure,
  LOCK_KEY,
  LOCK_SCRIPT,
  readLock,
  SEEN_KEY,
  shouldLock,
  waitAfter,
  waiting,
  writeLock,
} from "@web/lib/client/lock";
import { BASE_LOCK_MS, FREE_ATTEMPTS, lockDurationMs } from "@web/lib/server/lockout";

const NOW = 1_800_000_000_000;
const kept = new Map<string, string>();
const state = (after: number | null) => ({
  verifier: "v",
  length: 6,
  after,
  version: 1,
  stale: false,
  fails: 0,
  until: 0,
  passkeys: [],
});

beforeEach(() => {
  kept.clear();
  const localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("window", { localStorage, location: { pathname: "/" } });
});

/** What the script does to a page that opens at an address. */
function opened(path: string): { locked: boolean; to: string | null } {
  let to: string | null = null;
  const dataset: Record<string, string> = {};
  new Function("location", "localStorage", "document", "Date", LOCK_SCRIPT)(
    { pathname: path, replace: (url: string) => (to = url) },
    localStorage,
    { documentElement: { dataset } },
    { now: () => NOW },
  );
  return { locked: "locked" in dataset, to };
}

describe("the lock", () => {
  it("asks at once, after so many minutes out of sight, or never", () => {
    const minute = 60_000;
    expect(shouldLock(null, NOW, NOW)).toBe(false);
    expect(shouldLock({ after: null }, null, NOW)).toBe(false);
    expect(shouldLock({ after: 0 }, NOW, NOW)).toBe(true);
    for (const after of [1, 5, 60]) {
      expect(shouldLock({ after }, NOW - after * minute + 1, NOW)).toBe(false);
      expect(shouldLock({ after }, NOW - after * minute, NOW)).toBe(true);
      // When it was last seen is not known: it asks.
      expect(shouldLock({ after }, null, NOW)).toBe(true);
    }
  });

  it("is the same rule in the script before the first paint", () => {
    for (const after of [null, 0, 1, 5, 60])
      for (const ago of [null, 0, 59_999, 60_000, 299_999, 300_000, 3_600_000]) {
        kept.clear();
        kept.set(LOCK_KEY, JSON.stringify(state(after)));
        if (ago !== null) kept.set(SEEN_KEY, String(NOW - ago));
        expect(opened("/tasks").locked, `${after} minutes, seen ${ago} ms ago`).toBe(
          shouldLock({ after }, ago === null ? null : NOW - ago, NOW),
        );
      }
  });

  it("covers the app, and not the demo, the passcode or setup", () => {
    kept.set(LOCK_KEY, JSON.stringify(state(0)));
    for (const path of ["/", "/tasks", "/settings"]) expect(opened(path).locked).toBe(true);
    for (const path of ["/demo", "/demo/tasks", "/lock", "/setup"])
      expect(opened(path).locked).toBe(false);
  });

  it("leads a device that signed out with no signal to the passcode, whatever its cookie says", () => {
    kept.set("sp-left", "1");
    expect(opened("/tasks").to).toBe("/lock?left");
    expect(opened("/demo").to).toBeNull();
  });

  it("waits as the server does: thirty seconds after the fifth, then twice as long, up to an hour", () => {
    for (let fails = 0; fails < 40; fails++) expect(waitAfter(fails)).toBe(lockDurationMs(fails));
    writeLock(state(5));
    for (let i = 1; i < FREE_ATTEMPTS; i++) expect(countFailure(NOW)).toBe(0);
    expect(countFailure(NOW)).toBe(BASE_LOCK_MS);
    expect(waiting(NOW + 1000)).toBe(BASE_LOCK_MS - 1000);
    expect(readLock()).toMatchObject({ fails: 5, until: NOW + BASE_LOCK_MS });
  });
});
