import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TagPill } from "../src/components";

/*
 * #3013 — the tag chip that also says, and picks, which tag colours an item.
 *
 * The event and todo editors used to draw a block of its own under the tags
 * for that choice. It is the chips now: one tag draws its colour square in
 * place of the glyph, two or more make each chip a radio. Both forms are
 * opt-in props, so every other host keeps the chip it had.
 */

const swatchOf = (root: HTMLElement) =>
  root.querySelector("[data-tag-swatch]") as HTMLElement | null;

describe("TagPill — without the colour props (#3013)", () => {
  it("keeps the glyph, and has no radio and no square", () => {
    const { container } = render(
      <TagPill
        name="work"
        color="#336699"
        icon="Star"
        onRemove={vi.fn()}
        removeLabel="Remove work"
      />,
    );
    expect(container.querySelector("svg.lucide-star")).not.toBeNull();
    expect(swatchOf(container)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    const pill = container.firstElementChild as HTMLElement;
    expect(pill.hasAttribute("data-tag-choice")).toBe(false);
    expect(pill.className).toContain("border-lumen-border");
  });
});

describe("TagPill — the colour square for an item's only tag (#3013)", () => {
  it("draws the square in the tag colour instead of the glyph, with no radio", () => {
    const { container } = render(
      <TagPill name="work" color="#336699" icon="Star" swatch />,
    );
    const square = swatchOf(container);
    expect(square).not.toBeNull();
    expect(square).toHaveStyle({ backgroundColor: "#336699" });
    expect(square?.className).toContain("size-2.5");
    expect(square?.className).toContain("rounded-[2px]");
    expect(container.querySelector("svg.lucide-star")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("draws a colourless tag's square in the standard event colour", () => {
    const { container } = render(
      <TagPill name="home" color={null} swatch />,
    );
    const cls = swatchOf(container)?.className ?? "";
    expect(cls).toContain("bg-lumen-schedule-event-bg");
    expect(cls).toContain("border-lumen-schedule-event-border");
  });
});

describe("TagPill — a choice among two or more tags (#3013)", () => {
  function renderChoice(over: { checked?: boolean; color?: string | null } = {}) {
    const onChoose = vi.fn();
    const onRemove = vi.fn();
    const utils = render(
      <TagPill
        name="work"
        color={over.color === undefined ? "#336699" : over.color}
        icon="Star"
        onRemove={onRemove}
        removeLabel="Remove work"
        touch="narrow"
        choice={{
          checked: over.checked ?? false,
          label: "Use work for the colour",
          onChoose,
        }}
      />,
    );
    return { ...utils, onChoose, onRemove };
  }

  it("makes the square and the name one radio, with the X a button apart", () => {
    const { container, onChoose, onRemove } = renderChoice();
    const radio = screen.getByRole("radio", { name: "Use work for the colour" });
    expect(radio.getAttribute("aria-checked")).toBe("false");
    expect(radio.textContent).toBe("work");
    expect(radio.contains(swatchOf(container))).toBe(true);
    const remove = screen.getByRole("button", { name: "Remove work" });
    expect(radio.contains(remove)).toBe(false);

    fireEvent.click(radio);
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onRemove).not.toHaveBeenCalled();

    fireEvent.click(remove);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it("wears the tag colour as its border and a bold name when chosen", () => {
    const { container } = renderChoice({ checked: true });
    const radio = screen.getByRole("radio");
    expect(radio.getAttribute("aria-checked")).toBe("true");
    const pill = container.firstElementChild as HTMLElement;
    expect(pill.getAttribute("data-tag-choice")).toBe("checked");
    expect(pill).toHaveStyle({ borderColor: "#336699" });
    expect(radio.querySelector(".font-semibold")?.textContent).toBe("work");
  });

  it("uses the strong border for a chosen tag with no colour", () => {
    const { container } = renderChoice({ checked: true, color: null });
    const pill = container.firstElementChild as HTMLElement;
    expect(pill.className).toContain("border-lumen-border-strong");
  });

  it("keeps an unchosen chip plain", () => {
    const { container } = renderChoice({ checked: false });
    const pill = container.firstElementChild as HTMLElement;
    expect(pill.style.borderColor).toBe("");
    expect(pill.className).not.toContain("border-lumen-border-strong");
    expect(screen.getByRole("radio").querySelector(".font-semibold")).toBeNull();
  });

  it("gives both presses the 44px floor on narrow only", () => {
    renderChoice();
    for (const el of [
      screen.getByRole("radio"),
      screen.getByRole("button", { name: "Remove work" }),
    ]) {
      const cls = el.className.split(" ");
      expect(cls).toContain("max-md:min-h-11");
      expect(cls).not.toContain("min-h-11");
    }
  });
});
