/**
 * The way to the interface's light: the glass lit by the galaxy, sparks and waves, pages that
 * leave and arrive, and the dust shown while data loads. All of it is one lazy chunk
 * (`./light/index`), so none of it stands between the owner and the first paint. Until it is
 * here, everything works and simply does not shine.
 */
import type * as Light from "./light/index";

export type { Light };

let ready: typeof Light | null = null;
let loading: Promise<typeof Light> | null = null;

export function loadLight(): Promise<typeof Light> {
  return (loading ??= import("./light/index").then(
    (m) => (ready = m),
    (err: unknown) => {
      loading = null; // a failed download can be tried again
      throw err;
    },
  ));
}

/** Runs `then` with the light if it is here already; a moment that has passed is not replayed. */
export function withLight(then: (light: typeof Light) => void): void {
  if (ready) then(ready);
}
