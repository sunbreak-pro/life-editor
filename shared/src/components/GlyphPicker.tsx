import {
  createElement,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Check, Search, Tag } from "lucide-react";
import { WIDE_QUERY } from "../constants/breakpoints";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { recordGlyphPicked, useRecentGlyphs } from "../hooks/useRecentGlyphs";
import { isImeComposing } from "../utils/imeGuard";
import { BottomSheet } from "./BottomSheet";
import { cn } from "./cn";
import { Modal } from "./Modal";
import { SegmentedControl } from "./SegmentedControl";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "./styleTokens";
import { filterTagEmoji, TAG_EMOJI_GROUPS, type TagEmojiGroupId } from "./tagEmoji";
import { EmojiGlyph } from "./TagHeadingIcon";
import { isEmojiGlyph, isKnownGlyph, resolveTagIcon } from "./tagIcon";
import { filterTagIcons } from "./tagIconAliases";

/*
 * The one panel an emoji or a line icon is chosen from (#3168): a dialog in the
 * middle of the screen on Desktop, a sheet from the bottom on a phone. It is the
 * tag icon picker's panel (#2389, #1701) with a second kind behind a tab, moved
 * out of TagHub so that a host with nothing to do with tags can open it.
 *
 * Both frames portal to <body> and take a layer in the dialog stack, so whatever
 * opened the panel can neither clip it nor lose its own Escape to it (#1342).
 *
 * Pure presentation (§6.4): every string is injected, lumen-* tokens only.
 */

type GlyphKind = "emoji" | "icon";

/** Which kinds the panel offers. With one kind there are no tabs. */
export type GlyphKinds = "both" | GlyphKind;

export interface GlyphPickerLabels {
  /** Heading and accessible name of the panel. */
  title: string;
  /** Name of the close (×) button (#2500). */
  close: string;
  /** Accessible name of the pair of tabs. */
  tabs: string;
  emojiTab: string;
  iconTab: string;
  /** Placeholder and name of the search field, per tab. */
  searchEmoji: string;
  searchIcon: string;
  /** Shown in place of the grid when nothing matches, per tab. */
  noEmoji: string;
  noIcon: string;
  /**
   * The match count above the grid. A template with one `{count}` slot rather
   * than a function: every other string here is plain text a host can hand
   * straight from its catalog, and i18next leaves a single-brace slot alone
   * (its own interpolation is `{{…}}`).
   */
  count: string;
  /** Heading of the glyphs picked last. */
  recent: string;
  /** The row at the foot that picks nothing, i.e. the host's default. */
  clear: string;
  /** Headings of the emoji groups. */
  groups: Readonly<Record<TagEmojiGroupId, string>>;
}

export interface GlyphPickerProps {
  open: boolean;
  onClose: () => void;
  /** The glyph in use: an emoji, a curated icon name, or null for none. */
  value: string | null;
  kinds?: GlyphKinds;
  /** A glyph was picked, or null for the default. The panel then closes. */
  onPick: (value: string | null) => void;
  labels: GlyphPickerLabels;
}

/** How many of the last picks are drawn: one row of the grid in each frame. */
const RECENT_SHOWN = { wide: 10, narrow: 8 };

/** One glyph's box, in the grid and in the tag editor's strip alike. */
export const GLYPH_CELL = `h-8 w-8 ${ICON_TAP_NARROW}`;

/**
 * What stands in such a box. An icon takes the button's own colour, which is
 * why this is not TagHeadingIcon. The emoji is sized in rem, as the box is:
 * in px it would spill over its neighbours at the small font steps.
 */
export function GlyphMark({ value }: { value: string }) {
  if (isEmojiGlyph(value)) return <EmojiGlyph emoji={value} size="1.5rem" />;
  return createElement(resolveTagIcon(value) ?? Tag, {
    size: 15,
    "aria-hidden": true,
  });
}

