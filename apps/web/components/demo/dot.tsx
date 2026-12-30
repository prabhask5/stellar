import type { Ref } from "react";
import type { Box } from "./line";

/**
 * What is left of everything of the demo's when it is folded: one dot in the page's side margin, with
 * nothing under it. What takes a finger for it is as wide as that margin, and taller. The dot itself is
 * drawn by what folds into it (sign.tsx, bar.tsx); this says where, and how large it is.
 */
export function Dot({
  name,
  isThere,
  onPress,
  ref,
}: {
  name: string;
  isThere: boolean;
  /** `byKey`: by whoever uses the keyboard, and goes on where that is. */
  onPress: (byKey: boolean) => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      className="demo-dot"
      aria-label={name}
      inert={!isThere}
      onClick={(event) => onPress(event.detail === 0)}
      // The cursor stays in the field it is in, and a phone's keyboard up.
      onMouseDown={(event) => event.preventDefault()}
      ref={ref}
    >
      <i />
    </button>
  );
}

/** Where a part of what floats is, on the screen that `root` is as large as. */
export function placeOf(root: Element, selector: string): Box {
  const from = root.getBoundingClientRect();
  const el = root.querySelector<HTMLElement>(selector) as HTMLElement;
  // As it is laid out: on its way it is drawn somewhere else.
  const was = el.style.transform;
  el.style.transform = "";
  const { left, top, width, height } = el.getBoundingClientRect();
  el.style.transform = was;
  return { x: left - from.left, y: top - from.top, w: width, h: height };
}

/** What was open when it was taken away: whatever comes next folds from there. */
export const left: { at?: Box | undefined } = {};
