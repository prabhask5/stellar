/** The motion everything shares: three curves, and one way to play an animation. */

export const OUT = "cubic-bezier(0.2, 0.85, 0.25, 1)";

// Springs are `linear()` curves. A browser without them gets the plain curve instead: an
// unknown easing makes `animate()` throw.
const springs =
  typeof CSS !== "undefined" && CSS.supports("animation-timing-function", "linear(0, 0.5 20%, 1)");

/** A tap answered: quick, with a little overshoot. */
export const SPRING = springs
  ? "linear(0,.009,.035 2.1%,.141 4.4%,.723 12.9%,.938 16.7%,1.017 19.4%,1.067 22.6%,1.077 25.6%,1.061 30.1%,1.01 39.3%,.995 46.1%,.998 60%,1)"
  : OUT;
/** Something large coming to rest. */
export const SOFT = springs
  ? "linear(0,.02 3%,.27 12%,.58 21%,.82 31%,.95 41%,1.012 52%,1.018 60%,1.006 76%,1)"
  : OUT;

/** The owner asked for less motion: loops stop and what moved becomes a fade. */
export const calm = (): boolean =>
  typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Plays keyframes on an element, or nothing when the owner prefers less motion. */
export function play(
  el: Element | null | undefined,
  frames: Keyframe[],
  options: number | KeyframeAnimationOptions,
): Animation | null {
  if (!el || calm()) return null;
  return el.animate(
    frames,
    typeof options === "number" ? { duration: options, easing: OUT } : { easing: OUT, ...options },
  );
}
