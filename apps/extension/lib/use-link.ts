import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { getConnection, getSnapshot, getStatus, onStorageChange } from "./storage.ts";
import type { Connection, LinkStatus, Message, Snapshot } from "./types.ts";

export interface Link {
  loaded: boolean;
  connection: Connection | null;
  snapshot: Snapshot | null;
  status: LinkStatus;
}

/** The cached connection, timer state and link status, kept current from extension storage. */
export function useLink(): Link {
  const [link, setLink] = useState<Link>({
    loaded: false,
    connection: null,
    snapshot: null,
    status: "disconnected",
  });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [connection, snapshot, status] = await Promise.all([
        getConnection(),
        getSnapshot(),
        getStatus(),
      ]);
      if (alive) setLink({ loaded: true, connection, snapshot, status });
    };
    void load();
    const off = onStorageChange(() => void load());
    return () => {
      alive = false;
      off();
    };
  }, []);
  return link;
}

/** Re-renders for a live countdown to `edge`: on an interval, and exactly as each second passes. */
export function useNow(intervalMs: number, edge: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      const left = edge === null ? Infinity : (((edge - Date.now()) % 1000) + 1000) % 1000;
      t = setTimeout(tick, Math.min(intervalMs, left + 1));
    };
    const tick = () => {
      setNow(Date.now());
      next();
    };
    next();
    return () => clearTimeout(t);
  }, [intervalMs, edge]);
  return now;
}

export function send<T = { ok: boolean; error?: string | null }>(message: Message): Promise<T> {
  return browser.runtime.sendMessage(message) as Promise<T>;
}