export function GlyphPicker({
  open,
  onClose,
  value,
  kinds = "both",
  onPick,
  labels,
}: GlyphPickerProps): React.JSX.Element {
  const wide = useMediaQuery(WIDE_QUERY, true);

  const panel = (
    <GlyphPanel
      value={value}
      kinds={kinds}
      recentShown={wide ? RECENT_SHOWN.wide : RECENT_SHOWN.narrow}
      labels={labels}
      onPick={(next) => {
        if (next !== null) recordGlyphPicked(next);
        onPick(next);
        onClose();
      }}
    />
  );

  // A fixed height in both frames. Sized to its content the panel would shrink
  // as the matches do, and the field being typed in would move with its edge.
  return wide ? (
    <Modal
      open={open}
      onClose={onClose}
      title={labels.title}
      closeLabel={labels.close}
      fitViewport
      className="h-[32rem]"
    >
      {panel}
    </Modal>
  ) : (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={labels.title}
      closeLabel={labels.close}
      avoidKeyboard
      className="h-[78dvh]"
    >
      {panel}
    </BottomSheet>
  );
}

interface GlyphSection {
  id: string;
  /** Drawn above the cells, and the name of the group. */
  heading: string | null;
  choices: readonly string[];
}

interface GlyphPanelProps {
  value: string | null;
  kinds: GlyphKinds;
  recentShown: number;
  labels: GlyphPickerLabels;
  onPick: (value: string | null) => void;
}

/*
 * The panel's contents. A component of its own because both frames render
 * nothing while closed: the tab, the query and the keyboard cursor live here, so
 * they start afresh on every open without a reset step.
 */
