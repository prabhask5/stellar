"use client";

// Demo mode: the sign at the head of the page, which says that this is the demo and leads out of it, and
// the journeys, which are all of Stellar as walks through it that go by themselves.
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Key } from "@/components/ui/key";
import { exitDemo } from "@/lib/client/demo";
import { play, SPRING } from "@/lib/client/motion";
import { usePath } from "@/lib/client/path";
import { Bar } from "./bar";
import { BrowserView } from "./extension";
import { pageCame } from "./hands";
import { ENDED, journeys, lastLeft, player } from "./player";
import { goesBy } from "./stand";
import "./demo.css";

const none = () => undefined;

export function DemoSlip() {
  const router = useRouter();
  const slip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const playing = useSyncExternalStore(player.listen, player.now, none);
  const isPlaying = playing !== undefined;

  // Before it is painted, or it would be seen in its place for a frame first.
  useLayoutEffect(() => {
    if (!isPlaying)
      play(slip.current, [{ transform: "translateY(-120px)" }, {}], {
        duration: 420,
        easing: SPRING,
      });
  }, [isPlaying]);
  // What is to happen in the frame a page comes in, before it is painted.
  const path = usePath();
  useLayoutEffect(pageCame, [path]);

  useEffect(() => {
    goesBy((to) => router.push(to));
    window.addEventListener(ENDED, show);
    if (!player.now()) player.resume();
    return () => window.removeEventListener(ENDED, show);
    // Once: the router is the same for as long as the page is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // What is typed meanwhile is not for the app: the space bar is a touch, and nothing else is anything.
  useEffect(() => {
    if (!isPlaying) return;
    const typed = (event: KeyboardEvent) => {
      if (!event.isTrusted || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as Element).closest(".demo-bar") || event.key === "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === " " && !event.repeat) player.stand(!player.now()?.held);
    };
    window.addEventListener("keydown", typed, true);
    return () => window.removeEventListener("keydown", typed, true);
  }, [isPlaying]);
  // Under a card there is only the sky.
  const card = playing?.card ?? null;
  const last = useRef(card);
  if (card) last.current = card;
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-card", card !== null);
  }, [card]);

  const close = async () => {
    await play(list.current, [{}, { opacity: 0, transform: "translateY(-14px)" }], {
      duration: 160,
      fill: "forwards",
    })?.finished.catch(() => {});
    setOpen(false);
  };
  function show(): void {
    flushSync(() => setOpen(true));
    list.current?.focus({ preventScroll: true });
    play(list.current, [{ opacity: 0, transform: "translateY(-26px)" }, {}], { duration: 260 });
  }
  const start = (journey: number, part?: number) => {
    setOpen(false);
    player.start(journey, part);
  };
  const left = open ? lastLeft() : null;
  const all = journeys();
  return (
    // (An open sheet hides everything else from who listens, but nothing that says it is live.)
    <div data-demo-tools="" aria-live="off">
      {playing?.browser && <BrowserView how={playing.browser} />}
      {open && !playing && (
        <section
          className="demo-list"
          ref={list}
          tabIndex={-1}
          aria-label="Journeys"
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Escape") void close();
          }}
        >
          <h2 className="text-title1">Journeys</h2>
          <p className="mb-3.5 mt-2 text-[15px] leading-[21px] text-fg-2">
            All of Stellar, as you would come by it. They play by themselves. Touch the page, and it
            stands still.
          </p>
          <Key main onClick={() => start(0)}>
            Play all
          </Key>
          {left && all[left.journey] && (
            <Key className="mt-2" onClick={() => start(left.journey, left.part)}>
              Go on with {left.journey + 1}, {all[left.journey]?.name}
            </Key>
          )}
          <ol className="glass mt-3.5 rounded-list px-4 py-0.5">
            {all.map(({ name, about }, i) => (
              <li key={name}>
                <button type="button" className="demo-journey" onClick={() => start(i)}>
                  <b>{i + 1}</b>
                  <span>
                    {name}
                    <small>{about}</small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {playing && (
        <>
          <button
            type="button"
            className="demo-pane"
            aria-label={playing.held ? "Go on, on the page" : "Stand still, on the page"}
            tabIndex={-1}
            onClick={() => player.stand(!playing.held)}
          >
            <span data-on={playing.held || undefined}>Touch to go on</span>
          </button>
          <div className="demo-card" data-on={card ? "" : undefined} aria-hidden={!card}>
            <h2>{last.current?.title}</h2>
            <hr />
            <p>{last.current?.about}</p>
          </div>
          <Bar playing={playing} />
        </>
      )}
      {/* (Another width is another sign: one that grew would move under a finger.) */}
      {!playing && (
        <div className="demo-slip" ref={slip} role="region" aria-label="The demo">
          <p>Demo</p>
          <button
            type="button"
            className="show"
            aria-expanded={open}
            onClick={() => (open ? void close() : show())}
          >
            {open ? "Close" : "Journeys"}
          </button>
          <button type="button" className="out" onClick={exitDemo}>
            Exit
          </button>
        </div>
      )}
    </div>
  );
}
