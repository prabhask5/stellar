"use client";

import { Button } from "@/components/ui/button";
import { SKY, useSkyView } from "@/components/universe/use-sky-view";
import { enterDemo, leaveForPlanner } from "@/lib/client/demo";

/**
 * The public way into the demo: the app opens on sample data that exists only in this tab, and
 * Exit leads a visitor back here. Nothing here, and nothing in demo mode, reads the owner's
 * data. The owner has a way home from here, whatever this device remembers.
 */
export function TryDemo() {
  useSkyView(SKY.lock);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-safe pb-safe pt-safe">
      <section className="glass wash-gold w-[400px] max-w-[calc(100%-32px)] rounded-[32px] px-7 pb-4 pt-8">
        <p className="eyebrow text-accent">Stellar Planner</p>
        <h1 className="mt-2 text-title1">Try the demo</h1>
        <p className="mt-3 text-subhead text-fg-2">
          Tasks, goals, routines and a focus timer, in a sky that reflects what you do. It runs on
          made-up data inside this tab: nothing is saved, nothing is sent, and reloading the page
          starts it over.
        </p>
        <Button variant="primary" size="lg" block glow className="mt-6" onClick={() => enterDemo()}>
          Open the demo
        </Button>
        <Button variant="ghost" block className="mt-2" onClick={leaveForPlanner}>
          Go to my planner
        </Button>
      </section>
    </main>
  );
}
