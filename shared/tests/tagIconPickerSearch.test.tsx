import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  TAG_EMOJI_CHOICES,
  TAG_ICON_CHOICES,
  TagIconPicker,
} from "../src/components";
import { clearRecentGlyphs } from "../src/hooks/useRecentGlyphs";
import { GLYPH_PICKER_LABELS, TAG_ICON_LABELS } from "./tagHubLabels";

/*
 * #1701 — the icon picker's search field.
 *
 * #1700 took the curated set to 146 glyphs in a flat 8-column grid, which is
 * past what anyone finds anything in by eye, and the names it would be scanned
 * by are lucide's English ones. The field matches those AND a Japanese alias
 * table, and has to keep doing so while a Japanese IME is mid-conversion —
 * which is where the two failure modes live: filtering that waits for the
 * commit shows a stale list, and an Enter/Escape acted on before the commit
 * picks an icon the user never chose.
 *
 * #2389 moved the field into the panel that "Show more" opens, so every case
 * starts by opening it. #3168 put the emoji beside the icons behind a tab, and
 * every rule here holds on both: the two tabs share the field and its keys.
 */

const TABS = [
  {
    tab: "icons",
    // A tag wearing an icon is what opens the panel on this tab.
    current: "Zap",
    all: TAG_ICON_CHOICES,
    searchLabel: GLYPH_PICKER_LABELS.searchIcon,
    noMatch: GLYPH_PICKER_LABELS.noIcon,
    /** A half-typed reading with several answers, one of which is `hit`. */
    kana: { query: "きん", hit: "Dumbbell" },
    kanji: { query: "貯金", hit: "PiggyBank" },
    english: { query: "dumb", hit: "Dumbbell" },
  },
  {
    tab: "emoji",
    current: null,
    all: TAG_EMOJI_CHOICES,
    searchLabel: GLYPH_PICKER_LABELS.searchEmoji,
    noMatch: GLYPH_PICKER_LABELS.noEmoji,
    kana: { query: "きん", hit: "💪" },
    kanji: { query: "寿司", hit: "🍣" },
    english: { query: "sush", hit: "🍣" },
  },
];

const TITLE = GLYPH_PICKER_LABELS.title;
const dialog = (): HTMLElement | null =>
  screen.queryByRole("dialog", { name: TITLE });

/** The glyphs currently drawn in the grid, in order. */
const shown = (): string[] =>
  screen
    .queryAllByRole("option")
    .map((el) => el.getAttribute("aria-label") ?? "");

const selected = (): (string | null)[] =>
  screen
    .queryAllByRole("option", { selected: true })
    .map((el) => el.getAttribute("aria-label"));

beforeEach(clearRecentGlyphs);

