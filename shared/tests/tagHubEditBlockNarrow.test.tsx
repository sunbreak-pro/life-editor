import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { TagHubEditBlock, type TagHubTagSummary } from "../src/components";
import { TAG_ROW_COLORS } from "../src/components/colorPresets";
import { CARD_BTN_TAP, WRAP_BTN_TAP } from "../src/components/styleTokens";
import { TAG_HUB_LABELS } from "./tagHubLabels";

/*
 * #2499 — at 390px the tag edit sheet's colour swatches were 27px and the name
 * field 38px, under the touch floor (#1561), and the "Icon" / "Color"
 * labels sat halfway down their rows instead of beside the first line. #2603
 * then put each label on top of its field, which retires the label heights, and
 * #3168 moved the swatches into a part of their own (colorRow.test.tsx).
 *
 * jsdom has no layout (CLAUDE.md §7.1), so sizes and label positions are
 * checked in a real browser. What is pinned here is the class chain that
 * produces them on narrow, and that the Desktop classes are unchanged.
 */

const LABELS = TAG_HUB_LABELS.edit;

const WORK: TagHubTagSummary = {
  id: "t-work",
  name: "Work",
  color: TAG_ROW_COLORS[0],
  icon: null,
  count: 1,
  isUntagged: false,
};

function renderBlock(): void {
  render(
    <TagHubEditBlock
      tag={WORK}
      edits={{}}
      dirty={false}
      onEdit={vi.fn()}
      onDropEdit={vi.fn()}
      onSave={vi.fn()}
      onCancel={vi.fn()}
      onDelete={vi.fn()}
      labels={LABELS}
    />,
  );
}

beforeEach(cleanup);

describe("tag edit block — sizes on narrow (#2499, #3215)", () => {
  it("draws the colours as the one shared row, by its words (#3168)", () => {
    renderBlock();
    const row = screen.getByRole("group", { name: LABELS.colorLabel });

    // How the row sizes itself is pinned in colorRow.test.tsx.
    expect(row).toHaveClass("grid-flow-col");
    expect(
      within(row)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual([LABELS.colorNone, ...TAG_ROW_COLORS]);
    expect(within(row).getByLabelText(LABELS.colorOther)).toBeTruthy();
    expect(
      within(row).getByRole("button", { pressed: true }),
    ).toHaveAccessibleName(TAG_ROW_COLORS[0]);
  });

  it("draws the name field at the one control height on narrow", () => {
    renderBlock();

    const field = screen.getByLabelText(LABELS.nameLabel);
    expect(field).toHaveClass(...CARD_BTN_TAP.split(" "));
    expect(field).not.toHaveClass("max-md:min-h-11");
  });

  it("leaves Cancel and Save to Button's own height", () => {
    renderBlock();
    for (const name of [LABELS.cancel, LABELS.save]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass(...WRAP_BTN_TAP.split(" "));
      // The fixed height would let a folded label spill over the border.
      expect(button).not.toHaveClass("max-md:h-lumen-control-narrow");
    }
  });
});

describe("tag edit block — each caption on top of its field (#2603)", () => {
  /** The field wrapper a caption heads, found by the caption's text. */
  const fieldOf = (text: string): HTMLElement => {
    const caption = [
      ...document.querySelectorAll("[data-taghub-edit-fields] > div > *"),
    ].find((el) => el.textContent === text);
    if (!caption?.parentElement) throw new Error(`no caption ${text}`);
    return caption.parentElement;
  };

  it("stacks every caption above its control, at every width", () => {
    renderBlock();
    const fields = document.querySelector(
      "[data-taghub-edit-fields]",
    ) as HTMLElement;
    expect(fields).toHaveClass("flex", "flex-col");
    expect(fields.className).not.toMatch(/grid-cols|@min-|@max-/);
    for (const text of [
      LABELS.nameLabel,
      LABELS.iconLabel,
      LABELS.colorLabel,
    ]) {
      const field = fieldOf(text);
      expect(field).toHaveClass("flex", "flex-col");
      // The caption comes first, its control after it.
      expect(field.firstElementChild?.textContent).toBe(text);
      expect(field.children.length).toBe(2);
      // No phone-only height to line a side caption up with a first line.
      expect(field.firstElementChild?.className ?? "").not.toMatch(/max-md:/);
    }
    expect(fieldOf(LABELS.nameLabel).lastElementChild).toBe(
      screen.getByLabelText(LABELS.nameLabel),
    );
  });

  it("frames the block with the plain border on the secondary surface", () => {
    renderBlock();
    const block = document.querySelector("[data-taghub-edit]") as HTMLElement;
    expect(block).toHaveClass("border", "border-lumen-border");
    expect(block).toHaveClass("bg-lumen-bg-secondary");
    expect(block).not.toHaveClass("border-lumen-border-strong");
  });

  it("puts delete, Cancel and Save in the footer, with no saved-state text", () => {
    renderBlock();
    const footer = document.querySelector(
      "[data-taghub-edit-footer]",
    ) as HTMLElement;
    const names = [...footer.querySelectorAll("button")].map(
      (b) => b.textContent,
    );
    expect(names).toEqual([LABELS.deleteTag, LABELS.cancel, LABELS.save]);
    expect(footer.textContent).not.toMatch(/Saved|Unsaved/);
    // The row wraps instead of folding a label on a narrow block.
    expect(footer).toHaveClass("flex-wrap");
    for (const button of footer.querySelectorAll("button")) {
      expect(button).toHaveClass("whitespace-nowrap");
    }
    // Save carries no check glyph any more.
    const save = screen.getByRole("button", { name: LABELS.save });
    expect(save.querySelector("svg")).toBeNull();
    expect((save as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the icon strip one row of icon squares on narrow (#2673)", () => {
    renderBlock();
    const strip = screen.getByRole("group", { name: LABELS.iconLabel });

    expect(strip).toHaveClass(
      "max-md:h-[calc(var(--spacing-lumen-control-narrow)+var(--spacing))]",
    );
    // The column gap alone: a row gap keeps the folded line out of the padding.
    expect(strip).toHaveClass("gap-1", "max-md:gap-x-0");
  });
});
