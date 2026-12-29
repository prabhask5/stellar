import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";

export interface KeyProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The one action of the page. */
  main?: boolean;
  /** What it does cannot be undone. */
  danger?: boolean;
  /** At the end of a row. */
  small?: boolean;
  icon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** The solid buttons of Settings, setup and the questions: as wide as their place, and as high as a thumb. */
export const keyClass = ({ main, danger, small }: Pick<KeyProps, "main" | "danger" | "small">) =>
  cx(
    "relative inline-flex shrink-0 select-none items-center justify-center gap-[9px] whitespace-nowrap font-semibold",
    "transition-[transform,filter,opacity] duration-100 ease-out active:scale-[0.97] aria-disabled:opacity-55 disabled:opacity-55",
    small
      ? // Smaller than a thumb to the eye only.
        "h-[38px] rounded-button px-[13px] text-[14px] after:absolute after:-inset-[3px] after:content-['']"
      : "h-[54px] w-full rounded-[14px] px-4 text-[16px]",
    main
      ? "bg-accent text-accent-ink"
      : danger
        ? "bg-danger-key text-white"
        : "bg-key text-fg shadow-[inset_0_0_0_1px_rgba(255,255,255,0.1)]",
  );

export function Key({
  main,
  danger,
  small,
  icon,
  className,
  children,
  type = "button",
  ...rest
}: KeyProps) {
  return (
    <button type={type} className={cx(keyClass({ main, danger, small }), className)} {...rest}>
      {icon}
      {children}
    </button>
  );
}
