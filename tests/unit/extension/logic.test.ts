import type { FocusSettings, FocusState } from "@stellar/db";
import { describe, expect, it } from "vitest";
import { covers, decide, localEndsAt, remaining, signedOut } from "@extension/lib/blocking";
import { iconFor } from "@extension/lib/icon";
import { formatClock } from "@stellar/shared/timer";
import {
  blockedPatternFor,
  blockedUrlFor,
  buildRules,
  domainRegex,
  MAX_REGEX_RULES,
  parseBlockedLocation,
  rulesKey,
} from "@extension/lib/rules";
import type { Snapshot } from "@extension/lib/types";

const PAGE = "chrome-extension://abcdefghijklmnop/blocked.html";
const T0 = Date.UTC(2026, 10, 21, 9, 0, 0);

const settings: FocusSettings = {
  user_id: "u",
  focus_min: 25,
  short_break_min: 5,
  long_break_min: 15,
  rounds_before_long: 4,
  auto_start_breaks: false,
  auto_start_focus: false,
  focus_list_on: true,
  nuclear_list_on: true,
  created_at: "",
  updated_at: "",
};

function snap(patch: Partial<FocusState>, extra: Partial<Snapshot> = {}): Snapshot {
  const state: FocusState = {
    user_id: "u",
    status: "running",
    phase: "focus",
    round: 2,
    phase_started_at: new Date(T0).toISOString(),
    phase_ends_at: new Date(T0 + 25 * 60_000).toISOString(),
    paused_remaining_ms: null,
    phase_total_ms: 25 * 60_000,
    session_id: "s",
    version: 3,
    last_completed_phase: null,
    last_completed_at: null,
    notified_phase_end_at: null,
    created_at: "",
    updated_at: "",
    ...patch,
  };
  return {
    state,
    settings,
    blocking: {
      active: true,
      patterns: ["youtube.com", "reddit.com"],
    },
    skewMs: 0,
    fetchedAt: T0,
    ...extra,
  };
}

