"use client";

import { useRouter } from "next/navigation";
import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cx } from "@/components/ui/cx";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  PlayIcon,
  UndoIcon,
  XIcon,
} from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { exitDemo } from "@/lib/client/demo";
import { type Look, readLook, setLook } from "@/lib/client/demo-look";
import { play, SPRING } from "@/lib/client/motion";
import { OverlayView } from "./overlays";
import { open, playFilm, stopFilm } from "./film";
import { finish, show, step, stop, useStage } from "./runner";
import { GROUPS, SCENES } from "./scenes";

/**
 * The demo's own controls, over everything: that this is sample data, the way out, and the
 * list of everything there is to see. While a scene is on, they step through the list. They can
 * be dragged out of the way, or made small.
 */
export function Director() {
  const router = useRouter();
  const { scene, state, overlay, film } = useStage();
  const [listed, setListed] = useState(false);
  const [small, setSmall] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useDrag();

  useEffect(() => {
    void open((path) => router.push(path));
    return stop;
    // Once: the router is the same for as long as the page is.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    play(
      bar.current,
      [
        { opacity: 0, transform: "translateY(-14px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 420, easing: SPRING },
    );
  }, [small, film]);

  const at = scene ? SCENES.indexOf(scene) + 1 : 0;
  const choose = (next: (typeof SCENES)[number]) => {
    setListed(false);
    void show(next);
  };
  const roll = (from?: (typeof SCENES)[number]) => {
    setListed(false);
    playFilm(from);
  };

  return (
    <div data-demo-tools="">
      {overlay && <OverlayView key={scene?.id} overlay={overlay} />}
      {film ? (
        <Film scene={scene} state={state} at={at} />
      ) : (
        <div
          ref={drag.ref}
          data-demo-bar=""
          className="pointer-events-none fixed inset-x-0 z-[120] flex justify-center px-3"
          style={{ top: "max(8px, calc(var(--sat) + var(--edge)))" }}
          {...drag.on}
        >
          <div
            ref={bar}
            role="region"
            aria-label="Demo"
            data-testid="demo-banner"
            data-scene={scene?.id}
            data-state={state}
            className="pointer-events-auto max-w-full touch-none select-none rounded-[22px] border border-accent-line bg-[rgb(22,18,50)] text-footnote text-fg shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
          >
            {small ? (
              <Tool label="Show the demo's controls" onClick={() => setSmall(false)}>
                <span className="size-2.5 rounded-full bg-accent" aria-hidden="true" />
              </Tool>
            ) : scene ? (
              <>
                <div className="flex items-center gap-0.5 p-1">
                  <Tool label="Previous scene" onClick={() => step(-1)}>
                    <ChevronLeftIcon size={18} />
                  </Tool>
                  <button
                    type="button"
                    aria-expanded={listed}
                    onClick={() => setListed((o) => !o)}
                    className="h-11 min-w-0 rounded-chip px-2 text-center hover:bg-fill-hover md:min-w-[220px]"
                  >
                    <span className="block truncate font-semibold leading-[18px]">
                      {scene.name}
                    </span>
                    <span className="block text-[12px] leading-4 text-fg-2 tnum">
                      {state === "failed" ? "This one did not work" : `${at} of ${SCENES.length}`}
                    </span>
                  </button>
                  <Tool label="Next scene" onClick={() => step(1)}>
                    <ChevronRightIcon size={18} />
                  </Tool>
                  <Tool label="Play on from here" onClick={() => roll(scene)}>
                    <PlayIcon size={16} />
                  </Tool>
                  <Tool label="Again" onClick={() => void show(scene)}>
                    <UndoIcon size={18} />
                  </Tool>
                  <Tool
                    label="Hide these controls"
                    onClick={() => (setListed(false), setSmall(true))}
                  >
                    <span className="h-0.5 w-3.5 rounded-full bg-current" aria-hidden="true" />
                  </Tool>
                  <Tool label="Leave the scene" onClick={() => (setListed(false), void finish())}>
                    <XIcon size={18} />
                  </Tool>
                </div>
                {scene.note && !listed && (
                  <p className="max-w-[420px] text-balance px-4 pb-2.5 text-center leading-[18px] text-fg-2">
                    {scene.note}
                  </p>
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5 p-1 pl-4">
                <span className="mr-1.5">
                  <span className="font-semibold text-accent">Demo</span>
                  <span className="max-md:hidden"> · sample data, nothing is saved</span>
                </span>
                <button
                  type="button"
                  onClick={() => roll()}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 font-semibold text-accent-ink"
                >
                  <PlayIcon size={13} />
                  Play all
                </button>
                <button
                  type="button"
                  aria-expanded={listed}
                  onClick={() => setListed((o) => !o)}
                  className="h-9 rounded-full bg-fill-selected px-3.5 font-medium hover:bg-fill-thumb"
                >
                  Show me
                </button>
                <button
                  type="button"
                  onClick={exitDemo}
                  className="h-9 rounded-full bg-fill-selected px-3.5 font-medium hover:bg-fill-thumb"
                >
                  Exit
                </button>
                <Tool
                  label="Hide these controls"
                  onClick={() => (setListed(false), setSmall(true))}
                >
                  <span className="h-0.5 w-3.5 rounded-full bg-current" aria-hidden="true" />
                </Tool>
              </div>
            )}
            {listed && !small && <List at={scene?.id} onChoose={choose} onPlay={roll} />}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * While the scenes play by themselves: only which one it is, small and beside the title of the
 * page. A touch anywhere stops it, and brings the controls back.
 */
function Film({
  scene,
  state,
  at,
}: {
  scene: (typeof SCENES)[number] | null;
  state: string;
  at: number;
}) {
  return (
    <>
      <button
        type="button"
        aria-label="Stop here"
        onClick={stopFilm}
        className="fixed inset-0 z-[119] cursor-default"
      />
      <div
        role="region"
        aria-label="Demo"
        data-testid="demo-banner"
        data-scene={scene?.id}
        data-state={state}
        data-film=""
        className="pointer-events-none fixed right-3 z-[121] flex max-w-[62vw] flex-col items-end text-[12px] leading-4 text-fg md:inset-x-0 md:mx-auto md:w-fit md:max-w-[420px] md:items-center"
        style={{ top: "calc(var(--sat) + max(4px, var(--edge)))" }}
      >
        <p className="flex h-6 max-w-full items-center gap-1.5 rounded-full bg-[rgb(22,18,50)] px-2.5 shadow-[0_0_0_1px_var(--sp-accent-line)]">
          <span className="text-accent tnum">{at}</span>
          <span className="truncate">{scene?.name}</span>
        </p>
        {scene?.note && (
          <p
            key={scene.id}
            className="sp-film-note mt-1 text-balance rounded-[12px] bg-[rgb(22,18,50)] px-2.5 py-1.5 text-right text-fg-2 md:text-center"
          >
            {scene.note}
          </p>
        )}
      </div>
    </>
  );
}

/** The controls are always in the way of something: they go where they are dragged. */
function useDrag() {
  const ref = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });
  const from = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const on = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button === 0 && !(e.target as Element).closest("[data-still]"))
        from.current = { x: e.clientX - at.current.x, y: e.clientY - at.current.y, moved: false };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const start = from.current;
      const el = ref.current;
      if (!start || !el) return;
      const x = e.clientX - start.x;
      const y = e.clientY - start.y;
      if (!start.moved) {
        if (Math.hypot(x - at.current.x, y - at.current.y) < 7) return;
        start.moved = true;
        el.setPointerCapture(e.pointerId);
      }
      // Always enough of it on the screen to take hold of again.
      const reach = window.innerWidth / 2 - 24;
      at.current = {
        x: Math.max(-reach, Math.min(reach, x)),
        y: Math.max(0, Math.min(window.innerHeight - 72, y)),
      };
      el.style.transform = `translate(${at.current.x}px, ${at.current.y}px)`;
    },
    onPointerUp: () => {
      // The click that ends a drag comes right after this.
      setTimeout(() => (from.current = null));
    },
    onPointerCancel: () => void (from.current = null),
    onClickCapture: (e: MouseEvent) => {
      if (from.current?.moved) e.stopPropagation();
      from.current = null;
    },
  };
  return { ref, on };
}

function Tool({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-fill-hover hover:text-fg max-[400px]:w-9"
    >
      {children}
    </button>
  );
}

const LOOKS: [keyof Look, string][] = [
  ["calm", "Less motion"],
  ["flat", "No 3D graphics"],
];

/** Everything there is to see, by where it belongs. */
function List({
  at,
  onChoose,
  onPlay,
}: {
  at?: string;
  onChoose: (s: (typeof SCENES)[number]) => void;
  onPlay: (from?: (typeof SCENES)[number]) => void;
}) {
  const [wanted, setWanted] = useState("");
  const [look] = useState(readLook);
  const here = useRef<HTMLButtonElement>(null);
  useEffect(() => void here.current?.scrollIntoView({ block: "center" }), []);
  const groups = useMemo(() => {
    const words = wanted.toLowerCase().split(/\s+/).filter(Boolean);
    return GROUPS.map((g) => ({
      ...g,
      scenes: g.scenes.filter((s) =>
        words.every((w) => `${g.name} ${s.name}`.toLowerCase().includes(w)),
      ),
    })).filter((g) => g.scenes.length > 0);
  }, [wanted]);
  return (
    <div data-still="" className="w-[420px] max-w-full touch-auto border-t border-separator">
      <div className="p-3 pb-2">
        <label htmlFor="demo-find" className="sr-only">
          Find a scene
        </label>
        <input
          id="demo-find"
          type="search"
          autoComplete="off"
          value={wanted}
          onChange={(e) => setWanted(e.target.value)}
          placeholder={`Find one of ${SCENES.length}`}
          className="h-11 w-full rounded-button bg-fill-subtle px-3.5 text-[16px] text-fg outline-none placeholder:text-fg-2"
        />
      </div>
      <div
        className="max-h-[min(58dvh,520px)] overflow-y-auto overscroll-contain px-2 pb-2"
        data-testid="demo-scenes"
      >
        {groups.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <div className="sticky top-0 flex items-center justify-between bg-[rgb(22,18,50)] pl-2">
              <h2 className="text-[13px] font-semibold text-accent">{g.name}</h2>
              <Tool label={`Play on from ${g.name}`} onClick={() => onPlay(g.scenes[0])}>
                <PlayIcon size={13} />
              </Tool>
            </div>
            <ul>
              {g.scenes.map((s) => (
                <li key={s.id}>
                  <button
                    ref={s.id === at ? here : undefined}
                    type="button"
                    data-scene-id={s.id}
                    aria-current={s.id === at || undefined}
                    onClick={() => onChoose(s)}
                    className={cx(
                      "flex min-h-11 w-full items-center rounded-chip px-2 py-2 text-left text-[15px] leading-5 hover:bg-fill-hover",
                      s.id === at && "bg-fill-selected font-semibold",
                    )}
                  >
                    {s.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p className="px-2 py-4 text-fg-2">Nothing by that name.</p>}
      </div>
      <div className="flex justify-between gap-3 border-t border-separator px-4 py-2">
        {LOOKS.map(([key, name]) => (
          <span key={key} className="flex min-h-11 items-center gap-2 text-fg-2">
            {name}
            <Switch
              label={name}
              checked={look[key]}
              onChange={(on) => setLook({ ...look, [key]: on })}
            />
          </span>
        ))}
      </div>
    </div>
  );
}
