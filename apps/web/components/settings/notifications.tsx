"use client";

import { useState } from "react";
import { Key } from "@/components/ui/key";
import { Switch } from "@/components/ui/switch";
import { failed, said } from "@/lib/client/messages";
import { describeTest, sendTestPush } from "@/lib/client/push";
import { usePush } from "@/lib/client/use-push";

import { ApplePushRow } from "./apple-push";
import { Note, Row, Rows, Say } from "./parts";

const IOS_HINT =
  "On iPhone and iPad, first add Stellar to your Home Screen (Share, then Add to Home Screen). Notifications work from the installed app.";

/** Subscribe / unsubscribe for web push. Permission is only requested from this switch, never on load. */
export function Notifications() {
  const { status, busy, toggle } = usePush();
  const [testing, setTesting] = useState(false);

  const test = async () => {
    setTesting(true);
    try {
      const { ok, message } = describeTest(await sendTestPush());
      (ok ? said : failed)(message);
    } catch {
      failed("A test could not be sent.");
    }
    setTesting(false);
  };

  return (
    <>
      <Say>
        A short notification when a focus phase or a break ends. Nothing else is ever sent, and the
        app itself makes no sound.
      </Say>
      <Rows>
        {status?.support === "supported" || status === null ? (
          <Row
            htmlFor="set-push"
            name="On this device"
            about={
              status?.permission === "denied"
                ? "Your browser has it blocked for this address."
                : status?.subscribed
                  ? "Also while Stellar is closed."
                  : "Off. Nothing rings here."
            }
            end={
              <Switch
                id="set-push"
                label="Notifications on this device"
                checked={Boolean(status?.subscribed)}
                waits={busy}
                disabled={status === null}
                onChange={(on) => void toggle(on)}
              />
            }
          />
        ) : (
          <p className="py-4 text-[15px] leading-[21px] text-fg-2" data-testid="push-unavailable">
            {status.support === "needs-install"
              ? IOS_HINT
              : "This browser has no notifications for web apps."}
          </p>
        )}
        {status?.subscribed && (
          <Row
            name="Send a test"
            about="It comes to every device that has them on."
            end={
              <Key small waits={testing} onClick={() => void test()}>
                Send
              </Key>
            }
          />
        )}
        <ApplePushRow />
      </Rows>
      {(status === null || status.support === "supported") && (
        // In the app from the Home Screen that is done.
        <div className="[@media(display-mode:standalone)]:hidden">
          <Note>{IOS_HINT}</Note>
        </div>
      )}
    </>
  );
}
