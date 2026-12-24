import { createUniverseHost, type UniverseHost } from "@stellar/universe/host";
import { viewAt } from "@stellar/universe/modes";
import { type RefObject, useEffect, useRef, useState } from "react";
import { browser } from "wxt/browser";

/**
 * The planner's galaxy behind a page of the extension, with `behind` (the ring) at its heart.
 * It is drawn by the same engine as in the app. Until it is there, and where there is no
 * WebGL, the still sky of the page stays.
 */
export function Sky({ behind }: { behind: RefObject<HTMLElement | null> }) {
  const container = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const view = (ms = 0) => {
      const r = behind.current?.getBoundingClientRect();
      const x = r ? (r.left + r.width / 2) / window.innerWidth : 0.5;
      const y = r ? (r.top + r.height / 2) / window.innerHeight : 0.4;
      const fill = window.innerWidth < 768 ? 1.9 : 1.15;
      return viewAt("focus", x, y, { ms, fill, exposure: 0.8, pitch: 0.34 });
    };
    let host: UniverseHost | null = createUniverseHost({
      container: el,
      workerUrl: browser.runtime.getURL("/universe-worker.js" as "/blocked.html"),
      page: view(),
      setting: "auto",
      focusing: true,
      devices: [],
      surroundings: true,
      onReady: () => setDrawn(true),
      onFailed: () => setDrawn(false),
    });
    const onResize = () => host?.setPage(view());
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      host?.destroy();
      host = null;
    };
  }, [behind]);

  return (
    <div
      ref={container}
      className="galaxy"
      data-testid="galaxy"
      data-drawn={drawn || undefined}
      aria-hidden="true"
    />
  );
}
