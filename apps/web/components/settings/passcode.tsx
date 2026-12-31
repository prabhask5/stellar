"use client";

import type { Passkey } from "@stellar/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { PlusIcon } from "@/components/ui/icons";
import { Key } from "@/components/ui/key";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { askFirst } from "@/lib/client/ask-first";
import { isAway } from "@/lib/client/data/away";
import { useReady, useSettings } from "@/lib/client/data/hooks";
import { updateSettings } from "@/lib/client/data/settings";
import { deviceName } from "@/lib/client/device";
import { updateLock } from "@/lib/client/lock";
import { addPasskey, canHavePasskeys, readPasskeys, removePasskey } from "@/lib/client/passkey";
import { rowGoes, useWaits } from "@/lib/client/waits";
import { AFTER } from "./lock-times";
import { dayInWords, Heading, InlineSelect, Note, Row, Rows, Say } from "./parts";
import { openPage } from "./where";

const TIMES = [
  ...AFTER.map(([minutes, label]) => ({ value: String(minutes), label })),
  { value: "never", label: "Never" },
];
const KEY = ["passkeys"] as const;

/** The passcode, the lock and the passkeys. */
export function Passcode() {
  const settings = useSettings();
  return (
    <>
      <Say>It opens Stellar on every device.</Say>
      <Rows>
        <Row
          name="Change it"
          about="6 to 12 digits. It asks for the one you have first."
          onPress={() => openPage("new-passcode")}
        />
        <Row
          name="Ask for it"
          about="When you come back after"
          end={
            <InlineSelect
              label="Ask for it when you come back after"
              value={String(settings?.lock_after_minutes ?? "never")}
              options={TIMES}
              onChange={(value) => {
                const lock_after_minutes = value === "never" ? null : Number(value);
                updateLock({ after: lock_after_minutes });
                updateSettings({ lock_after_minutes });
              }}
            />
          }
        />
      </Rows>
      <Passkeys />
      <Note>
        Forgotten your passcode? Start the container once with <code>RESET_PASSCODE=1</code>.
      </Note>
    </>
  );
}

function Passkeys() {
  const client = useQueryClient();
  const ready = useReady((s) => s.ready);
  const passkeys = useQuery({
    queryKey: KEY,
    queryFn: readPasskeys,
    enabled: ready,
    staleTime: 15_000,
  });
  const { data } = passkeys;
  const away = isAway(passkeys);
  const [waits, under] = useWaits();
  const rows = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");
  const read = () => client.invalidateQueries({ queryKey: KEY });

  const add = async () => {
    if (waits("add")) return;
    setSaid("");
    const outcome = await under("add", async () => {
      const how = await addPasskey(deviceName());
      if (how === "added") await read();
      return how;
    });
    if (outcome === "failed") setSaid("It could not be added. Try again.");
  };
  const remove = async (passkey: Passkey) => {
    const sure = await askFirst({
      question: "Remove this passkey?",
      about: "It no longer opens Stellar. Your passcode does.",
      verb: "Remove it",
    });
    if (!sure) return;
    try {
      await under(passkey.id, async () => {
        await removePasskey(passkey.id);
        setSaid("");
        await rowGoes(rows.current?.querySelector(`[data-row="${passkey.id}"]`), () =>
          client.setQueryData<Passkey[]>(KEY, (was) => was?.filter((p) => p.id !== passkey.id)),
        );
      });
    } catch {
      setSaid("It could not be removed.");
    }
    await read();
  };

  return (
    <>
      <Heading>Passkeys</Heading>
      {!data && !away && <RowsSkeleton rows={1} />}
      {data && data.length > 0 && (
        <div ref={rows}>
          <Rows label="Passkeys">
            {data.map((passkey) => (
              <Row
                key={passkey.id}
                item
                id={passkey.id}
                name={passkey.name}
                about={
                  <>
                    Added {dayInWords(passkey.created_at)},{" "}
                    {passkey.last_used_at
                      ? `used ${dayInWords(passkey.last_used_at)}`
                      : "not used yet"}
                    {/* One of another address opens nothing here. */}
                    {passkey.host !== window.location.hostname && `, for ${passkey.host}`}
                  </>
                }
                end={
                  <Key
                    small
                    waits={waits(passkey.id)}
                    aria-label={`Remove: ${passkey.name}`}
                    onClick={() => void remove(passkey)}
                  >
                    Remove
                  </Key>
                }
              />
            ))}
          </Rows>
        </div>
      )}
      {canHavePasskeys() && (
        <Key
          className={data?.length || (!data && !away) ? "mt-3.5" : ""}
          icon={<PlusIcon size={20} />}
          waits={waits("add")}
          onClick={() => void add()}
        >
          Add a passkey
        </Key>
      )}
      <Note live>
        {said ||
          (away
            ? "Your server knows your passkeys, and it can’t be reached just now."
            : canHavePasskeys()
              ? "Face ID, Touch ID or a security key. A passkey is optional: the passcode always works too."
              : "A passkey needs an https address with a name. The passcode always works.")}
      </Note>
    </>
  );
}
