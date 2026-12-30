// The app at the beginning of a journey: everything that was open is closed, whatever went wrong is
// well again, the data is fresh, and the page is the one it begins at. It is done under a card, and the
// page itself stays, so there is nothing to load and nothing blinks.
import { useAsked, answerAsked } from "@/lib/client/ask-first";
import { begin, change, reset, seed, type World } from "@/lib/client/demo-server";
import { here } from "@/lib/client/demo";
import { letGo, readKept } from "@/lib/client/kept";
import { forgetLock } from "@/lib/client/lock";
import { useMessages } from "@/lib/client/messages";
import { demoWindow } from "@/lib/client/passkey";
import { forgetPlayed, HOME_KEY, writePref } from "@/lib/client/prefs";
import { useSync } from "@/lib/client/sync-store";
import { useUi } from "@/lib/client/ui-store";
import { real } from "./clock";

let push: (path: string) => void = () => {};
/** The router of the page the demo's controls are on. */
export const goesBy = (router: (path: string) => void): void => void (push = router);
export const goTo = (path: string): void => push(path);

const tick = (ms = 4) => new Promise<void>((done) => real.setTimeout(done, ms));

/** How everything is on a good day. */
export function well(): void {
  if (useAsked.getState().asked) answerAsked(false);
  demoWindow.asks = () => Promise.resolve(true);
  for (const { id } of [...readKept()]) letGo(id);
  forgetPlayed();
  // A journey says it where it is about it, and not in between.
  writePref(HOME_KEY, "1");
  forgetLock();
  delete document.documentElement.dataset.locked;
  delete document.documentElement.dataset.away;
  useUi.setState({ locked: false, commandOpen: false, openRow: null, lingering: new Set() });
  useSync.setState({
    online: true,
    signal: true,
    signedOut: false,
    pending: 0,
    waiting: new Set(),
    syncing: false,
    realtime: "connected",
    devices: 3,
    fresh: false,
    lost: false,
  });
  useMessages.setState({ waiting: [] });
}

/** Stopped in the middle, it is a good day from here on; what was done stays as it is. */
export function wellAgain(): void {
  demoWindow.asks = () => Promise.resolve(true);
  change({
    tables: "here",
    trickle: 0,
    ms: 260,
    silent: false,
    keys: "right",
    connection: "good",
    migrate: "works",
    verified: true,
  });
  const { lost, signedOut, online } = useSync.getState();
  if (lost) seed();
  if (signedOut || !online)
    useSync.setState({
      signedOut: false,
      online: true,
      signal: true,
      pending: 0,
      waiting: new Set(),
    });
}

export interface Beginning {
  at: string;
  world?: Partial<World>;
  /** Nothing is stored on this device: it flies home. */
  fresh?: boolean;
}

export async function stand({ at, world, fresh }: Beginning, isLast: () => boolean): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  begin();
  well();
  reset(world);
  seed();
  const to = new URL(here(at), window.location.href);
  const address = to.pathname + to.search + to.hash;
  if (window.location.pathname + window.location.search + window.location.hash !== address) {
    push(address);
    const isThere = () =>
      window.location.pathname === to.pathname && window.location.hash === to.hash;
    for (let i = 0; i < 1500 && isLast() && !isThere(); i++) await tick();
  }
  // Every page and sheet is made anew: what one had typed into them, or opened, was of the last one.
  useUi.setState((s) => ({ take: s.take + 1 }));
  if (fresh) useSync.setState({ fresh: true });
  window.scrollTo({ top: 0, behavior: "instant" });
  // Whether notifications are on is asked again when the app is looked at again.
  document.dispatchEvent(new Event("visibilitychange"));
  // What was closed says goodbye on its way out.
  await tick(24);
  useMessages.setState({ waiting: [] });
}
