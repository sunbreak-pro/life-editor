import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  TAG_EMOJI_CHOICES,
  TAG_EMOJI_GROUPS,
  TAG_ICON_CHOICES,
  TagIconPicker,
} from "../src/components";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "../src/components/styleTokens";
import {
  clearRecentGlyphs,
  recordGlyphPicked,
} from "../src/hooks/useRecentGlyphs";
import { TAG_ICON_LABELS } from "./tagHubLabels";

/*
 * #2389 — the icon picker is a one-row strip with a centre panel behind
 * "Show more".
 *
 * The strip draws the current glyph first and a handful of others after it: the
 * ones picked last, and a fixed run of emoji until there are enough of those
 * (#3168). The rest, the search field and the count live in a Modal that opens
 * in the middle of the screen. These cases pin the behaviour the issue's
 * 完了条件 names: the strip is one row, the panel reaches every icon, a pick or
 * Esc or an outside press closes it, the search field takes focus and shows a
 * count, and a Japanese conversion's Enter picks nothing.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so "one row" is pinned through the
 * classes that make it one (see tagIconPickerSurface) and through the number of
 * glyphs drawn, never through a measured height.
 */

const LABELS = TAG_ICON_LABELS;
const PANEL = LABELS.picker;

beforeEach(clearRecentGlyphs);

function renderPicker(current: string | null = null, onPick = vi.fn()) {
  const view = render(
    <TagIconPicker
      current={current}
      color={null}
      onPick={onPick}
      labels={LABELS}
    />,
  );
  return { ...view, onPick };
}

const strip = (): HTMLElement =>
  screen.getByRole("group", { name: LABELS.iconLabel });
const moreButton = (): HTMLElement =>
  screen.getByRole("button", { name: LABELS.moreLabel });
const panel = (): HTMLElement | null =>
  screen.queryByRole("dialog", { name: PANEL.title });
const openPanel = (): HTMLElement => {
  fireEvent.click(moreButton());
  return screen.getByRole("dialog", { name: PANEL.title });
};
const searchField = (): HTMLInputElement =>
  screen.getByRole<HTMLInputElement>("combobox");
const stripLabels = (): (string | null)[] =>
  [...strip().children].map((el) => el.getAttribute("aria-label"));
/** What the strip offers before anything has been picked. */
const STARTERS = TAG_EMOJI_GROUPS[0].items.map(([emoji]) => emoji);
const classesOf = (el: Element): string[] =>
  el.getAttribute("class")?.split(/\s+/).filter(Boolean) ?? [];

