import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  GlyphPicker,
  TAG_EMOJI_CHOICES,
  TAG_EMOJI_GROUPS,
  TAG_ICON_CHOICES,
  type GlyphPickerProps,
} from "../src/components";
import {
  clearRecentGlyphs,
  recordGlyphPicked,
} from "../src/hooks/useRecentGlyphs";
import en from "../src/i18n/locales/en.json";
import ja from "../src/i18n/locales/ja.json";
import { GLYPH_PICKER_LABELS as L } from "./tagHubLabels";

/*
 * #3168 — the panel an emoji or an icon is picked from, on its own. The search
 * field and its keys are pinned on both tabs in tagIconPickerSearch.test.tsx,
 * through the strip that opens the panel; what is here is what the second kind
 * brought: the tabs, the groups, the last picks, and the sheet on a phone.
 */

function mockMatchMedia(wide: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: wide,
    media: "",
    addEventListener: () => {},
    removeEventListener: () => {},
  } satisfies Partial<MediaQueryList>);
}

function renderPicker(over: Partial<GlyphPickerProps> = {}) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(
    <GlyphPicker
      open
      onClose={onClose}
      value={null}
      onPick={onPick}
      labels={L}
      {...over}
    />,
  );
  return { onPick, onClose };
}

const tab = (name: string | RegExp): HTMLElement =>
  screen.getByRole("tab", { name });
const openTab = (): string | null =>
  screen.getByRole("tab", { selected: true }).textContent;
const search = (): HTMLInputElement => screen.getByRole("combobox");
const type = (value: string) =>
  fireEvent.change(search(), { target: { value } });
const namesIn = (root: HTMLElement): (string | null)[] =>
  within(root)
    .queryAllByRole("option")
    .map((cell) => cell.getAttribute("aria-label"));
const shown = (): (string | null)[] => namesIn(document.body);
const recentGroup = (): HTMLElement | null =>
  screen.queryByRole("group", { name: L.recent });

beforeEach(() => {
  localStorage.clear();
  clearRecentGlyphs();
});

afterEach(() => {
  // @ts-expect-error -- put back jsdom's own state: there is no matchMedia.
  delete window.matchMedia;
});

describe("GlyphPicker — the tabs", () => {
  it.each([
    ["no glyph", null, L.emojiTab],
    ["an emoji", "🔥", L.emojiTab],
    ["an icon", "Star", L.iconTab],
  ])("opens on the kind in use: %s", (_what, value, expected) => {
    renderPicker({ value });

    expect(openTab()).toBe(expected);
  });

  it("switches what is drawn, and the words of the field", () => {
    renderPicker();
    expect(shown()).toEqual([...TAG_EMOJI_CHOICES]);
    expect(search()).toHaveAttribute("placeholder", L.searchEmoji);

    fireEvent.click(tab(L.iconTab));

    expect(shown()).toEqual([...TAG_ICON_CHOICES]);
    expect(search()).toHaveAttribute("placeholder", L.searchIcon);
  });

  it("counts both kinds while a word is typed, and neither otherwise", () => {
    renderPicker();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      L.emojiTab,
      L.iconTab,
    ]);

    type("貯金");

    // 💰 on one side, PiggyBank on the other.
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      `${L.emojiTab} 1`,
      `${L.iconTab} 1`,
    ]);

    type("");
    expect(tab(L.iconTab)).toBeTruthy();
  });

  it("keeps the word across a switch, and aims at the other kind's first match", () => {
    const { onPick } = renderPicker();
    type("貯金");

    fireEvent.click(tab(/^Icons/));

    expect(search().value).toBe("貯金");
    expect(shown()).toEqual(["PiggyBank"]);
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onPick).toHaveBeenCalledExactlyOnceWith("PiggyBank");
  });

  it("drops the keyboard cursor on a switch with nothing typed", () => {
    const { onPick } = renderPicker();
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(screen.queryAllByRole("option", { selected: true })).toHaveLength(1);

    fireEvent.click(tab(L.iconTab));

    expect(screen.queryAllByRole("option", { selected: true })).toEqual([]);
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe("GlyphPicker — the example in the search field", () => {
  // The word has to answer on the tab that shows it, or the field advertises a
  // search that finds nothing.
  const exampleIn = (text: string): string => {
    const word = /(?:e\.g\.|例:)\s*([^)）]+)[)）]/.exec(text)?.[1];
    if (!word) throw new Error(`no example in ${text}`);
    return word;
  };

  it.each([
    ["en", "emoji", en.glyphPicker.searchEmoji, L.emojiTab],
    ["en", "icon", en.glyphPicker.searchIcon, L.iconTab],
    ["ja", "emoji", ja.glyphPicker.searchEmoji, L.emojiTab],
    ["ja", "icon", ja.glyphPicker.searchIcon, L.iconTab],
  ])("finds something in %s on the %s tab", (_lang, _kind, text, name) => {
    renderPicker();
    fireEvent.click(tab(name));

    type(exampleIn(text));

    expect(shown()).not.toEqual([]);
  });
});

