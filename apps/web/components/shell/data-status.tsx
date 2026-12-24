"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { withLight } from "@/lib/client/light";
import { play, SOFT } from "@/lib/client/motion";
import { useSync } from "@/lib/client/sync-store";
import { toast } from "@/lib/client/toast";

/** How often a first load that failed is tried again by itself. */
const RETRY_MS = 5000;

/**
 * App-wide word on the two things every screen can suffer from:
 *  - offline: said once as it happens and once when it is over. The sidebar keeps count of
 *    what waits; a phone, which has none, gets a quiet pill;
 *  - a first load that failed: the page keeps its shape in dust, and one card says what is
 *    going on. With cached data on screen a failed refresh stays silent; the data shown is
 *    simply a little older.
 */
export function DataStatus() {
  const client = useQueryClient();
  const online = useSync((s) => s.online);
  const pending = useSync((s) => s.pending);
  const failed = useSync((s) => s.lost);

  useEffect(() => {
    const cache = client.getQueryCache();
    const check = () =>
      useSync.setState({
        lost: cache.getAll().some((q) => q.state.status === "error" && q.state.data === undefined),
      });
    check();
    return cache.subscribe(check);
  }, [client]);

  const wasOnline = useRef(online);
  const waited = useRef(0);
  useEffect(() => {
    if (!online) waited.current = Math.max(waited.current, pending);
    if (wasOnline.current === online) return;
    wasOnline.current = online;
    const id = "connection";
    if (!online) toast("You're offline. Keep going.", { id, tone: "quiet" });
    else {
      const n = waited.current;
      waited.current = 0;
      toast(n > 0 ? `Back online. ${n} sent.` : "Back online.", { id, tone: "success" });
    }
  }, [online, pending]);

  return (
    <>
      {!online && (
        <div
          className="pointer-events-none fixed inset-x-0 z-[35] flex justify-center px-safe md:hidden"
          style={{ top: "calc(max(8px, var(--sat)) + 6px)" }}
        >
          <p
            role="status"
            data-testid="data-status"
            className="glass-strong flex min-h-8 items-center gap-2 rounded-full px-3.5 text-[13px] text-fg-2"
          >
            <span className="size-2 rounded-full bg-lilac" aria-hidden="true" />
            {pending > 0 ? `Offline, ${pending} waiting` : "Offline"}
          </p>
        </div>
      )}
      {failed && <Lost />}
    </>
  );
}

/** No answer, and nothing to show instead of it. */
function Lost() {
  const client = useQueryClient();
  const card = useRef<HTMLElement>(null);
  const [trying, setTrying] = useState(false);
  const again = useCallback(async () => {
    setTrying(true);
    await client.refetchQueries({ type: "all", predicate: (q) => q.state.data === undefined });
    setTrying(false);
  }, [client]);
  useEffect(() => {
    withLight((light) => light.burnOut());
    play(
      card.current,
      [
        { opacity: 0, transform: "translate(-50%, 30px)" },
        { opacity: 1, transform: "translate(-50%, 0)" },
      ],
      { duration: 700, easing: SOFT },
    );
    const t = setInterval(() => void again(), RETRY_MS);
    return () => clearInterval(t);
  }, [again]);
  return (
    <section
      ref={card}
      role="alert"
      data-testid="data-failed"
      className="glass wash-gold !fixed bottom-[calc(var(--bottom-clearance)-26px)] left-[calc(50%+var(--nav-w)/2)] z-[36] flex w-[min(560px,calc(100vw-32px))] -translate-x-1/2 flex-wrap items-center gap-4 rounded-[24px] px-[18px] py-4 md:bottom-9 md:max-w-[calc(100vw-var(--nav-w)-32px)] md:flex-nowrap"
    >
      <svg width="44" height="44" viewBox="-22 -22 44 44" className="shrink-0" aria-hidden="true">
        <ellipse
          rx="19"
          ry="8"
          fill="none"
          stroke="var(--sp-lilac)"
          strokeOpacity=".5"
          strokeWidth="1.5"
          strokeDasharray="1 6"
          strokeLinecap="round"
          transform="rotate(-20)"
        />
        <circle r="6" fill="var(--sp-peach)" />
      </svg>
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-semibold leading-5">Your server isn&rsquo;t answering</h2>
        <p className="text-[13px] leading-[18px] text-fg-2">
          Nothing is lost. We try again every few seconds.
        </p>
      </div>
      <Button className="max-md:w-full" disabled={trying} onClick={() => void again()}>
        Try now
      </Button>
    </section>
  );
}
