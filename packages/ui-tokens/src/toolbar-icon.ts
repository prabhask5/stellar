/**
 * The toolbar icon says what the timer is doing without a number: a planet when it is ready,
 * a gold ring that empties with the focus phase, the same ring in lilac for a break, and an
 * empty orbit when no planner is connected. Its colours hold on light and dark toolbars.
 */
export interface Icon {
  kind: "off" | "ready" | "focus" | "break";
  /** What is left of the phase, 0 to 1. */
  left: number;
  /** Said on hover, and to a screen reader. */
  title: string;
}

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Drawn in a square of 30 units with its middle at 0. */
export function drawIcon(ctx: Ctx, icon: Pick<Icon, "kind" | "left">, size: number): void {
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
