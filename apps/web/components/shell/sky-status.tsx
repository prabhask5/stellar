"use client";

import type { CSSProperties } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSkyDevices } from "@/lib/client/data/devices";
import { syncLabel, useSync } from "@/lib/client/sync-store";

const SHOWN = 5;

/** Your devices as their stars, and whether everything has been sent. */
export function SkyStatus() {
  const devices = useSkyDevices();
  const here = devices.filter((d) => d.online).length;
  const { tone, text } = useSync(useShallow(syncLabel));
  return (
    <p
      role="status"
      data-sync-status
      data-tone={tone}
      aria-label={here > 1 ? `${text}, ${here} devices` : text}
      className="flex h-10 items-center justify-center gap-2.5 text-[13px] text-fg-2 lg:justify-start lg:px-3"
    >
      <span className="sp-stars flex gap-[5px]" aria-hidden="true">
        {devices.slice(0, SHOWN).map((d) => (
          <i
            key={d.id}
            data-away={d.online ? undefined : ""}
            style={{ "--c": `var(--sp-star-${d.star % 8})` } as CSSProperties}
          />
        ))}
      </span>
      <span className="hidden whitespace-nowrap lg:inline">{text}</span>
    </p>
  );
}
