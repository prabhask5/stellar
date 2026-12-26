"use client";

import { drawIcon, type Icon } from "@stellar/ui-tokens/toolbar-icon";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { InstallHint } from "@/components/shell/install-hint";
import { here } from "@/lib/client/demo";
import splash from "@/lib/splash.generated.json";
import { Extension, type ExtensionProps } from "./extension";

/** What is not a page of the app, shown over it. */
export type Overlay =
  | { kind: "splash"; going?: boolean }
  | { kind: "icons" }
  | { kind: "install" }
  | ({ kind: "extension" } & ExtensionProps);

export function OverlayView({ overlay }: { overlay: Overlay }) {
  if (overlay.kind === "splash") return <Splash {...overlay} />;
  if (overlay.kind === "icons") return <Icons />;
  if (overlay.kind === "install") return <Install />;
  return <Extension {...overlay} />;
}

/**
 * The picture iOS shows while the installed app starts. On a phone it is the one that was made
 * for this screen, or for the one most like it. A computer has none, and begins with the sky.
 */
function Splash({ going }: { going?: boolean }) {
  const { innerWidth: w, innerHeight: h } = window;
  if (w >= 768) return null;
  const like = (s: { url: string }) => {
    const [, sw, sh] = /-(\d+)x(\d+)@/.exec(s.url)!;
    return Math.abs(Number(sw) / Number(sh) - w / h) + Math.abs(Number(sw) - w) / 1e4;
  };
  const image = splash.reduce((best, s) => (like(s) < like(best) ? s : best));
  return (
    // The very file iOS is given: nothing may be made of it on the way.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={here(image.url)}
      alt="The launch picture"
      className="fixed inset-0 z-[80] size-full bg-[#070615] object-cover transition-opacity duration-500"
      style={{ opacity: going ? 0 : 1 }}
    />
  );
}

/** Where Safari on an iPhone has it: on Home, before the card. */
function Install() {
  const [place, setPlace] = useState<Element | null>(null);
  useEffect(() => {
    if (document.querySelector('[data-testid="install-hint"]')) return;
    const el = document.createElement("div");
    el.className = "contents";
    document.querySelector('[data-testid="today-card"]')?.parentElement?.before(el);
    setPlace(el);
    return () => el.remove();
  }, []);
  return place && createPortal(<InstallHint anywhere />, place);
}

const ICONS: [Pick<Icon, "kind" | "left">, string][] = [
  [{ kind: "off", left: 1 }, "Not connected"],
  [{ kind: "ready", left: 1 }, "Ready"],
  [{ kind: "focus", left: 1 }, "Focus begins"],
  [{ kind: "focus", left: 0.6 }, "Focus"],
  [{ kind: "focus", left: 0.15 }, "Almost over"],
  [{ kind: "break", left: 0.7 }, "Break"],
  [{ kind: "break", left: 0.2 }, "Break, almost over"],
];

function ToolbarIcon({ icon, size }: { icon: Pick<Icon, "kind" | "left">; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.width = canvas.height = Math.round(size * window.devicePixelRatio);
    drawIcon(ctx, icon, canvas.width);
  }, [icon, size]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-hidden="true" />;
}

/** The extension's icon in every state, on the two toolbars it has to be seen on. */
function Icons() {
  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-[#070615] px-5 pb-10 pt-28">
      <ul className="mx-auto flex max-w-[460px] flex-col gap-3" aria-label="Toolbar icons">
        {ICONS.map(([icon, name]) => (
          <li key={name} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-[15px] text-fg">{name}</span>
            {["#ffffff", "#2b2a33"].map((toolbar) => (
              <span
                key={toolbar}
                className="flex h-11 items-center gap-3 rounded-lg px-3"
                style={{ background: toolbar }}
              >
                <ToolbarIcon icon={icon} size={16} />
                <ToolbarIcon icon={icon} size={32} />
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
