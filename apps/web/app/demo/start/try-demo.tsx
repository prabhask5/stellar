"use client";

import { Button } from "@/components/ui/button";
import { enterDemo } from "@/lib/client/demo";

/**
 * The public way into the demo: the app opens on sample data that exists only in this tab, and
 * Exit leads back here. Nothing here, and nothing in demo mode, reads the owner's data.
 */
export function TryDemo() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col justify-center gap-6 px-6 py-10">
      <div>
        <p className="eyebrow text-accent">Stellar Planner</p>
        <h1 className="mt-2 text-title1">Try the demo</h1>
        <p className="mt-3 text-subhead text-fg-2">
          Tasks, goals, routines and a focus timer, in a sky that reflects what you do. The demo
          runs on made-up data inside this browser tab: nothing is saved, nothing is sent, and
          reloading the page starts it over.
        </p>
      </div>
      <Button variant="primary" size="lg" block glow onClick={() => enterDemo()}>
        Open the demo
      </Button>
      <p className="text-footnote text-fg-2">
        This is a personal instance. Its owner&apos;s data is behind a PIN and is never part of the
        demo.
      </p>
    </main>
  );
}
