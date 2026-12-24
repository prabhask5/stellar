/**
 * The frosted glass. What lies behind the interface's cards is blurred here, once for all of
 * them, from a small copy of the finished sky. The browser's own `backdrop-filter` does it card
 * by card and for the whole screen's worth of pixels each time, in every frame the sky moves.
 *
 * This file only knows where the panes are and how frosted each is; the engine draws them.
 */

/** Numbers for each pane in a message: x, y, width, height, radius, kind, delay (ms). */
export const PANE_STRIDE = 7;
export const MAX_PANES = 28;
/** Kinds: a card that scrolls with the page, or something that stays (the navigation). */
export const SCROLLS = 0;
export const STAYS = 1;

const COMES_MS = 260;
const GOES_MS = 320;
/** Two places this close are the same. */
const SAME = 4;
/** A pane pushed along by what grows above it is still that pane, this far from where it was. */
const PUSHED = 160;

export interface Pane {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  kind: number;
  /** 0 clear … 1 frosted. */
  level: number;
  wait: number;
  going: boolean;
}

/** How far a pane is from a place, if it can be the one that stands there now; else Infinity. */
function apart(p: Pane, x: number, y: number, width: number, height: number): number {
  if (Math.abs(p.x - x) >= SAME || Math.abs(p.width - width) >= SAME) return Infinity;
  const [moved, grown] = [Math.abs(p.y - y), Math.abs(p.height - height)];
  // It grew where it stands, or it is as it was and something moved it.
  return moved < SAME || (grown < SAME && moved < PUSHED) ? moved + grown : Infinity;
}

export class Frost {
  readonly panes: Pane[] = [];
  private scroll = 0;

  /** Where the panes are now, at a page scrolled by `scroll`. `atOnce`: they were frosted already. */
  set(data: Float32Array, scroll: number, atOnce: boolean): void {
    this.scrollTo(scroll);
    const left = new Set(this.panes);
    const fresh: Pane[] = [];
    for (let i = 0; i + PANE_STRIDE <= data.length; i += PANE_STRIDE) {
      const [x, y, width, height, radius, kind, wait] = data.subarray(
        i,
        i + PANE_STRIDE,
      ) as unknown as [number, number, number, number, number, number, number];
      let known: Pane | null = null;
      let least = Infinity;
      for (const p of left) {
        const far = apart(p, x, y, width, height);
        if (far < least) [known, least] = [p, far];
      }
      const at = { x, y, width, height, radius, kind, going: false };
      if (known) {
        left.delete(known);
        Object.assign(known, at);
      } else fresh.push({ ...at, level: atOnce ? 1 : 0, wait: atOnce ? 0 : wait });
    }
    for (const p of left) p.going = true;
    for (const p of fresh) if (this.panes.length < MAX_PANES || this.makeRoom()) this.panes.push(p);
  }

  /** What is on its way out goes at once if its place is needed, the faintest first. */
  private makeRoom(): boolean {
    let faint = -1;
    this.panes.forEach((p, i) => {
      if (p.going && (faint < 0 || p.level < this.panes[faint]!.level)) faint = i;
    });
    if (faint >= 0) this.panes.splice(faint, 1);
    return faint >= 0;
  }

  scrollTo(scroll: number): void {
    const by = scroll - this.scroll;
    this.scroll = scroll;
    if (by) for (const p of this.panes) if (p.kind === SCROLLS) p.y -= by;
  }

  /** Moves the frost on by `ms`. True while something is still changing. */
  step(ms: number): boolean {
    let changing = false;
    for (let i = this.panes.length - 1; i >= 0; i--) {
      const p = this.panes[i]!;
      if (p.going) {
        p.level -= ms / GOES_MS;
        if (p.level <= 0) this.panes.splice(i, 1);
        changing = true;
      } else if (p.level < 1) {
        if (p.wait > 0) p.wait -= ms;
        else p.level = Math.min(1, p.level + ms / COMES_MS);
        changing = true;
      }
    }
    return changing;
  }
}
