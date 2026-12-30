"use client";

import { Orbiting } from "@stellar/ui-tokens/orbiting";
import { haptic } from "@/lib/client/haptics";

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  /** What it switches is under way: its knob shows that. */
  waits?: boolean;
}

/** iOS-style toggle. */
export function Switch({ checked, onChange, label, id, disabled, waits }: SwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      aria-busy={waits || undefined}
      aria-disabled={waits || undefined}
      onClick={() => {
        if (waits) return;
        haptic();
        onChange(!checked);
      }}
      className="sp-switch shrink-0 disabled:opacity-50"
    >
      <span>{waits && <Orbiting />}</span>
    </button>
  );
}
