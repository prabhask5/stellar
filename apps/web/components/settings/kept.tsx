"use client";

import { useSyncExternalStore } from "react";
import { Key } from "@/components/ui/key";
import { askFirst } from "@/lib/client/ask-first";
import { type Collections, type CollectionTable } from "@/lib/client/cache";
import { updateRow } from "@/lib/client/data/core";
import {
  type Kept as Item,
  letGo,
  onKept,
  readKept,
  type Refused,
  type Twice,
} from "@/lib/client/kept";
import { failed } from "@/lib/client/messages";
import { sendAgain } from "@/lib/client/outbox";
import { refusal } from "@/lib/refusal";
import { Say } from "./parts";

/** What the server did not take, and the words that were changed on two devices. */
export function Kept() {
  const all = useSyncExternalStore(onKept, readKept, readKept);
  if (all.length === 0) return <Say>Nothing is waiting here.</Say>;
  return (
    <>
      <Say>Nothing you wrote is thrown away before you say so.</Say>
      <ul className="flex flex-col gap-3.5" aria-label="Kept here">
        {all.map((item) => (
          <li key={item.id} className="glass rounded-list p-4">
            {item.kind === "refused" ? <NotTaken item={item} /> : <Both item={item} />}
          </li>
        ))}
      </ul>
    </>
  );
}

const leave = async (item: Item, about: string) => {
  if (await askFirst({ question: "Throw it away?", about, verb: "Throw away" })) letGo(item.id);
};

function NotTaken({ item }: { item: Refused }) {
  return (
    <>
      <p className="text-[16px] font-semibold leading-[21px]">{item.what} was not taken</p>
      {item.words && <Words>{item.words}</Words>}
      <p className="mt-1.5 text-[13.5px] leading-[18px] text-fg-2">{refusal(item.why)}</p>
      <div className="mt-3.5 flex gap-2.5">
        <Key
          small
          onClick={() => {
            letGo(item.id);
            sendAgain(item.item);
          }}
        >
          Send it again
        </Key>
        <Key small onClick={() => void leave(item, "What you wrote is on no other device.")}>
          Throw it away
        </Key>
      </div>
    </>
  );
}

function Both({ item }: { item: Twice }) {
  return (
    <>
      <p className="text-[16px] font-semibold leading-[21px]">
        {item.what} was changed on two devices
      </p>
      <p className="mt-2.5 text-[13.5px] leading-[18px] text-fg-2">
        In your planner now, from {item.mine ? "the other device" : "this one"}
      </p>
      <Words>{item.stands || "Nothing"}</Words>
      <p className="mt-2.5 text-[13.5px] leading-[18px] text-fg-2">
        Kept, from {item.mine ? "this device" : "the other one"}
      </p>
      <Words>{item.other || "Nothing"}</Words>
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <Key small onClick={() => letGo(item.id)}>
          Good as it is
        </Key>
        <Key
          small
          onClick={() => {
            const took = updateRow(item.table, item.row, {
              [item.column]: item.other,
            } as Partial<Collections[CollectionTable]>);
            // Without the row there is nothing to put them in: they stay here.
            if (took) letGo(item.id);
            else failed("It was deleted meanwhile. The words stay here.");
          }}
        >
          Take the kept one
        </Key>
      </div>
    </>
  );
}

const Words = ({ children }: { children: string }) => (
  <p className="mt-1 whitespace-pre-wrap text-[15px] leading-[21px] [overflow-wrap:anywhere]">
    {children}
  </p>
);
