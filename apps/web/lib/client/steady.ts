/**
 * What the owner reads or writes does not move because another device did something. A change from
 * elsewhere is marked here as it is applied; the lists (`Slide`) then keep the first row that is in
 * sight where it was, whatever has come or gone above it.
 */
const MOMENT_MS = 400;
let until = 0;

export const markElsewhere = (): void => void (until = performance.now() + MOMENT_MS);
export const isElsewhere = (): boolean => performance.now() < until;

const WRITING = 'input:not([type="checkbox"]), textarea, [contenteditable="true"]';
/** Somebody is in the middle of the page: further down in it, or writing on it. */
export const isBusy = (): boolean =>
  window.scrollY > 60 || document.activeElement?.closest(`main ${WRITING}`) != null;
