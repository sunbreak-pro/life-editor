import { useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "./cn";
import { stepSegmentFocus } from "./segmentedKeyNav";
import { TAP_TARGET_TALL } from "./styleTokens";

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
 * How much vertical room a segment takes (#1039).
 *
 *  - "md" — the original. Every in-panel use (schedule editors, the sidebar
 *    tab pair) keeps it: those sit in their own boxes where 4px changes
 *    nothing, and shrinking the type there would just make them harder to read.
 *    The sidebar tabs do end up a step smaller since #1343, but not for
 *    density — see `singleLineLabels`, where the type is part of what buys
 *    three long labels a single row.
 *  - "sm" — the mobile SECTION tab band, which is a different problem. It runs
 *    the full width at the very top of every narrow screen, so its height is
 *    subtracted from the content on all seven sections at once ("要素を圧迫
 *    している"). One step down on the type and a slightly tighter gutter take
 *    the band from 36px to 32px.
 *
 * The touch target does NOT follow the box down: "sm" carries TAP_TARGET_TALL,
 * which hangs an invisible 44px hit area over the smaller pill. The band
 * therefore ends up EASIER to hit than it was before this size existed (36px),
 * while reading as less furniture.
 *
 * #1512 re-measured this band at 33px and filed it as an undersized target.
 * It is NOT one, and the size table is deliberately unchanged: the audit read
 * `getBoundingClientRect()` on the button, which cannot see a ::after, and the
 * hit area it missed is the 44px one above. Growing the pill to match the
 * number would put back the very height #1039 was asked to remove ("要素を
 * 圧迫している") — so the fix stayed on the row's ICON buttons, whose targets
 * were short in a way a pseudo-element could not repair (Undo/Redo sit
 * gap-0.5 apart, so widening their hit areas would overlap each other).
 *
 * That change makes this band's overhang free, as a side effect worth knowing:
 * the row is now as tall as the 44px ::after, so the ~6px it used to hang past
 * the track — the part TAP_TARGET_TALL's own doc-comment asks callers to check
 * their surroundings for — no longer reaches past the row at all.
 *
 *  - "compact" — the type tabs of the phone's quick add sheet (#3212). "md"
 *    draws a ~54px track there, taller than the title field above it. This one
 *    keeps md's type and draws the whole track, gutter included, at the 40px
 *    of the phone's icon buttons. "sm" is not it: its track is ~37px and its
 *    type and weight are the section band's. The 44px target stays, on the
 *    same ::after as "sm", so it needs ~5px of empty space above and below.
 */
export type SegmentedControlSize = "md" | "sm" | "compact";

/**
 * The 44px floor "md" takes on a phone (#1832).
 *
 * `max-md:` and not a bare `min-h-11`, so Desktop keeps every one of these
 * tracks at the height it is drawn at today — the rule the size table's own
 * note asks for. The BOX grows here rather than a TAP_TARGET_TALL ::after,
 * unlike "sm": that hit area is `inset-x-0` and hangs ~6px past the control,
 * which is safe in the section band (empty padding above and below) and not
 * in a panel, where `singleLineLabels` can wrap the track into two rows whose
 * neighbours sit 2px apart.
 */
const MD_TAP_FLOOR = "max-md:min-h-11";

/**
 * "compact"'s height (#3212). The 0.25rem taken off is the track's own `p-0.5`
 * above and below, so it is the TRACK that measures 40px. A floor rather than
 * a height, so a label that wraps still grows the segment.
 */
const COMPACT_BOX = `min-h-[calc(var(--spacing-lumen-tap-touch)-0.25rem)] ${TAP_TARGET_TALL}`;

const SIZE_CLASSES: Record<SegmentedControlSize, string> = {
  md: `px-3 py-1.5 text-sm ${MD_TAP_FLOOR}`,
  sm: `px-2.5 py-1.5 text-xs ${TAP_TARGET_TALL}`,
  compact: `px-3 py-0.5 text-sm ${COMPACT_BOX}`,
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
  md: `px-1.5 py-1.5 text-xs ${MD_TAP_FLOOR}`,
  sm: `px-1.5 py-1.5 text-xs ${TAP_TARGET_TALL}`,
  compact: `px-1.5 py-0.5 text-xs ${COMPACT_BOX}`,
};

/*
 * `truncateLabels` (#2281): one more step of padding given back, since every
 * pixel of it is one the label loses before the "…". Own table, same `cn`
 * reason as above.
 */
const TRUNCATE_SIZE_CLASSES: Record<SegmentedControlSize, string> = {
  md: `px-1 py-1.5 text-xs ${MD_TAP_FLOOR}`,
  sm: `px-1 py-1.5 text-xs ${TAP_TARGET_TALL}`,
  compact: `px-1 py-0.5 text-xs ${COMPACT_BOX}`,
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
