import { useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "./cn";
import { stepSegmentFocus } from "./segmentedKeyNav";
import { WRAP_BTN_TAP } from "./styleTokens";

export interface SegmentedOption {
  id: string;
  /** Already-translated segment label (§6.4). */
  label: string;
  /**
   * Glyph drawn before the label (#2631), the narrow echo of HeaderTab's and
   * the same kind of node: sized to 14px and coloured by its aria-hidden
   * wrapper here. Omit it and the segment is drawn as before.
   */
  icon?: ReactNode;
}

/**
 * Which look a segment takes: its type, side padding and Desktop height.
 *
 *  - "md" — every in-panel track (schedule editors, the sidebar's kind tabs).
 *  - "sm" — the phone's SECTION tab band. It runs the full width at the top of
 *    every narrow screen, so it takes one step less type and a tighter gutter
 *    (#1039).
 *  - "compact" — the type tabs of the phone's quick add sheet (#3212). It was
 *    md with less height; since #3215 the two draw the same on a phone, which
 *    is the only place it is used.
 *
 * The size does not decide the height on a phone. There a SEGMENT is one control
 * high at every size (WRAP_BTN_TAP, #3215): the height "sm" already drew, which
 * every other control was then matched to. The track is its gutter taller.
 * Pressing is the same height as drawing. The 44px `::after` that "sm" and
 * "compact" hung over the pill is gone, because the owner chose 33px for the
 * press area too (2026-12-28).
 */
export type SegmentedControlSize = "md" | "sm" | "compact";

const SIZE_CLASSES: Record<SegmentedControlSize, string> = {
  md: `px-3 py-1.5 text-sm ${WRAP_BTN_TAP}`,
  sm: `px-2.5 py-1.5 text-xs ${WRAP_BTN_TAP}`,
  compact: `px-3 py-0.5 text-sm ${WRAP_BTN_TAP}`,
};

/*
 * The same two rows with the horizontal padding and one step of type given
 * back, used only under `singleLineLabels` (#1343).
 *
 * Written as its own table rather than appended to the one above because `cn`
 * is a plain string join: two px-* classes on the same button do not resolve
 * "last one wins", they let Tailwind's emit order decide (the #830 bug class,
 * `.claude/rules/frontend.md` §Gotchas). Exactly one padding class and one
 * type class must reach the element, so the caller picks a whole row.
 *
 * The padding is nearly free here: segments are flex-1, so their width comes
 * from the track and the label is centred inside whatever it gets — px-1.5
 * only lowers the floor a long label is allowed to reach, it does not move a
 * short one. The type step is the part that is actually visible, and it is
 * small (text-xs is lifted to 0.8125rem in tokens.css, so ~14.6px against
 * text-sm's ~15.8px at the default 18px root). Both together are what buy
 * three long labels a single row in a 320px panel.
 */
const SINGLE_LINE_SIZE_CLASSES: Record<SegmentedControlSize, string> = {
  md: `px-1.5 py-1.5 text-xs ${WRAP_BTN_TAP}`,
  sm: `px-1.5 py-1.5 text-xs ${WRAP_BTN_TAP}`,
  compact: `px-1.5 py-0.5 text-xs ${WRAP_BTN_TAP}`,
};

/*
 * `truncateLabels` (#2281): one more step of padding given back, since every
 * pixel of it is one the label loses before the "…". Own table, same `cn`
 * reason as above.
 */
const TRUNCATE_SIZE_CLASSES: Record<SegmentedControlSize, string> = {
  md: `px-1 py-1.5 text-xs ${WRAP_BTN_TAP}`,
  sm: `px-1 py-1.5 text-xs ${WRAP_BTN_TAP}`,
  compact: `px-1 py-0.5 text-xs ${WRAP_BTN_TAP}`,
};

/*
 * Weight of the selected segment (#2619). "sm" is the narrow layout's section
 * tab strip, which the prototype draws at 600 like the Desktop header tabs;
 * "md" and "compact" sit inside panels (the schedule sidebar's tab pair, the
 * editors, the quick add sheet) and keep 500. A table rather than appending
 * font-semibold, because `cn` is a plain join and two font-* classes would be
 * settled by emit order (#830).
 */
const ACTIVE_WEIGHT_CLASSES: Record<SegmentedControlSize, string> = {
  md: "font-medium",
  sm: "font-semibold",
  compact: "font-medium",
};

export interface SegmentedControlProps {
  options: SegmentedOption[];
  value: string;
  onChange: (id: string) => void;
  /** Already-translated accessible name for the tablist (§6.4). */
  label?: string;
  /**
   * Locks every segment while the host is busy applying the last choice
   * (#434). Pointer and keyboard both no-op, and the track reads as busy —
   * a silently-dropped click is what "押しても無反応" looked like.
   *
   * Deliberately NOT the `disabled` attribute: this is a tablist with a
   * roving tabindex, and every segment locks at once. A real `disabled`
   * would strip the whole track of focusable elements, so the browser would
   * dump keyboard focus on <body> mid-interaction and never bring it back.
   * `aria-disabled` + inert handlers keeps the focused segment focused,
   * which is also what the ARIA authoring practices ask for on tabs.
   */
  disabled?: boolean;
  /** Vertical density — see SegmentedControlSize. Default "md". */
  size?: SegmentedControlSize;
  /**
   * Keeps every label on ONE line and lets the TRACK wrap instead (#1343).
   *
   * Most tracks hold a word or two per segment and never meet this. The
   * Schedule detail panel is the exception: three tabs (ja 今日の流れ /
   * 本日の Todo / 繰り返し, en Today's flow / Today's Todo / Repeats) share a
   * 320px panel, which leaves roughly 67px of text room per segment at the
   * default 18px root. The two long ones broke mid-label (「今日の流」+「れ」,
   * "Today's" + "flow") while 繰り返し stayed on one line, so the three tabs
   * stopped looking like one control. #1207 aligned the broken labels; it did
   * not stop them breaking.
   *
   * The answer is the one #1264 reached for the since-removed tour footer: the
   * text is nowrap and the ROW is what gives. CJK offers a break between any two
   * glyphs, so a squeezed flex row will always find one — refusing the break
   * has to come first, and something else then has to absorb the overrun.
   * Here that is flex-wrap on the track: at the panel's 240px minimum, or at
   * the top of the font-size slider, the segments fall into two rows with
   * every label still intact, instead of one row of shredded ones.
   *
   * Not the default, but no longer only the sidebar's: #1517 turned it on for
   * FrequencyEditor too. That call site is named here because this comment used
   * to hold it up as the counter-example — "en 'Every N days' is a label that
   * genuinely should keep wrapping" — and the phone disproved it. One segment
   * wrapping takes the whole track to two rows of double height, so the four
   * repeat choices stopped reading as one control; 2×2 with intact labels is
   * the better of the two shapes. The remaining call sites still fit on one
   * line and do not pass the flag.
   */
  singleLineLabels?: boolean;
  /**
   * Keeps the track on ONE row and lets the LABELS give way instead (#2281):
   * every segment shrinks to an equal share, and a label that still does not
   * fit ends in "…" (the full label stays on `title`). The Schedule panel's
   * wrapped track still pushed 繰り返し past the edge at its 240px minimum.
   * Wins over `singleLineLabels` when both are passed.
   */
  truncateLabels?: boolean;
  className?: string;
}

/*
 * Mobile-standard segmented control (target-IA — the narrow-width echo of the
 * Desktop HeaderTabs). Recessed track (bg-secondary) with equal-width
 * segments; the active segment lifts onto the base surface with a small
 * elevation. No badges (Mobile drops the count pills). WAI-ARIA tablist with
 * roving tabindex: ←/→ and ↑/↓ move focus + activate (shared
 * stepSegmentFocus — the same keys as its two radiogroup siblings, #779).
 * Pure presentation: labels
 * injected already-translated (§6.4), lumen-* tokens only (§5). Segments carry
 * horizontal padding at both sizes so they stay visually separated even under
 * intrinsic (w-auto) width, where flex-1 no longer pads them apart.
 */
export function SegmentedControl({
  options,
  value,
  onChange,
  label,
  disabled = false,
  size = "md",
  singleLineLabels = false,
  truncateLabels = false,
  className,
}: SegmentedControlProps) {
  const wrapTrack = singleLineLabels && !truncateLabels;
  const sizeClasses = truncateLabels
    ? TRUNCATE_SIZE_CLASSES[size]
    : singleLineLabels
      ? SINGLE_LINE_SIZE_CLASSES[size]
      : SIZE_CLASSES[size];
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // Keeps the tablist keyboard-reachable when value matches no option:
  // the first segment falls back to tabindex 0 (roving-tabindex invariant).
  const activeIndex = options.findIndex((o) => o.id === value);

  const handleKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (disabled) return;
    const next = stepSegmentFocus(e, index, options, refs);
    if (next) onChange(next.id);
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      // No `aria-busy` here (#1804): `disabled` is passed for two different
      // reasons — FrequencyEditor locks the track while a conversion runs,
      // and other hosts lock it because the choice does not apply yet — and
      // the track itself cannot tell them apart. Claiming "busy" for both
      // announced work that was not happening, and the one host where it IS
      // happening already says so on its own wrapper, next to a role=status
      // line naming the reason.
      className={cn(
        "flex gap-0.5 rounded-lumen-md bg-lumen-bg-secondary p-0.5",
        // What absorbs the overrun once the labels refuse to break: the row
        // splits, not the words (see singleLineLabels). gap-0.5 already
        // spaces both axes, so the second row needs nothing of its own.
        wrapTrack && "flex-wrap",
        className,
      )}
    >
      {options.map((option, i) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-disabled={disabled || undefined}
            tabIndex={active || (activeIndex === -1 && i === 0) ? 0 : -1}
            title={truncateLabels ? option.label : undefined}
            onClick={disabled ? undefined : () => onChange(option.id)}
            onKeyDown={(e) => handleKeyDown(e, i)}
            className={cn(
              // A FLEX box, not a plain block (#1207). The track stretches
              // every segment to the tallest one, so as soon as one label
              // wraps, a one-line label sits pinned at the top of its own
              // button while its neighbours fill theirs — the three labels
              // stop sharing a baseline. Centring inside each segment lines
              // them up whatever the line count. Single-line rows are
              // unaffected: the height is still content + padding, and the
              // text was already in the middle of it.
              "flex flex-1 items-center justify-center rounded-lumen-sm text-center",
              option.icon != null && "gap-1",
              singleLineLabels && !truncateLabels && "whitespace-nowrap",
              // min-w-0: a flex item will not shrink below its content
              // without it, and the label's ellipsis never gets a chance.
              truncateLabels && "min-w-0",
              sizeClasses,
              "transition-colors focus-visible:outline-none",
              "focus-visible:ring-2 focus-visible:ring-lumen-accent",
              disabled && "cursor-not-allowed opacity-60",
              active
                ? cn(
                    "bg-lumen-bg text-lumen-text shadow-lumen-sm",
                    ACTIVE_WEIGHT_CLASSES[size],
                  )
                : "text-lumen-text-secondary",
            )}
          >
            {option.icon != null && (
              <span
                aria-hidden
                className={cn(
                  "inline-flex shrink-0 [&>svg]:size-3.5",
                  active ? "text-lumen-accent" : "text-lumen-text-tertiary",
                )}
              >
                {option.icon}
              </span>
            )}
            {truncateLabels ? (
              <span className="min-w-0 truncate">{option.label}</span>
            ) : (
              option.label
            )}
          </button>
        );
      })}
    </div>
  );
}
