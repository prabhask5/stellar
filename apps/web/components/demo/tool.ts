/** Marks what is the demo's own and not the app's: it lies over everything, the lock too. */
export function isTool(el: HTMLElement): void {
  el.dataset.demoTools = "";
  el.dataset.over = "";
}
