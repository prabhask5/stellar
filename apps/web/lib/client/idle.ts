/** While the app opens (lib/opening-script.ts), nothing else is begun: the film is smooth or it is none. */
const LOOK_AGAIN_MS = 200;

/** Runs `task` once the browser is idle (or shortly after load where idle callbacks are missing). */
export function whenIdle(task: () => void, timeout = 2500): () => void {
  if (typeof window === "undefined") return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if ("film" in document.documentElement.dataset) timer = setTimeout(run, LOOK_AGAIN_MS);
    else task();
  };
  const id = window.requestIdleCallback?.(run, { timeout });
  if (id === undefined) timer = setTimeout(run, 1200);
  return () => {
    clearTimeout(timer);
    if (id !== undefined) window.cancelIdleCallback(id);
  };
}