describe.each(TABS)(
  "glyph search on the $tab tab",
  ({ current, all, searchLabel, noMatch, kana, kanji, english }) => {
    function openPicker(onPick = vi.fn()) {
      render(
        <TagIconPicker
          current={current}
          color={null}
          onPick={onPick}
          labels={TAG_ICON_LABELS}
        />,
      );
      fireEvent.click(
        screen.getByRole("button", { name: TAG_ICON_LABELS.moreLabel }),
      );
      return {
        onPick,
        search: screen.getByRole("combobox", { name: searchLabel }),
      };
    }

    describe("what the query keeps", () => {
      it("draws the whole set before anything is typed", () => {
        openPicker();

        expect(shown()).toEqual([...all]);
      });

      it("finds a glyph by a half-typed Japanese reading", () => {
        const { search } = openPicker();

        fireEvent.change(search, { target: { value: kana.query } });

        expect(shown()).toContain(kana.hit);
        expect(shown().length).toBeLessThan(all.length);
      });

      it("finds a glyph by its kanji word", () => {
        const { search } = openPicker();

        fireEvent.change(search, { target: { value: kanji.query } });

        expect(shown()).toEqual([kanji.hit]);
      });

      it("finds a glyph by part of its English name", () => {
        const { search } = openPicker();

        fireEvent.change(search, { target: { value: english.query } });

        expect(shown()).toEqual([english.hit]);
      });

      it("says so when nothing matches, instead of drawing an empty grid", () => {
        const { search } = openPicker();

        fireEvent.change(search, { target: { value: "ぬりかべ" } });

        expect(shown()).toEqual([]);
        expect(screen.getByRole("status")).toHaveTextContent(noMatch);
      });

      it("puts the whole set back when the field is cleared", () => {
        const { search } = openPicker();
        fireEvent.change(search, { target: { value: kanji.query } });

        fireEvent.change(search, { target: { value: "" } });

        expect(shown()).toEqual([...all]);
      });

      it("filters on a change raised mid-composition", () => {
        // Waiting for compositionend would leave the grid showing the pre-IME
        // list for the whole time the user is choosing a candidate (#1701
        // item 4).
        const { search } = openPicker();

        fireEvent.compositionStart(search);
        fireEvent.change(search, { target: { value: kana.query } });

        expect(shown()).toContain(kana.hit);
        expect(shown().length).toBeLessThan(all.length);
      });
    });

    describe("the keyboard", () => {
      it("highlights nothing until a key or a query says where to aim", () => {
        const { search } = openPicker();

        expect(search.getAttribute("aria-activedescendant")).toBeNull();
        expect(selected()).toEqual([]);
      });

      it("aims at the first match as soon as a query is typed", () => {
        const { search } = openPicker();

        fireEvent.change(search, { target: { value: kana.query } });

        expect(selected()).toEqual([shown()[0]]);
      });

      it("steps the highlight with ArrowDown and ArrowUp", () => {
        const { search } = openPicker();
        fireEvent.change(search, { target: { value: kana.query } });
        const list = shown();

        fireEvent.keyDown(search, { key: "ArrowDown" });
        expect(selected()).toEqual([list[1]]);

        fireEvent.keyDown(search, { key: "ArrowUp" });
        expect(selected()).toEqual([list[0]]);
      });

      it("names the highlighted cell on the field (aria-activedescendant)", () => {
        const { search } = openPicker();

        for (const key of ["ArrowDown", "ArrowDown", "ArrowDown"]) {
          fireEvent.keyDown(search, { key });
          const id = search.getAttribute("aria-activedescendant");
          const cell = screen.getByRole("option", { selected: true });
          expect(cell.id).toBe(id);
        }
        expect(selected()).toEqual([all[2]]);
      });

      it("wraps around rather than stopping at the ends", () => {
        const { search } = openPicker();
        fireEvent.change(search, { target: { value: kanji.query } });

        fireEvent.keyDown(search, { key: "ArrowDown" });

        // One match, so the step has to land back on it — a clamp at length
        // would read an index past the end and leave Enter with nothing to
        // take.
        expect(selected()).toEqual([kanji.hit]);
      });

      it("picks the highlighted glyph on Enter", () => {
        const { search, onPick } = openPicker();
        fireEvent.change(search, { target: { value: kanji.query } });

        fireEvent.keyDown(search, { key: "Enter" });

        expect(onPick).toHaveBeenCalledExactlyOnceWith(kanji.hit);
        expect(dialog()).toBeNull();
      });

      it("does nothing on Enter while nothing is highlighted", () => {
        // Nothing was typed and no arrow was pressed, so there is no candidate
        // — committing the grid's first cell would be picking for the user.
        const { search, onPick } = openPicker();

        fireEvent.keyDown(search, { key: "Enter" });

        expect(onPick).not.toHaveBeenCalled();
        expect(dialog()).not.toBeNull();
      });

      it("reaches the last glyph with ArrowUp from an untouched panel", () => {
        const { search } = openPicker();

        fireEvent.keyDown(search, { key: "ArrowUp" });

        expect(selected()).toEqual([all[all.length - 1]]);
      });
    });

    describe("the IME is not interrupted (§frontend gotcha)", () => {
      it("does not pick on the Enter that confirms a conversion", () => {
        const { search, onPick } = openPicker();
        fireEvent.change(search, { target: { value: kanji.query } });

        fireEvent.keyDown(search, { key: "Enter", isComposing: true });

        expect(onPick).not.toHaveBeenCalled();
        expect(dialog()).not.toBeNull();
      });

      it("does not pick on WebKit's keyCode 229 Enter", () => {
        // WebKit reports the Enter that CONFIRMS a conversion with
        // `isComposing: false` and keyCode 229 (#737) — the flag alone lets the
        // one keypress that matters straight through.
        const { search, onPick } = openPicker();
        fireEvent.change(search, { target: { value: kanji.query } });

        fireEvent.keyDown(search, { key: "Enter", keyCode: 229 });

        expect(onPick).not.toHaveBeenCalled();
        expect(dialog()).not.toBeNull();
      });

      it("does not move the highlight with the IME's own arrow keys", () => {
        const { search } = openPicker();
        fireEvent.change(search, { target: { value: kana.query } });
        const first = shown()[0];

        fireEvent.keyDown(search, { key: "ArrowDown", isComposing: true });

        // ↑ ↓ walk the candidate list while a conversion is open.
        expect(selected()).toEqual([first]);
      });

      it("does not close on the Escape that cancels a conversion", () => {
        const { search } = openPicker();
        fireEvent.change(search, { target: { value: kana.query } });

        fireEvent.keyDown(document, { key: "Escape", isComposing: true });

        expect(dialog()).not.toBeNull();
      });

      it("still closes on a plain Escape", () => {
        openPicker();

        fireEvent.keyDown(document, { key: "Escape" });

        expect(dialog()).toBeNull();
      });
    });
  },
);
