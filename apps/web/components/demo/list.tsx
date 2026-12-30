"use client";

// The list of the journeys: a page like any other of the app, over whichever one is open.
import { type Ref } from "react";
import { IconButton } from "@/components/ui/button";
import { XIcon } from "@/components/ui/icons";
import { Key } from "@/components/ui/key";
import { journeys, lastLeft } from "./player";

export function List({
  onStart,
  onClose,
  ref,
}: {
  onStart: (journey: number, part?: number) => void;
  onClose: () => void;
  ref: Ref<HTMLElement>;
}) {
  const all = journeys();
  const left = lastLeft();
  return (
    <section
      className="demo-list"
      ref={ref}
      tabIndex={-1}
      aria-label="Journeys"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      <div>
        <header className="flex items-center justify-between gap-4">
          <h2 className="sp-over-sky text-title1">Journeys</h2>
          <IconButton label="Close" onClick={onClose}>
            <XIcon size={18} />
          </IconButton>
        </header>
        <p className="sp-over-sky mb-3.5 mt-2 text-[15px] leading-[21px] text-fg-2">
          All of Stellar, as you would come by it. They play by themselves. Touch the page, and it
          stands still.
        </p>
        <Key main onClick={() => onStart(0)}>
          Play all
        </Key>
        {left && all[left.journey] && (
          <Key className="mt-2" onClick={() => onStart(left.journey, left.part)}>
            Go on with {left.journey + 1}, {all[left.journey]?.name}
          </Key>
        )}
        <ol className="glass mt-3.5 rounded-list px-4 py-0.5">
          {all.map(({ name, about }, i) => (
            <li key={name}>
              <button type="button" className="demo-journey" onClick={() => onStart(i)}>
                <b>{i + 1}</b>
                <span>
                  {name}
                  <small>{about}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
