import { Orbiting } from "@stellar/ui-tokens/orbiting";

/** Beside a heading: what stands under it is not all there yet. (It shows after a moment, and not for less.) */
export const Coming = () => (
  <span className="relative inline-block h-6 w-9 shrink-0" role="status" aria-label="Loading">
    <Orbiting />
  </span>
);
