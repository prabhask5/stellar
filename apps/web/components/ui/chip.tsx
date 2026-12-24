import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Gold-tinted when active (a value is set, or the option is on). */
  active?: boolean;
  icon?: ReactNode;
  size?: "sm" | "md";
  ref?: Ref<HTMLButtonElement>;
}

/** Pill-ish button used for quick-add options, weekday toggles and block-list toggles. */
export function Chip({
  active,
  icon,
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={rest["aria-pressed"] ?? active}
      className={cx(
        "inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-chip font-medium",
        "transition-[transform,background-color,box-shadow,color] duration-100 active:scale-[0.96] disabled:opacity-40 disabled:active:scale-100",
        size === "md" ? "h-9 px-[13px] text-[14px]" : "h-8 px-2.5 text-[13px]",
        active
          ? "bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--sp-accent-line)]"
          : "soft text-fg-2 hover:text-fg",
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}