function GlyphPanel({
  value,
  kinds,
  recentShown,
  labels,
  onPick,
}: GlyphPanelProps) {
  const recent = useRecentGlyphs();
  const [tab, setTab] = useState<GlyphKind>(
    value !== null && !isEmojiGlyph(value) ? "icon" : "emoji",
  );
  const kind = kinds === "both" ? tab : kinds;
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  /*
   * Which choice Enter would take. An INDEX into the drawn list rather than a
   * value, because the list is rebuilt on every keystroke and "the first match"
   * is what the user is aiming at while still typing — a remembered value would
   * either vanish from the list or stay selected off-screen.
   *
   * null = no keyboard cursor yet, which is the state an untouched panel opens
   * in. Highlighting a cell nobody aimed at would change how the grid reads on
   * open, and it is the one thing #1701 was not allowed to change.
   */
  const [active, setActive] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const emojiHits = useMemo(() => filterTagEmoji(query), [query]);
  const iconHits = useMemo(() => filterTagIcons(query), [query]);
  const hits = kind === "emoji" ? emojiHits : iconHits;

  const sections = useMemo((): readonly GlyphSection[] => {
    if (searching) return [{ id: "hits", heading: null, choices: hits }];
    const last = recent
      .filter(
        (glyph) =>
          isKnownGlyph(glyph) &&
          (kinds === "both" || isEmojiGlyph(glyph) === (kinds === "emoji")),
      )
      .slice(0, recentShown);
    return [
      ...(last.length > 0
        ? [{ id: "recent", heading: labels.recent, choices: last }]
        : []),
      ...(kind === "emoji"
        ? TAG_EMOJI_GROUPS.map((group) => ({
            id: group.id,
            heading: labels.groups[group.id],
            choices: group.items.map(([emoji]) => emoji),
          }))
        : [{ id: "icons", heading: null, choices: hits }]),
    ];
  }, [searching, hits, recent, recentShown, kinds, kind, labels]);

  const ids = useId();
  const gridId = `${ids}-grid`;
  // The section is part of the id: a glyph picked last is drawn a second time
  // in its own group.
  const cellId = (section: GlyphSection, glyph: string) =>
    `${ids}-${section.id}-${glyph}`;
  const cells = sections.flatMap((section) =>
    section.choices.map((glyph) => ({ glyph, id: cellId(section, glyph) })),
  );
  const activeCell = active === null ? undefined : cells[active];
  const activeId = activeCell?.id;

  /*
   * Bring the cell Enter would take into view: focus stays in the field, so the
   * browser scrolls nothing by itself. Both bars lie over the grid, so the cell
   * has to clear them as well, and their heights are read off the page because
   * they follow the font-size setting. Only the cursor and the query run this;
   * a user scrolling with the mouse is left alone. The optional call is for
   * jsdom, which has no scrollIntoView.
   */
  const headRef = useRef<HTMLDivElement | null>(null);
  const footRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const reveal = useCallback((cell: HTMLElement) => {
    const height = (bar: HTMLElement | null) =>
      `${bar?.getBoundingClientRect().height ?? 0}px`;
    cell.style.scrollMarginTop = height(headRef.current);
    cell.style.scrollMarginBottom = height(footRef.current);
    cell.scrollIntoView?.({ block: "nearest" });
  }, []);
  useEffect(() => {
    if (activeId !== undefined && activeRef.current) reveal(activeRef.current);
  }, [activeId, query, reveal]);

  // The field is the first thing the panel is for. Done here, on mount, rather
  // than left to the dialog's own "first focusable" pass: that pass runs a frame
  // later and steps aside when something inside already has focus.
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  /*
   * Keyboard in the search field (#1701). ↑ ↓ step ONE candidate, not one grid
   * row: ← → would be the natural within-row keys and they belong to the caret
   * in a text field, so stepping by a row would leave most glyphs unreachable
   * without the mouse. After a query the list is short anyway, which is the case
   * this is for.
   *
   * The IME guard is the first thing here, not a special case for Enter: while
   * a Japanese conversion is open, Enter CONFIRMS the conversion and ↑ ↓ walk
   * the candidate list. Acting on any of them would pick a glyph or move the
   * selection out from under a user who is still choosing a word. Escape is
   * guarded the same way inside the dialog.
   */
  const onSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (cells.length === 0) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => {
        // First press enters the list from the end it points at, so ↑ on an
        // untouched panel reaches the last glyph instead of the first.
        if (i === null) return step === 1 ? 0 : cells.length - 1;
        return (i + step + cells.length) % cells.length;
      });
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      // No cursor means nothing is aimed at, so Enter does nothing rather than
      // quietly taking whatever happens to sit first in the grid.
      if (activeCell) onPick(activeCell.glyph);
    }
  };

  const searchLabel =
    kind === "emoji" ? labels.searchEmoji : labels.searchIcon;
  // While searching, each tab says how many it holds, so a word that only the
  // other kind answers does not read as "nothing matches".
  const tabLabel = (text: string, count: number) =>
    searching ? `${text} ${count}` : text;

  return (
    <div className="flex min-h-full flex-col">
      {/* Sticky so the tabs, the field and the count stay put while the grid
          scrolls under them inside the frame's body. The background is the
          opaque panel token, never a translucent one: the glyphs pass behind.
          Both bars reach 1px past the edge: the frame's height is a fraction of
          a pixel on a phone, and a line of glyphs showed through the gap. */}
      <div
        ref={headRef}
        className="sticky -top-px z-10 bg-lumen-bg pb-2 pt-px"
      >
        {kinds === "both" && (
          <SegmentedControl
            label={labels.tabs}
            value={kind}
            onChange={(id) => {
              setTab(id === "icon" ? "icon" : "emoji");
              setActive(searching ? 0 : null);
            }}
            options={[
              {
                id: "emoji",
                label: tabLabel(labels.emojiTab, emojiHits.length),
              },
              { id: "icon", label: tabLabel(labels.iconTab, iconHits.length) },
            ]}
            className="mb-2"
          />
        )}
        <div className="relative">
          <Search
            size={13}
            aria-hidden
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-lumen-text-tertiary"
          />
          <input
            ref={searchRef}
            type="text"
            role="combobox"
            aria-expanded
            aria-controls={gridId}
            aria-label={searchLabel}
            aria-activedescendant={activeId}
            autoComplete="off"
            placeholder={searchLabel}
            value={query}
            /* Filtering runs on every change, INCLUDING the ones React raises
               mid-composition — that is what makes a half-typed 「きん」 narrow
               to 「きんとれ」 before the IME commits. Only the keys that would
               commit or navigate are guarded. */
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              // A typed query aims at its best match, so Enter takes it — which
              // is also what makes a single result one Enter away. An emptied
              // field goes back to having no cursor at all.
              setActive(next.trim() ? 0 : null);
            }}
            onKeyDown={onSearchKeyDown}
            className={cn(
              "w-full rounded-lumen-sm border border-lumen-border bg-lumen-bg py-1 pl-7 pr-2 text-[0.8rem] text-lumen-text",
              "placeholder:text-lumen-text-tertiary max-md:text-base",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
              CARD_BTN_TAP,
            )}
          />
        </div>
        <p
          aria-live="polite"
          className="mt-1 text-[0.75rem] text-lumen-text-tertiary"
        >
          {labels.count.replace("{count}", String(hits.length))}
        </p>
      </div>

      {hits.length === 0 ? (
        <p
          role="status"
          className="px-2 py-4 text-center text-[0.75rem] text-lumen-text-secondary"
        >
          {kind === "emoji" ? labels.noEmoji : labels.noIcon}
        </p>
      ) : (
        /* The search field's listbox (#1701), which is what lets
           `aria-activedescendant` name the cell ↑ ↓ moved to while the caret
           stays in the field. The cells stay real buttons carrying
           role="option": a mouse or a Tab still operates them, and only the
           announced role changes. */
        <div
          id={gridId}
          role="listbox"
          aria-label={kind === "emoji" ? labels.emojiTab : labels.iconTab}
          // Tab reaches the cells too, and the browser's own scroll does not
          // know about the bars. Keyboard focus only: a grid that moved under a
          // mouse press would take the click off the cell.
          onFocus={(e) => {
            if (e.target.matches(":focus-visible")) reveal(e.target);
          }}
          className="flex flex-col gap-2"
        >
          {sections.map((section) => (
            <div
              key={section.id}
              role="group"
              aria-label={section.heading ?? undefined}
            >
              {section.heading !== null && (
                <p
                  aria-hidden
                  className="mb-1 text-[0.75rem] font-semibold text-lumen-text-tertiary"
                >
                  {section.heading}
                </p>
              )}
              {/* Columns are as many as fit, each at least one button wide
                  (#2051). A fixed `grid-cols-8` is `minmax(0, 1fr)` per track,
                  so a narrower box would squeeze the tracks under the buttons
                  and let them spill sideways (#1289 in small). The track floor
                  follows the button size: 2rem on Desktop, ICON_TAP_NARROW's
                  width under 768px, where the gap closes (#2673). */}
              <div
                role="presentation"
                className={cn(
                  "grid justify-items-center gap-1 max-md:gap-0",
                  "grid-cols-[repeat(auto-fill,minmax(2rem,1fr))]",
                  "max-md:grid-cols-[repeat(auto-fill,minmax(var(--spacing-lumen-control-narrow),1fr))]",
                )}
              >
                {section.choices.map((glyph) => {
                  const id = cellId(section, glyph);
                  const isCurrent = value === glyph;
                  const isActive = id === activeId;
                  return (
                    <button
                      key={glyph}
                      ref={isActive ? activeRef : undefined}
                      id={id}
                      type="button"
                      role="option"
                      // An emoji is its own name: the screen reader says it in
                      // the device's language. An icon keeps lucide's.
                      aria-label={glyph}
                      /* Two different "this one" states, and ARIA has a word
                         for each: aria-selected is where the keyboard cursor
                         is, aria-current is the glyph already in use.
                         Collapsing them onto aria-selected would tell a screen
                         reader the cursor is somewhere it is not. */
                      aria-selected={isActive}
                      aria-current={isCurrent || undefined}
                      title={glyph}
                      onClick={() => onPick(glyph)}
                      className={cn(
                        GLYPH_CELL,
                        "flex items-center justify-center rounded-lumen-sm",
                        isCurrent
                          ? "bg-lumen-accent-subtle text-lumen-accent"
                          : "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
                        "transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                        // The keyboard cursor. Drawn as a ring rather than the
                        // selected fill so "what Enter takes" stays readable on
                        // top of "what is in use".
                        // `ring-inset` by hand: DOM focus stays in the search
                        // field, so the shared :focus-visible rule never
                        // reaches this one.
                        isActive && "ring-2 ring-inset ring-lumen-accent",
                      )}
                    >
                      <GlyphMark value={glyph} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Held at the foot like the tabs at the top: under 150 glyphs the way
          back to the default would otherwise be a scroll away. */}
      <div
        ref={footRef}
        className="sticky -bottom-px z-10 mt-auto bg-lumen-bg pb-px pt-2"
      >
        <button
          type="button"
          onClick={() => onPick(null)}
          className={cn(
            "flex w-full items-center gap-1.5 rounded-lumen-sm px-2 py-1 text-[0.75rem] font-medium text-lumen-text-secondary max-md:min-h-11",
            "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
          )}
        >
          <Check size={13} aria-hidden className={value ? "opacity-0" : ""} />
          {labels.clear}
        </button>
      </div>
    </div>
  );
}
