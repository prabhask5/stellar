/** The icon in the toolbar: which one it is now, and putting it there. */
import { drawIcon, type Icon } from "@stellar/ui-tokens/toolbar-icon";
import { browser } from "wxt/browser";
import { localEndsAt, remaining } from "./blocking.ts";
import type { LinkStatus, Snapshot } from "./types.ts";

const linked = (status: LinkStatus): boolean => status === "connected" || status === "offline";

export function iconFor(snapshot: Snapshot | null, status: LinkStatus, now: number): Icon {
  if (!snapshot || !linked(status))
    return { kind: "off", left: 1, title: "Stellar Focus: connect your planner" };
  const { state } = snapshot;
  const over = state.status === "running" && (localEndsAt(snapshot) ?? 0) <= now;
  if (state.status === "idle" || state.status === "awaiting" || over)
    return { kind: "ready", left: 1, title: "Stellar Focus: ready" };
  const ms = remaining(snapshot, now);
  const total = state.phase_total_ms ?? ms;
  // In sixtieths, like the ring's own marks: finer than that cannot be seen at this size.
  const left = total > 0 ? Math.ceil(Math.min(1, ms / total) * 60) / 60 : 0;
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const rest = `${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  const name = state.phase === "focus" ? "focusing" : "on a break";
  return {
    kind: state.phase === "focus" ? "focus" : "break",
    left,
    title: `Stellar Focus: ${name}, ${state.status === "paused" ? "paused with " : ""}${rest}`,
  };
}

const SIZES = [16, 32, 48] as const;
let shown = "";

/** Puts it in the toolbar, when it is not the one that is there. */
export async function showIcon(icon: Icon): Promise<void> {
  const key = `${icon.kind}:${icon.left}:${icon.title}`;
  if (key === shown) return;
  shown = key;
  const imageData: Record<number, ImageData> = {};
  for (const size of SIZES) {
    const ctx = new OffscreenCanvas(size, size).getContext("2d");
    if (!ctx) return;
    drawIcon(ctx, icon, size);
    imageData[size] = ctx.getImageData(0, 0, size, size);
  }
  await browser.action.setTitle({ title: icon.title });
  await browser.action.setIcon({ imageData });
}
