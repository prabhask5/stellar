"use client";

import { Component, type ReactNode } from "react";
import { usePath } from "@/lib/client/path";
import { withLight } from "@/lib/client/light";

const ORDER = ["/", "/tasks", "/goals", "/routines", "/focus", "/settings"];
const order = (path: string) => {
  const at = ORDER.indexOf(path);
  return at < 0 ? ORDER.length : at;
};

interface Props {
  path: string;
  children: ReactNode;
}

/**
 * Where pages change. React asks for a snapshot in the moment before it replaces the old
 * page, which is the last chance to keep a picture of it. The new page is there, whole and
 * usable, in the same frame; everything after that is light.
 */
class Theatre extends Component<Props> {
  private root: HTMLDivElement | null = null;

  private direction(from: string): number {
    return Math.sign(order(this.props.path) - order(from)) || 1;
  }

  override getSnapshotBeforeUpdate(before: Props): null {
    if (before.path !== this.props.path) document.documentElement.removeAttribute("data-first");
    if (before.path !== this.props.path)
      withLight((light) => {
        light.wake(true);
        if (this.root) light.leave(this.root, this.direction(before.path));
      });
    return null;
  }

  override componentDidMount(): void {
    // The first arrival plays once, from the stylesheet.
    setTimeout(() => {
      document.documentElement.removeAttribute("data-first");
      // The glass was measured on its way in: once more, now that it stands.
      withLight((light) => light.light());
    }, 1600);
  }

  override componentDidUpdate(before: Props): void {
    if (before.path !== this.props.path)
      withLight((light) => {
        if (this.root) light.arrive(this.root, this.direction(before.path));
      });
  }

  override render() {
    return (
      <div className="sp-app min-h-dvh" ref={(el) => void (this.root = el)}>
        {this.props.children}
      </div>
    );
  }
}

export function Stage({ children }: { children: ReactNode }) {
  const path = usePath();
  return (
    <>
      <div className="sp-veil" aria-hidden="true" data-home={path === "/" || undefined} />
      <Theatre path={path}>{children}</Theatre>
    </>
  );
}
