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
