"use client";

import type { DeviceInfo } from "@stellar/shared";
import { useQueryClient } from "@tanstack/react-query";
import { type CSSProperties, useRef, useState } from "react";
import { Key } from "@/components/ui/key";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { api, ApiRequestError } from "@/lib/client/api";
import { askFirst } from "@/lib/client/ask-first";
import { keys } from "@/lib/client/cache";
import {
  type DeviceList,
  type SkyDevice,
  useDeviceList,
  useSkyDevices,
} from "@/lib/client/data/devices";
import { isAway } from "@/lib/client/data/away";
import { useMinute } from "@/lib/client/data/hooks";
import { leaveDevice, signOutHere } from "@/lib/client/sign-out";
import { useSync } from "@/lib/client/sync-store";
import { rowGoes, useWaits } from "@/lib/client/waits";
import { Note, relativeTime, Row, Rows } from "./parts";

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

/** What would be lost is counted as it is asked, and not when the page was opened. */
function unsent(): string {
  const { pending, refused, twice } = useSync.getState();
  const n = pending + refused + twice;
  if (n === 0) return "";
  return ` ${n === 1 ? "One change has" : `${n} changes have`} not been sent yet, and would be lost.`;
}

/** Where the owner is signed in: each device as its star, with when it was last seen. */
export function Devices() {
  const list = useDeviceList();
  const devices = useSkyDevices();
  const now = useMinute();
  const client = useQueryClient();
  const [said, setSaid] = useState("");
  const [waits, under] = useWaits();
  const rows = useRef<HTMLDivElement>(null);
  const leaving = waits("here") || waits("everywhere");
  const info = new Map(list.data?.data.map((d) => [d.id, d]));
  const can = list.data?.can_revoke ?? true;

  const signOut = async (device: DeviceInfo) => {
    const token = device.kind === "ios";
    const sure = await askFirst({
      question: `Sign out ${device.name}?`,
      about: token
        ? "Its token is stopped, too. It needs a new one to come back."
        : "It has to sign in again to come back.",
      verb: "Sign out",
    });
    if (!sure) return;
    try {
      await under(device.id, async () => {
        await api(`/api/v1/devices/${device.id}`, { method: "DELETE" });
        setSaid(`${device.name} is signed out.`);
        await rowGoes(rows.current?.querySelector(`[data-row="${device.id}"]`), () =>
          client.setQueryData<DeviceList>(
            keys.devices,
            (was) => was && { ...was, data: was.data.filter((d) => d.id !== device.id) },
          ),
        );
      });
    } catch (error) {
      setSaid(error instanceof ApiRequestError ? error.message : "It could not be signed out.");
    }
    void client.invalidateQueries({ queryKey: keys.devices });
    void client.invalidateQueries({ queryKey: keys.apiTokens });
  };

  const leave = async (everywhere: boolean) => {
    if (leaving) return;
    const sure = await askFirst(
      everywhere
        ? {
            question: "Sign out everywhere?",
            about: `Every device is signed out, this one too. Tokens go on working.${unsent()}`,
            verb: "Sign out",
          }
        : {
            question: "Sign out here?",
            about: `Your planner is taken off this device. It stays in your Supabase.${unsent()}`,
            verb: "Sign out",
          },
    );
    if (!sure) return;
    // It shows until the keypad is there: what is kept here is cleared first, and the server told.
    const goes = () => new Promise<never>(() => {});
    if (!everywhere) return under("here", () => signOutHere().then(goes));
    const out = await under("everywhere", async () => {
      await api("/api/v1/auth/logout-everywhere", { method: "POST" });
      await leaveDevice(true);
      return goes();
    }).catch((error: unknown) => {
      setSaid(
        error instanceof ApiRequestError && error.code !== "network"
          ? error.message
          : "Your server can’t be reached. Nothing was signed out.",
      );
    });
    return out;
  };

  return (
    <>
      <Orrery devices={devices} />
      {!list.data && !isAway(list) && <RowsSkeleton rows={2} />}
      <div ref={rows} data-testid="devices" hidden={devices.length === 0}>
        <Rows label="Devices">
          {devices.map((d) => {
            const more = info.get(d.id);
            const seen = more && relativeTime(more.last_seen_at, now || undefined);
            return (
              <Row
                key={d.id}
                item
                id={d.id}
                leading={
                  <span
                    className="sp-dot shrink-0"
                    data-away={d.online || d.current ? undefined : ""}
                    style={colour(d.star)}
                    aria-hidden="true"
                  />
                }
                name={d.name}
                about={d.current || d.online ? "Here now" : seen ? `Last seen ${seen}` : "\u00a0"}
                end={
                  d.current ? (
                    <b className="shrink-0 text-[14px] font-semibold text-success">This one</b>
                  ) : more && can ? (
                    <Key
                      small
                      waits={waits(d.id)}
                      aria-label={`Sign out: ${d.name}`}
                      onClick={() => void signOut(more)}
                    >
                      Sign out
                    </Key>
                  ) : null
                }
              />
            );
          })}
        </Rows>
      </div>
      <div className="mt-[22px] grid grid-cols-2 gap-2.5 max-[359px]:grid-cols-1">
        <Key
          waits={waits("here")}
          disabled={waits("everywhere")}
          className="!px-1.5"
          onClick={() => void leave(false)}
        >
          Sign out here
        </Key>
        <Key
          waits={waits("everywhere")}
          disabled={waits("here")}
          className="!px-1.5"
          onClick={() => void leave(true)}
        >
          Sign out everywhere
        </Key>
      </div>
      <Note live>
        {said ||
          (isAway(list)
            ? "Your server knows your devices, and it can’t be reached just now."
            : "Tokens go on working. Stop them under API tokens.")}
      </Note>
      {!can && (
        <Note>
          To sign out one device alone, your server needs a way to the database itself: its
          connection string, as <code>DATABASE_URL</code>.
        </Note>
      )}
    </>
  );
}
