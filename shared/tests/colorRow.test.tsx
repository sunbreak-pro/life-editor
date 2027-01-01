import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ColorRow, type ColorRowProps } from "../src/components";
import { TAG_ROW_COLORS } from "../src/components/colorPresets";
import { CARD_BTN_TAP } from "../src/components/styleTokens";

/*
 * #3168 — the one row a colour is chosen from. It replaced two sets of swatches
 * (#2499, #2673), so what those pinned about a swatch is pinned here: the colour
 * and the chosen ring sit on a dot inside the button, and the button is the
 * phone's control height. jsdom has no layout, so the classes are what is read.
 */

const NONE = "No color";
const OTHER = "Another color";

function renderRow(over: Partial<ColorRowProps> = {}) {
  const onPick = vi.fn();
  render(
    <ColorRow
      value={null}
      onPick={onPick}
      label="Color"
      noneLabel={NONE}
      otherLabel={OTHER}
      {...over}
    />,
  );
  return { onPick };
}

const row = (): HTMLElement => screen.getByRole("group", { name: "Color" });
const button = (name: string): HTMLElement =>
  screen.getByRole("button", { name });
const other = (): HTMLInputElement => screen.getByLabelText(OTHER);
const dotIn = (el: Element): HTMLElement => {
  const dot = el.querySelector<HTMLElement>("[data-swatch-dot]");
  if (!dot) throw new Error("no dot");
  return dot;
};
/** The dots that wear the chosen ring. */
const ringed = (): HTMLElement[] => [
  ...row().querySelectorAll<HTMLElement>("[data-swatch-dot].outline-2"),
];

describe("ColorRow — what it offers", () => {
  it("draws no colour, eight colours and any other one, in that order", () => {
    renderRow();

    expect(TAG_ROW_COLORS).toHaveLength(8);
    expect(
      [...row().children].map(
        (cell) =>
          cell.getAttribute("aria-label") ?? cell.getAttribute("title"),
      ),
    ).toEqual([NONE, ...TAG_ROW_COLORS, OTHER]);
  });

  it("leaves out the near-twins that would not fit on one line", () => {
    for (const hex of ["#0f766e", "#0ea5e9", "#f59e0b", "#6366f1"]) {
      expect(TAG_ROW_COLORS).not.toContain(hex);
    }
  });

  it("draws neither end circle for a host that names neither", () => {
    renderRow({ noneLabel: undefined, otherLabel: undefined });

    expect(row().children).toHaveLength(TAG_ROW_COLORS.length);
  });

  it("takes a list of the host's own, by value rather than by paint", () => {
    const { onPick } = renderRow({
      value: "green",
      noneLabel: undefined,
      otherLabel: undefined,
      colors: [
        { value: "default", paint: "#888888", label: "Gray" },
        { value: "green", paint: "#16a34a", label: "Green" },
      ],
    });

    expect(button("Green")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("Gray"));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("default");
  });
});

describe("ColorRow — picking", () => {
  it("reports null, a colour, and a colour from the system's picker", () => {
    const { onPick } = renderRow({ value: TAG_ROW_COLORS[1] });

    fireEvent.click(button(NONE));
    fireEvent.click(button(TAG_ROW_COLORS[3]));
    fireEvent.change(other(), { target: { value: "#123456" } });

    expect(onPick.mock.calls).toEqual([
      [null],
      [TAG_ROW_COLORS[3]],
      ["#123456"],
    ]);
  });
});

describe("ColorRow — the chosen one", () => {
  it("is the empty circle for no colour", () => {
    renderRow({ value: null });

    expect(button(NONE)).toHaveAttribute("aria-pressed", "true");
    expect(ringed()).toEqual([dotIn(button(NONE))]);
    expect(other()).not.toHaveAttribute("aria-current");
  });

  it("is the colour itself, whatever the case it was stored in", () => {
    renderRow({ value: TAG_ROW_COLORS[2].toUpperCase() });

    const chosen = button(TAG_ROW_COLORS[2]);
    expect(chosen).toHaveAttribute("aria-pressed", "true");
    expect(button(NONE)).toHaveAttribute("aria-pressed", "false");
    expect(ringed()).toEqual([dotIn(chosen)]);
    expect(other()).not.toHaveAttribute("aria-current");
  });

  it("is the last circle, in that colour, for one the row does not hold", () => {
    // One of the four the row leaves out: a tag may already wear it.
    renderRow({ value: "#0f766e" });

    expect(
      screen.queryAllByRole("button", { pressed: true }),
    ).toEqual([]);
    expect(other()).toHaveAttribute("aria-current", "true");
    expect(other().value).toBe("#0f766e");
    const dot = dotIn(row().lastElementChild!);
    expect(ringed()).toEqual([dot]);
    expect(dot).toHaveStyle({ backgroundColor: "#0f766e" });
  });
});

describe("ColorRow — one line, at the phone's control height", () => {
  it("narrows its columns, and wraps only once one would pass 1.5rem", () => {
    renderRow();

    expect(row()).toHaveClass(
      "grid",
      "min-w-0",
      "grid-cols-[repeat(auto-fit,minmax(1.5rem,1fr))]",
    );
    // A gap would eat into the columns on a 360px phone.
    expect(row().className).not.toMatch(/gap-/);
    for (const cell of row().children) {
      // A width floor of its own would push the last circle past the sheet.
      expect(cell).toHaveClass("min-w-0", "w-full", ...CARD_BTN_TAP.split(" "));
      expect(cell.className).not.toMatch(/max-md:(size|min-w)-/);
      // The dot gives way with the column, and stays round.
      expect(dotIn(cell)).toHaveClass(
        "aspect-square",
        "w-full",
        "max-w-6",
        "rounded-full",
      );
    }
  });

  it.each([
    ["the tag editors' ten", {}, "10"],
    ["a host's row without the two ends", { noneLabel: undefined, otherLabel: undefined }, "8"],
  ])("is never wider than its circles: %s", (_what, over, count) => {
    renderRow(over);

    expect(row().children).toHaveLength(Number(count));
    expect(row().style.getPropertyValue("--color-row-cells")).toBe(count);
    expect(row()).toHaveClass(
      "max-w-[calc(var(--color-row-cells)*2rem)]",
      "max-md:max-w-[calc(var(--color-row-cells)*var(--spacing-lumen-control-narrow))]",
    );
  });

  it("paints the colour and the ring on the dot, not on the hit area", () => {
    renderRow({ value: TAG_ROW_COLORS[0] });
    const chosen = button(TAG_ROW_COLORS[0]);

    expect(dotIn(chosen)).toHaveStyle({ backgroundColor: TAG_ROW_COLORS[0] });
    expect(chosen.style.backgroundColor).toBe("");
    expect(chosen).not.toHaveClass("outline-2");
  });
});
