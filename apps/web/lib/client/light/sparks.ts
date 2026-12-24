/** A point of light that flies in a curve, with a tail. */
import { calm } from "../motion";

type Point = readonly [x: number, y: number];

let layer: HTMLElement | null = null;

function sky(): HTMLElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement("div");
  layer.className = "sp-sparks";
  layer.setAttribute("aria-hidden", "true");
  document.body.append(layer);
  return layer;
}

export const middle = (el: Element): Point => {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
};

const TAIL = 6;
const FLIGHT = "cubic-bezier(0.45, 0.05, 0.8, 0.6)";

/** Flies from one place on the screen to another; `landed` runs when it arrives. */
export function spark(
  from: Point,
  to: Point,
  color: string,
  ms: number,
  landed?: () => void,
): void {
  if (calm()) {
    landed?.();
    return;
  }
  const mx = (from[0] + to[0]) / 2 + (to[1] - from[1]) * 0.18;
  const my = (from[1] + to[1]) / 2 - Math.abs(to[0] - from[0]) * 0.12;
  const path = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const u = 1 - t;
    const x = u * u * from[0] + 2 * u * t * mx + t * t * to[0];
    const y = u * u * from[1] + 2 * u * t * my + t * t * to[1];
    const size = t < 0.15 ? 0.4 + t * 5 : 1.15 - t * 0.75;
    return {
      transform: `translate(${x}px, ${y}px) scale(${size.toFixed(2)})`,
      opacity: t < 0.05 ? 0 : 1,
    };
  });
  const parent = sky();
  for (let i = TAIL; i >= 0; i--) {
    const dot = document.createElement("i");
    dot.style.setProperty("--sc", color);
    if (i) {
      dot.style.width = dot.style.height = `${7 - i}px`;
      dot.style.boxShadow = `0 0 8px ${color}`;
    }
    parent.append(dot);
    const flight = dot.animate(
      i ? path.map((k) => ({ ...k, opacity: k.opacity * (0.55 - i * 0.07) })) : path,
      { duration: ms, delay: i * 22, easing: FLIGHT, fill: "backwards" },
    );
    flight.onfinish = () => {
      dot.remove();
      if (!i) landed?.();
    };
  }
}
