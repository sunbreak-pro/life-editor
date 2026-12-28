import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { Tag, Target } from "lucide-react";
import { SegmentedControl, type SegmentedOption } from "../src/components";

/*
 * Target-IA Mobile segmented control — the narrow echo of HeaderTabs. Active
 * segment carries aria-selected; clicking / arrowing another segment reports
 * it via onChange (WAI-ARIA tabs semantics).
 */

const OPTIONS: SegmentedOption[] = [
  { id: "todos", label: "Todos" },
  { id: "notes", label: "Notes" },
  { id: "daily", label: "Daily" },
  { id: "tags", label: "Tags" },
];

function renderControl(
  props?: Partial<Parameters<typeof SegmentedControl>[0]>,
) {
  const onChange = vi.fn();
  render(
    <SegmentedControl
      options={OPTIONS}
      value="todos"
      onChange={onChange}
      {...props}
    />,
  );
  return { onChange };
}

describe("SegmentedControl", () => {
  it("renders one role=tab per option", () => {
    renderControl();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(OPTIONS.length);
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Todos",
      "Notes",
      "Daily",
      "Tags",
    ]);
  });

  it("centres each segment's label so wrapped and unwrapped ones line up", () => {
    /*
     * Regression guard for #1207. The track stretches every segment to the
     * tallest one, so the moment a label wraps to two lines a one-line
     * neighbour stays pinned at the top of its own button — which is what the
     * Schedule drawer showed at 390px ("Today's flow" / "Today's Todo" wrapped,
     * "Repeats" did not). jsdom has no layout, so the height itself is not
     * observable here; the flex centring that fixes it is.
     *
     * Those three stopped wrapping in #1343, but the centring is still what
     * every other track leans on — and what the two-row fallback below needs.
     */
    renderControl();
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("flex");
      expect(tab).toHaveClass("items-center");
      expect(tab).toHaveClass("justify-center");
    }
  });

  it("pads each segment horizontally so intrinsic-width labels stay separated", () => {
    // Regression guard for #183: under w-auto the segments must not collapse
    // into a run-on label (e.g. "DayWeekMonth"). px-3 keeps them apart.
    renderControl();
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("px-3");
    }
  });

  it("marks the selected segment with aria-selected", () => {
    renderControl();
    expect(screen.getByRole("tab", { name: "Todos" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Notes" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("reports the chosen segment via onChange on click", () => {
    const { onChange } = renderControl();
    fireEvent.click(screen.getByRole("tab", { name: "Daily" }));
    expect(onChange).toHaveBeenCalledWith("daily");
  });

  it("switches with arrow keys (wrapping past the ends)", () => {
    const { onChange } = renderControl();
    const active = screen.getByRole("tab", { name: "Todos" });
    fireEvent.keyDown(active, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("notes");
    fireEvent.keyDown(active, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenCalledWith("tags");
  });

  it("switches with ↑/↓ as well, matching its radiogroup siblings (#779)", () => {
    const { onChange } = renderControl();
    const active = screen.getByRole("tab", { name: "Todos" });
    fireEvent.keyDown(active, { key: "ArrowDown" });
    expect(onChange).toHaveBeenCalledWith("notes");
    fireEvent.keyDown(active, { key: "ArrowUp" });
    expect(onChange).toHaveBeenCalledWith("tags");
  });

  /*
   * #1039 — the mobile section tab band shrinks, the touch target does not.
   *
   * jsdom has no layout (CLAUDE.md §7.1), so "the band is 4px shorter" is not
   * measurable here; what IS pinnable is the contract that produces it — which
   * size the classes come from, and that the smaller one still carries the
   * invisible 44px hit area rather than dropping to its painted height.
   */
  it("keeps the roomier type and padding at the default size", () => {
    renderControl();
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("text-sm");
      expect(tab).toHaveClass("py-1.5");
    }
  });

  it('steps the type down one at size="sm"', () => {
    renderControl({ size: "sm" });
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("text-xs");
      expect(tab).toHaveClass("px-2.5");
      expect(tab).not.toHaveClass("text-sm");
    }
  });

  it('draws the selected segment in semibold at size="sm" only (#2619)', () => {
    // sm = the narrow layout's section tab strip, which follows the header
    // tabs to 600; md lives inside panels and keeps 500.
    renderControl({ size: "sm" });
    let active = screen
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(active).toHaveClass("font-semibold");
    expect(active).not.toHaveClass("font-medium");
    for (const tab of screen.getAllByRole("tab")) {
      if (tab === active) continue;
      expect(tab).not.toHaveClass("font-semibold");
    }
    cleanup();

    renderControl();
    active = screen
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true");
    expect(active).toHaveClass("font-medium");
    expect(active).not.toHaveClass("font-semibold");
  });

  it('hangs a 44px hit area over the smaller pill at size="sm"', () => {
    renderControl({ size: "sm" });
    for (const tab of screen.getAllByRole("tab")) {
      // TAP_TARGET_TALL: a transparent ::after, the control's own width,
      // centred on it at h-11 (44px). `relative` is what it hangs from.
      expect(tab).toHaveClass("relative");
      expect(tab).toHaveClass("after:h-11");
      expect(tab).toHaveClass("after:inset-x-0");
    }
  });

  /*
   * #3212 — the type tabs of the quick add sheet. The track is 40px with its
   * gutter, which jsdom cannot measure, so the class that sets it is pinned,
   * in every label mode: a size missing from one table would render "undefined".
   */
  it.each([
    ["wrapping labels", {}, "px-3", "text-sm"],
    ["singleLineLabels", { singleLineLabels: true }, "px-1.5", "text-xs"],
    ["truncateLabels", { truncateLabels: true }, "px-1", "text-xs"],
  ])(
    'draws a 40px track over a 44px target at size="compact" (%s)',
    (_mode, props, padding, type) => {
      renderControl({ size: "compact", ...props });
      expect(screen.getByRole("tablist")).toHaveClass("p-0.5");
      for (const tab of screen.getAllByRole("tab")) {
        expect(tab).toHaveClass(
          "min-h-[calc(var(--spacing-lumen-tap-touch)-0.25rem)]",
          "relative",
          "after:h-11",
        );
        expect(tab).not.toHaveClass("max-md:min-h-11");
        const classes = tab.className.split(/\s+/);
        expect(classes).not.toContain("undefined");
        // One of each: `cn` cannot settle two (#830).
        expect(classes.filter((c) => /^px-/.test(c))).toEqual([padding]);
        expect(classes.filter((c) => /^text-(xs|sm)$/.test(c))).toEqual([type]);
      }
      expect(screen.getByRole("tab", { name: "Todos" })).toHaveClass(
        "font-medium",
      );
    },
  );

  it("leaves the default size without the overlay (it has no row to shrink)", () => {
    renderControl();
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).not.toHaveClass("after:h-11");
    }
  });

  /*
   * #1343 — the Schedule detail panel's three tabs, one line each.
   *
   * The sequel to the #1207 guard above: that one made the broken labels line
   * up, this one stops them breaking. jsdom has no layout (CLAUDE.md §7.1), so
   * "「今日の流れ」fits" is not observable here — the class contract that
   * produces it is: nowrap on the segments, and flex-wrap on the track so the
   * row is what gives when they genuinely do not fit.
   */
  it("keeps each label on one line and wraps the track under singleLineLabels", () => {
    renderControl({ singleLineLabels: true });
    expect(screen.getByRole("tablist")).toHaveClass("flex-wrap");
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("whitespace-nowrap");
    }
  });

  it("buys that line back with padding and type under singleLineLabels", () => {
    renderControl({ singleLineLabels: true });
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("px-1.5");
      expect(tab).toHaveClass("text-xs");
      // One padding class and one type class only: `cn` is a plain join, so a
      // second px-*/text-* would be settled by Tailwind's emit order (#830).
      expect(tab).not.toHaveClass("px-3");
      expect(tab).not.toHaveClass("text-sm");
      // The #1207 centring still has to hold — two rows need it more, not less.
      expect(tab).toHaveClass("items-center");
    }
  });

  /*
   * #2281 — the other way out: the track stays on one row and the labels give
   * way. jsdom has no layout, so the class contract is what is pinned: a
   * shrinkable segment (min-w-0 — a flex item will not go below its content
   * without it), a truncating label inside it, and the full label on `title`.
   */
  it("keeps one row and truncates the labels under truncateLabels", () => {
    renderControl({ truncateLabels: true });
    expect(screen.getByRole("tablist")).not.toHaveClass("flex-wrap");
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("min-w-0");
      expect(tab).not.toHaveClass("whitespace-nowrap");
      const label = tab.querySelector("span.truncate");
      expect(label).not.toBeNull();
      expect(tab).toHaveAttribute("title", label?.textContent ?? "");
      // One padding class only (#830): the table, not an appended override.
      expect(tab).toHaveClass("px-1");
      expect(tab).not.toHaveClass("px-1.5");
      expect(tab).not.toHaveClass("px-3");
    }
  });

  it("lets truncateLabels win when singleLineLabels is passed as well", () => {
    renderControl({ truncateLabels: true, singleLineLabels: true });
    expect(screen.getByRole("tablist")).not.toHaveClass("flex-wrap");
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("px-1");
      expect(tab).not.toHaveClass("px-1.5");
    }
  });

  it("leaves every other track free to wrap its labels", () => {
    // The default: FrequencyEditor's en "Every N days" in a phone-width sheet
    // is a label that should keep breaking rather than overrun its segment.
    renderControl();
    expect(screen.getByRole("tablist")).not.toHaveClass("flex-wrap");
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).not.toHaveClass("whitespace-nowrap");
    }
  });

  it("ignores arrow keys while disabled", () => {
    const { onChange } = renderControl({ disabled: true });
    fireEvent.keyDown(screen.getByRole("tab", { name: "Todos" }), {
      key: "ArrowDown",
    });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SegmentedControl — the glyph before the label (#2631)", () => {
  const WITH_ICONS: SegmentedOption[] = [
    { id: "tags", label: "Tags", icon: <Tag /> },
    { id: "goals", label: "Goals", icon: <Target /> },
    { id: "plain", label: "Plain" },
  ];

  it("draws an aria-hidden glyph only on segments that pass one", () => {
    render(
      <SegmentedControl
        options={WITH_ICONS}
        value="tags"
        onChange={vi.fn()}
        size="sm"
        singleLineLabels
      />,
    );
    const tags = screen.getByRole("tab", { name: "Tags" });
    const plain = screen.getByRole("tab", { name: "Plain" });

    const glyph = tags.querySelector("svg");
    expect(glyph?.parentElement?.getAttribute("aria-hidden")).toBe("true");
    expect(glyph?.parentElement?.className).toContain("text-lumen-accent");
    expect(
      screen
        .getByRole("tab", { name: "Goals" })
        .querySelector("svg")?.parentElement?.className,
    ).toContain("text-lumen-text-tertiary");
    expect(tags.className).toContain("gap-1");
    expect(plain.querySelector("svg")).toBeNull();
    expect(plain.className).not.toContain("gap-1");
  });
});
