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
  const [card, setCard] = useState(failed);
  if (failed && !card) setCard(true);

  useEffect(() => {
    const cache = client.getQueryCache();
    const check = () => {
      const before = useSync.getState().lost;
      const lost = cache.getAll().some(({ state }) => {
        if (state.data !== undefined) return false;
        // Asked again, it is not back yet: the card stays until there is an answer.
        return state.status === "error" || (before && state.errorUpdateCount > 0);
      });
      if (lost !== before) useSync.setState({ lost });
    };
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
          style={{ top: "calc(var(--bar-h) - 38px)" }}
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
      {card && <Lost over={!failed} onGone={() => setCard(false)} />}
    </>
  );
}

/** A try is seen for at least this long, or the button would only blink. */
const TRY_MS = 700;

/**
 * No answer, and nothing to show instead of it. It comes up once, stays where it is however
 * often it tries, and sinks when there is an answer.
 */
function Lost({ over, onGone }: { over: boolean; onGone: () => void }) {
  const client = useQueryClient();
  const card = useRef<HTMLElement>(null);
  const [trying, setTrying] = useState(false);
  const again = useCallback(async () => {
    setTrying(true);
    await Promise.all([
      client.refetchQueries({ type: "all", predicate: (q) => q.state.data === undefined }),
      new Promise((r) => setTimeout(r, TRY_MS)),
    ]);
    setTrying(false);
  }, [client]);
  useEffect(() => {
    withLight((light) => light.burnOut());
    // Only up: where it stands from side to side is another property (`translate`).
    play(
      card.current,
      [
        { opacity: 0, transform: "translateY(40px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 620, easing: SOFT },
    );
    const t = setInterval(() => void again(), RETRY_MS);
    return () => clearInterval(t);
  }, [again]);
  const gone = useRef(onGone);
  useEffect(() => void (gone.current = onGone));
  useEffect(() => {
    if (!over) return;
    const sink = play(
      card.current,
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: "translateY(40px)" },
      ],
      { duration: 320, easing: "cubic-bezier(0.4, 0, 0.8, 0.4)", fill: "forwards" },
    );
    const t = setTimeout(() => gone.current(), sink ? 320 : 0);
    // Lost again on its way out: it stays after all.
    return () => {
      clearTimeout(t);
      sink?.cancel();
    };
  }, [over]);
  return (
    <section
      ref={card}
      role="alert"
      inert={over}
      data-testid="data-failed"
      className="glass wash-gold !fixed bottom-[calc(var(--bottom-clearance)-26px)] left-[calc(50%+var(--nav-w)/2)] z-[36] flex w-[min(480px,calc(100vw-32px))] -translate-x-1/2 items-center gap-3 rounded-[24px] py-3 pl-3.5 pr-3 md:bottom-9 md:max-w-[calc(100vw-var(--nav-w)-32px)]"
    >
      <svg
        width="40"
        height="40"
        viewBox="-20 -20 40 40"
        className="sp-seek shrink-0"
        data-trying={trying || undefined}
        aria-hidden="true"
      >
        <circle r="6" fill="var(--sp-peach)" />
        <g transform="rotate(-20) scale(1 0.44)">
          <circle
            r="17"
            fill="none"
            stroke="var(--sp-lilac)"
            strokeOpacity=".55"
            strokeWidth="1.8"
            strokeDasharray="1 5.68"
            strokeLinecap="round"
          />
        </g>
      </svg>
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-semibold leading-5">Your server isn&rsquo;t answering</h2>
        <p className="text-[13px] leading-[18px] text-fg-2">
          Nothing is lost. It keeps trying by itself.
        </p>
      </div>
      <Button className="shrink-0" disabled={trying} onClick={() => void again()}>
        Try now
      </Button>
    </section>
  );
}
