// What stands in for the phone's keyboard while a journey writes: no page can bring up the real one by
// itself. It has nothing on its keys, takes as much of the screen, and the app is told of it the way
// the browser would, so that how a page looks with the keyboard up is seen too.
import { isWide } from "@/lib/client/wide";
import { isRushed } from "./clock";
import { quick } from "./ghost";
import { isTool } from "./tool";

const ROWS = [10, 9, 9, 3];
const TALL = 336;
let board: HTMLElement | undefined;

/** How much of the page it lies over. */
export const boardTall = () => (board ? TALL : 0);

/** The app asks this how much of the page can be seen. */
function covers(px: number): void {
  const view = window.visualViewport;
  if (!view) return;
  if (px > 0)
    Object.defineProperty(view, "height", { value: innerHeight - px, configurable: true });
  else Reflect.deleteProperty(view, "height");
  view.dispatchEvent(new Event("resize"));
}

/** Whether it came up: a computer has one of its own, and here it may be up already. */
export async function boardUp(): Promise<boolean> {
  if (isRushed() || isWide() || board?.isConnected) return false;
  if (innerHeight - (window.visualViewport?.height ?? innerHeight) > 100) return false;
  board = document.createElement("div");
  board.className = "demo-board";
  isTool(board);
  board.ariaHidden = "true";
  for (const many of ROWS) {
    const row = document.createElement("div");
    for (let i = 0; i < many; i++) row.append(document.createElement("i"));
    board.append(row);
  }
  document.body.append(board);
  // The phone pushes a page up as far as it takes. Here there has to be enough of it.
  document.body.style.paddingBottom = `${TALL}px`;
  covers(TALL);
  return true;
}

export function boardDown(): void {
  const down = board;
  if (!down) return;
  board = undefined;
  document.body.style.paddingBottom = "";
  down.dataset.down = "";
  covers(0);
  setTimeout(() => down.remove(), 320 * quick());
}

/** Its key for a letter lights up, for a moment. */
export function keyDown(letter: string): void {
  const keys = board?.querySelectorAll("i");
  if (!keys) return;
  const key = letter === " " ? keys[29] : keys[(letter.toLowerCase().charCodeAt(0) * 7) % 26];
  if (!key) return;
  key.dataset.on = "";
  setTimeout(() => delete key.dataset.on, 90 * quick());
}

/** While a journey plays: the phone's own stays down, and this one goes when no field has the cursor. */
export function minding(): () => void {
  const inField = () =>
    document.activeElement?.matches("input:not([type=file],[type=checkbox]),textarea");
  const look = () => void setTimeout(() => !inField() && boardDown());
  const quieted = new Map<HTMLElement, string>();
  const quiet = ({ target }: FocusEvent) => {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (!quieted.has(target)) quieted.set(target, target.inputMode);
    target.inputMode = "none";
  };
  // (Safari does not say that a field went out of the page with the cursor in it.)
  const watching = new MutationObserver(() => board && look());
  document.addEventListener("focusin", quiet, true);
  document.addEventListener("focusout", look);
  watching.observe(document.body, { childList: true, subtree: true });
  return () => {
    watching.disconnect();
    document.removeEventListener("focusin", quiet, true);
    document.removeEventListener("focusout", look);
    boardDown();
    // A field brings the phone's own keyboard up again.
    for (const [field, mode] of quieted) field.inputMode = mode;
  };
}
