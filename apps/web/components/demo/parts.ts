/** What the scenes and the journeys both use. */
import { LAUNCH_MS } from "@stellar/universe/modes";
import { setUniverseState } from "@stellar/universe/state";
import { calm } from "@/lib/client/motion";
import type { Hands } from "./hands";

export const phone = () => window.innerWidth < 768;

/** A name that no phone has room for. */
export const LONG_NAME =
  "Call the insurance company and ask whether the new policy covers the bike when it is parked outside overnight";

/** A sheet is there, and has come to rest. */
export async function sheetOpen(h: Hands): Promise<void> {
  await h.find({ css: '[role="dialog"]' });
  await h.wait(650);
}

/** The installed app is opened: the still that iOS shows, and the galaxy that takes over. */
export async function launch(h: Hands): Promise<void> {
  const root = document.documentElement;
  h.show({ kind: "splash" });
  root.dataset.away = "";
  // A journey that begins with this has shown nothing of the app yet.
  delete root.dataset.chapter;
  if (!calm()) setUniverseState({ launch: true });
  try {
    await h.sky();
    await h.wait(1300);
    h.show({ kind: "splash", going: true });
    await h.wait(450);
  } finally {
    delete root.dataset.away;
    setUniverseState({ launch: false });
    h.show(null);
  }
  await h.arrive();
  await h.wait(LAUNCH_MS);
}
