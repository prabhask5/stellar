// The light tap under a finger is played by a hidden switch, which takes the cursor with it. A press
// nobody made, as in the demo's journeys, leaves it alone.
import { afterEach, expect, it, vi } from "vitest";
import { haptic } from "@web/lib/client/haptics";

afterEach(() => vi.unstubAllGlobals());

it("is played for a finger, and not for a press nobody made", () => {
  const vibrate = vi.fn();
  const press = (isActive?: boolean) => {
    vi.stubGlobal("navigator", {
      vibrate,
      userActivation: isActive === undefined ? undefined : { isActive },
    });
    haptic();
  };
  press(false);
  expect(vibrate).not.toHaveBeenCalled();
  press(true);
  // (A browser that cannot tell.)
  press();
  expect(vibrate).toHaveBeenCalledTimes(2);
});