describe("redirect rules", () => {
  it("matches the domain and every subdomain, on http and https, and nothing else", () => {
    const re = new RegExp(domainRegex("youtube.com"), "i");
    for (const url of [
      "https://youtube.com",
      "https://youtube.com/",
      "http://www.youtube.com/watch?v=1&t=2",
      "https://music.youtube.com/x#y",
      "https://youtube.com:8443/a",
      "https://YouTube.com?x=1",
      "https://a.b.youtube.com#frag",
    ]) {
      expect(re.test(url), url).toBe(true);
    }
    for (const url of [
      "https://notyoutube.com/",
      "https://youtube.com.evil.io/",
      "https://example.com/?u=youtube.com",
      "ftp://youtube.com/",
      "https://youtubeXcom/",
    ]) {
      expect(re.test(url), url).toBe(false);
    }
  });

  it("builds one main-frame redirect per unique domain that carries the original URL", () => {
    const rules = buildRules(
      ["youtube.com", "reddit.com", "youtube.com", " News.YCombinator.com "],
      PAGE,
    );
    expect(rules.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(
      rules.every(
        (r) => r.condition.resourceTypes[0] === "main_frame" && r.action.type === "redirect",
      ),
    ).toBe(true);
    const yt = rules.find((r) => r.condition.regexFilter?.includes("youtube"));
    expect(yt?.action).toHaveProperty("redirect", {
      regexSubstitution: `${PAGE}?site=youtube.com#\\0`,
    });
    // Applying the rule the way the browser does.
    const original = "https://www.youtube.com/watch?v=abc&t=10";
    const redirected = original.replace(
      new RegExp(yt!.condition.regexFilter!, "i"),
      `${PAGE}?site=youtube.com#$&`,
    );
    expect(redirected).toBe(`${PAGE}?site=youtube.com#${original}`);
    const u = new URL(redirected);
    expect(parseBlockedLocation(u.search, u.hash)).toEqual({
      site: "youtube.com",
      target: original,
    });
  });

  it("stays inside the browser's regex-rule budget", () => {
    const many = Array.from({ length: MAX_REGEX_RULES + 5 }, (_, i) => `site${i}.com`);
    const rules = buildRules(many, PAGE);
    expect(rules).toHaveLength(MAX_REGEX_RULES + 5);
    expect(rules.filter((r) => r.condition.regexFilter).length).toBe(MAX_REGEX_RULES);
    const plain = rules[rules.length - 1]!;
    expect(plain.condition.urlFilter).toMatch(/^\|\|site\d+\.com\^$/);
    expect(plain.action).toMatchObject({
      redirect: { extensionPath: expect.stringMatching(/^\/blocked\.html\?site=/) },
    });
  });

  it("fingerprints a rule set regardless of order", () => {
    expect(rulesKey(["b.com", "a.com", "a.com"])).toBe(rulesKey(["a.com", "b.com"]));
    expect(rulesKey(["a.com"])).not.toBe(rulesKey(["a.com", "b.com"]));
  });

  it("finds already-open tabs on blocked sites", () => {
    const patterns = ["youtube.com", "reddit.com"];
    expect(blockedPatternFor("https://old.reddit.com/r/all", patterns)).toBe("reddit.com");
    expect(blockedPatternFor("https://example.com/", patterns)).toBeNull();
    expect(blockedPatternFor("chrome://extensions", patterns)).toBeNull();
    expect(blockedPatternFor("not a url", patterns)).toBeNull();
    expect(blockedUrlFor("https://old.reddit.com/r/all", "reddit.com", PAGE)).toBe(
      `${PAGE}?site=reddit.com#https://old.reddit.com/r/all`,
    );
  });

  it("never sends the visitor somewhere other than the blocked site", () => {
    expect(parseBlockedLocation("?site=youtube.com", "#https://evil.example/phish")).toEqual({
      site: "youtube.com",
      target: "https://youtube.com",
    });
    expect(parseBlockedLocation("?site=youtube.com", "#javascript:alert(1)")).toEqual({
      site: "youtube.com",
      target: "https://youtube.com",
    });
    expect(parseBlockedLocation("?site=youtube.com", "")).toEqual({
      site: "youtube.com",
      target: "https://youtube.com",
    });
    expect(parseBlockedLocation("", "")).toEqual({ site: "", target: null });
  });
});

describe("blocking decision", () => {
  it("blocks during a running focus phase, until it ends", () => {
    const s = snap({});
    expect(decide(s, T0 + 60_000)).toMatchObject({
      block: true,
      unblockAt: T0 + 25 * 60_000,
      patterns: ["youtube.com", "reddit.com"],
    });
    // Offline past the end: blocking lifts on its own.
    expect(decide(s, T0 + 25 * 60_000)).toMatchObject({ block: false, unblockAt: null });
    expect(decide(s, T0 + 26 * 60_000).block).toBe(false);
  });

  it("keeps blocking while a focus phase is paused, with no end time", () => {
    const s = snap({ status: "paused", phase_ends_at: null, paused_remaining_ms: 10 * 60_000 });
    expect(decide(s, T0 + 99 * 60_000)).toMatchObject({ block: true, unblockAt: null });
  });

  it("never blocks during breaks, while awaiting, or when idle", () => {
    expect(decide(snap({ phase: "short_break" }), T0).block).toBe(false);
    expect(decide(snap({ phase: "long_break", status: "paused" }), T0).block).toBe(false);
    expect(decide(snap({ status: "awaiting" }), T0).block).toBe(false);
    expect(decide(snap({ status: "idle" }), T0).block).toBe(false);
    expect(decide(null, T0).block).toBe(false);
  });

  it("does not install rules when no site is listed", () => {
    const s = snap({}, { blocking: { active: true, patterns: [] } });
    expect(decide(s, T0).block).toBe(false);
  });

  it("corrects for clock skew", () => {
    // The server clock is 90s ahead of this device.
    const s = snap({}, { skewMs: 90_000 });
    expect(localEndsAt(s)).toBe(T0 + 25 * 60_000 - 90_000);
    expect(decide(s, T0 + 25 * 60_000 - 60_000).block).toBe(false);
    expect(remaining(s, T0)).toBe(25 * 60_000 - 90_000);
  });
});

describe("the nuclear list", () => {
  const with_ = (always: string[], patch: Parameters<typeof snap>[0] = {}) =>
    snap(patch, { blocking: { active: true, patterns: ["youtube.com", "reddit.com"], always } });

  it("is blocked whatever the timer does, and has no end", () => {
    for (const patch of [
      { status: "idle" },
      { status: "awaiting", phase: "short_break" },
      { status: "running", phase: "short_break" },
      { status: "paused", phase: "long_break" },
    ] as const)
      expect(decide(with_(["x.com"], patch), T0)).toEqual({
        block: true,
        unblockAt: null,
        patterns: ["x.com"],
      });
  });

  it("is blocked beside the focus list, each site once, and stays when the phase ends", () => {
    const s = with_(["x.com", "reddit.com"]);
    expect(decide(s, T0)).toEqual({
      block: true,
      unblockAt: T0 + 25 * 60_000,
      patterns: ["youtube.com", "reddit.com", "x.com"],
    });
    expect(decide(s, T0 + 25 * 60_000)).toEqual({
      block: true,
      unblockAt: null,
      patterns: ["x.com", "reddit.com"],
    });
  });

  it("blocks nothing for a planner that has no such list yet", () => {
    expect(decide(snap({ status: "idle" }), T0)).toMatchObject({ block: false, patterns: [] });
  });

  it("stays when the session is gone, and the timer does not", () => {
    const paused = { status: "paused", phase_ends_at: null, paused_remaining_ms: 60_000 } as const;
    expect(decide(signedOut(with_(["x.com"], paused)), T0)).toEqual({
      block: true,
      unblockAt: null,
      patterns: ["x.com"],
    });
    expect(signedOut(with_([], paused))).toBeNull();
    expect(signedOut(null)).toBeNull();
  });

  it("never blocks the planner itself, where a site is taken off again", () => {
    const planner = "planner.example.com";
    const rules = buildRules(["example.com", "x.com"], PAGE, new Set(), planner);
    const open = rules.filter((r) => r.action.type === "allow");
    expect(open).toHaveLength(1);
    expect(open[0]!.priority).toBeGreaterThan(rules[0]!.priority);
    expect(new Set(rules.map((r) => r.id)).size).toBe(3);
    const re = new RegExp(open[0]!.condition.regexFilter!);
    expect(re.test("https://planner.example.com/focus")).toBe(true);
    expect(re.test("https://other.example.com/")).toBe(false);
    const found = (url: string) => blockedPatternFor(url, ["example.com"], planner);
    expect(found("https://planner.example.com/focus")).toBeNull();
    expect(found("https://other.example.com/")).toBe("example.com");
    // Where regexes are refused, its rule is a plain one too, or none of them could be installed.
    const plain = buildRules(["example.com"], PAGE, "all", planner);
    expect(plain.every((r) => r.condition.regexFilter === undefined)).toBe(true);
    expect(plain.at(-1)!.condition.urlFilter).toBe("||planner.example.com^");
    // Nothing covers it, so there is no rule for it.
    expect(buildRules(["x.com"], PAGE, new Set(), planner)).toHaveLength(1);
  });

  it("covers subdomains, and nothing that only ends alike", () => {
    expect(covers(["reddit.com"], "old.reddit.com")).toBe(true);
    expect(covers(["old.reddit.com"], "reddit.com")).toBe(false);
    expect(covers(["reddit.com"], "notreddit.com")).toBe(false);
  });
});

describe("the time on the clock", () => {
  const clock = (s: Snapshot, now: number) => formatClock(remaining(s, now));
  it("formats the countdown", () => {
    expect(clock(snap({}), T0 + 6 * 60_000 + 18_000)).toBe("18:42");
    expect(
      clock(snap({ status: "paused", phase_ends_at: null, paused_remaining_ms: 90_000 }), T0),
    ).toBe("01:30");
    expect(clock(snap({ status: "idle" }), T0)).toBe("25:00");
    expect(clock(snap({ status: "awaiting", phase: "long_break" }), T0)).toBe("15:00");
  });
});

describe("rules that hold", () => {
  it("P1: a domain whose regex the browser refuses still gets a rule (plain filter)", () => {
    const rules = buildRules(["youtube.com", "reddit.com"], PAGE, new Set(["reddit.com"]));
    expect(rules).toHaveLength(2);
    const reddit = rules.find((r) => JSON.stringify(r).includes("reddit"));
    const youtube = rules.find((r) => JSON.stringify(r).includes("youtube"));
    expect(reddit?.condition).toEqual({
      urlFilter: "||reddit.com^",
      resourceTypes: ["main_frame"],
    });
    expect(youtube?.condition.regexFilter).toBe(domainRegex("youtube.com"));
    // Last resort when the whole set is refused: every domain is still blocked.
    const all = buildRules(["youtube.com", "reddit.com"], PAGE, "all");
    expect(all.every((r) => r.condition.urlFilter && !r.condition.regexFilter)).toBe(true);
  });

  it("P2: a trailing-dot hostname does not slip past the block rule", () => {
    const re = new RegExp(domainRegex("youtube.com"));
    expect(re.test("https://youtube.com./watch?v=1")).toBe(true);
    expect(re.test("https://www.youtube.com.:443/")).toBe(true);
    expect(re.test("https://youtube.com/")).toBe(true);
    expect(re.test("https://notyoutube.com/")).toBe(false);
    expect(re.test("https://youtube.com.evil.example/")).toBe(false);
  });
});

describe("toolbar icon", () => {
  const icon = (more: Parameters<typeof snap>[0], at = T0) => iconFor(snap(more), "connected", at);

  it("empties with the focus phase, and says how long is left", () => {
    expect(icon({}, T0)).toMatchObject({ kind: "focus", left: 1 });
    expect(icon({}, T0 + 12.5 * 60_000)).toMatchObject({ kind: "focus", left: 0.5 });
    expect(icon({}, T0 + 2 * 60_000 + 3_000).title).toBe(
      "Stellar Focus: focusing, 23 minutes left",
    );
    expect(icon({}, T0 + 24 * 60_000 + 30_000).title).toBe(
      "Stellar Focus: focusing, 1 minute left",
    );
  });

  it("is lilac on a break, a planet when nothing runs, an empty orbit when not connected", () => {
    expect(icon({ phase: "short_break" }).kind).toBe("break");
    expect(icon({ status: "idle" }).kind).toBe("ready");
    expect(icon({ status: "awaiting", phase: "short_break" }).kind).toBe("ready");
    expect(icon({}, T0 + 26 * 60_000).kind).toBe("ready");
    expect(iconFor(null, "disconnected", T0).kind).toBe("off");
    expect(iconFor(snap({}), "needs_passcode", T0).kind).toBe("off");
    // Offline the last known timer still runs, and is still shown.
    expect(iconFor(snap({}), "offline", T0).kind).toBe("focus");
  });
});
