import type { DeviceInfo } from "@stellar/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../api";
import { keys } from "../cache";
import { isDemo } from "../demo";
import { useSync } from "../sync-store";
import { useReady } from "./hooks";

export interface DeviceList {
  data: DeviceInfo[];
  can_revoke: boolean;
}

const now = () => new Date().toISOString();
/** The demo's sky has three devices in it, all invented. */
const demoDevices = (): DeviceInfo[] =>
  [
    ["This browser", "web", true],
    ["iPhone", "pwa", false],
    ["Stellar Focus in Chrome", "extension", false],
  ].map(([name, kind, current], star) => ({
    id: `demo-${star}`,
    name: name as string,
    kind: kind as DeviceInfo["kind"],
    current: current as boolean,
    star,
    last_seen_at: now(),
    created_at: now(),
    revoked_at: null,
  }));

export function useDeviceList() {
  const ready = useReady((s) => s.ready);
  return useQuery({
    queryKey: keys.devices,
    queryFn: () =>
      isDemo() ? { data: demoDevices(), can_revoke: false } : api<DeviceList>("/api/v1/devices"),
    enabled: ready,
    staleTime: 5 * 60_000,
  });
}

export interface SkyDevice {
  id: string;
  star: number;
  name: string;
  /** Connected right now, as far as this device can tell. */
  online: boolean;
  current: boolean;
}

const EMPTY: readonly SkyDevice[] = [];

/** Every device that can sign in, as a star: this one first, then the most recently seen. */
export function useSkyDevices(): readonly SkyDevice[] {
  const list = useDeviceList().data?.data;
  const online = useSync((s) => s.online);
  const here = useSync((s) => s.here);
  return useMemo(() => {
    if (!list) return EMPTY;
    const demo = isDemo();
    return list
      .filter((d) => !d.revoked_at)
      .sort((a, b) => Number(b.current ?? false) - Number(a.current ?? false))
      .map((d) => ({
        id: d.id,
        star: d.star ?? 0,
        name: d.name,
        current: d.current ?? false,
        // Without a connection this device is the only one it can vouch for.
        online: (d.current ?? false) || demo || (online && here.includes(d.id)),
      }));
  }, [list, online, here]);
}
