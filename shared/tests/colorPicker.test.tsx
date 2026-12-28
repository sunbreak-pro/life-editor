import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ColorPicker } from "../src/components";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "../src/components/styleTokens";

/*
 * Shared color-change control (#586 pins). The behavior under guard here is
 * the custom-hue input's local value: it seeds from `current`, RE-SEEDS when
 * the committed color changes from outside, gives instant local feedback on
 * drag, and commits through ONE trailing-debounced onPick per drag.
 */

function renderPicker(props?: Partial<Parameters<typeof ColorPicker>[0]>) {
  const onPick = vi.fn();
  const view = render(
    <ColorPicker
      label="Color"
      clearLabel="Clear color"
      customLabel="Custom color"
      onPick={onPick}
      {...props}
    />,
  );
  return { onPick, view };
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: "Color" }));
}

function customInput(): HTMLInputElement {
  return screen.getByLabelText("Custom color");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("ColorPicker", () => {
  it("opens the panel on trigger click and picks a preset (then closes)", () => {
    const { onPick } = renderPicker();
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: "#2563eb" }));
    expect(onPick).toHaveBeenCalledWith("#2563eb");
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("clears the color via the clear option", () => {
    const { onPick } = renderPicker({ current: "#ef4444" });
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Clear color" }));
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it("seeds the custom input from `current` (fallback gray when unset)", () => {
    renderPicker({ current: "#123456" });
    openPanel();
    expect(customInput().value).toBe("#123456");
  });

  it("falls back to #808080 when `current` is not a full hex", () => {
    renderPicker();
    openPanel();
    expect(customInput().value).toBe("#808080");
  });

  it("re-seeds the custom input when the committed color changes from outside", () => {
    const onPick = vi.fn();
    const { rerender } = render(
      <ColorPicker
        current="#111111"
        label="Color"
        clearLabel="Clear color"
        customLabel="Custom color"
        onPick={onPick}
      />,
    );
    openPanel();
    expect(customInput().value).toBe("#111111");
    rerender(
      <ColorPicker
        current="#222222"
        label="Color"
        clearLabel="Clear color"
        customLabel="Custom color"
        onPick={onPick}
      />,
    );
    expect(customInput().value).toBe("#222222");
  });

  it("shows drag ticks instantly but commits ONE debounced onPick", () => {
    vi.useFakeTimers();
    const { onPick } = renderPicker({ current: "#111111" });
    openPanel();
    const input = customInput();
    fireEvent.change(input, { target: { value: "#333333" } });
    fireEvent.change(input, { target: { value: "#444444" } });
    fireEvent.change(input, { target: { value: "#555555" } });
    // Instant local feedback, no commit yet.
    expect(input.value).toBe("#555555");
    expect(onPick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    // One trailing commit with the last value — not a write storm.
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith("#555555");
  });
});

/*
 * #1875 — in Settings > Schedule the palette sat in a 712px container and
 * filled it, so `grid-cols-6` gave each 27px swatch a 113px cell and the row
 * read as six colours scattered across the page. Mobile looked fine only
 * because its container was narrow.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so a rendered width cannot be
 * measured here. The bug was a missing width on the panel, though, and THAT
 * is visible from the class list — the same reasoning modalWidth.test.tsx
 * uses for the Modal max-width collision.
 */
describe("ColorPicker — the palette is as wide as its content (#1875)", () => {
  const panel = () => screen.getByRole("group");

  it("sizes the open panel to its content instead of the parent", () => {
    renderPicker();
    openPanel();
    expect(panel()).toHaveClass("w-fit");
  });

  it("carries exactly one width class, so nothing competes with it", () => {
    renderPicker();
    openPanel();
    // `cn` is a plain string join (see cn.ts): two width utilities on one
    // element would be settled by Tailwind's emission order, not by intent.
    const widths = panel().className.match(/(?:^|\s)w-\S+/g) ?? [];
    expect(widths.map((c) => c.trim())).toEqual(["w-fit"]);
  });
});

/*
 * #3252 — the panel at the phone's one control height. The class contract is
 * pinned rather than a measured size, for the reason given above.
 */
describe("ColorPicker — the panel at the phone's one height (#3252)", () => {
  /**
   * Every phone-only class that sets a height, a width or a padding. Off
   * className, because classList would fold a repeat away.
   */
  const phoneSizes = (el: Element) =>
    el.className.split(/\s+/).filter((c) =>
      /^max-md:(size|h|w|min-h|min-w|p|px|py|pt|pb)-/.test(c),
    );
  const swatches = () =>
    screen.getAllByRole("button", { name: /^#[0-9a-f]{6}$/i });

  it("squares every swatch, the selected one included", () => {
    renderPicker({ current: "#2563eb" });
    openPanel();
    expect(swatches()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "#2563eb" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const swatch of swatches()) {
      // Exactly the one constant: `cn` is a plain join, so a second size
      // would be settled by Tailwind's emit order.
      expect(phoneSizes(swatch)).toEqual(ICON_TAP_NARROW.split(" "));
      expect(swatch).toHaveClass("h-6", "w-6");
    }
  });

  const dotOf = (swatch: Element) =>
    swatch.querySelector<HTMLElement>("[data-swatch-dot]")!;

  it("closes the grid's gap on a phone only", () => {
    renderPicker();
    openPanel();
    const grid = swatches()[0]!.parentElement!;
    expect(grid).toHaveClass("grid-cols-6", "gap-1.5");
    expect(
      grid.className.split(/\s+/).filter((c) => c.startsWith("max-md:")),
    ).toEqual(["max-md:gap-0"]);
  });

  // With the gap closed, a button painted to its edge would touch the next one.
  it("paints a dot inside the button, which keeps its size on a phone", () => {
    renderPicker({ current: "#2563eb" });
    openPanel();
    for (const swatch of swatches()) {
      expect(swatch.style.backgroundColor).toBe("");
      const dot = dotOf(swatch);
      expect(dot).toHaveStyle({
        backgroundColor: swatch.getAttribute("aria-label")!,
      });
      expect(dot).toHaveClass("h-6", "w-6", "shrink-0", "rounded-md");
      expect(phoneSizes(dot)).toEqual([]);
    }
  });

  it("puts the selected ring and the check on the dot alone", () => {
    renderPicker({ current: "#2563eb" });
    openPanel();
    for (const swatch of swatches()) {
      const selected = swatch.getAttribute("aria-pressed") === "true";
      expect(swatch).not.toHaveClass("ring-2");
      expect(dotOf(swatch).classList.contains("ring-2")).toBe(selected);
      expect(dotOf(swatch).classList.contains("ring-offset-1")).toBe(selected);
      expect(swatch.querySelectorAll("[data-swatch-dot] > svg")).toHaveLength(
        selected ? 1 : 0,
      );
    }
  });

  /*
   * What Desktop drew before the dot: the check was the button's only child, so
   * the `:has()` floor in tokens.css lifted the selected swatch, and focusing it
   * turned its ring to the accent.
   */
  it("keeps the selected swatch's Desktop size and focus color", () => {
    renderPicker({ current: "#2563eb" });
    openPanel();
    const floor = ["min-h-lumen-tap-min", "min-w-lumen-tap-min"];
    for (const swatch of swatches()) {
      const dot = dotOf(swatch);
      if (swatch.getAttribute("aria-pressed") === "true") {
        expect(swatch).toHaveClass("group/swatch", ...floor);
        expect(dot).toHaveClass(
          "md:size-lumen-tap-min",
          "md:group-focus-visible/swatch:ring-lumen-accent",
        );
      } else {
        for (const c of floor) expect(swatch).not.toHaveClass(c);
        expect(dot.className).not.toContain("md:");
      }
    }
  });

  it("sizes the custom row and the clear button, not the colour square", () => {
    renderPicker();
    openPanel();
    const row = customInput().closest("label")!;
    const clear = screen.getByRole("button", { name: "Clear color" });
    for (const el of [row, clear]) {
      expect(phoneSizes(el)).toEqual(CARD_BTN_TAP.split(" "));
      expect(el).toHaveClass("py-1");
    }
    expect(customInput()).toHaveClass("h-5", "w-5");
    expect(phoneSizes(customInput())).toEqual([]);
  });
});
