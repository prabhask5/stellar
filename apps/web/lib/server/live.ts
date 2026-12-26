/**
 * `GET /api/v1/live`: tells an app that has nothing but this server's address and an API token
 * that something has changed. It says no more than the newest sync cursor; the app then pulls.
 *
 * However many listen, the server listens once: one Realtime subscription (live-upstream.ts),
 * opened for the first and closed after the last. Realtime is a hint and no promise, so while
 * somebody listens the database is also asked every three seconds whether anything is new.
 *
 * It is also how such an app is here for the owner's other devices, and they for it: a device
 * whose stream is open is online, and who is online is one of the things that change.
 */
export interface Cursor {
  server_time: string;
  /** Another text whenever something that a sync answers with has changed (`sp_live`). */
  mark: string;
}

export interface Listener {
  /** The API token it came with. */
  tokenId: string | null;
  /** The device that token has registered. */
  deviceId?: string | null;
  /** Writes to it. False when it has gone, or takes nothing any more. */
  send(text: string): boolean;
  end(): void;
  /** Whether it may still listen. */
  allowed(): Promise<boolean>;
}

export interface Upstream {
  /** It hears changes now. Said again after every reconnect. */
  up(): void;
  /** Something changed, at this moment of the database's clock when that is known. */
  change(at: number | null): void;
  /** Something may have changed. */
  look(): void;
  /** The devices that are here some other way: the web app, open somewhere. */
  here(deviceIds: readonly string[]): void;
}

export interface Listening {
  /** Tells the others which devices listen on this server. */
  tell(deviceIds: readonly string[]): void;
  stop(): void;
}

export interface LiveDeps {
  read(): Promise<Cursor>;
  /** Starts listening, and goes on trying. */
  listen(on: Upstream): Listening;
}

export const LIVE = {
  /** Streams one server holds. */
  max: 20,
  /** Changes this close together are one event… */
  joinMs: 50,
  /** …and in a long burst there is one at least this often. */
  joinMaxMs: 400,
  lookMs: 3_000,
  /** Cloudflare ends a connection that is silent for about 100 s. */
  beatMs: 20_000,
  allowedMs: 30_000,
  /** When Realtime does not answer, looking is listening enough. */
  patienceMs: 5_000,
};

const say = (event: string, { server_time }: Cursor) =>
  `event: ${event}\ndata: ${JSON.stringify({ server_time })}\n\n`;

