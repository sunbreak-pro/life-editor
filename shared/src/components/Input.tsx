import { forwardRef } from "react";
import type { InputHTMLAttributes } from "react";
import { cn } from "./cn";
import { CARD_BTN_TAP, FIELD_FOCUS_RING } from "./styleTokens";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** When true, draws the danger-colored border (validation error). */
  invalid?: boolean;
}

/*
 * Design-system text input. Opaque bg-lumen-bg background (§5), lumen-*
 * tokens only. The host owns IME handling (`isImeComposing(e)` — utils/imeGuard,
 * §6.6) by passing onKeyDown — this primitive is intentionally unopinionated
 * about composition so it stays reusable.
 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid = false, className, type = "text", ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      aria-invalid={invalid || undefined}
      className={cn(
        "h-9 w-full rounded-md border bg-lumen-bg px-3 text-sm",
        CARD_BTN_TAP,
        "text-lumen-text placeholder:text-lumen-text-secondary",
        "transition-colors",
        FIELD_FOCUS_RING,
        "disabled:cursor-not-allowed disabled:opacity-50",
        invalid ? "border-lumen-danger" : "border-lumen-border",
        className,
      )}
      {...rest}
    />
  );
});
