"use client";

import { Component, type ReactNode } from "react";
import { calm, play, SOFT } from "@/lib/client/motion";

interface Props {
  /** Changes when something was added, removed or moved. Between changes nothing is measured. */
  order: string;
  children: ReactNode;
}

type Places = Map<string, DOMRect>;

/**
 * Rows, groups and tiles slide to their new places when the order of things changes. Whatever
 * is marked with `data-flip` is measured just before React changes the page and just after;
 * only what is near the screen is moved.
 */
export class Slide extends Component<Props> {
  private root: HTMLDivElement | null = null;

  private near(): [HTMLElement, DOMRect][] {
    const out: [HTMLElement, DOMRect][] = [];
    const end = window.innerHeight + 200;
    for (const el of this.root?.querySelectorAll<HTMLElement>("[data-flip]") ?? []) {
      const r = el.getBoundingClientRect();
      if (r.bottom > -200 && r.top < end) out.push([el, r]);
      else if (r.top > end * 2) break; // the rest of a long list is further down still
    }
    return out;
  }

  override getSnapshotBeforeUpdate(before: Props): Places | null {
    if (before.order === this.props.order || calm() || document.hidden) return null;
    // The first rows of a page that was waiting are revealed by light, not slid.
    if (this.root?.closest("[data-waiting]")) return null;
    return new Map(this.near().map(([el, r]) => [el.dataset.flip!, r]));
  }

  override componentDidUpdate(_: Props, __: unknown, old: Places | null): void {
    if (!old) return;
    const now = this.near();
    const parents = new Map(now.map(([el, r]) => [el, r]));
    for (const [el, r] of now) {
      const was = old.get(el.dataset.flip!);
      if (!was) {
        play(
          el,
          [
            { opacity: 0, transform: "scale(0.97)", filter: "blur(6px)" },
            { opacity: 1, transform: "none", filter: "none" },
          ],
          { duration: 520, fill: "backwards" },
        );
        continue;
      }
      // A row inside a group that moves is carried by it: only its own share is left.
      const group = el.parentElement?.closest<HTMLElement>("[data-flip]");
      const groupNow = group && parents.get(group);
      const groupWas = group && old.get(group.dataset.flip!);
      const carried = groupNow && groupWas ? groupWas.top - groupNow.top : 0;
      const carriedX = groupNow && groupWas ? groupWas.left - groupNow.left : 0;
      const dy = was.top - r.top - carried;
      const dx = was.left - r.left - carriedX;
      if (Math.abs(dy) < 1 && Math.abs(dx) < 1) continue;
      play(el, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 640,
        easing: SOFT,
      });
    }
  }

  override render() {
    return <div ref={(el) => void (this.root = el)}>{this.props.children}</div>;
  }
}
