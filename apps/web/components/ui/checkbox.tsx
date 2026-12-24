"use client";

import { type AnimationEvent, type MouseEvent, type Ref } from "react";
import { haptic } from "@/lib/client/haptics";
import { cx } from "./cx";

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean, element: HTMLButtonElement) => void;
  label: string;
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * A 24px circle inside a 44px target. Checked, it fills with gold within one frame of the tap,
 * the check is drawn, and eight short rays leave it.
 */
export function Checkbox({ checked, onChange, label, disabled, className, ref }: CheckboxProps) {
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    haptic(checked ? "light" : "success");
    // Only a tap makes rays; a box that is drawn already checked does not.
    if (checked) delete e.currentTarget.dataset.pop;
    else e.currentTarget.dataset.pop = "";
    onChange(!checked, e.currentTarget);
  };
  const onAnimationEnd = (e: AnimationEvent<HTMLButtonElement>) => {
    delete e.currentTarget.dataset.pop;
  };
  return (
    <button
      ref={ref}
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      onAnimationEnd={onAnimationEnd}
      className={cx(
        "sp-check grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50",
        className,
      )}
    >
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle className="o" cx="12" cy="12" r="10.2" />
        <circle className="f" cx="12" cy="12" r="11" />
        <path className="v" d="m7.5 12.4 3 3 6-6.5" />
        {RAYS.map((a) => (
          <path key={a} className="ray" d="M12 -2V-11" transform={`rotate(${a} 12 12)`} />
        ))}
      </svg>
    </button>
  );
}
