import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { TAG_ROW_COLORS } from "../src/components/colorPresets";
import { CARD_BTN_TAP, WRAP_BTN_TAP } from "../src/components/styleTokens";
import { TagQuickEditPopover } from "../src/components/TagHub/TagQuickEditPopover";
import { clearRecentGlyphs } from "../src/hooks/useRecentGlyphs";
import { GLYPH_PICKER_LABELS, TAG_HUB_LABELS } from "./tagHubLabels";

/*
 * The quick-edit panel under a tag chip: its controls on a phone (#2673), and
 * the two parts it shares with the tag screen's editor (#3168). How the colour
 * row sizes itself is pinned in colorRow.test.tsx.
 */

const TAGS = [
  { id: "t-work", name: "Work", color: "#aa0000", icon: null },
  { id: "t-home", name: "Home", color: "#00aa00", icon: null },
];

const PANEL = "Edit tag";

function renderPanel() {
  const writers = {
    setTagName: vi.fn(() => Promise.resolve()),
    setTagIcon: vi.fn(() => Promise.resolve()),
    setTagColor: vi.fn(() => Promise.resolve()),
  };
  const onClose = vi.fn();
  render(
    <TagQuickEditPopover
      tag={TAGS[0]}
      tags={TAGS}
      writers={writers}
      position={{ x: 0, y: 0 }}
      anchor={null}
      label={PANEL}
      labels={{
        ...TAG_HUB_LABELS.edit,
        saving: "Saving",
        openInTags: "Open in tags",
      }}
      onClose={onClose}
    />,
  );
  return { writers, onClose };
}

const pressSave = () =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
  });

function mockMatchMedia(wide: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches: wide,
    media: "",
    addEventListener: () => {},
    removeEventListener: () => {},
  } satisfies Partial<MediaQueryList>);
}

beforeEach(clearRecentGlyphs);

afterEach(() => {
  // @ts-expect-error -- put back jsdom's own state: there is no matchMedia.
  delete window.matchMedia;
});

describe("TagQuickEditPopover — its controls on a phone (#2673)", () => {
  it("draws the name field and the footer at the one control height", () => {
    renderPanel();
    const field = screen.getByRole("textbox", { name: "Name" });
    expect(field).toHaveClass(...CARD_BTN_TAP.split(" "));
    expect(field).not.toHaveClass("max-md:min-h-11");
    for (const name of ["Cancel", "Save"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass(...WRAP_BTN_TAP.split(" "));
      expect(button).not.toHaveClass("max-md:h-lumen-control-narrow");
    }
  });
});

describe("TagQuickEditPopover — the colour row (#3168)", () => {
  it("offers the tag colours, not the ones tags happen to wear", () => {
    renderPanel();
    const row = screen.getByRole("group", { name: "Color" });

    expect(
      within(row)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual([TAG_HUB_LABELS.edit.colorNone, ...TAG_ROW_COLORS]);
    // Work's own colour is not among them, so the last circle stands for it.
    expect(
      within(row).getByLabelText(TAG_HUB_LABELS.edit.colorOther),
    ).toHaveAttribute("aria-current", "true");
  });

  it("writes one colour on save, however many steps the picker reported", async () => {
    const { writers } = renderPanel();
    const other = screen.getByLabelText(TAG_HUB_LABELS.edit.colorOther);

    for (const value of ["#111111", "#222222", "#333333"]) {
      fireEvent.change(other, { target: { value } });
    }
    expect(writers.setTagColor).not.toHaveBeenCalled();

    await pressSave();
    expect(writers.setTagColor).toHaveBeenCalledExactlyOnceWith(
      "t-work",
      "#333333",
    );
  });
});

/*
 * The panel closes on a press outside it, and what the picker opens in hangs off
 * <body>, so every press in there IS outside as far as the DOM goes. Each press
 * below starts with the mousedown the panel listens for.
 */
describe("TagQuickEditPopover — the glyph picker on top of it (#3168)", () => {
  const press = (el: Element) => {
    fireEvent.mouseDown(el);
    fireEvent.click(el);
  };
  const picker = () =>
    screen.queryByRole("dialog", { name: GLYPH_PICKER_LABELS.title });
  const openPicker = () =>
    press(screen.getByRole("button", { name: "Show more" }));

  describe.each([
    ["the dialog", true],
    ["the sheet", false],
  ])("in %s", (_frame, wide) => {
    beforeEach(() => mockMatchMedia(wide));

    it("stays up through a switch of tabs and a pick, then saves the emoji", async () => {
      const { writers, onClose } = renderPanel();
      openPicker();

      press(screen.getByRole("tab", { name: GLYPH_PICKER_LABELS.iconTab }));
      press(screen.getByRole("tab", { name: GLYPH_PICKER_LABELS.emojiTab }));
      press(screen.getByRole("option", { name: "🍣" }));

      expect(picker()).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      expect(writers.setTagIcon).not.toHaveBeenCalled();

      await pressSave();
      expect(writers.setTagIcon).toHaveBeenCalledExactlyOnceWith(
        "t-work",
        "🍣",
      );
    });

    it("stays up when the picker is put away by its backdrop or by Escape", () => {
      const { onClose } = renderPanel();

      openPicker();
      fireEvent.mouseDown(picker()!.parentElement!);
      expect(picker()).toBeNull();

      openPicker();
      fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
      expect(picker()).toBeNull();

      expect(onClose).not.toHaveBeenCalled();
    });

    it("is drawn under it", () => {
      renderPanel();
      openPicker();

      expect(screen.getByRole("dialog", { name: PANEL })).toHaveClass("z-40");
      expect(picker()!.parentElement).toHaveClass("z-50");
    });
  });
});
