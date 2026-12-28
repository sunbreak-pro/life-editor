import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TagPill } from "../src/components";
import {
  CARD_BTN_TAP,
  FRAMED_FIELD_NARROW,
  ICON_TAP_NARROW,
} from "../src/components/styleTokens";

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

  // The height sits on the pill, not on the radio: on the radio it would
  // draw the chip its padding and border taller than the button beside it.
  it("stands at the phone's control height, with both presses inside it (#3215)", () => {
    const { container } = renderChoice();
    const pill = container.firstElementChild as HTMLElement;
    const radio = screen.getByRole("radio");
    const remove = screen.getByRole("button", { name: "Remove work" });
    expect(pill).toHaveClass(...CARD_BTN_TAP.split(" "));
    expect(radio).toHaveClass(...FRAMED_FIELD_NARROW.split(" "));
    expect(remove).toHaveClass(...ICON_TAP_NARROW.split(" "));
    // A second phone height on one element is settled by emit order (#3013).
    for (const el of [pill, radio, remove]) {
      expect(el.className).not.toContain("min-h-11");
      expect(el.className).not.toContain("lumen-tap-touch");
    }
  });

  // #3215: at a fixed height a folded name would spill out of the chip.
  it("cuts a long name on a phone in every chip that can be pressed", () => {
    const { container: choosing } = renderChoice();
    const radio = screen.getByRole("radio");
    expect(radio).toHaveClass("max-md:min-w-0");
    expect(radio.lastElementChild).toHaveClass(
      "max-md:min-w-0",
      "max-md:truncate",
    );
    expect(choosing.firstElementChild).toHaveClass("max-md:h-lumen-control-narrow");

    const { container: removable } = render(
      <TagPill name="home" color={null} onRemove={vi.fn()} touch="narrow" />,
    );
    expect(within(removable).getByText("home")).toHaveClass("max-md:truncate");

    // Read-only, it has no fixed height, so its name still folds.
    const { container: readOnly } = render(<TagPill name="play" color={null} />);
    expect(within(readOnly).getByText("play")).not.toHaveClass(
      "max-md:truncate",
    );
  });

  it("hands the radio the host's tab stop and arrow keys", () => {
    const onKeyDown = vi.fn();
    render(
      <TagPill
        name="work"
        color="#336699"
        onRemove={vi.fn()}
        removeLabel="Remove work"
        touch="narrow"
        choice={{
          checked: false,
          label: "Use work for the colour",
          onChoose: vi.fn(),
          tabIndex: -1,
          onKeyDown,
        }}
      />,
    );
    const radio = screen.getByRole("radio");
    expect(radio.getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(radio, { key: "ArrowRight" });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    // The X stays a stop of its own.
    expect(
      screen.getByRole("button", { name: "Remove work" }).hasAttribute("tabindex"),
    ).toBe(false);
  });
});

/*
 * Every other host's X: the phone's square, or the bare icon floor where the
 * host asked for nothing. Written out in full so that any change to these
 * strings shows up here.
 */
describe("TagPill — the X without a colour choice keeps its classes (#3013)", () => {
  const BASE =
    "rounded-lumen-sm text-lumen-text-secondary hover:text-lumen-danger focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent";
  const NARROW = `max-md:-my-2 max-md:inline-flex max-md:items-center max-md:justify-center ${ICON_TAP_NARROW}`;

  it.each([
    ["narrow, sm", "narrow" as const, "sm" as const, `${BASE} ${NARROW} max-md:-mr-2`],
    ["narrow, md", "narrow" as const, "md" as const, `${BASE} ${NARROW} max-md:-mr-2.5`],
    [
      "touch",
      true,
      "sm" as const,
      `${BASE} -my-2 -mr-2.5 inline-flex items-center justify-center ${ICON_TAP_NARROW}`,
    ],
    ["plain", false, "sm" as const, BASE],
  ])("%s", (_name, touch, size, expected) => {
    render(
      <TagPill
        name="work"
        color="#336699"
        onRemove={vi.fn()}
        removeLabel="Remove work"
        touch={touch}
        size={size}
      />,
    );
    expect(screen.getByRole("button", { name: "Remove work" }).className).toBe(
      expected,
    );
  });

  it.each([
    ["an X the host gave the phone square", "narrow" as const, vi.fn(), true],
    ["an X left at the icon floor", false, vi.fn(), false],
    ["no X at all", "narrow" as const, undefined, false],
  ])(
    "draws the pill at the phone height only around a press: %s (#3215)",
    (_name, touch, onRemove, tall) => {
      const { container } = render(
        <TagPill
          name="work"
          color="#336699"
          onRemove={onRemove}
          touch={touch}
        />,
      );
      const pill = container.firstElementChild as HTMLElement;
      const cls = pill.className.split(" ");
      for (const token of CARD_BTN_TAP.split(" ")) {
        expect(cls.includes(token)).toBe(tall);
      }
    },
  );

  it("is the same with the one-tag colour square", () => {
    render(
      <TagPill
        name="work"
        color="#336699"
        onRemove={vi.fn()}
        removeLabel="Remove work"
        touch="narrow"
        swatch
      />,
    );
    expect(screen.getByRole("button", { name: "Remove work" }).className).toBe(
      `${BASE} ${NARROW} max-md:-mr-2`,
    );
  });
});
