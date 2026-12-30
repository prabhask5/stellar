/**
 * A second press right after the first is for what was pressed first. What has only just appeared in
 * its place (the answer to a question nobody has read yet, or what a closing sheet has uncovered) does
 * not hear it. The same control still hears as many as there are, and whatever is typed ends the wait.
 */
const TWICE_MS = 420;
/** As far as a finger lands from where it was a moment before. */
const NEAR_PX = 28;

const CONTROL = "button, a[href], input, textarea, select, label, [role=button], [role=option]";
let first: { on: Element | null; x: number; y: number; at: number } | null = null;
/** The rest of a press whose beginning was not heard is not heard either. */
let deaf = false;

const controlOf = (target: EventTarget | null) =>
  target instanceof Element ? (target.closest(CONTROL) ?? target) : null;

function stop(event: MouseEvent): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function begins(event: PointerEvent): void {
  if (!event.isTrusted || !event.isPrimary) return;
  const near =
    first !== null &&
    performance.now() - first.at < TWICE_MS &&
    Math.abs(event.clientX - first.x) < NEAR_PX &&
    Math.abs(event.clientY - first.y) < NEAR_PX;
  const on = controlOf(event.target);
  deaf = near && on !== first?.on;
  if (deaf) stop(event);
}
function goesOn(event: MouseEvent): void {
  if (event.isTrusted && deaf) stop(event);
}
function ends(event: MouseEvent): void {
  if (!event.isTrusted) return;
  if (deaf) return stop(event);
  // (Enter and Space are clicks, too, with no place on the screen.)
  if (event.detail === 0) return;
  first = {
    on: controlOf(event.target),
    x: event.clientX,
    y: event.clientY,
    at: performance.now(),
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", begins, true);
  for (const name of ["mousedown", "pointerup", "mouseup"] as const)
    window.addEventListener(name, goesOn, true);
  window.addEventListener("click", ends, true);
  window.addEventListener("keydown", () => (first = null), true);
}

export {};
