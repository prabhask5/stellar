"use client";

import type { DeviceInfo } from "@stellar/shared";
import { useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, useState } from "react";
import { SAVE_BATTERY } from "@/components/universe/universe-bridge";
import { IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { XIcon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { api, ApiRequestError } from "@/lib/client/api";
import { keys } from "@/lib/client/cache";
import { useDeviceList, useSkyDevices } from "@/lib/client/data/devices";
import { useMinute, useSettings } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { useLocalPref } from "@/lib/client/prefs";
import { toast, toastError } from "@/lib/client/toast";
import { relativeTime } from "./parts";

const KIND: Record<DeviceInfo["kind"], string> = {
  web: "Browser",
  pwa: "Installed app",
  extension: "Browser extension",
  // `ios` is the legacy name for devices that sign in through the REST API.
  ios: "API client",
};

/** Every device that is signed in, as its star. */
function Devices() {
  const list = useDeviceList();
  const devices = useSkyDevices();
  const now = useMinute();
  const client = useQueryClient();
  const [revoking, setRevoking] = useState<DeviceInfo | null>(null);
  const info = new Map(list.data?.data.map((d) => [d.id, d]));

  const revoke = async (device: DeviceInfo) => {
    try {
      await api(`/api/v1/devices/${device.id}`, { method: "DELETE" });
      toast(`Signed out ${device.name}`, { tone: "success" });
      await client.invalidateQueries({ queryKey: keys.devices });
    } catch (err) {
      toastError(err instanceof ApiRequestError ? err.message : "Could not revoke that device.");
    }
  };

  return (
    <section
      id="devices"
      aria-labelledby="devices-title"
      className="glass wash-lilac scroll-mt-24 rounded-card px-2 pb-2.5 pt-5"
    >
      <h2 id="devices-title" className="px-3.5 pb-2 text-title3">
        Your devices
      </h2>
      <ul className="sp-ink sp-lines" aria-label="Devices" data-testid="devices">
        {devices.map((d) => {
          const more = info.get(d.id);
          return (
            <li
              key={d.id}
              className="sp-row flex min-h-[60px] items-center gap-3.5 pl-4 pr-[18px]"
              title={more && KIND[more.kind]}
            >
              <span
                className="sp-dot"
                data-bone="0.92"
                style={{ "--c": `var(--sp-star-${d.star % 8})` } as CSSProperties}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate text-fg">{d.name}</span>
              {!d.current && more && list.data?.can_revoke && (
                <IconButton
                  label={`Revoke ${d.name}`}
                  variant="plain"
                  size={32}
                  className="sp-quiet"
                  onClick={() => setRevoking(more)}
                >
                  <XIcon size={15} strokeWidth={2.2} />
                </IconButton>
              )}
              <span className="shrink-0 text-[13px] leading-[18px] text-fg-2">
                {d.current
                  ? "This one"
                  : d.online
                    ? "Now"
                    : more && relativeTime(more.last_seen_at, now || undefined)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="px-4 pb-2.5 pt-3 text-[13px] leading-[18px] text-fg-2">
        Each device is a star in the sky, in this colour. What you do on it comes from there.
        {list.data && !list.data.can_revoke && (
          <>
            {" "}
            To sign out a single device, add the Postgres connection string under Connection. “Sign
            out everywhere” always works.
          </>
        )}
      </p>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Sign out ${revoking?.name ?? "device"}?`}
        body="It will need your PIN to connect again. This can take up to an hour to reach a device that is in use right now."
        confirmLabel="Revoke"
        onConfirm={() => revoking && void revoke(revoking)}
      />
    </section>
  );
}

const CHOICES = [
  ["sky_neighbours", "Neighbouring galaxies"],
  ["sky_remote", "Play what happens on other devices"],
  ["sky_aside", "Step aside for the great events"],
] as const;

/** What the sky shows. The first three are for every device, the last for this one. */
function Sky() {
  const settings = useSettings();
  const [saving, setSaving] = useLocalPref<"1" | "0">(SAVE_BATTERY, "0");
  const row = (label: string, on: boolean, change: (on: boolean) => void, note?: string) => (
    <li key={label} className="sp-row flex min-h-[60px] items-center gap-1.5 pl-4 pr-[18px]">
      <span className="min-w-0 flex-1 text-fg" title={note}>
        {label}
      </span>
      <Switch label={label} checked={on} onChange={change} />
    </li>
  );
  return (
    <section
      id="sky"
      aria-labelledby="sky-title"
      className="glass wash-gold scroll-mt-24 rounded-card px-2 pb-2.5 pt-5"
    >
      <h2 id="sky-title" className="px-3.5 pb-2 text-title3">
        The sky
      </h2>
      <ul className="sp-ink sp-lines" data-testid="sky-settings">
        {CHOICES.map(([key, label]) =>
          row(label, settings?.[key] ?? true, (on) => updateSettings({ [key]: on })),
        )}
        {row(
          "Save battery",
          saving === "1",
          (on) => setSaving(on ? "1" : "0"),
          "Draws the lightest sky, on this device only.",
        )}
      </ul>
    </section>
  );
}

export function SkySection() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Devices />
      <Sky />
    </div>
  );
}
