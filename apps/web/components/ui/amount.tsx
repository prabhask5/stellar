"use client";

import { parseAmount } from "@/lib/client/amount";
import { formatAmount } from "@stellar/shared";
import { useRef, useState } from "react";
import { ownEscape } from "./came-from";
import { Roll } from "./roll";

export interface AmountLabelProps {
  current: number;
  total: number | null;
  unit?: string | null;
  label: string;
  /** For the unit, where a phone has no room for it. */
  unitClassName?: string;
  /** Between the two numbers. */
  joiner?: string;
  /** Called with the typed value. Omit to make the label read-only. */
  onSet?: (value: number, element: HTMLElement) => void;
}

/** "5 / 8 glasses". Tapping the current number turns it into an input for an exact value. */
export function AmountLabel({
  current,
  total,
  unit,
  label,
  joiner = " / ",
  unitClassName,
  onSet,
}: AmountLabelProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  /** Done by the keyboard: it stays where the number is. */
  const back = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const commit = () => {
    const n = parseAmount(draft);
    setEditing(false);
    if (draft.trim() !== "" && Number.isFinite(n) && n >= 0 && n !== current && input.current)
      onSet?.(n, input.current);
  };

  return (
    <span className="whitespace-nowrap text-fg-2 tnum">
      {editing ? (
        <input
          autoComplete="off"
          enterKeyHint="done"
          ref={input}
          autoFocus
          {...ownEscape}
          inputMode="decimal"
          aria-label={`${label} amount`}
          value={draft}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, ""))}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
            if (e.key !== "Enter" && e.key !== "Escape") return;
            back.current = true;
            // The number has the focus by then, and would be pressed by the same Enter.
            e.preventDefault();
          }}
          className="-my-1 w-14 rounded-thumb border border-accent-line bg-[rgba(10,8,28,0.6)] px-1 py-0.5 text-center text-fg outline-none"
        />
      ) : onSet ? (
        <button
          type="button"
          ref={(el) => {
            if (el && back.current) el.focus({ preventScroll: true });
            back.current = false;
          }}
          aria-label={`${label}: ${formatAmount(current)}${total !== null ? ` of ${formatAmount(total)}` : ""}${unit ? ` ${unit}` : ""}. Tap to type a value`}
          onClick={() => {
            setDraft(formatAmount(current));
            setEditing(true);
          }}
          className="-mx-1 -my-2 rounded-thumb px-1 py-2 font-semibold text-fg decoration-accent decoration-dotted underline-offset-4 hover:underline"
        >
          <Roll value={formatAmount(current)} />
        </button>
      ) : (
        <span className="font-medium text-fg">{formatAmount(current)}</span>
      )}
      {total !== null && `${joiner}${formatAmount(total)}`}
      {unit && (
        <>
          {" "}
          <span className={unitClassName}>{unit}</span>
        </>
      )}
    </span>
  );
}
