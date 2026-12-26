"use client";

import type { DeviceInfo } from "@stellar/shared";
import { useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, useState } from "react";
import { IconButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { CodeIcon, LaptopIcon, PhoneIcon, PuzzleIcon, XIcon } from "@/components/ui/icons";
import { api, ApiRequestError } from "@/lib/client/api";
import { keys } from "@/lib/client/cache";
import { type SkyDevice, useDeviceList, useSkyDevices } from "@/lib/client/data/devices";
import { useMinute } from "@/lib/client/data/hooks";
import { toast, toastError } from "@/lib/client/toast";
import { relativeTime, Section } from "./parts";

const KIND: Record<DeviceInfo["kind"], string> = {
  web: "Browser",
  pwa: "Installed app",
  extension: "Browser extension",
  // `ios` is the legacy name for devices that sign in through the REST API.
  ios: "API client",
};

function iconOf(name: string, kind?: DeviceInfo["kind"]) {
  if (kind === "extension") return PuzzleIcon;
  if (/iphone|ipad|android|phone/i.test(name)) return PhoneIcon;
  return kind === "ios" ? CodeIcon : LaptopIcon;
}

const colour = (star: number) => ({ "--c": `var(--sp-star-${star % 8})` }) as CSSProperties;

/** The three orbits of the picture: half their width and height, seen at the galaxy's own tilt. */
const ORBITS = [
  [58, 17],
  [102, 30],
  [148, 43],
] as const;
const TILT = (-9 * Math.PI) / 180;
const MIDDLE = [171, 71] as const;

/** Where the `i`th of `n` stands: all of them well apart, whoever is on which orbit. */
function place(i: number, n: number): { x: number; y: number; near: number } {
  const [rx, ry] = ORBITS[(i + 1) % ORBITS.length]!;
  const at = (i / n) * 2 * Math.PI + 0.55;
  const [x, y] = [rx * Math.cos(at), ry * Math.sin(at)];
  return {
    x: MIDDLE[0] + x * Math.cos(TILT) - y * Math.sin(TILT),
    y: MIDDLE[1] + x * Math.sin(TILT) + y * Math.cos(TILT),
    near: 1 + 0.22 * Math.sin(at),
  };
}

/** The devices as they stand in the sky: those that are here are lit, this one has a ring. */
function Orrery({ devices }: { devices: readonly SkyDevice[] }) {
  return (
    <svg
      viewBox="0 0 342 142"
      aria-hidden="true"
      data-bone="none"
      data-testid="devices-sky"
      className="sp-orrery mx-auto block w-full max-w-[420px]"
    >
      <defs>
        <radialGradient id="sp-orrery-core">
          <stop offset="0" stopColor="#fff6e2" />
          <stop offset="0.16" stopColor="#ffdf9e" stopOpacity="0.95" />
          <stop offset="0.42" stopColor="#f6c76e" stopOpacity="0.32" />
          <stop offset="1" stopColor="#b9adff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform={`rotate(-9 ${MIDDLE.join(" ")})`}>
        <ellipse
          cx={MIDDLE[0]}
          cy={MIDDLE[1]}
          rx="84"
          ry="34"
          fill="url(#sp-orrery-core)"
          className="sp-orrery__core"
        />
        {ORBITS.map(([rx, ry], i) => (
          <ellipse
            key={rx}
            cx={MIDDLE[0]}
            cy={MIDDLE[1]}
            rx={rx}
            ry={ry}
            fill="none"
            stroke="#c4b8ff"
            strokeOpacity={0.3 - i * 0.07}
            strokeDasharray={i === 1 ? "1 5" : undefined}
            strokeLinecap="round"
          />
        ))}
      </g>
      {[...devices]
        .sort((a, b) => a.star - b.star)
        .map((d, i, all) => {
          const { x, y, near } = place(i, all.length);
          const r = (d.current ? 5 : d.online ? 4 : 2.6) * near;
          return (
            <g
              key={d.id}
              className="sp-orrery__star"
              data-online={d.online || undefined}
              style={{ ...colour(d.star), "--i": d.star % 8 } as CSSProperties}
            >
              {d.online && (
                <>
                  <radialGradient id={`sp-orrery-${d.star % 8}`}>
                    <stop offset="0.1" className="sp-orrery__near" />
                    <stop offset="1" className="sp-orrery__far" />
                  </radialGradient>
                  <circle
                    cx={x}
                    cy={y}
                    r={r * 4.4}
                    fill={`url(#sp-orrery-${d.star % 8})`}
                    className="sp-orrery__glow"
                  />
                </>
              )}
              {d.current && <circle cx={x} cy={y} r={r + 5} className="sp-orrery__ring" />}
              <circle cx={x} cy={y} r={r} className="sp-orrery__body" />
            </g>
          );
        })}
    </svg>
  );
}

/** Every device that is signed in, as its star. */
export function DevicesSection() {
  const list = useDeviceList();
  const devices = useSkyDevices();
  const now = useMinute();
  const client = useQueryClient();
  const [revoking, setRevoking] = useState<DeviceInfo | null>(null);
  const info = new Map(list.data?.data.map((d) => [d.id, d]));
  const can = list.data?.can_revoke ?? false;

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
    <Section id="devices" title="Your devices">
      <div className="glass wash-lilac rounded-card px-2 pb-2.5 pt-3">
        <Orrery devices={devices} />
        <ul className="sp-ink sp-lines mt-1" aria-label="Devices" data-testid="devices">
          {devices.map((d) => {
            const more = info.get(d.id);
            const Icon = iconOf(d.name, more?.kind);
            const seen = more && relativeTime(more.last_seen_at, now || undefined);
            const state = d.current
              ? "This one"
              : d.online
                ? "Here now"
                : seen && `Seen ${lower(seen)}`;
            // "Firefox extension" has said what it is.
            const kind = more && !(more.kind === "extension" && /extension/i.test(d.name));
            return (
              <li
                key={d.id}
                className="sp-row flex min-h-[68px] items-center gap-3.5 py-2 pl-3 pr-1.5"
                data-online={d.online || undefined}
              >
                <span
                  className="sp-orb"
                  data-bone="0.92"
                  data-online={d.online || undefined}
                  style={colour(d.star)}
                  aria-hidden="true"
                >
                  <Icon size={20} strokeWidth={1.7} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 font-medium text-fg">{d.name}</span>
                  <span className="mt-0.5 block text-[13px] leading-[18px] text-fg-2">
                    <span className={d.online ? "sp-here" : undefined} style={colour(d.star)}>
                      {state}
                    </span>
                    {kind && ` · ${KIND[more.kind]}`}
                  </span>
                </span>
                {/* Always as wide, so that all of them stand under one another. */}
                <span className="flex size-11 shrink-0 items-center justify-center">
                  {!d.current && more && can && (
                    <IconButton
                      label={`Revoke ${d.name}`}
                      variant="plain"
                      className="sp-quiet"
                      onClick={() => setRevoking(more)}
                    >
                      <XIcon size={16} strokeWidth={2.2} />
                    </IconButton>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="px-3.5 pb-2 pt-3 text-[13px] leading-[18px] text-fg-2">
          Each device is a star in the sky, in this colour. What you do on it comes from there.
          {list.data && !can && (
            <>
              {" "}
              To sign out a single device, add the Postgres connection string under Connection.
              “Sign out everywhere” always works.
            </>
          )}
        </p>
      </div>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={`Sign out ${revoking?.name ?? "device"}?`}
        body="It will need your PIN to connect again. This can take up to an hour to reach a device that is in use right now."
        confirmLabel="Revoke"
        onConfirm={() => revoking && void revoke(revoking)}
      />
    </Section>
  );
}

/** In the middle of a line; a month keeps its capital. */
const lower = (when: string) => when.replace(/^(Just|Yesterday)/, (w) => w.toLowerCase());