/*
 * jsdom has no scrollIntoView and measures every box as 0, so the call is a stub
 * and the two bars are given their heights. Where the cell ends up is a browser
 * check; what is pinned is which cell is asked for, and what it has to clear.
 */
describe("GlyphPicker — the keyboard cursor stays in view", () => {
  const scrolled: { name: string | null; top: string; bottom: string }[] = [];
  const last = () => scrolled[scrolled.length - 1];

  beforeEach(() => {
    scrolled.length = 0;
    Element.prototype.scrollIntoView = function (this: HTMLElement, options) {
      expect(options).toEqual({ block: "nearest" });
      scrolled.push({
        name: this.getAttribute("aria-label"),
        top: this.style.scrollMarginTop,
        bottom: this.style.scrollMarginBottom,
      });
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const height = this.classList.contains("sticky")
          ? this.contains(screen.queryByRole("combobox"))
            ? 96.5
            : 36
          : 0;
        return { height } as DOMRect;
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // @ts-expect-error -- put back jsdom's own state: there is no such method.
    delete Element.prototype.scrollIntoView;
  });

  it("follows the arrows, clear of the bars at the top and the foot", () => {
    renderPicker();

    fireEvent.keyDown(search(), { key: "ArrowUp" });
    expect(last()).toEqual({
      name: TAG_EMOJI_CHOICES[TAG_EMOJI_CHOICES.length - 1],
      top: "96.5px",
      bottom: "36px",
    });

    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(last().name).toBe(TAG_EMOJI_CHOICES[0]);
    expect(scrolled).toHaveLength(2);
  });

  it("brings a cell reached with Tab clear of the bars, and leaves a pressed one", () => {
    renderPicker();
    const cell = screen.getByRole("option", { name: TAG_EMOJI_CHOICES[40] });
    const matches = vi.spyOn(cell, "matches");

    matches.mockReturnValue(false);
    act(() => cell.focus());
    expect(scrolled).toEqual([]);

    act(() => cell.blur());
    matches.mockReturnValue(true);
    act(() => cell.focus());
    expect(last()).toEqual({
      name: TAG_EMOJI_CHOICES[40],
      top: "96.5px",
      bottom: "36px",
    });
  });

  it("goes to the first match, also when typing on leaves it the same", () => {
    renderPicker();

    type("すし");
    expect(last().name).toBe("🍣");

    // The list may have been scrolled by hand between the two.
    type("すし ");
    expect(scrolled).toHaveLength(2);
  });

  it("leaves the grid alone for a mouse", () => {
    renderPicker();
    const cell = screen.getByRole("option", { name: "🍣" });

    fireEvent.mouseOver(cell);
    fireEvent.mouseDown(cell);
    fireEvent.click(tab(L.iconTab));

    expect(scrolled).toEqual([]);
  });
});

describe("GlyphPicker — the emoji groups", () => {
  it("heads each group while browsing, and runs the matches together", () => {
    renderPicker();

    for (const group of TAG_EMOJI_GROUPS) {
      const box = screen.getByRole("group", { name: L.groups[group.id] });
      expect(namesIn(box)).toEqual(group.items.map(([emoji]) => emoji));
      expect(within(box).getByText(L.groups[group.id])).toBeTruthy();
    }

    // Two groups answer this one: a heart and a thumbs up's neighbours.
    type("ハート");

    expect(shown().length).toBeGreaterThan(1);
    for (const group of TAG_EMOJI_GROUPS) {
      expect(screen.queryByText(L.groups[group.id])).toBeNull();
    }
  });
});

describe("GlyphPicker — the last picks", () => {
  const picks = [...TAG_EMOJI_CHOICES.slice(20, 26), ...TAG_ICON_CHOICES.slice(0, 6)];

  it("draws no such group until something has been picked", () => {
    renderPicker();

    expect(recentGroup()).toBeNull();
  });

  it("puts a pick first the next time the panel opens", () => {
    recordGlyphPicked("Star");
    const { onPick, onClose } = renderPicker();
    expect(namesIn(recentGroup()!)).toEqual(["Star"]);

    fireEvent.click(screen.getByRole("option", { name: "🍣" }));

    expect(onPick).toHaveBeenCalledExactlyOnceWith("🍣");
    expect(onClose).toHaveBeenCalledOnce();
    expect(namesIn(recentGroup()!)).toEqual(["🍣", "Star"]);
  });

  it("does not take the way back to the default for a pick", () => {
    const { onPick, onClose } = renderPicker({ value: "🔥" });

    fireEvent.click(screen.getByRole("button", { name: L.clear }));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(null);
    expect(onClose).toHaveBeenCalledOnce();
    expect(recentGroup()).toBeNull();
  });

  it.each([
    [true, 10],
    [false, 8],
  ])("shows one row of them (wide: %s → %i)", (wide, count) => {
    for (const glyph of picks) recordGlyphPicked(glyph);
    mockMatchMedia(wide);
    renderPicker();

    expect(namesIn(recentGroup()!)).toEqual(
      [...picks].reverse().slice(0, count),
    );
  });

  it("puts them away while a word is typed, and steps through them first otherwise", () => {
    recordGlyphPicked("🔥");
    renderPicker();

    fireEvent.keyDown(search(), { key: "ArrowDown" });
    // 🔥 is on the panel twice; only the cell under the cursor is marked.
    const marked = screen.getAllByRole("option", { selected: true });
    expect(marked).toHaveLength(1);
    expect(recentGroup()!.contains(marked[0])).toBe(true);
    expect(search()).toHaveAttribute("aria-activedescendant", marked[0].id);
    const ids = screen.getAllByRole("option").map((cell) => cell.id);
    expect(new Set(ids).size).toBe(ids.length);

    type("火");
    expect(recentGroup()).toBeNull();
    expect(shown()).toEqual(["🔥"]);
  });

  it("skips a name no version of the panel can draw", () => {
    recordGlyphPicked("Airplay");
    recordGlyphPicked("🔥");
    renderPicker();

    expect(namesIn(recentGroup()!)).toEqual(["🔥"]);
  });
});

describe("GlyphPicker — one kind only", () => {
  it.each([
    ["emoji", TAG_EMOJI_CHOICES, "🔥"],
    ["icon", TAG_ICON_CHOICES, "Star"],
  ] as const)("offers %s without tabs, last picks included", (kinds, all, kept) => {
    recordGlyphPicked("Star");
    recordGlyphPicked("🔥");
    // The value is of the other kind: what the host asked for still wins.
    renderPicker({ kinds, value: kinds === "emoji" ? "Star" : "🔥" });

    expect(screen.queryByRole("tablist")).toBeNull();
    expect(namesIn(recentGroup()!)).toEqual([kept]);
    expect(shown()).toEqual([kept, ...all]);
  });
});

describe("GlyphPicker — the glyph in use", () => {
  it("is marked as the current one, and the default row is not", () => {
    renderPicker({ value: "🍣" });

    const current = screen
      .getAllByRole("option")
      .filter((cell) => cell.hasAttribute("aria-current"));
    expect(current.map((cell) => cell.getAttribute("aria-label"))).toEqual([
      "🍣",
    ]);
    // One fill or the other: `cn` is a plain join, so both would race.
    expect(current[0]).toHaveClass("bg-lumen-accent-subtle");
    expect(current[0]).not.toHaveClass("text-lumen-text-secondary");
  });

  it("names an icon as lucide does and an emoji by itself", () => {
    renderPicker();
    expect(screen.getByRole("option", { name: "🍣" })).toHaveTextContent("🍣");

    fireEvent.click(tab(L.iconTab));
    expect(
      screen.getByRole("option", { name: "Star" }).querySelector("svg"),
    ).toHaveClass("lucide-star");
  });
});

describe("GlyphPicker — its frame", () => {
  const dialog = () => screen.getByRole("dialog", { name: L.title });

  it("is a dialog in the middle from 768px up", () => {
    mockMatchMedia(true);
    renderPicker();

    expect(window.matchMedia).toHaveBeenCalledWith("(min-width: 768px)");
    expect(dialog().parentElement).toHaveClass("items-center");
    // A height of its own, or the panel would shrink as the matches do.
    expect(dialog()).toHaveClass("h-[32rem]", "max-h-[calc(100dvh-2rem)]");
  });

  it("is a sheet from the bottom under 768px, clear of the keyboard", () => {
    mockMatchMedia(false);
    const { onClose } = renderPicker();

    expect(dialog().parentElement).toHaveClass("items-end");
    expect(dialog()).toHaveClass("rounded-t-2xl", "h-[78dvh]");
    expect(document.activeElement).toBe(search());

    fireEvent.click(screen.getByRole("button", { name: L.close }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("picks from the sheet as from the dialog", () => {
    mockMatchMedia(false);
    const { onPick, onClose } = renderPicker();
    type("すし");

    act(() => screen.getByRole("option", { name: "🍣" }).click());

    expect(onPick).toHaveBeenCalledExactlyOnceWith("🍣");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("overlaps the edge of the scrolling area with both bars", () => {
    renderPicker();

    // By 1px: the phone's sheet is a fraction of a pixel tall, and the glyphs
    // passing behind showed as a line between the bar and the edge.
    const [head, foot] = dialog().querySelectorAll(".sticky");
    expect(head).toHaveClass("-top-px", "pt-px", "bg-lumen-bg");
    expect(foot).toHaveClass("-bottom-px", "pb-px", "bg-lumen-bg");
  });

  it("draws nothing while closed, and starts afresh on the next open", () => {
    const props = { onClose: vi.fn(), value: null, onPick: vi.fn(), labels: L };
    const { rerender } = render(<GlyphPicker open {...props} />);
    fireEvent.click(tab(L.iconTab));
    type("貯金");

    rerender(<GlyphPicker open={false} {...props} />);
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(<GlyphPicker open {...props} />);
    expect(openTab()).toBe(L.emojiTab);
    expect(search().value).toBe("");
  });
});
