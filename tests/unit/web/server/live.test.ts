import { createHub, type Cursor, LIVE, type Listener, type Upstream } from "@web/lib/server/live";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A database and a Realtime that do as they are told. */
function world() {
  let mark = "a";
  let broken = false;
  const upstreams: { on: Upstream; stopped: boolean; told: string[][] }[] = [];
  const read = vi.fn(async (): Promise<Cursor> => {
    if (broken) throw new Error("not now");
    return { server_time: new Date(Date.now()).toISOString(), mark };
  });
  const hub = createHub({
    read,
    listen(on) {
      const one = { on, stopped: false, told: [] as string[][] };
      upstreams.push(one);
      return {
        tell: (devices) => void one.told.push([...devices]),
        stop: () => void (one.stopped = true),
      };
    },
  });
  const join = (over: Partial<Listener> = {}) => {
    const heard: string[] = [];
    let ended = false;
    const listener: Listener = {
      tokenId: null,
      send: (text) => heard.push(text) > 0,
      end: () => (ended = true),
      allowed: async () => true,
      ...over,
    };
    const leave = hub.join(listener);
    const events = () =>
      heard.map((text) => /^event: (\w+)/.exec(text)?.[1]).filter((name) => name !== undefined);
    return { heard, events, leave, ended: () => ended };
  };
  return {
    hub,
    read,
    join,
    upstreams,
    realtime: () => upstreams.at(-1)!.on,
    write: () => (mark = `${mark}+`),
    breaks: (now: boolean) => (broken = now),
  };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("GET /live, on the server's side", () => {
  beforeEach(() => vi.useFakeTimers({ now: Date.parse("2026-12-25T10:00:00.000Z") }));
  afterEach(() => vi.useRealTimers());

  it("is ready when the database is really heard, and says only the cursor", async () => {
    const w = world();
    const phone = w.join();
    await pass(1000);
    expect(phone.events()).toEqual([]);
    w.realtime().up();
    await pass(1);
    expect(phone.events()).toEqual(["ready"]);
    const said = phone.heard.find((t) => t.startsWith("event"))!;
    expect(said).toMatch(/^event: ready\ndata: (.*)\n\n$/);
    expect(JSON.parse(/data: (.*)/.exec(said)![1]!)).toEqual({
      server_time: "2026-12-25T10:00:01.000Z",
    });
    // The next one need not wait for anything.
    const tablet = w.join();
    await pass(1);
    expect(tablet.events()).toEqual(["ready"]);
    expect(phone.events()).toEqual(["ready"]);
  });

  it("is ready without Realtime too, because it looks", async () => {
    const w = world();
    const phone = w.join();
    await pass(LIVE.patienceMs + 1);
    expect(phone.events()).toEqual(["ready"]);
    w.write();
    await pass(LIVE.lookMs);
    expect(phone.events()).toEqual(["ready", "change"]);
  });

  it("listens once for all, and not at all for none", async () => {
    const w = world();
    const all = [w.join(), w.join(), w.join()];
    w.realtime().up();
    await pass(10_000);
    expect(w.upstreams).toHaveLength(1);
    all[0]!.leave();
    all[1]!.leave();
    expect(w.upstreams[0]!.stopped).toBe(false);
    all[2]!.leave();
    expect(w.upstreams[0]!.stopped).toBe(true);
    const asked = w.read.mock.calls.length;
    await pass(60_000);
    expect(w.read.mock.calls.length).toBe(asked);
    expect(vi.getTimerCount()).toBe(0);
    // And again for the next.
    const later = w.join();
    w.realtime().up();
    await pass(1);
    expect(w.upstreams).toHaveLength(2);
    expect(later.events()).toEqual(["ready"]);
  });

  it("makes few events of a burst, and none of nothing", async () => {
    const w = world();
    const phone = w.join();
    w.realtime().up();
    await pass(10);
    for (let n = 0; n < 100; n++) {
      w.write();
      w.realtime().change(Date.now());
      await pass(10);
    }
    await pass(1000);
    const changes = phone.events().filter((e) => e === "change").length;
    expect(changes).toBeGreaterThanOrEqual(1);
    expect(changes).toBeLessThanOrEqual(4);
    // Realtime telling late of what looking has seen, a deletion of somebody else's, and time.
    const before = phone.events().length;
    w.realtime().change(Date.now() - 1500);
    w.realtime().look();
    await pass(LIVE.lookMs * 5);
    expect(phone.events()).toHaveLength(before);
  });

  it("tells of a change Realtime missed, and that it was away", async () => {
    const w = world();
    const phone = w.join();
    w.realtime().up();
    await pass(1);
    w.write();
    await pass(LIVE.lookMs);
    expect(phone.events()).toEqual(["ready", "change"]);
    // It came back: something may have been missed, whatever the mark says.
    w.realtime().up();
    await pass(LIVE.joinMs + 1);
    expect(phone.events()).toEqual(["ready", "change", "change"]);
  });

  it("says later what it cannot say now", async () => {
    const w = world();
    const phone = w.join();
    w.realtime().up();
    await pass(1);
    w.breaks(true);
    w.realtime().change(null);
    await pass(LIVE.lookMs * 2);
    expect(phone.events()).toEqual(["ready"]);
    w.breaks(false);
    await pass(LIVE.lookMs);
    expect(phone.events()).toEqual(["ready", "change"]);
  });

  it("beats, turns away who may not listen any more, and lets go of who has gone", async () => {
    const w = world();
    let may = true;
    const phone = w.join({ allowed: async () => may });
    const unsure = w.join({ allowed: () => Promise.reject(new Error("no answer")) });
    let gone = false;
    const lost = w.join({ send: () => !gone });
    w.realtime().up();
    await pass(LIVE.beatMs * 2);
    expect(phone.heard.filter((t) => t === ": beat\n\n")).toHaveLength(2);
    may = false;
    gone = true;
    await pass(LIVE.allowedMs);
    expect([phone.ended(), unsure.ended(), lost.ended()]).toEqual([true, false, true]);
    expect(w.hub.size()).toBe(1);
  });

  it("says who is here, both ways, and that this has changed", async () => {
    const w = world();
    expect(w.hub.online()).toBeNull();
    const phone = w.join({ tokenId: "p", deviceId: "phone" });
    w.realtime().here(["mac"]);
    w.realtime().up();
    await pass(1);
    expect(phone.events()).toEqual(["ready"]);
    expect([...w.hub.online()!].sort()).toEqual(["mac", "phone"]);
    expect(w.upstreams[0]!.told).toEqual([["phone"]]);

    // Another device listens. A second stream of one that is here already is no news.
    const tablet = w.join({ tokenId: "t", deviceId: "tablet" });
    await pass(1);
    expect([phone.events(), tablet.events()]).toEqual([["ready", "change"], ["ready"]]);
    const twice = w.join({ tokenId: "t", deviceId: "tablet" });
    await pass(1);
    twice.leave();
    await pass(LIVE.lookMs * 2);
    expect(phone.events()).toHaveLength(2);
    expect(w.upstreams[0]!.told).toEqual([["phone"], ["phone", "tablet"]]);

    // The web app is closed, the same is said twice, the tablet goes.
    w.realtime().here([]);
    w.realtime().here([]);
    await pass(1);
    expect(phone.events()).toHaveLength(3);
    tablet.leave();
    await pass(1);
    expect(phone.events()).toHaveLength(4);
    expect([...w.hub.online()!]).toEqual(["phone"]);

    // It registers its device, and takes it away, while it listens.
    const late = w.join({ tokenId: "l" });
    await pass(1);
    expect(phone.events()).toHaveLength(4);
    w.hub.isOn("l", "late");
    await pass(1);
    expect(phone.events()).toHaveLength(5);
    expect(w.hub.online()!.has("late")).toBe(true);
    w.hub.isOn("l", null);
    await pass(1);
    expect(w.hub.online()!.has("late")).toBe(false);
    late.leave();
    phone.leave();
    expect(w.hub.online()).toBeNull();
  });

  it("does not miss who comes while it asks", async () => {
    const w = world();
    const phone = w.join({ deviceId: "phone" });
    w.realtime().up();
    await pass(1);
    let answer = () => {};
    w.read.mockImplementationOnce(async () => {
      const server_time = new Date(Date.now()).toISOString();
      await new Promise<void>((done) => (answer = done));
      return { server_time, mark: "a" };
    });
    w.realtime().look();
    await pass(20);
    w.realtime().here(["mac"]);
    answer();
    await pass(1);
    // With the cursor of a question that was asked after, or the phone would pass it over.
    const [said] = phone.heard.filter((t) => t.startsWith("event: change"));
    expect(said).toContain("2026-12-25T10:00:00.021Z");
  });

  it("ends a revoked token's streams at once, holds only so many, and stops", async () => {
    const w = world();
    const mine = w.join({ tokenId: "mine" });
    const other = w.join({ tokenId: "other" });
    w.hub.end("mine");
    expect([mine.ended(), other.ended()]).toEqual([true, false]);
    while (!w.hub.full()) w.join();
    expect(w.hub.size()).toBe(LIVE.max);
    w.hub.stop();
    expect(other.ended()).toBe(true);
    expect([w.hub.size(), vi.getTimerCount(), w.upstreams[0]!.stopped]).toEqual([0, 0, true]);
  });
});
