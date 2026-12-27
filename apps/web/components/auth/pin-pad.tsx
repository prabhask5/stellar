"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { loadLight, withLight } from "@/lib/client/light";

export interface PinPadProps {
  value: string;
  onChange: (value: string) => void;
  /** Called on Enter, or automatically when `autoSubmitLength` digits are entered. */
  onSubmit?: (value: string) => void;
  maxLength?: number;
  minLength?: number;
  autoSubmitLength?: number | null;
  disabled?: boolean;
  /** Changes whenever an attempt fails, to replay the shake. */
  errorKey?: number;
  label: string;
  /** For a new PIN: it is taken at six digits, unless its owner wants more of them. */
  choosing?: boolean;
  /** What the key that sends the PIN is called; null where a button beside the pad does it. */
  submitLabel?: string | null;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/**
 * PIN entry: a keypad, and with a keyboard you just type (digits, Backspace, Enter). A light
 * goes from the key to its dot. Digits are never shown.
 */
export function PinPad({
  value,
  onChange,
  onSubmit,
  maxLength = 12,
  minLength = 6,
  autoSubmitLength: length = null,
  disabled = false,
  errorKey = 0,
  label,
  submitLabel = "Unlock",
  choosing = false,
}: PinPadProps) {
  const [longer, setLonger] = useState(false);
  const autoSubmitLength = length ?? (choosing && !longer ? minLength : null);
  const root = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef({ value, disabled, onChange, onSubmit, maxLength, autoSubmitLength });
  // With the paint, not after it: a key pressed the moment the pad is free again counts.
  useLayoutEffect(() => {
    latest.current = { value, disabled, onChange, onSubmit, maxLength, autoSubmitLength };
  });

  const press = useCallback((key: string) => {
    const s = latest.current;
    if (s.disabled) return;
    // Keys can arrive faster than React re-renders (fast typists, password managers, slow
    // devices). The entered value is advanced here, at once, so no digit builds on a stale one.
    const commit = (next: string) => {
      s.value = next;
      s.onChange(next);
    };
    if (key === "back") {
      commit(s.value.slice(0, -1));
      return;
    }
    if (key === "enter") {
      if (s.value.length > 0) s.onSubmit?.(s.value);
      return;
    }
    if (s.value.length >= s.maxLength) return;
    const next = s.value + key;
    commit(next);
    if (s.autoSubmitLength && next.length === s.autoSubmitLength) s.onSubmit?.(next);
  }, []);

  /** A key under a finger: the digit, and the light that carries it to its dot. */
  const tap = (key: string, from: HTMLElement) => {
    const dot = root.current?.querySelectorAll(".sp-pin-dot")[latest.current.value.length];
    if (dot && !latest.current.disabled)
      withLight((light) =>
        light.spark(light.middle(from), light.middle(dot), "var(--sp-star-0)", 240),
      );
    press(key);
  };
  useEffect(() => void loadLight().catch(() => {}), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A pad that is covered (under the lock screen, in a sheet that is closing) is not the one being typed into.
      if (root.current?.closest("[inert]")) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        press("back");
      } else if (e.key === "Enter") {
        e.preventDefault();
        press("enter");
      }
    };
    window.addEventListener("keydown", onKey);
    setReady(true);
    return () => window.removeEventListener("keydown", onKey);
  }, [press]);

  const dots = Math.max(minLength, autoSubmitLength ?? 0, Math.min(value.length, maxLength));
  const full = autoSubmitLength ? value.length >= autoSubmitLength : false;

  return (
    <div
      ref={root}
      className="flex flex-col items-center"
      data-testid="pin-pad"
      // Set once the key listener is attached, so keys are not sent to a pad that cannot hear them yet.
      data-ready={ready || undefined}
    >
      <div
        key={errorKey}
        role="status"
        aria-live="polite"
        aria-label={`${label}: ${value.length} ${value.length === 1 ? "digit" : "digits"} entered`}
        className={cx(
          "mb-[22px] mt-5 flex h-[18px] items-center justify-center gap-3.5 short:mb-4 short:mt-3",
          errorKey > 0 && "animate-shake",
        )}
      >
        {Array.from({ length: dots }, (_, i) => (
          <i
            key={i}
            className="sp-pin-dot"
            data-on={i < value.length || undefined}
            data-hop={full || undefined}
            style={{ animationDelay: `${160 + i * 45}ms` }}
          />
        ))}
      </div>

      <div
        className="grid grid-cols-[repeat(3,72px)] justify-center gap-x-[18px] gap-y-3 short:grid-cols-[repeat(3,62px)] short:gap-y-2"
        aria-label="Keypad"
        role="group"
      >
        {KEYS.map((k) => (
          <Key key={k} onPress={(from) => tap(k, from)} disabled={disabled} label={k}>
            {k}
          </Key>
        ))}
        {/* Once the length of the PIN is known it is sent by itself; before that, from here. */}
        {onSubmit && submitLabel && !autoSubmitLength && value.length >= minLength ? (
          <Key onPress={() => press("enter")} disabled={disabled} label={submitLabel} plain>
            <span className="font-semibold text-accent">{submitLabel}</span>
          </Key>
        ) : (
          <span aria-hidden="true" />
        )}
        <Key onPress={(from) => tap("0", from)} disabled={disabled} label="0">
          0
        </Key>
        <Key
          onPress={() => press("back")}
          disabled={disabled || value.length === 0}
          label="Delete"
          plain
        >
          Delete
        </Key>
      </div>
      {choosing && (
        <button
          type="button"
          onClick={() => setLonger((l) => !l)}
          disabled={disabled}
          className="mt-3 min-h-11 px-4 text-[15px] text-accent"
        >
          {longer ? "Use 6 digits" : "Use a longer PIN"}
        </button>
      )}
    </div>
  );
}

function Key({
  children,
  onPress,
  disabled,
  label,
  plain,
}: {
  children: ReactNode;
  onPress: (from: HTMLElement) => void;
  disabled?: boolean;
  label: string;
  plain?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={(e) => onPress(e.currentTarget)}
      className={cx(
        "grid size-[72px] place-items-center rounded-full short:size-[62px]",
        plain
          ? "text-[15px] text-fg-2 disabled:opacity-60"
          : "sp-key text-[28px] leading-none text-fg",
      )}
    >
      {children}
    </button>
  );
}
