/*
 * ColorPicker — the shared color-change control (promoted from the Kanban's
 * KanbanColorControl so folder / tag / any future surface use ONE component,
 * matching the Desktop UnifiedColorPicker). Pure presentation (§6.4): the
 * palette is a shared constant, the chosen color is reported via onPick, and
 * all copy arrives as props. No DataService / no useTranslation here.
 *
 * Affordances (Desktop parity):
 *   - a curated preset swatch grid (ITEM_COLOR_PRESETS by default)
 *   - a native <input type="color"> for a free-form custom hue
 *   - a "clear / default color" option
 *
 * Layout note: the trigger expands an INLINE panel below itself (not a
 * floating popover) so a parent with `overflow-hidden` (e.g. a Kanban column)
 * never clips it. Click-outside + Esc close it.
 *
 * Color is user data, applied via inline style (allowed — see colorPresets).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import { cn } from "./cn";
import { ITEM_COLOR_PRESETS } from "./colorPresets";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "./styleTokens";

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export interface ColorPickerProps {
  /** Current color (so the active swatch shows a check / the custom input
   *  seeds its value). */
  current?: string;
  /** Trigger + group label, already translated (§6.4). */
  label: string;
  /** "Clear / default color" option label, already translated. */
  clearLabel: string;
  /** Custom (free-form hex) input label, already translated. */
  customLabel: string;
  /** Pick a preset / custom color, or null to clear it. */
  onPick: (color: string | null) => void;
  /** Override the preset palette. Defaults to the shared 12-hue set. */
  presets?: readonly string[];
  /**
   * Extra classes for the TRIGGER pill only (#1562). Opt-in rather than a
   * blanket change to the pill, because the picker is also drawn in the
   * wikitag row where the floor is not wanted — this way one caller can raise
   * its touch target without moving the other.
   */
  triggerClassName?: string;
}

export function ColorPicker({
  current,
  label,
  clearLabel,
  customLabel,
  onPick,
  presets = ITEM_COLOR_PRESETS,
  triggerClassName,
}: ColorPickerProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Close on outside click / Esc while open.
  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Preset pick closes the panel; custom-hue tweaks keep it open so the user
  // can fine-tune via the native picker without it snapping shut.
  const pickPreset = useCallback(
    (color: string | null) => {
      onPick(color);
      setOpen(false);
    },
    [onPick],
  );

  // Preview swatches on the trigger: the current color, or the first three
  // presets as a hint when no color is set yet.
  const previews = current ? [current] : presets.slice(0, 3);
  const customSeed = current && HEX_RE.test(current) ? current : "#808080";

  // The native color input streams onChange on every drag tick. Keep a local
  // value for instant visual feedback and commit (onPick) on a trailing
  // debounce so one drag is ONE persist — not a write storm + last-response-
  // wins race (the tag-color path is a network UPDATE per tick otherwise).
  const [customValue, setCustomValue] = useState(customSeed);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Re-seed when the committed color changes from outside (or on (re)open) —
  // adjusted during render (the React "information from previous renders"
  // pattern) so the stale value never paints (#586).
  const [prevSeed, setPrevSeed] = useState(customSeed);
  if (prevSeed !== customSeed) {
    setPrevSeed(customSeed);
    setCustomValue(customSeed);
  }
  // Flush any pending commit timer on unmount.
  useEffect(
    () => () => {
      if (commitTimer.current) clearTimeout(commitTimer.current);
    },
    [],
  );
  const onCustomInput = useCallback(
    (value: string) => {
      setCustomValue(value);
      if (commitTimer.current) clearTimeout(commitTimer.current);
      commitTimer.current = setTimeout(() => onPick(value), 200);
    },
    [onPick],
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-dashed border-lumen-border-strong",
          "px-2 py-0.5 text-[0.6875rem] font-semibold text-lumen-text-secondary",
          "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
          triggerClassName,
        )}
      >
        <span aria-hidden className="inline-flex items-center gap-0.5">
          {previews.map((c, i) => (
            <span
              key={`${c}-${i}`}
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: c }}
            />
          ))}
        </span>
        {label}
      </button>

      {open && (
        <div
          role="group"
          aria-label={label}
          className={cn(
            // `w-fit` is the whole of #1875. The panel is a plain block in
            // normal flow, so with no width of its own it fills the parent:
            // in Settings > Schedule that parent is 712px, which stretched
            // `grid-cols-6` into 113px cells and scattered the 27px swatches
            // across the row. Mobile only looked right because its parent
            // happened to be narrow. `fit-content` also clamps to the space
            // available, so that narrow case keeps the same tight grid.
            //
            // A class rather than a prop because no call site wants a
            // different width — and `cn` is a plain join, not tailwind-merge
            // (see cn.ts), so a caller-passed width could not win here anyway.
            "mt-2 w-fit rounded-lg border border-lumen-border bg-lumen-bg p-2 shadow-lumen-md",
          )}
        >
          {/* On a phone each swatch is an icon-sized button around the same
              dot, as in TagHubEditBlock: the room left around the dot is the
              gap between two of them, so the grid closes its own. */}
          <div className="grid grid-cols-6 gap-1.5 max-md:gap-0">
            {presets.map((color) => {
              const active = current?.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={color}
                  aria-pressed={active}
                  title={color}
                  onClick={() => pickPreset(color)}
                  className={cn(
                    "group/swatch flex h-6 w-6 items-center justify-center rounded-md",
                    ICON_TAP_NARROW,
                    "transition-transform hover:scale-110",
                    // The dot fills the button on Desktop and would cover an
                    // inset ring. Raised, so the next swatch cannot paint over it.
                    "focus-ring-outside focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                    // The selected one is drawn at the icon-only floor on
                    // Desktop. tokens.css gives that only to a button whose
                    // direct child is the glyph, and here the dot is between.
                    active && "min-h-lumen-tap-min min-w-lumen-tap-min",
                  )}
                >
                  <span
                    aria-hidden
                    data-swatch-dot=""
                    className={cn(
                      "flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
                      active &&
                        "ring-2 ring-lumen-text ring-offset-1 ring-offset-lumen-bg md:size-lumen-tap-min",
                      // On Desktop the selected ring lies over the button's
                      // focus ring, so it takes the focus color itself.
                      active &&
                        "md:group-focus-visible/swatch:ring-lumen-accent",
                    )}
                    style={{ backgroundColor: color }}
                  >
                    {active && (
                      <Check
                        size={13}
                        aria-hidden
                        className="text-lumen-on-accent"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom (free-form hex) via the native color input — Desktop parity. */}
          <label
            className={cn(
              "mt-2 flex w-full cursor-pointer items-center gap-1.5 rounded-md px-2 py-1",
              "text-[0.75rem] font-medium text-lumen-text-secondary",
              "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
              CARD_BTN_TAP,
            )}
          >
            <input
              type="color"
              value={customValue}
              onChange={(e) => onCustomInput(e.target.value)}
              aria-label={customLabel}
              className="h-5 w-5 shrink-0 cursor-pointer rounded border border-lumen-border bg-transparent p-0"
            />
            {customLabel}
          </label>

          <button
            type="button"
            onClick={() => pickPreset(null)}
            className={cn(
              "mt-1 flex w-full items-center gap-1.5 rounded-md px-2 py-1",
              "text-[0.75rem] font-medium text-lumen-text-secondary",
              "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
              CARD_BTN_TAP,
            )}
          >
            <Palette size={13} aria-hidden />
            {clearLabel}
          </button>
        </div>
      )}
    </div>
  );
}
