// What the app says, in which order, and in whose words.
import { beforeEach, describe, expect, it } from "vitest";
import {
  failed,
  type Message,
  MESSAGES,
  queued,
  said,
  say,
  undoable,
  unsay,
  useMessages,
} from "@web/lib/client/messages";

const nothing = () => {};
const texts = () => useMessages.getState().waiting.map((each) => each.text);
beforeEach(() => useMessages.setState({ waiting: [] }));

describe("messages", () => {
  it("say what the owner's other apps say", () => {
    const words = (of: Message) => [of.text, of.more, of.action?.name].filter(Boolean).join(" ");
    expect(words(MESSAGES.lost())).toBe("No signal. Keep going. It is sent later.");
    expect(words(MESSAGES.server(nothing))).toBe(
      "Your server isn’t answering. Nothing is lost. It keeps trying. Try now",
    );
    expect(words(MESSAGES.back(3))).toBe("Back online. 3 sent.");
    expect(words(MESSAGES.back(0))).toBe("Back online.");
    expect(words(MESSAGES.signedOut(2, nothing))).toBe(
      "You are signed out. Sign in to send 2 things. Sign in",
    );
    expect(words(MESSAGES.refused("A task", nothing))).toBe(
      "A task was not taken. It is kept here. Look",
    );
    expect(words(MESSAGES.more(nothing))).toBe("Changed on another device. Show");
    expect(words(MESSAGES.both(nothing))).toBe("Changed on two devices. Both are kept. Look");
    expect(words(MESSAGES.version(nothing))).toBe("A new version is ready. Reload");
    expect(words(MESSAGES.home())).toBe("Keep Stellar as an app. Share, then Add to Home Screen.");
  });

  it("wait for one another: first what goes by itself, then what is to be answered, then how things are", () => {
    say(MESSAGES.server(nothing));
    say(MESSAGES.version(nothing));
    said("One.");
    expect(texts()).toEqual(["One.", "A new version is ready.", "Your server isn’t answering."]);
    say(MESSAGES.home());
    expect(texts().at(-1)).toBe("Keep Stellar as an app.");
    unsay("said");
    expect(texts()[0]).toBe("A new version is ready.");
  });

  it("put a newer one in the place of an older one about the same thing", () => {
    say(MESSAGES.lost());
    say(MESSAGES.back(1));
    expect(texts()).toEqual(["Back online."]);
    const shown = MESSAGES.signedOut(1, nothing);
    const now = queued([shown, MESSAGES.version(nothing)], MESSAGES.signedOut(2, nothing));
    expect(now.map((each) => each.about)).toContain("signed-out");
    expect(now).toHaveLength(2);
  });

  it("forget a failure for what came after it", () => {
    failed("That file is not a Stellar export.");
    said("210 came in.");
    expect(texts()).toEqual(["210 came in."]);
  });

  it("say for a while that something changed out of sight, and never over what can be undone", () => {
    const more = MESSAGES.more(() => {});
    expect(more.stays).toBeGreaterThan(0);
    const undo = { about: "undo:1", text: "Deleted.", stays: 6000 };
    expect(queued([undo], more).map((each) => each.about)).toEqual(["undo:1", "more"]);
  });

  it("offer the last three that can be undone, each in its turn", () => {
    for (const name of ["a", "b", "c", "d"]) undoable(name, nothing);
    expect(texts()).toEqual(["d", "c", "b"]);
    expect(useMessages.getState().waiting[0]?.stays).toBe(6000);
    undoable("again", nothing, "same");
    undoable("and again", nothing, "same");
    expect(texts().filter((text) => text.includes("again"))).toEqual(["and again"]);
  });
});
