import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { recordGlyphPicked, useRecentGlyphs } from "../../hooks/useRecentGlyphs";
import { cn } from "../cn";
import {
  GLYPH_CELL,
  GlyphMark,
  GlyphPicker,
  type GlyphPickerLabels,
} from "../GlyphPicker";
import { CARD_BTN_TAP } from "../styleTokens";
import { TAG_EMOJI_GROUPS } from "../tagEmoji";
import { TagHeadingIcon } from "../TagHeadingIcon";
import { isEmojiGlyph, isKnownGlyph } from "../tagIcon";

/**
 * The strings the picker draws, already translated (§6.4). A small bag rather
 * than the whole panel's label set (#1643): the picker moved out of the
 * retired tag modal, and taking that bag with it would have kept every future
 * host owing copy it never shows.
 */
export interface TagIconPickerLabels {
  /** Name of the strip. */
  iconLabel: string;
  /** Names the strip's first cell while the tag wears the default icon. */
  defaultLabel: string;
  /** The button under the strip that opens the panel ("Show more"). */
  moreLabel: string;
  /** The panel's own strings. */
  picker: GlyphPickerLabels;
}

export interface TagIconPickerProps {
  /** An emoji, a curated icon name, or null for the default icon. */
  current: string | null;
  color: string | null;
  onPick: (icon: string | null) => void;
  labels: TagIconPickerLabels;
}

/**
 * How many glyphs the strip draws before its own clip takes over: the current
 * one plus the ones on offer. A fixed number, not a measurement — jsdom has no
 * layout (CLAUDE.md §7.1), so a count derived from the width could not be
 * tested, and the row's `overflow-hidden` is what actually decides how many
 * show on a narrow sheet. The number only has to be at least what the widest
 * host can fit.
 */
const STRIP_COUNT = 10;

/** What the strip offers until enough has been picked to fill it. */
const STARTERS: readonly string[] = TAG_EMOJI_GROUPS[0].items.map(
  ([emoji]) => emoji,
);

/**
 * A tag's emoji or icon: a one-row strip (the current one first, then the ones
 * picked last) with a "show more" button under it, which opens the panel of
 * everything on offer (#2389, #3168).
 */
export function TagIconPicker({
  current,
  color,
  onPick,
  labels,
}: TagIconPickerProps) {
  const [open, setOpen] = useState(false);
  const recent = useRecentGlyphs();

  const offered = useMemo(
    () =>
      [...new Set([...recent.filter(isKnownGlyph), ...STARTERS])]
        .filter((glyph) => glyph !== current)
        .slice(0, STRIP_COUNT - 1),
    [recent, current],
  );

  return (
    <div className="min-w-0 flex-1">
      {/* The row's overflow is hidden on purpose: whatever does not fit wraps to
          a second line that is cut off, which is how "one row" holds at any
          width without measuring. The 2px padding is room for the focus ring,
          which `overflow-hidden` would otherwise slice off at the top and
          bottom. Glyphs past the fold stay in the tab order (they cannot be
          told apart from visible ones without layout); the panel is where a
          keyboard user is expected to look for anything beyond the first few. */}
      <div
        role="group"
        aria-label={labels.iconLabel}
        // Narrow: one cell plus the p-0.5 at each end. Only the COLUMN gap
        // closes (#2673): with no row gap the folded second line would start
        // inside the bottom padding, which `overflow-hidden` does not clip.
        className="flex h-9 flex-wrap gap-1 overflow-hidden p-0.5 max-md:h-[calc(var(--spacing-lumen-control-narrow)+var(--spacing))] max-md:gap-x-0"
      >
        <div
          role="img"
          aria-label={current ?? labels.defaultLabel}
          title={current ?? labels.defaultLabel}
          className={cn(
            GLYPH_CELL,
            "flex shrink-0 items-center justify-center rounded-lumen-sm bg-lumen-accent-subtle text-lumen-accent",
          )}
        >
          {isEmojiGlyph(current) ? (
            <GlyphMark value={current} />
          ) : (
            <TagHeadingIcon icon={current} color={color} />
          )}
        </div>
        {offered.map((glyph) => (
          <button
            key={glyph}
            type="button"
            aria-label={glyph}
            title={glyph}
            onClick={() => {
              recordGlyphPicked(glyph);
              onPick(glyph);
            }}
            className={cn(
              GLYPH_CELL,
              "flex shrink-0 items-center justify-center rounded-lumen-sm text-lumen-text-secondary",
              "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
            )}
          >
            <GlyphMark value={glyph} />
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={cn(
          // `whitespace-nowrap` (#2496): squeezed beside a label column the
          // button broke "Show more" over three lines instead of moving.
          "mt-1 flex items-center gap-1 whitespace-nowrap rounded-lumen-sm px-1.5 py-1 text-sm text-lumen-text-secondary",
          "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
          CARD_BTN_TAP,
        )}
      >
        {labels.moreLabel}
        <ChevronRight size={14} aria-hidden />
      </button>

      <GlyphPicker
        open={open}
        onClose={() => setOpen(false)}
        value={current}
        onPick={onPick}
        labels={labels.picker}
      />
    </div>
  );
}
