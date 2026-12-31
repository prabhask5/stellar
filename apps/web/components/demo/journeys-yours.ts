import { keys } from "@/lib/client/cache";
import { DEMO_PASSCODE } from "@/lib/client/demo-server";
import { stampSeen } from "@/lib/client/lock";
import { useUi } from "@/lib/client/ui-store";
import {
  answer,
  choose,
  goBack,
  gone,
  lookAt,
  nothing,
  openPage,
  says,
  sheetOpen,
  there,
} from "./about";
import type { Hands, Journey } from "./journeys";

const looked = () => document.dispatchEvent(new Event("visibilitychange"));

export const settings: Journey = {
  name: "Making it yours",
  about: "The look of the sky, your days, notifications, and everything as one file.",
  at: "/settings",
  world: { push: "off", ms: 420 },
  moments: [
    {
      part: "The list",
      says: "Everything that can be set.",
      does: (h) => h.read(),
      hold: 700,
    },
    {
      part: "The sky",
      says: "Alone, or with its neighbours.",
      does: async (h) => {
        await openPage(h, "The sky");
        for (const name of ["Neighbouring galaxies", "Neighbouring galaxies"]) {
          await h.tap(name);
          await h.wait(1500);
        }
      },
      hold: 500,
    },
    {
      says: "Richer, or lighter for an old phone.",
      does: async (h) => {
        await h.tap("Balanced");
        await h.wait(1700);
        await h.tap("Auto");
        await h.wait(1200);
        await goBack(h);
      },
      hold: 400,
    },
    {
      part: "Your days",
      says: "Where they begin, and with which one a week does.",
      does: async (h) => {
        await openPage(h, "General");
        await h.tap("Sun");
        await h.wait(1100);
        await h.tap("Mon");
        await h.wait(900);
        await goBack(h);
      },
      hold: 400,
    },
    {
      part: "Notifications",
      says: "Off, until you want them.",
      does: async (h) => {
        await openPage(h, "Notifications");
        await h.wait(1100);
        await h.tap("Notifications on this device");
      },
      hold: 1900,
    },
    {
      says: "A test. It arrives.",
      does: async (h) => {
        h.world({ pushTest: "arrives" });
        await h.tap("Send");
        await h.until(says("Test sent to"));
      },
      hold: 1900,
    },
    {
      says: "Another day an old device is gone, and one says no.",
      does: async (h) => {
        for (const [pushTest, said] of [
          ["outdated", "outdated registration"],
          ["refused", "refused by"],
        ] as const) {
          h.world({ pushTest });
          await h.tap("Send");
          await h.until(says(said));
          await h.wait(3000);
        }
      },
      passed: nothing,
      hold: 300,
    },
    {
      says: "The browser can have them blocked, or have none at all.",
      does: async (h) => {
        for (const push of ["blocked", "needs-install", "unsupported"] as const) {
          h.world({ push });
          looked();
          await h.wait(2500);
        }
        h.world({ push: "on" });
        looked();
      },
      passed: (h) => h.world({ push: "on" }),
      hold: 700,
    },
    {
      says: "Switched off again.",
      does: async (h) => {
        await h.tap("Notifications on this device");
        await h.until(says("Notifications are off."));
      },
      hold: 1700,
    },
    {
      says: "An iPhone app needs a key of your own from Apple.",
      does: async (h) => {
        await h.tap(/^iPhone app/);
        await sheetOpen(h);
        await h.type("Key id", "ABC123DEFG");
        await h.type("Team id", "DEF123GHIJ");
        await h.type("Contents of the .p8 file", "-----BEGIN PRIVATE KEY-----");
        await h.leave();
        await h.tap("Save it");
        await h.until(gone('[role="dialog"]'));
        await h.wait(1700);
        await h.tap(/^iPhone app/);
        await sheetOpen(h);
        await h.tap("Remove it");
        await answer(h, "Remove it");
        await h.until(says("The Apple key is removed."));
        await h.wait(1500);
        if (document.querySelector('[role="dialog"]')) await h.closeTop();
        await goBack(h);
      },
      passed: (h) => goBack(h),
      hold: 400,
    },
    {
      part: "Extension",
      says: "Stellar in the toolbar of your browser.",
      does: async (h) => {
        await openPage(h, "Extension");
        await h.read();
        await goBack(h);
      },
      hold: 300,
    },
    {
      part: "Your words",
      says: "A line worth remembering, for the Goals page.",
      does: async (h) => {
        await openPage(h, "Quotes");
        await h.type("A line worth remembering", "The stars are far, and we go on foot.");
        await h.type("Who said it", "Grandmother");
        await h.leave();
        await h.tap("Add it");
        await h.wait(1500);
        await h.tap({ css: '[aria-label^="Remove quote: The stars"]' });
        await h.wait(1500);
        await goBack(h);
      },
      hold: 300,
    },
    {
      part: "One file",
      says: "All of it, taken out as one file.",
      does: async (h) => {
        await openPage(h, "Bring in and take out");
        await h.wait(900);
        await h.tap("Export");
        await h.until(says("Export saved."));
      },
      hold: 1700,
    },
    {
      says: "A file that is something else.",
      does: async (h) => {
        await h.file("something-else");
        await h.until(says("That file is not a Stellar export."));
      },
      passed: nothing,
      hold: 2100,
    },
    {
      says: "And one that is right is asked about, and merged.",
      does: async (h) => {
        await h.file("stellar-planner-export");
        await answer(h, "Bring it in");
        await h.until(says("came in."));
        await h.wait(1500);
        // The same one again.
        h.world({ known: true });
        await h.file("stellar-planner-export");
        await answer(h, "Bring it in");
        await h.until(says("Nothing in it was new."), 9000);
        await h.wait(1500);
        await goBack(h);
      },
      passed: (h) => goBack(h),
      hold: 300,
    },
    {
      part: "About",
      says: "Which Stellar this is.",
      does: async (h) => {
        await openPage(h, "About");
      },
      hold: 2400,
    },
  ],
};

