import type { KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import {
  CARD_BTN_TAP,
  FRAMED_FIELD_NARROW,
  ICON_TAP_NARROW,
} from "./styleTokens";
import { emojiChipStyle } from "./tagIcon";
import { TagHeadingIcon } from "./TagHeadingIcon";

/*
 * TagPill — the shared chip for one tag (DU-F Step 6; moved out of
 * web/src/wikitag into the parts layer by #1291).
 *
 * WHY it moved: it is the only chip the app draws for a tag, and #1291 asked
 * for a tag's icon to appear everywhere its NAME appears. A chip that lives in
 * the web host cannot be the answer to "everywhere" — shared/src/components is
 * where cross-host UI belongs (CLAUDE.md §6), and it is what the notes filter
 * surface (#1288, rebuilding in its own lane) can adopt without reaching into
 * another host's folder.
 *
 * Leading glyph: the tag's own icon, resolved by <TagHeadingIcon> — the same
 * one read path the tag headings, the master list and the Tag hub use, so
 * editing an icon moves every surface at once (#1291 DoD). It REPLACES the
 * colour dot this chip used to draw: the glyph is already tinted with the tag
 * colour, so keeping both said the same thing twice, and a tag with no icon
 * still gets the generic Tag glyph rather than nothing — the same fallback the
 * master list has always shown.
 *
 * Shape and colour (#2391): a round pill on `lumen-bg-secondary`, with the tag's
 * colour on its glyph alone. The tinted face it used to wear is gone because a
 * note's links now sit in the same row as squares in their kind's colour, and
 * the two have to read apart at a glance: round is a tag, square is a link. The
 * text color stays lumen-text, which meets contrast on both themes. An emoji
 * cannot be tinted, so a tag that wears one shows its colour on the face after
 * all, as a light wash (#3168).
 *
 * The remove handler is optional so the pill is reusable in read-only surfaces
 * (row-end summary) and in the editable TagPicker (with X).
 */
export interface TagPillProps {
  name: string;
  color: string | null;
  /** Icon name or emoji from `wiki_tags.icon`; null → the generic glyph. */
  icon?: string | null;
  onRemove?: () => void;
  /** Already-translated aria-label for the remove button (#412). */
  removeLabel?: string;
  size?: "sm" | "md";
  /**
   * On a phone, give the remove X the square of the other icon-only buttons
   * and draw the pill at that same height (#3215). The default stays the
   * icon-only floor, so a read-only or Desktop pill keeps its size. The
   * negative margins keep the square from pushing the pill's border out.
   * `"narrow"` (#2291) is for a host drawn at both widths; `true` pulls the
   * margins in at every width, so it is for a phone-only host.
   */
  touch?: boolean | "narrow";
  /**
   * #3013: draw the colour this tag paints an item with, as a small square in
   * place of the glyph. The event and todo editors pass it for an item's only
   * tag, where the chip is the one place left that says which colour it gets.
   */
  swatch?: boolean;
  /**
   * #3013: the chip is one choice of "which tag colours this item". The square
   * and the name become one `role="radio"` button, and the remove X stays a
   * button of its own beside it. Implies `swatch`.
   */
  choice?: {
    checked: boolean;
    /** Already-translated name of the radio. */
    label: string;
    onChoose: () => void;
    /**
     * The radio's place in the Tab order and its arrow keys. The host that
     * knows the whole row of chips decides both, as a radio group does: one
     * radio in the Tab order, arrows to its neighbours.
     */
    tabIndex?: number;
    onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  };
}

export function TagPill({
  name,
  color,
  icon = null,
  onRemove,
  removeLabel,
  size = "sm",
  touch = false,
  swatch = false,
  choice,
}: TagPillProps) {
  // Horizontal padding only — the pill's HEIGHT now comes from the remove
  // button's hit-area floor (styles/tokens.css), so a py-* here would just
  // fight it. Pills without a remove button keep their own vertical padding.
  const padding = size === "sm" ? "px-2 py-0.5" : "px-2.5 py-1";
  const fontSize = size === "sm" ? "text-xs" : "text-sm";
  const iconSize = size === "sm" ? 14 : 16;
  // One step under the remove X so the glyph reads as part of the label rather
  // than as a second control.
  const glyphSize = size === "sm" ? 12 : 14;
  const checked = choice?.checked === true;
  // A chip that can be pressed is one of the phone's one-line controls. The
  // pill carries the height and its choice button fills it, so the border
  // stands level with the buttons in the same row (#3215).
  const pressable =
    choice !== undefined || (touch !== false && onRemove !== undefined);
  // That height leaves no second line, so a name longer than the row is cut.
  // It needs a host that caps the pill at the row's width (TagPicker).
  const cut = pressable && "max-md:min-w-0 max-md:truncate";

  const lead =
    swatch || choice ? (
      <span
        aria-hidden
        data-tag-swatch=""
        style={color ? { backgroundColor: color } : undefined}
        // A tag with no colour leaves the item in the standard event colour,
        // so its square shows that colour rather than nothing.
        className={cn(
          "size-2.5 shrink-0 rounded-[2px]",
          !color &&
            "border border-lumen-schedule-event-border bg-lumen-schedule-event-bg",
        )}
      />
    ) : (
      <TagHeadingIcon icon={icon} color={color} size={glyphSize} />
    );

  return (
    <span
      data-tag-choice={choice ? (checked ? "checked" : "") : undefined}
      // The chosen chip wears its tag's colour as the border. The square already
      // says the colour, so a chip that draws one gets no wash.
      style={
        swatch || choice
          ? checked && color
            ? { borderColor: color }
            : undefined
          : emojiChipStyle(icon, color)
      }
      className={cn(
        "inline-flex items-center gap-1 rounded-lumen-full border bg-lumen-bg-secondary",
        checked && !color ? "border-lumen-border-strong" : "border-lumen-border",
        padding,
        fontSize,
        "text-lumen-text",
        pressable && CARD_BTN_TAP,
      )}
    >
      {choice ? (
        <button
          type="button"
          role="radio"
          aria-checked={checked}
          aria-label={choice.label}
          tabIndex={choice.tabIndex}
          onClick={choice.onChoose}
          onKeyDown={choice.onKeyDown}
          // Outside: it has no padding, so an inset ring would cross the dot.
          className={cn(
            "focus-ring-outside inline-flex items-center gap-1 rounded-lumen-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent",
            FRAMED_FIELD_NARROW,
            "max-md:min-w-0",
          )}
        >
          {lead}
          <span className={cn(checked && "font-semibold", cut)}>{name}</span>
        </button>
      ) : (
        <>
          {lead}
          <span className={cn(cut)}>{name}</span>
        </>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? `Remove tag ${name}`}
          className={cn(
            "rounded-lumen-sm text-lumen-text-secondary hover:text-lumen-danger focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent",
            touch === true &&
              cn(
                "-my-2 -mr-2.5 inline-flex items-center justify-center",
                ICON_TAP_NARROW,
              ),
            // #2474: the right margin cancels the pill's own right padding
            // and no more, so the square ends inside the pill's border. At
            // `-mr-2.5` an sm pill's square ran past it, into the gap before
            // the next control and past the end of a scrolling chip strip.
            touch === "narrow" &&
              cn(
                "max-md:-my-2 max-md:inline-flex max-md:items-center max-md:justify-center",
                ICON_TAP_NARROW,
                size === "sm" ? "max-md:-mr-2" : "max-md:-mr-2.5",
              ),
          )}
        >
          <X size={iconSize} aria-hidden />
        </button>
      )}
    </span>
  );
}
