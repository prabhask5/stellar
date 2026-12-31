"use client";

// Demo mode: everything of the demo's own. It lies over the live app and takes no room of it, and folds
// into one dot: the sign, or the bar of the journey that plays. (The journeys are all of Stellar, as walks
// through it that go by themselves.)
import { useRouter } from "next/navigation";
import {
  type SyntheticEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { play } from "@/lib/client/motion";
import { usePath } from "@/lib/client/path";
import { Bar } from "./bar";
import { BrowserView } from "./extension";
import { pageCame } from "./hands";
import { real } from "./clock";
import { left } from "./dot";
import { useBack } from "@/lib/client/back";
import { List } from "./list";
import { ENDED, player } from "./player";
import { foldSign, Sign } from "./sign";
import { goesBy } from "./stand";
import "./demo.css";

const none = () => undefined;
/** How long the app takes to go from under a card or the list, or to be back (demo.css). */
const FADE_MS = 220;

/**
 * An open sheet or window goes when something outside it is pressed or takes the keyboard. The demo
 * is not outside, but over everything: whoever stands still there finds the page as it was. (They
 * listen on the document, where React has listened from the start.)
 */
const notOutside = (event: SyntheticEvent) => event.nativeEvent.stopImmediatePropagation();

export function DemoSlip() {
  const router = useRouter();
  const list = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const playing = useSyncExternalStore(player.listen, player.now, none);
  const isPlaying = playing !== undefined;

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
  // Under a card and under the list there is only the sky. What the app is styled by is not touched for
  // longer than it takes to go, or to be back.
  const card = playing?.card ?? null;
  const last = useRef(card);
  if (card) last.current = card;
  const over = card ? "data-card" : open && !isPlaying ? "data-list" : null;
  const wasOver = useRef(over);
  useLayoutEffect(() => {
    if (wasOver.current === over) return;
    const root = document.documentElement;
    for (const name of ["data-card", "data-list"]) root.toggleAttribute(name, name === over);
    // (From a card to the list, or the other way, nothing fades.)
    const isFading = (wasOver.current === null) !== (over === null);
    wasOver.current = over;
    if (!isFading) return;
    root.toggleAttribute("data-fading", true);
    const timer = real.setTimeout(() => root.removeAttribute("data-fading"), FADE_MS + 40);
    return () => real.clearTimeout(timer);
  }, [over]);

  const close = async () => {
    await play(list.current, [{}, { opacity: 0, transform: "translateY(-14px)" }], {
      duration: 160,
      fill: "forwards",
    })?.finished.catch(() => {});
    flushSync(() => setOpen(false));
    document.querySelector<HTMLElement>(".demo-dot")?.focus({ preventScroll: true });
  };
  function show(): void {
    // Closed again, it is a dot.
    foldSign();
    left.at = undefined;
    flushSync(() => setOpen(true));
    list.current?.focus({ preventScroll: true });
    play(list.current, [{ opacity: 0, transform: "translateY(-26px)" }, {}], { duration: 260 });
  }
  useBack(open && !isPlaying, () => void close());
  // While one plays, Back is a touch like any other: it stands still, and the page stays.
  useBack(isPlaying, () => player.stand(true), true);
  const start = (journey: number, part?: number) => {
    setOpen(false);
    player.start(journey, part);
  };
  return (
    // (An open sheet hides everything else from who listens, but nothing that says it is live.)
    <div
      id="sp-demo"
      data-demo-tools=""
      data-over=""
      aria-live="off"
      onPointerDown={notOutside}
      onFocus={notOutside}
    >
      {playing?.browser && <BrowserView how={playing.browser} />}
      {open && !playing && <List ref={list} onStart={start} onClose={() => void close()} />}
      {playing && (
        <>
          <button
            type="button"
            className="demo-pane"
            aria-label={playing.held ? "Go on, on the page" : "Stand still, on the page"}
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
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
      {!open && !playing && <Sign onList={show} />}
    </div>
  );
}