/** The phone was put away, for so many minutes. */
async function away(h: Hands, minutes: number): Promise<void> {
  stampSeen(Date.now() - minutes * 60_000);
  looked();
  await h.until(() => useUi.getState().locked);
  await h.wait(1200);
}
const open = (h: Hands) => h.until(() => !useUi.getState().locked);
const SEVEN = "4829150";

export const keysOfTheHouse: Journey = {
  name: "The keys of the house",
  about: "The passcode, passkeys, the lock, your devices and tokens, and your own Supabase.",
  at: "/settings",
  world: { passkeys: true, oldDevices: true, ms: 420 },
  moments: [
    {
      part: "The lock",
      says: "Switched on, it asks when you come back.",
      does: async (h) => {
        await h.tap("Lock");
        await h.wait(1800);
        await away(h, 6);
      },
      hold: 1900,
    },
    {
      says: "Wrong, too often. It works with no signal, so it counts by itself.",
      does: async (h) => {
        for (let i = 0; i < 5; i++) {
          await h.passcode("111111");
          await h.wait(i < 2 ? 1500 : 700);
        }
      },
      // (Each of them is really checked, which takes its time.)
      passed: nothing,
      hold: 2600,
    },
    {
      says: "Your face opens it meanwhile.",
      does: async (h) => {
        await h.tap("Use a passkey");
        await open(h);
      },
      hold: 1700,
    },
    {
      part: "Passcode",
      says: "Another passcode: first the one you have.",
      does: async (h) => {
        await openPage(h, "Passcode");
        await h.wait(1200);
        await h.tap(/^Change it/);
        await h.wait(800);
        await h.passcode("222222");
        await h.until(says("Not that one."));
        await h.wait(1500);
        await h.passcode(DEMO_PASSCODE);
        await h.until(there('[data-ask="fresh"]'));
      },
      passed: (h) => openPage(h, "Passcode"),
      hold: 900,
    },
    {
      says: "Then the new one, twice.",
      does: async (h) => {
        await h.tap(/^Longer/);
        await h.wait(500);
        await h.passcode(SEVEN);
        await h.until(there('[data-ask="again"]'));
        await h.wait(500);
        await h.passcode(SEVEN);
        await h.until(says("The passcode is changed."));
      },
      passed: nothing,
      hold: 2000,
    },
    {
      says: "How soon it asks, and who else may open.",
      does: async (h) => {
        await choose(h, 'select[aria-label^="Ask for it"]', "60");
        await h.wait(700);
        await h.tap({ css: '[aria-label^="Remove: Chrome"]' });
        await answer(h, "Remove it");
        await h.wait(900);
        await h.tap("Add a passkey");
        await h.wait(1700);
        await goBack(h);
      },
      hold: 300,
    },
    {
      part: "Devices",
      says: "Wherever you are signed in.",
      does: async (h) => {
        await openPage(h, "Devices");
        await h.read();
      },
      hold: 500,
    },
    {
      says: "One of them is signed out.",
      does: async (h) => {
        await h.tap("Sign out: Safari on iPad");
        await answer(h, "Sign out");
        await h.until(says("is signed out."));
      },
      hold: 1700,
    },
    {
      says: "An iPhone app of your own goes with its token.",
      does: async (h) => {
        await h.tap("Sign out: My planner app");
        await answer(h, "Sign out");
      },
      hold: 1700,
    },
    {
      says: "Without a way to the database, only all of them can be.",
      does: async (h) => {
        h.world({ database: false });
        h.refresh(keys.devices);
        await h.wait(900);
        await h.tap("Sign out everywhere");
        await answer(h, "Stay");
        await h.wait(700);
        h.world({ database: true });
        await goBack(h);
      },
      hold: 300,
    },
    {
      part: "API tokens",
      says: "For your iPhone app, a Shortcut or a script.",
      does: async (h) => {
        await openPage(h, "API tokens");
        await h.wait(1200);
        await h.type("What is the new one for?", "iPhone app");
        await h.leave();
        await h.tap("Make a token");
        await h.until(there('[aria-label="The new token"]'));
        await h.wait(1500);
        await h.tap("Copy: Token");
      },
      hold: 2200,
    },
    {
      says: "An old one is stopped.",
      does: async (h) => {
        await h.tap("Stop it: Morning Shortcut");
        await answer(h, "Stop it");
        await h.wait(900);
        await goBack(h);
      },
      hold: 300,
    },
    {
      part: "Connection",
      says: "All that goes between this device and your Supabase.",
      does: async (h) => {
        await openPage(h, "Connection");
        await h.wait(900);
        await h.read();
      },
      hold: 500,
    },
    {
      says: "Tested: all of it works.",
      does: async (h) => {
        await h.tap("Test it");
        await h.until(says("All of it works."));
      },
      passed: nothing,
      hold: 2000,
    },
    {
      says: "Another day your Supabase doesn’t answer.",
      does: async (h) => {
        h.world({ connection: "gone", keys: "unreachable" });
        await h.tap("Test it");
        await h.until(says("Could not reach"));
        await h.wait(1700);
        await h.top();
      },
      passed: nothing,
      hold: 1700,
    },
    {
      says: "Its tables are behind, and brought up to date.",
      does: async (h) => {
        h.world({ connection: "behind", keys: "right", ms: 90 });
        h.refresh(["connection"]);
        await h.until(says("The tables are older"));
        await h.wait(1900);
        await h.tap("Update the tables");
        await h.until(says("2 changes were made to the tables."), 20_000);
        await h.wait(1700);
        await h.tap("Update the tables");
        await h.until(says("The tables were up to date already."), 20_000);
      },
      passed: nothing,
      hold: 1700,
    },
    {
      says: "By hand, where there is no way in.",
      does: async (h) => {
        h.world({ migrate: "by-hand", database: false });
        h.refresh(["connection"]);
        await h.tap("Update the tables");
        await sheetOpen(h);
        await h.wait(1700);
        await h.closeTop();
        h.world({ migrate: "works", database: true, ms: 420 });
        await h.tap("Copy a report");
        await h.wait(1500);
        await goBack(h);
      },
      passed: (h) => {
        h.world({ ms: 420 });
        return goBack(h);
      },
      hold: 300,
    },
    {
      part: "Signing out",
      says: "Signed out here. What was not sent is told first.",
      does: async (h) => {
        await openPage(h, "Devices");
        h.sync({ pending: 3 });
        await h.tap("Sign out here");
        await answer(h, "Sign out");
        await h.until(there('[data-testid="keypad"]'));
        h.sync({ pending: 0 });
      },
      hold: 2200,
    },
    {
      part: "Forgotten",
      says: "Forgotten? Your server is started once with RESET_PASSCODE.",
      does: async (h) => {
        h.world({ setup: "reset", resetPasscode: true });
        await h.visit("/setup");
        await h.until(there('[data-testid="choosing"]'));
        await h.wait(1500);
        await h.passcode("735164");
        await h.until(there('[data-ask="again"]'));
        await h.wait(500);
        await h.passcode("735164");
        await h.until(there('[data-testid="offer"]'));
      },
      hold: 1500,
    },
    {
      says: "Nothing else is lost.",
      does: async (h) => {
        await h.tap("Not now");
        await h.until(there('[data-testid="today-card"]'));
      },
      hold: 700,
    },
    {
      says: "Your server still has it set, and Connection says so.",
      does: async (h) => {
        await h.go("settings");
        h.refresh(["connection"]);
        await openPage(h, "Connection");
        await h.until(says("RESET_PASSCODE is still set"));
        await lookAt(h, '[data-testid="connection"] [role="alert"]');
      },
      hold: 2600,
    },
  ],
};