describe("tag icon picker — it starts as one row", () => {
  it("opens no panel and draws no grid until asked", () => {
    renderPicker();

    expect(panel()).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("puts the current icon first", () => {
    renderPicker("Dumbbell");

    const first = strip().children[0];
    expect(first.getAttribute("aria-label")).toBe("Dumbbell");
    expect(stripLabels().filter((l) => l === "Dumbbell")).toHaveLength(1);
  });

  it("puts the current emoji first, and not a second time in the run", () => {
    // The tail of the strip is what else is on offer, not a second copy of what
    // is already selected.
    const current = STARTERS[2];
    renderPicker(current);

    expect(stripLabels()[0]).toBe(current);
    expect(stripLabels().filter((l) => l === current)).toHaveLength(1);
  });

  it("offers a fixed run of emoji before anything has been picked", () => {
    renderPicker();

    expect(stripLabels()).toEqual([
      LABELS.defaultLabel,
      ...STARTERS.slice(0, 9),
    ]);
  });

  it("offers what was picked last ahead of that run (#3168)", () => {
    recordGlyphPicked("Star");
    recordGlyphPicked(STARTERS[3]);
    renderPicker();

    expect(stripLabels()).toEqual([
      LABELS.defaultLabel,
      STARTERS[3],
      "Star",
      ...STARTERS.filter((glyph) => glyph !== STARTERS[3]).slice(0, 7),
    ]);
  });

  it("remembers a pick made on the strip itself", () => {
    const { onPick } = renderPicker();

    fireEvent.click(screen.getByRole("button", { name: STARTERS[5] }));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(STARTERS[5]);
    // The host has not fed the pick back, so it is still on offer: first now.
    expect(stripLabels()[1]).toBe(STARTERS[5]);
  });

  it("puts the current icon first even when it is the last of the set", () => {
    const last = TAG_ICON_CHOICES[TAG_ICON_CHOICES.length - 1];
    renderPicker(last);

    expect(strip().children[0].getAttribute("aria-label")).toBe(last);
  });

  it("leads with the default glyph when the tag has no icon", () => {
    renderPicker(null);

    expect(strip().children[0].getAttribute("aria-label")).toBe(
      LABELS.defaultLabel,
    );
  });

  it("picks a glyph straight from the strip without opening the panel", () => {
    const { onPick } = renderPicker();
    const glyph = strip().querySelector<HTMLElement>("button")!;

    fireEvent.click(glyph);

    expect(onPick).toHaveBeenCalledWith(glyph.getAttribute("aria-label"));
    expect(panel()).toBeNull();
  });

  it("draws every control at the phone's one height (#3215)", () => {
    renderPicker();
    openPanel();

    const icon = expect.arrayContaining(ICON_TAP_NARROW.split(" "));
    const oneLine = expect.arrayContaining(CARD_BTN_TAP.split(" "));
    for (const cell of strip().children) {
      expect(classesOf(cell)).toEqual(icon);
    }
    expect(classesOf(moreButton())).toEqual(oneLine);
    expect(classesOf(searchField())).toEqual(oneLine);
    for (const option of screen.getAllByRole("option")) {
      expect(classesOf(option)).toEqual(icon);
    }
    // The tracks are as wide as the cells, and the gap closes with them
    // (#2673).
    const grid = classesOf(
      screen.getAllByRole("option")[0].parentElement as HTMLElement,
    );
    expect(grid).toContain("max-md:gap-0");
    expect(grid).toContain(
      "max-md:grid-cols-[repeat(auto-fill,minmax(var(--spacing-lumen-control-narrow),1fr))]",
    );
    // A row across the panel with no frame, not a button: it keeps its floor.
    expect(
      classesOf(screen.getByRole("button", { name: PANEL.clear })),
    ).toContain("max-md:min-h-11");
  });
});

describe("tag icon picker — the centre panel", () => {
  it("reaches every emoji and every icon from Show more", () => {
    renderPicker();

    openPanel();

    expect(screen.getAllByRole("option")).toHaveLength(
      TAG_EMOJI_CHOICES.length,
    );
    fireEvent.click(screen.getByRole("tab", { name: PANEL.iconTab }));
    expect(screen.getAllByRole("option")).toHaveLength(TAG_ICON_CHOICES.length);
  });

  it("opens outside the picker, so no host can clip it", () => {
    const { container } = renderPicker();

    const opened = openPanel();

    expect(container.contains(opened)).toBe(false);
    expect(document.body.contains(opened)).toBe(true);
  });

  it("moves focus into the search field when it opens", () => {
    renderPicker();

    openPanel();

    expect(document.activeElement).toBe(searchField());
  });

  it("shows how many icons it is listing, and updates as you type", () => {
    renderPicker("Dumbbell");
    openPanel();

    expect(
      screen.getByText(`${TAG_ICON_CHOICES.length} found`),
    ).toBeInTheDocument();

    fireEvent.change(searchField(), { target: { value: "貯金" } });

    expect(screen.getByText("1 found")).toBeInTheDocument();
  });

  it("closes on a pick and hands the icon to the host", () => {
    const { onPick } = renderPicker("Dumbbell");
    openPanel();

    fireEvent.click(screen.getByRole("option", { name: "PiggyBank" }));

    expect(onPick).toHaveBeenCalledWith("PiggyBank");
    expect(panel()).toBeNull();
  });

  it("clears the icon from the default row and closes", () => {
    const { onPick } = renderPicker("Dumbbell");
    openPanel();

    fireEvent.click(screen.getByRole("button", { name: PANEL.clear }));

    expect(onPick).toHaveBeenCalledWith(null);
    expect(panel()).toBeNull();
  });

  it("closes on Escape and picks nothing", () => {
    const { onPick } = renderPicker();
    openPanel();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(panel()).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("closes on a press outside the panel", () => {
    const { onPick } = renderPicker();
    const opened = openPanel();

    // The Modal's backdrop is the panel's parent; a press on it is "outside".
    fireEvent.mouseDown(opened.parentElement!);

    expect(panel()).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });

  it("stays open for a press inside the panel", () => {
    renderPicker();
    const opened = openPanel();

    fireEvent.mouseDown(searchField());
    fireEvent.mouseDown(opened);

    expect(panel()).not.toBeNull();
  });

  it("reopens on the whole set with an empty field", () => {
    renderPicker();
    openPanel();
    fireEvent.change(searchField(), { target: { value: "きん" } });
    fireEvent.keyDown(document, { key: "Escape" });

    openPanel();

    expect(searchField().value).toBe("");
    expect(screen.getAllByRole("option")).toHaveLength(
      TAG_EMOJI_CHOICES.length,
    );
  });
});

describe("tag icon picker — Enter in the panel", () => {
  it("picks the one match and closes", () => {
    const { onPick } = renderPicker("Dumbbell");
    openPanel();
    fireEvent.change(searchField(), { target: { value: "貯金" } });

    fireEvent.keyDown(searchField(), { key: "Enter" });

    expect(onPick).toHaveBeenCalledWith("PiggyBank");
    expect(panel()).toBeNull();
  });

  it("does not pick on the Enter that confirms a Japanese conversion", () => {
    const { onPick } = renderPicker("Dumbbell");
    openPanel();
    fireEvent.change(searchField(), { target: { value: "貯金" } });

    fireEvent.keyDown(searchField(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(searchField(), { key: "Enter", keyCode: 229 });

    expect(onPick).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();
  });

  it("does nothing on Enter before anything is typed", () => {
    const { onPick } = renderPicker();
    openPanel();

    fireEvent.keyDown(searchField(), { key: "Enter" });

    expect(onPick).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();
  });
});