export function createHub(deps: LiveDeps) {
  /** Those who listen, and whether they have been told that the server does. */
  const listeners = new Map<Listener, { ready: boolean }>();
  let upstream: Listening | null = null;
  /** Here by the web app, as far as Realtime says. */
  let elsewhere: readonly string[] = [];
  let toldOf = "";
  let timers: ReturnType<typeof setInterval>[] = [];
  let join: { timer: ReturnType<typeof setTimeout>; since: number } | null = null;
  let last: Cursor | null = null;
  let listening = false;
  /** There is something to say, whatever the mark is. */
  let owed = false;
  let looking: Promise<void> | null = null;
  let again = false;

  const ours = () =>
    [...new Set([...listeners.keys()].flatMap(({ deviceId }) => deviceId ?? []))].sort();
  const online = () => new Set([...ours(), ...elsewhere]);
  /** Somebody came, went, or got another device. */
  const met = () => {
    const now = ours();
    if (now.join() === toldOf) return;
    toldOf = now.join();
    upstream?.tell(now);
    if (listening) look();
  };

  const drop = (listener: Listener) => {
    if (!listeners.delete(listener)) return;
    listener.end();
    if (listeners.size === 0) rest();
    else met();
  };
  const tell = (text: string, to = [...listeners.keys()]) => {
    for (const listener of to) if (!listener.send(text)) drop(listener);
  };

  async function lookOnce(): Promise<void> {
    const force = owed;
    owed = false;
    try {
      // Before the cursor is taken: whoever comes meanwhile is still to be told of.
      const here = [...online()].sort();
      const read = await deps.read();
      if (listeners.size === 0) return;
      const now = { ...read, mark: [read.mark, ...here].join() };
      const news = last !== null && (force || now.mark !== last.mark);
      last = now;
      const waiting: Listener[] = [];
      const told: Listener[] = [];
      for (const [listener, state] of listeners) {
        if (state.ready) told.push(listener);
        else if (listening) {
          state.ready = true;
          waiting.push(listener);
        }
      }
      if (news) tell(say("change", now), told);
      tell(say("ready", now), waiting);
    } catch {
      // Not to be asked right now. What was to be said is said when it can.
      owed ||= force;
    }
  }
  /** Asks the database, one question at a time. Asked meanwhile, it asks once more after. */
  function look(): void {
    if (looking) {
      again = true;
      return;
    }
    looking = lookOnce().finally(() => {
      looking = null;
      if (again && listeners.size > 0) {
        again = false;
        look();
      }
      again = false;
    });
  }

  function soon(): void {
    owed = true;
    const now = Date.now();
    if (join && now - join.since + LIVE.joinMs > LIVE.joinMaxMs) return;
    if (join) clearTimeout(join.timer);
    join = {
      since: join?.since ?? now,
      timer: setTimeout(() => {
        join = null;
        look();
      }, LIVE.joinMs),
    };
  }

  const nowListening = () => {
    if (listening) return;
    listening = true;
    look();
  };

  function wake(): void {
    let wasUp = false;
    upstream = deps.listen({
      up() {
        // What happened while it was away has been missed.
        if (wasUp || listening) soon();
        wasUp = true;
        nowListening();
      },
      change(at) {
        // Seen already, by looking.
        if (last && at !== null && at < Date.parse(last.server_time) - LIVE.joinMs) return;
        soon();
      },
      look,
      here(deviceIds) {
        const now = [...deviceIds].sort();
        if (now.join() === elsewhere.join()) return;
        elsewhere = now;
        if (listening) look();
      },
    });
    const patience = setTimeout(nowListening, LIVE.patienceMs);
    timers = [
      setInterval(look, LIVE.lookMs),
      setInterval(() => tell(": beat\n\n"), LIVE.beatMs),
      setInterval(() => void turnAway(), LIVE.allowedMs),
      patience,
    ];
  }
  /** Nobody listens any more: nothing is left running. */
  function rest(): void {
    upstream?.stop();
    upstream = null;
    elsewhere = [];
    toldOf = "";
    for (const timer of timers) clearInterval(timer);
    timers = [];
    if (join) clearTimeout(join.timer);
    join = null;
    last = null;
    listening = owed = again = false;
  }

  async function turnAway(): Promise<void> {
    await Promise.all(
      [...listeners.keys()].map(async (listener) => {
        // Only a clear no ends it; a database that does not answer says nothing about anyone.
        if (!(await listener.allowed().catch(() => true))) drop(listener);
      }),
    );
  }

  return {
    full: () => listeners.size >= LIVE.max,
    size: () => listeners.size,
    join(listener: Listener): () => void {
      listeners.set(listener, { ready: false });
      if (listeners.size === 1) wake();
      else if (listening) look();
      met();
      return () => drop(listener);
    },
    /** Ends the streams of a token that was just revoked. */
    end(tokenId: string): void {
      for (const listener of [...listeners.keys()])
        if (listener.tokenId === tokenId) drop(listener);
    },
    /** A token has registered its device, or taken it away, while its stream is open. */
    isOn(tokenId: string, deviceId: string | null): void {
      for (const listener of listeners.keys())
        if (listener.tokenId === tokenId) listener.deviceId = deviceId;
      met();
    },
    /** The devices that are here now, or null when nobody listens and nobody can tell. */
    online: (): ReadonlySet<string> | null => (listeners.size > 0 ? online() : null),
    stop(): void {
      for (const listener of [...listeners.keys()]) drop(listener);
    },
  };
}
export type Hub = ReturnType<typeof createHub>;

declare global {
  var __stellarLive: Hub | undefined;
}

/** One for the process, whichever route's bundle asks. */
export function hub(deps: () => LiveDeps): Hub {
  if (!globalThis.__stellarLive) {
    const made = (globalThis.__stellarLive = createHub(deps()));
    // An open stream would hold up a server that is asked to stop.
    for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => made.stop());
  }
  return globalThis.__stellarLive;
}

export const endStreams = (tokenId: string): void => globalThis.__stellarLive?.end(tokenId);
export const streamsAreOn = (tokenId: string, deviceId: string | null): void =>
  globalThis.__stellarLive?.isOn(tokenId, deviceId);

/** Says of each device whether it is here now: null when this server cannot tell. */
export function withOnline<T extends { id: string }>(
  devices: readonly T[],
): (T & { online: boolean | null })[] {
  const online = globalThis.__stellarLive?.online() ?? null;
  return devices.map((device) => ({ ...device, online: online && online.has(device.id) }));
}
