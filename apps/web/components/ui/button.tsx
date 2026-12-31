import { Orbiting } from "@stellar/ui-tokens/orbiting";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode, Ref } from "react";
import { cx } from "./cx";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "tinted";
type Size = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Adds the gold glow. Use on the single primary action of a view. */
  glow?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-ink font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] hover:brightness-105",
  secondary:
    "bg-fill-selected text-fg font-semibold shadow-[inset_0_0_0_1px_var(--sp-separator)] hover:bg-fill-thumb",
  ghost: "text-accent hover:bg-fill-hover",
  danger:
    "bg-[color-mix(in_srgb,var(--sp-danger)_12%,transparent)] text-danger shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--sp-danger)_30%,transparent)] hover:bg-[color-mix(in_srgb,var(--sp-danger)_18%,transparent)]",
  tinted:
    "bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--sp-accent-line)] hover:bg-[color-mix(in_srgb,var(--sp-accent)_20%,transparent)]",
};

const SIZE: Record<Size, string> = {
  sm: "h-9 px-3 text-[14px] rounded-chip gap-1.5",
  md: "h-11 px-[18px] text-[17px] md:text-[15px] rounded-button gap-2",
  lg: "h-[52px] px-6 text-[17px] rounded-[14px] gap-2",
};

/** Springy press (scale 0.97), 44px minimum target at md and above. */
export function Button({
  variant = "secondary",
  size = "md",
  glow,
  loading,
  icon,
  block,
  className,
  children,
  disabled,
  type = "button",
  style,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium",
        "transition-[transform,background-color,filter,opacity] duration-100 ease-out active:scale-[0.96]",
        "disabled:opacity-45 disabled:active:scale-100",
        VARIANT[variant],
        SIZE[size],
        size === "sm" && "min-h-9",
        glow && "glow",
        block && "w-full",
        loading && "sp-waits !opacity-100",
        className,
      )}
      style={
        loading
          ? ({
              ...style,
              "--sp-orbit": variant === "primary" ? "var(--sp-accent-ink)" : "var(--sp-accent)",
            } as CSSProperties)
          : style
      }
      {...rest}
    >
      {icon}
      {children}
      {loading && <Orbiting />}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required: icon buttons have no visible text. */
  label: string;
  variant?: "glass" | "plain" | "subtle";
  size?: number;
  ref?: Ref<HTMLButtonElement>;
}

/** Round icon button with a 44px target and an accessible label. */
export function IconButton({
  label,
  variant = "glass",
  size = 44,
  className,
  children,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      data-arrive={variant === "glass" ? "" : undefined}
      style={{ width: size, height: size }}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full text-fg",
        "transition-[transform,background-color,color] duration-100 ease-out active:scale-[0.94] disabled:opacity-40",
        variant === "glass" && "bubble hover:bg-[rgba(62,54,120,0.8)]",
        variant === "subtle" && "soft hover:bg-fill-selected",
        variant === "plain" && "text-fg-2 hover:bg-fill-hover hover:text-fg",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
