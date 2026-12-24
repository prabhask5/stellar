/**
 * The toolbar icon says what the timer is doing without a number: a planet when it is ready,
 * a gold ring that empties with the focus phase, the same ring in lilac for a break, and an
 * empty orbit when no planner is connected. Its colours hold on light and dark toolbars.
 */
import { browser } from "wxt/browser";
import { localEndsAt, remaining } from "./blocking.ts";
import type { LinkStatus, Snapshot } from "./types.ts";

export interface Icon {
  kind: "off" | "ready" | "focus" | "break";
  /** What is left of the phase, 0 to 1. */
  left: number;
  /** Said on hover, and to a screen reader. */
  title: string;
}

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

type Ctx = OffscreenCanvasRenderingContext2D;

/** Drawn in a square of 30 units with its middle at 0. */
export function drawIcon(ctx: Ctx, icon: Icon, size: number): void {
  ctx.setTransform(size / 30, 0, 0, size / 30, size / 2, size / 2);
  ctx.clearRect(-15, -15, 30, 30);
  const line = (color: string, width: number, path: () => void) => {
    ctx.beginPath();
    path();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const orbit = () => ctx.ellipse(0, 0, 13, 5.2, (-22 * Math.PI) / 180, 0, Math.PI * 2);
  const dot = (color: string, r: number) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  if (icon.kind === "off") {
    ctx.setLineDash([3, 3.5]);
    line("#8d87b4", 2.2, orbit);
    ctx.setLineDash([]);
    return;
  }
  if (icon.kind === "ready") {
    line("#9d8cff", 2.2, orbit);
    dot("#f6c76e", 5.6);
    return;
  }
  const color = icon.kind === "focus" ? "#f0b44c" : "#9d8cff";
  line("rgba(141, 135, 180, 0.45)", 3.4, () => ctx.arc(0, 0, 11.5, 0, Math.PI * 2));
  ctx.lineCap = "round";
  line(color, 3.4, () =>
    ctx.arc(0, 0, 11.5, -Math.PI / 2, -Math.PI / 2 + Math.max(0.01, icon.left) * Math.PI * 2),
  );
  ctx.lineCap = "butt";
  if (icon.kind === "focus") dot(color, 4);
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
