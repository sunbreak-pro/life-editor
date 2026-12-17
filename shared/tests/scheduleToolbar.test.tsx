import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ScheduleToolbar } from "../src/components";

/*
 * ScheduleToolbar — the repeat filter toggle (#466 Step 5-b). The rest of the
 * toolbar is covered where it is used; these pin the toggle's contract, which
 * the host relies on to say "N hidden" and to offer the way back out.
 */

const base = {
  periodLabel: "July 2026",
  onToday: () => {},
  onPrev: () => {},
  onNext: () => {},
  view: "week",
  viewOptions: [
    { id: "week", label: "Week" },
    { id: "month", label: "Month" },
  ],
  onChangeView: () => {},
  addEventLabel: "Add event",
  labels: {
    today: "Today",
    prev: "Previous",
    next: "Next",
    hideRepeats: "Hide repeats",
    showRepeats: "Show repeats",
    repeatsHidden: "3 hidden. Press to show",
    openFilter: "Filter by tag",
    filterActive: "Filtered by 2 tags",
  },
};

/** The badge, as the toolbar draws it (#1639). */
const badge = () => document.querySelector("[data-filter-count]");

describe("ScheduleToolbar repeat filter", () => {
  it("renders no toggle when onToggleRepeats is omitted", () => {
    // Mobile passes no handler: the single-day list has no scaffolding to fold.
    render(<ScheduleToolbar {...base} />);
    expect(screen.queryByText("Hide repeats")).toBeNull();
  });

  it("offers the action and reports not-pressed while the filter is off", () => {
    const onToggle = vi.fn();
    render(<ScheduleToolbar {...base} onToggleRepeats={onToggle} />);
    const btn = screen.getByRole("button", { name: "Hide repeats" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("offers the way back and reports pressed while the filter is on", () => {
    const onToggle = vi.fn();
    render(
      <ScheduleToolbar
        {...base}
        onToggleRepeats={onToggle}
        repeatsHidden
        hiddenRepeatCount={3}
      />,
    );
    // #2980: the words say what a press does; the count rides the corner
    // badge and the name, so the count and the way back out stay one control.
    const btn = screen.getByRole("button", { name: "3 hidden. Press to show" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn).toHaveAttribute("title", "3 hidden. Press to show");
    expect(btn.contains(screen.getByText("Show repeats"))).toBe(true);
    expect(screen.queryByText("Hide repeats")).toBeNull();
    const count = btn.querySelector("[data-repeat-count]");
    expect(count?.textContent).toBe("3");
    // aria-hidden: the name already says the number once.
    expect(count?.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("draws no repeat badge while the count is unknown", () => {
    render(
      <ScheduleToolbar {...base} onToggleRepeats={() => {}} repeatsHidden />,
    );
    screen.getByRole("button", { name: "3 hidden. Press to show" });
    expect(document.querySelector("[data-repeat-count]")).toBeNull();
  });
});

/*
 * #1469 — in a narrow pane (detail panel open at 1280 wide) the toolbar folds
 * its two text buttons to icons instead of wrapping onto a second row. jsdom
 * has no layout, so the fold itself is not observable here; what these pin is
 * the contract that makes the fold safe: the accessible name does not depend
 * on the text that gets hidden, and the text sits in its own node so a
 * container variant CAN hide it without taking the icon with it.
 */
describe("ScheduleToolbar narrow-pane fold", () => {
  it("keeps the add-event button's name when its text folds to the icon", () => {
    const onAdd = vi.fn();
    render(<ScheduleToolbar {...base} onAddEvent={onAdd} />);
    const btn = screen.getByRole("button", { name: "Add event" });
    // Name from aria-label, not from the (foldable) text.
    expect(btn).toHaveAttribute("aria-label", "Add event");
    expect(btn).toHaveAttribute("title", "Add event");
    const text = screen.getByText("Add event");
    expect(text.tagName).toBe("SPAN");
    expect(text.className).toContain("@max-3xl:hidden");
    fireEvent.click(btn);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("keeps the repeat words when no badge can stand in for them", () => {
    // Off: "Hide repeats" is an action — the icon alone can carry it.
    const { unmount } = render(
      <ScheduleToolbar {...base} onToggleRepeats={() => {}} />,
    );
    const off = screen.getByRole("button", { name: "Hide repeats" });
    expect(off).toHaveAttribute("aria-label", "Hide repeats");
    expect(screen.getByText("Hide repeats").className).toContain(
      "@max-3xl:hidden",
    );
    unmount();

    // On without a count: nothing else on the button would say repeats are
    // hidden (#466 — an empty slot on a filtered grid reads as free time), so
    // the words stay at every width.
    render(
      <ScheduleToolbar {...base} onToggleRepeats={() => {}} repeatsHidden />,
    );
    const on = screen.getByRole("button", { name: "3 hidden. Press to show" });
    expect(on).toHaveAttribute("aria-label", "3 hidden. Press to show");
    expect(screen.getByText("Show repeats").className).not.toContain(
      "@max-3xl:hidden",
    );
  });
});

/*
 * #1639 — how many tags the grid is narrowed by, on the filter icon.
 *
 * The button already turned accent-coloured while a filter was on, which says
 * THAT one is on and nothing about how much it hides. The number is what tells
 * the user whether an empty-looking week is empty or filtered.
 */
describe("ScheduleToolbar filter count", () => {
  it("draws no badge while nothing is filtered", () => {
    render(<ScheduleToolbar {...base} onOpenFilter={() => {}} />);
    expect(badge()).toBeNull();
    // The name is still the invitation, not a report.
    screen.getByRole("button", { name: "Filter by tag" });
  });

  it("shows the number for one tag, and names it in the accessible label", () => {
    render(
      <ScheduleToolbar
        {...base}
        onOpenFilter={() => {}}
        filterActive
        filterCount={1}
        labels={{ ...base.labels, filterActive: "Filtered by 1 tag" }}
      />,
    );
    expect(badge()?.textContent).toBe("1");
    // aria-hidden on the badge: the count is in the button's name already, and
    // hearing "1" on its own after it says nothing.
    expect(badge()?.getAttribute("aria-hidden")).toBe("true");
    screen.getByRole("button", { name: "Filtered by 1 tag" });
  });

  it("hangs the badge on the top-right corner (#2980)", () => {
    render(
      <ScheduleToolbar
        {...base}
        onOpenFilter={() => {}}
        filterActive
        filterCount={2}
      />,
    );
    const classes = (badge()?.className ?? "").split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["-top-1", "-right-1"]));
    expect(classes).not.toContain("-bottom-1");
  });

  it("shows a bigger count", () => {
    render(
      <ScheduleToolbar
        {...base}
        onOpenFilter={() => {}}
        filterActive
        filterCount={3}
      />,
    );
    expect(badge()?.textContent).toBe("3");
  });

  it("drops the badge again when the filter is cleared", () => {
    const { rerender } = render(
      <ScheduleToolbar
        {...base}
        onOpenFilter={() => {}}
        filterActive
        filterCount={2}
      />,
    );
    expect(badge()?.textContent).toBe("2");
    rerender(
      <ScheduleToolbar {...base} onOpenFilter={() => {}} filterCount={0} />,
    );
    expect(badge()).toBeNull();
  });
});

/*
 * #2562 — the toolbar's widths. jsdom has no layout, so the container queries
 * cannot fire here; what these pin is the class each width switches on, plus
 * the accessible name that must not depend on which one is showing.
 */
describe("ScheduleToolbar wide-pane labels", () => {
  const holidayLabels = {
    ...base.labels,
    hideHolidays: "Hide holidays",
    showHolidays: "Show holidays",
    holidaysHidden: "2 holidays hidden. Press to show",
  };

  it("shows the holiday words only from the 55.5rem pane up", () => {
    const { unmount } = render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleHolidays={() => {}}
      />,
    );
    const off = screen.getByRole("button", { name: "Hide holidays" });
    const text = screen.getByText("Hide holidays");
    expect(off.contains(text)).toBe(true);
    // Hidden by default, shown by the container query; the box widens with it.
    expect(text.className).toContain("hidden");
    expect(text.className).toContain("@min-[55.5rem]:inline");
    expect(off.className).toContain("@min-[55.5rem]:w-auto");
    unmount();

    render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleHolidays={() => {}}
        holidaysHidden
      />,
    );
    screen.getByRole("button", { name: "2 holidays hidden. Press to show" });
    expect(screen.getByText("Show holidays").className).toContain(
      "@min-[55.5rem]:inline",
    );
  });

  it("offers the holiday way back with its count on the corner badge (#2980)", () => {
    const onToggle = vi.fn();
    render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleHolidays={onToggle}
        holidaysHidden
        hiddenHolidayCount={2}
      />,
    );
    const btn = screen.getByRole("button", {
      name: "2 holidays hidden. Press to show",
    });
    expect(btn).toHaveAttribute("title", "2 holidays hidden. Press to show");
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(btn.contains(screen.getByText("Show holidays"))).toBe(true);
    expect(screen.queryByText("Hide holidays")).toBeNull();
    const count = btn.querySelector("[data-holiday-count]") as HTMLElement;
    expect(count.textContent).toBe("2");
    expect(count.getAttribute("aria-hidden")).toBe("true");
    // The words wait for a wide pane; the badge has no width variant, so the
    // icon-only button still says how many.
    expect(count.className).not.toMatch(/(^|\s)(\S*:)?hidden(\s|$)/);
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("draws no holiday badge while the count is unknown or holidays are shown", () => {
    const { unmount } = render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleHolidays={() => {}}
        holidaysHidden
      />,
    );
    expect(document.querySelector("[data-holiday-count]")).toBeNull();
    unmount();

    render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleHolidays={() => {}}
        hiddenHolidayCount={2}
      />,
    );
    expect(document.querySelector("[data-holiday-count]")).toBeNull();
  });

  it("folds the repeat words in a narrow pane and keeps the badge", () => {
    render(
      <ScheduleToolbar
        {...base}
        onToggleRepeats={() => {}}
        repeatsHidden
        hiddenRepeatCount={3}
      />,
    );
    // #2980: the name still says the whole sentence; the words fold, and the
    // badge has no width variant, so it is there at every width.
    const btn = screen.getByRole("button", { name: "3 hidden. Press to show" });
    expect(screen.getByText("Show repeats").className).toContain(
      "@max-3xl:hidden",
    );
    const count = btn.querySelector("[data-repeat-count]") as HTMLElement;
    expect(count.textContent).toBe("3");
    expect(count.className).not.toMatch(/(^|\s)(\S*:)?hidden(\s|$)/);
  });

  it("draws the three counts with the same corner badge", () => {
    render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleRepeats={() => {}}
        repeatsHidden
        hiddenRepeatCount={4}
        onToggleHolidays={() => {}}
        holidaysHidden
        hiddenHolidayCount={2}
        onOpenFilter={() => {}}
        filterActive
        filterCount={1}
      />,
    );
    const repeat = document.querySelector("[data-repeat-count]") as HTMLElement;
    const holiday = document.querySelector(
      "[data-holiday-count]",
    ) as HTMLElement;
    const filter = badge() as HTMLElement;
    expect(holiday.className).toBe(repeat.className);
    expect(filter.className).toBe(repeat.className);
    const classes = repeat.className.split(/\s+/);
    expect(classes).toEqual(
      expect.arrayContaining([
        "absolute",
        "-top-1",
        "-right-1",
        "rounded-full",
        "bg-lumen-accent",
        "text-lumen-on-accent",
        "tabular-nums",
      ]),
    );
    // Each badge hangs off its own button, which has to be the positioned one.
    for (const b of [repeat, holiday, filter]) {
      expect(b.parentElement?.className.split(/\s+/)).toContain("relative");
    }
  });

  it("draws no repeat badge while repeats are shown", () => {
    render(
      <ScheduleToolbar
        {...base}
        onToggleRepeats={() => {}}
        hiddenRepeatCount={0}
      />,
    );
    expect(document.querySelector("[data-repeat-count]")).toBeNull();
  });

  it("gives every toolbar box the same height", () => {
    render(
      <ScheduleToolbar
        {...base}
        labels={holidayLabels}
        onToggleRepeats={() => {}}
        onToggleHolidays={() => {}}
        onOpenFilter={() => {}}
        onAddEvent={() => {}}
      />,
    );
    const boxes = [
      screen.getByRole("button", { name: "Today" }),
      screen.getByRole("button", { name: "Previous" }),
      screen.getByRole("button", { name: "Next" }),
      screen.getByRole("button", { name: "Hide holidays" }),
      screen.getByRole("button", { name: "Hide repeats" }),
      screen.getByRole("tablist"),
      screen.getByRole("button", { name: "Filter by tag" }),
      screen.getByRole("button", { name: "Add event" }),
    ];
    for (const box of boxes) {
      expect(box.className).toMatch(/(^|\s)(size|h)-\[2\.0833rem\](\s|$)/);
    }
  });
});

/*
 * #3065 — while a toggle is on, its frame and words turn accent like the
 * repeat button's. jsdom computes no Tailwind colours, so what these pin is
 * the class list: `cn` is a plain join, and with both a grey and an accent
 * class for one property on the button, the CSS emit order picked the grey
 * one. Each state must carry exactly one colour class per property.
 */
describe("ScheduleToolbar toggle colours", () => {
  const labels = {
    ...base.labels,
    hideHolidays: "Hide holidays",
    showHolidays: "Show holidays",
    holidaysHidden: "2 holidays hidden. Press to show",
  };

  /** The un-prefixed lumen colour classes, so hover: variants stay out. */
  const colours = (el: HTMLElement): string[] =>
    el.className
      .split(/\s+/)
      .filter((c) => /^(border|bg|text)-lumen-/.test(c))
      .sort();

  const ON = [
    "bg-lumen-accent-subtle",
    "border-lumen-accent",
    "text-lumen-accent",
  ];
  const OFF = ["border-lumen-border-strong", "text-lumen-text-secondary"];

  const toolbar = (on: boolean) => (
    <ScheduleToolbar
      {...base}
      labels={{ ...labels, filterActive: "Filtered by 2 tags" }}
      onToggleHolidays={() => {}}
      holidaysHidden={on}
      hiddenHolidayCount={2}
      onToggleRepeats={() => {}}
      repeatsHidden={on}
      hiddenRepeatCount={3}
      onOpenFilter={() => {}}
      filterActive={on}
      filterCount={on ? 2 : 0}
    />
  );

  it("turns the holiday, repeat and filter buttons accent, and only accent, while on", () => {
    render(toolbar(true));
    const buttons = [
      screen.getByRole("button", { name: "2 holidays hidden. Press to show" }),
      screen.getByRole("button", { name: "3 hidden. Press to show" }),
      screen.getByRole("button", { name: "Filtered by 2 tags" }),
    ];
    for (const btn of buttons) {
      expect(colours(btn)).toEqual(ON);
    }
  });

  it("keeps the grey frame and words while off", () => {
    render(toolbar(false));
    const buttons = [
      screen.getByRole("button", { name: "Hide holidays" }),
      screen.getByRole("button", { name: "Hide repeats" }),
      screen.getByRole("button", { name: "Filter by tag" }),
      // The arrows share the icon shape and never turn on.
      screen.getByRole("button", { name: "Previous" }),
      screen.getByRole("button", { name: "Next" }),
    ];
    for (const btn of buttons) {
      expect(colours(btn)).toEqual(OFF);
      expect(btn.className.split(/\s+/)).toEqual(
        expect.arrayContaining([
          "hover:bg-lumen-hover",
          "hover:text-lumen-text",
        ]),
      );
    }
  });
});
