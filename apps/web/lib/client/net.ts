import { isDemo } from "./demo";
import { isRefraining, sendNow } from "./outbox";
import { catchUp, knownFrom } from "./realtime";
import { serverNow } from "./session";
import { isNetworkError } from "./supabase";
import { useSync } from "./sync-store";

/** While all is well, how often the open app asks whether something is new. */
const EVERY_MS = 30_000;
/** While the server does not answer: after this, doubling, up to the same half a minute. */
const FIRST_MS = 1000;

/**
 * The net under the live updates. They are a hint and no promise, so an app that is on the screen
 * also asks for what is new, every half a minute; and when the server does not answer it goes on
 * asking, sooner at first, so that it is known the moment it is back. Returns how to stop, and `now`.
 */
export function startNet(): { stop: () => void; now: () => void } {
  if (isDemo()) return { stop: () => {}, now: () => {} };
  let timer: ReturnType<typeof setTimeout> | null = null;
  let delay = FIRST_MS;
  let asking = false;
  let over = false;
  knownFrom(serverNow() - 5000);

  const plan = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = over ? null : setTimeout(() => void look(), ms);
  };
  const look = async (): Promise<void> => {
    const { signal, signedOut, online } = useSync.getState();
    // Out of sight, with no signal or signed out there is nothing to ask; each of them says when.
    if (asking || document.visibilityState !== "visible" || !signal || signedOut)
      return plan(EVERY_MS);
    asking = true;
    try {
      await catchUp();
      delay = FIRST_MS;
      if (!online && !isRefraining()) {
        useSync.setState({ online: true });
        sendNow();
      }
    } catch (error) {
      if (isNetworkError(error)) useSync.setState({ online: false });
    }
    asking = false;
    if (useSync.getState().online) return plan(EVERY_MS);
    plan(delay);
    delay = Math.min(delay * 2, EVERY_MS);
  };
  const now = () => {
    delay = FIRST_MS;
    void look();
  };
  const off = useSync.subscribe((is, was) => {
    if (was.online && !is.online && is.signal) plan(FIRST_MS);
  });
  plan(EVERY_MS);
  return {
    now,
    stop: () => {
      over = true;
      off();
      if (timer) clearTimeout(timer);
    },
  };
}
