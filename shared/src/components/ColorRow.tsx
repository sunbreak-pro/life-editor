import { Plus } from "lucide-react";
import { cn } from "./cn";
import { TAG_ROW_COLORS } from "./colorPresets";
import { CARD_BTN_TAP, FOCUS_RING_TIGHT } from "./styleTokens";

/*
 * One row of circles for choosing a colour (#3168): no colour, the colours on
 * offer, and any other one. Both tag editors draw it, and a host with colours
 * of its own passes them in `colors`.
 *
 * It stays on ONE line at any width. Ten circles at the phone's control size
 * need 18.3rem, and a tag editor in a sheet on a 360px phone has less, so each
 * column has that size as its ceiling and narrows with the row, and the circle
 * narrows with its column. The height stays at the phone's control height.
 *
 * Pure presentation (§6.4): copy is injected, lumen-* tokens only. The colours
 * themselves are user data, applied inline.
 */

export interface ColorRowColor {
  /** What `onPick` reports, and what `value` is compared with. */
  value: string;
  /** The CSS colour the circle is painted with. */
  paint: string;
  /** Accessible name and tooltip, already translated. */
  label: string;
}

export interface ColorRowProps {
  value: string | null;
  onPick: (color: string | null) => void;
  /** Accessible name of the row. */
  label: string;
  /** Default: the eight tag colours. */
  colors?: readonly ColorRowColor[];
  /** Name of the "no colour" circle. Omit it and the circle is not drawn. */
  noneLabel?: string;
  /**
   * Name of the circle that opens the system's colour picker. Omit it and the
   * circle is not drawn. That picker reports every step of a drag, so a host
   * that draws it has to keep the colour as a draft.
   */
  otherLabel?: string;
}

const TAG_COLORS: readonly ColorRowColor[] = TAG_ROW_COLORS.map((hex) => ({
  value: hex,
  paint: hex,
  label: hex,
}));

const CELL = cn(
  "flex h-8 w-full min-w-0 items-center justify-center rounded-full px-0.5",
  CARD_BTN_TAP,
);

const DOT =
  "relative flex aspect-square w-full max-w-6 items-center justify-center overflow-hidden rounded-full";

/**
 * The chosen circle's ring. An outline, because its gap needs no colour and the
 * row sits on two different surfaces.
 */
const CHOSEN = "outline-2 outline-offset-2 outline-lumen-text";

const BUTTON = cn(
  CELL,
  // The circle nearly fills the button and would cover a ring inside it.
  // Raised, or the next circle paints over the ring where they touch.
  "focus-ring-outside focus-visible:relative focus-visible:z-10",
  FOCUS_RING_TIGHT,
);

const sameColor = (a: string, b: string | null): boolean =>
  a.toLowerCase() === b?.toLowerCase();

export function ColorRow({
  value,
  onPick,
  label,
  colors = TAG_COLORS,
  noneLabel,
  otherLabel,
}: ColorRowProps): React.JSX.Element {
  const isOther =
    value !== null && !colors.some((color) => sameColor(color.value, value));

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "grid w-full min-w-0 grid-flow-col justify-start",
        "auto-cols-[minmax(0,2rem)] max-md:auto-cols-[minmax(0,var(--spacing-lumen-control-narrow))]",
      )}
    >
      {noneLabel !== undefined && (
        <button
          type="button"
          aria-label={noneLabel}
          aria-pressed={value === null}
          title={noneLabel}
          onClick={() => onPick(null)}
          className={BUTTON}
        >
          <span
            aria-hidden
            data-swatch-dot=""
            className={cn(
              DOT,
              "border border-lumen-border-strong bg-lumen-bg",
              value === null && CHOSEN,
            )}
          >
            <span className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 -rotate-45 bg-lumen-danger" />
          </span>
        </button>
      )}

      {colors.map((color) => {
        const chosen = sameColor(color.value, value);
        return (
          <button
            key={color.value}
            type="button"
            aria-label={color.label}
            aria-pressed={chosen}
            title={color.label}
            onClick={() => onPick(color.value)}
            className={BUTTON}
          >
            <span
              aria-hidden
              data-swatch-dot=""
              className={cn(DOT, chosen && CHOSEN)}
              style={{ backgroundColor: color.paint }}
            />
          </button>
        );
      })}

      {otherLabel !== undefined && (
        // The native input lies over the circle, invisible, so a press anywhere
        // on it opens the picker and the browser's own swatch stays out of the
        // row. Its focus ring is invisible too, hence the one on the label.
        <label
          title={otherLabel}
          className={cn(
            CELL,
            "relative cursor-pointer",
            "has-[:focus-visible]:z-10 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-lumen-accent",
          )}
        >
          <input
            type="color"
            value={value ?? TAG_ROW_COLORS[0]}
            onChange={(e) => onPick(e.target.value)}
            aria-label={otherLabel}
            aria-current={isOther || undefined}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
          <span
            aria-hidden
            data-swatch-dot=""
            className={cn(
              DOT,
              isOther
                ? CHOSEN
                : "border border-dashed border-lumen-border-strong text-lumen-text-secondary",
            )}
            style={isOther ? { backgroundColor: value } : undefined}
          >
            {!isOther && <Plus size={12} />}
          </span>
        </label>
      )}
    </div>
  );
}
