import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MonthGrid, type MonthGridItem } from "../src/components";

/*
 * MonthGrid — pure month calendar. Desktop cells carry a day badge + up to 5
 * provenance chips (#2049 — 2 until then) + a "他 N 件" overflow line; compact
 * mode swaps chips for a
 * short list of plain titles (#1401 — a dot row before that). Cells select a
 * day; chips select an item (and stop the day-select).
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const ITEMS: MonthGridItem[] = [
  { id: "a", date: "2026-07-09", title: "Gym", variant: "routine" },
  { id: "b", date: "2026-07-09", title: "Dentist", variant: "event" },
  { id: "c", date: "2026-07-09", title: "Groceries", variant: "event" },
  { id: "t", date: "2026-07-10", title: "Write report", variant: "task" },
];

// #2049: six on 7/09 — one past the Desktop cap of five, so the cell folds
// exactly one item into "+1 more".
const SIX_ON_THE_9TH: MonthGridItem[] = [
  ...ITEMS,
  { id: "d", date: "2026-07-09", title: "Standup", variant: "event" },
  { id: "e", date: "2026-07-09", title: "Lunch", variant: "event" },
  { id: "f", date: "2026-07-09", title: "Call mom", variant: "event" },
];

function renderGrid(props?: Partial<Parameters<typeof MonthGrid>[0]>) {
  const onSelectDay = vi.fn();
  const onSelectItem = vi.fn();
  render(
    <MonthGrid
      monthKey="2026-07-15"
      items={ITEMS}
      todayKey="2026-07-09"
      weekdayLabels={WEEKDAYS}
      onSelectDay={onSelectDay}
      onSelectItem={onSelectItem}
      formatMoreCount={(n) => `+${n} more`}
      {...props}
    />,
  );
  return { onSelectDay, onSelectItem };
}

describe("MonthGrid", () => {
  it("renders a 35-cell (5-row) grid for July 2026", () => {
    renderGrid();
    expect(screen.getAllByRole("gridcell")).toHaveLength(35);
  });

  it("marks today's day number with the accent badge", () => {
    renderGrid();
    // The today (7/9) day-number badge carries the accent fill.
    const badge = screen.getByText("9");
    expect(badge.className).toContain("bg-lumen-accent");
  });

  /*
   * #1829 — the remainder line. It was a <span>, and Desktop wires no cell
   * face button either (#1584 took it away), so on a day with three items the
   * third had no route at all: the only way to it was switching to the week by
   * hand.
   */
  it("makes the overflow line a button when the host says what it does", () => {
    const onShowMore = vi.fn();
    renderGrid({
      items: SIX_ON_THE_9TH,
      onShowMore,
      formatShowMoreLabel: (k) => `Show all on ${k}`,
    });
    const more = screen.getByRole("button", { name: "Show all on 2026-07-09" });
    expect(more).toHaveTextContent("+1 more");
    // #2049: it opens a panel, and says so.
    expect(more.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(more);
    // #2049: the button itself comes back, for the host's panel to sit beside
    // its cell and to return focus to on Escape.
    expect(onShowMore).toHaveBeenCalledWith("2026-07-09", more);
  });

  it("does not let the press reach the cell underneath", () => {
    const onShowMore = vi.fn();
    const { onSelectDay } = renderGrid({ items: SIX_ON_THE_9TH, onShowMore });
    fireEvent.click(screen.getByText("+1 more"));
    expect(onShowMore).toHaveBeenCalledTimes(1);
    expect(onSelectDay).not.toHaveBeenCalled();
  });

  it("leaves the line as text when no host handles it", () => {
    renderGrid({ items: SIX_ON_THE_9TH });
    expect(screen.queryByRole("button", { name: /\+1 more/ })).toBeNull();
    expect(screen.getByText("+1 more")).toBeInTheDocument();
  });

  // #2049: five chips, then the remainder — 5 is "no more", 6 is "+1".
  it("shows five chips and no remainder on a day of five", () => {
    renderGrid({ items: SIX_ON_THE_9TH.slice(0, 5) });
    for (const name of ["Gym", "Dentist", "Groceries", "Standup"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  it("shows at most 5 chips and an overflow count for a busy day", () => {
    renderGrid({ items: SIX_ON_THE_9TH });
    for (const name of ["Gym", "Dentist", "Groceries", "Standup", "Lunch"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    // The 6th item is folded into the overflow line, not rendered as a chip.
    expect(screen.queryByRole("button", { name: "Call mom" })).toBeNull();
    expect(screen.getByText("+1 more")).toBeInTheDocument();
  });

  it("tells each cell's column, Sunday first (#2049)", () => {
    renderGrid();
    // July 2026 starts on a Wednesday, so 7/01 is column 3 and 7/05 column 0.
    const columnOf = (k: string) =>
      document
        .querySelector(`[data-month-cell='${k}']`)
        ?.getAttribute("data-month-column");
    expect(columnOf("2026-07-01")).toBe("3");
    expect(columnOf("2026-07-05")).toBe("0");
    expect(columnOf("2026-07-11")).toBe("6");
  });

  it("fires onSelectDay when an empty cell is clicked", () => {
    const { onSelectDay } = renderGrid();
    fireEvent.click(screen.getByRole("button", { name: "2026-07-20" }));
    expect(onSelectDay).toHaveBeenCalledWith("2026-07-20");
  });

  it("fires onSelectItem (not onSelectDay) when a chip is clicked", () => {
    const { onSelectDay, onSelectItem } = renderGrid();
    fireEvent.click(screen.getByRole("button", { name: "Gym" }));
    expect(onSelectItem).toHaveBeenCalledWith("a");
    expect(onSelectDay).not.toHaveBeenCalled();
  });

  /*
   * #878 — the picked day. Mobile's month grid now has a list under it, and
   * without a mark the grid cannot say which of its 42 cells that list belongs
   * to. Marked on the CELL, so a day that is both today and picked still reads
   * as today (the badge is today's).
   */
  it("marks the picked day without disturbing the today badge", () => {
    renderGrid({ selectedKey: "2026-07-20" });
    const picked = screen
      .getByRole("button", { name: "2026-07-20" })
      .closest("[role='gridcell']");
    expect(picked?.className).toContain("ring-lumen-accent");
    expect(picked?.getAttribute("aria-selected")).toBe("true");
    // Today keeps its own cue, and is not the picked cell here.
    expect(screen.getByText("9").className).toContain("bg-lumen-accent");
    expect(
      screen
        .getByRole("button", { name: "2026-07-09" })
        .closest("[role='gridcell']")
        ?.getAttribute("aria-selected"),
    ).toBe("false");
  });

  it("says nothing about selection when the host picks no day", () => {
    // A grid whose every cell reports aria-selected="false" tells a screen
    // reader there is a selection to make — the Desktop month view has none.
    renderGrid();
    for (const cell of screen.getAllByRole("gridcell")) {
      expect(cell.getAttribute("aria-selected")).toBeNull();
    }
  });

  it("renders plain titles instead of chips in compact mode (#1401)", () => {
    renderGrid({ compact: true });
    // No chip buttons in compact mode — only the per-cell day-select buttons —
    // but the titles themselves are on screen now, where the dots used to be.
    expect(screen.queryByRole("button", { name: "Gym" })).toBeNull();
    expect(screen.getByText("Gym")).toBeInTheDocument();
    expect(screen.getByText("Dentist")).toBeInTheDocument();
    // 7/09 holds exactly 3 items and the list runs to 4 lines (#1581), so
    // nothing is hidden and no remainder is printed.
    expect(screen.getByText("Groceries")).toBeInTheDocument();
    expect(screen.queryByText(/more$/)).toBeNull();
  });

  /*
   * #1401: a long title is cut at the cell's edge with NO ellipsis, and it
   * cannot move a grid line. jsdom has no layout, so both are asserted on the
   * classes that produce them: the title clips (`overflow-hidden` +
   * `whitespace-nowrap`) without Tailwind's `truncate` (which is the ellipsis),
   * and the cell clips rather than growing to fit the text.
   *
   * #1835 turned the fixed height into a FLOOR so the six rows can divide a
   * phone's leftover height. What the title must not do is unchanged: the
   * cell still clips, so no title moves a grid line.
   */
  it("cuts a long title at the cell edge without an ellipsis, on a cell that cannot grow", () => {
    renderGrid({
      compact: true,
      items: [
        {
          id: "long",
          date: "2026-07-20",
          title: "A very long meeting title that cannot possibly fit",
          variant: "event",
        },
      ],
    });
    /*
     * #1516 split the line in two: the chip BOX keeps the clip and the tint,
     * an inner span holds the text and the fade. `getByText` returns the
     * innermost element holding the string, so that is the text layer.
     */
    const text = screen.getByText(/A very long meeting title/);
    expect(text.className).toContain("whitespace-nowrap");
    expect(text.className).toContain("mask-image");
    // Still no ellipsis — #1401 point 4 (ユーザー指定) rules the character out,
    // and the fade is what replaced the half-drawn glyph it left behind.
    expect(text.className).not.toContain("truncate");
    expect(text.className).not.toContain("text-ellipsis");

    const title = text.parentElement as HTMLElement;
    expect(title.className).toContain("overflow-hidden");
    // The fade rides on the text alone: masking the box would fade the chip
    // tint of every title, including the ones that fit.
    expect(title.className).not.toContain("mask-image");

    const cell = title.closest("[role='gridcell']");
    expect(cell?.className).toContain("overflow-hidden");
    expect(cell?.className).toContain("min-h-[5.5rem]");
    expect(cell?.className).not.toContain("min-h-[10.25rem]");
  });

  // #1835: the grid is at least as tall as its scroll box on a phone, so six
  // rows of the floor above divide the leftover height instead of stopping
  // short of the bottom bar. Desktop's card is unchanged.
  it("fills the column it is given in compact mode", () => {
    renderGrid({ compact: true });
    expect(screen.getByRole("grid").className).toContain("min-h-full");
  });

  it("does not stretch the Desktop card", () => {
    renderGrid();
    expect(screen.getByRole("grid").className).not.toContain("min-h-full");
  });

  it("runs edge to edge in compact mode: no radius, no side borders", () => {
    renderGrid({ compact: true });
    const grid = screen.getByRole("grid");
    expect(grid.className).not.toContain("rounded-md");
    expect(grid.className).toContain("border-y");
    // Desktop keeps its card.
    expect(renderGrid().onSelectDay).toBeDefined();
  });

  it("keeps the Desktop card frame", () => {
    renderGrid();
    expect(screen.getByRole("grid").className).toContain("rounded-md");
  });

  /*
   * The compact remainder (#1045, re-cut by #1401). The list runs to three
   * lines; a day with more than three items shows two titles and spends the
   * third line on the count, so it is never the thing that gets clipped — and
   * a day with eight items cannot look like a day with two.
   *
   * The count is asserted as a NUMBER, not as "there is a marker": the same
   * cell carries a second cap (5, for Desktop chips — #2049) that a plain
   * presence check would happily accept.
   */
  describe("compact overflow count", () => {
    const busyDay = (count: number): MonthGridItem[] =>
      Array.from({ length: count }, (_, i) => ({
        id: `x${i}`,
        date: "2026-07-09",
        title: `Item ${i}`,
        variant: "event" as const,
      }));

    it("shows three titles and counts the rest on the fourth line", () => {
      renderGrid({ compact: true, items: busyDay(8) });
      expect(screen.getByText("Item 0")).toBeInTheDocument();
      expect(screen.getByText("Item 1")).toBeInTheDocument();
      expect(screen.getByText("Item 2")).toBeInTheDocument();
      expect(screen.queryByText("Item 3")).toBeNull();
      // 8 items, 3 shown → 5 hidden.
      expect(screen.getByText("+5 more")).toBeInTheDocument();
    });

    it("prints one over the four lines as +2 (the fourth line is the count)", () => {
      renderGrid({ compact: true, items: busyDay(5) });
      expect(screen.getByText("+2 more")).toBeInTheDocument();
      expect(screen.queryByText("Item 3")).toBeNull();
    });

    it("stays silent when the day fits inside four lines", () => {
      renderGrid({ compact: true, items: busyDay(4) });
      expect(screen.queryByText(/more$/)).toBeNull();
      expect(screen.getByText("Item 3")).toBeInTheDocument();
    });

    it("leaves the Desktop count on its own cap", () => {
      // Same 8 items without `compact`: 5 chips → 3 hidden (#2049), against
      // compact's 3 shown → 5 hidden. The two densities share the formatter,
      // so this pins the Desktop side on its own arithmetic — and the two
      // numbers differing is the point (#1045).
      renderGrid({ items: busyDay(8) });
      expect(screen.getByText("+3 more")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Item 4" }),
      ).toBeInTheDocument();
      expect(screen.queryByText("Item 5")).toBeNull();
    });
  });

  it("renders a todo chip with the blue todo face and the CheckSquare glyph (#593)", () => {
    renderGrid();
    const chip = screen.getByRole("button", { name: "Write report" });
    expect(chip.className).toContain("bg-lumen-chip-task-bg");
    expect(chip.className).toContain("text-lumen-chip-task-fg");
    // #593: same todo mark as the week grid, so the cue survives the month view.
    expect(chip.querySelector("svg")?.getAttribute("data-chip-kind")).toBe(
      "task",
    );
  });

  /*
   * #2551: every kind carries its own mark, so an event and a routine tell
   * apart without their colours — #593 had given only todos one.
   */
  it("marks each chip with its kind and names the mark when given labels", () => {
    renderGrid({
      chipKindLabels: { event: "Event", task: "Todo", routine: "Repeating" },
    });
    const kinds: Array<[string, string, string]> = [
      ["Dentist", "event", "Event"],
      ["Gym", "routine", "Repeating"],
      ["Write report", "task", "Todo"],
    ];
    for (const [title, kind, label] of kinds) {
      const chip = screen.getByRole("button", { name: `${label} ${title}` });
      const mark = chip.querySelector("svg");
      expect(mark?.getAttribute("data-chip-kind")).toBe(kind);
      expect(mark?.getAttribute("role")).toBe("img");
      expect(mark?.getAttribute("aria-label")).toBe(label);
      expect(chip.className).toContain("flex");
    }
    // The three marks are three different glyphs, not one icon three times.
    const glyphs = kinds.map(
      ([title, , label]) =>
        screen
          .getByRole("button", { name: `${label} ${title}` })
          .querySelector("svg")
          ?.getAttribute("class") ?? "",
    );
    expect(new Set(glyphs).size).toBe(3);
    // Still no time on a month chip (#2551 keeps the prototype's rule).
    expect(screen.queryByText(/\d{1,2}:\d{2}/)).toBeNull();
  });

  it("keeps the kind marks decorative when no labels are given", () => {
    renderGrid();
    const chip = screen.getByRole("button", { name: "Dentist" });
    const mark = chip.querySelector("svg");
    expect(mark?.getAttribute("data-chip-kind")).toBe("event");
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
  });

  it("paints a todo title in the todo chip colours in compact mode", () => {
    render(
      <MonthGrid
        monthKey="2026-07-15"
        items={[
          {
            id: "t",
            date: "2026-07-10",
            title: "Write report",
            variant: "task",
          },
        ]}
        todayKey="2026-07-09"
        weekdayLabels={WEEKDAYS}
        onSelectDay={vi.fn()}
        onSelectItem={vi.fn()}
        formatMoreCount={(n) => `+${n} more`}
        compact
      />,
    );
    // The face is on the chip BOX; the text sits one span deeper since #1516.
    const face = screen.getByText("Write report").parentElement as HTMLElement;
    expect(face.className).toContain("bg-lumen-chip-task-bg");
    expect(face.className).toContain("text-lumen-chip-task-fg");
  });
});

describe("MonthGrid — completion is a TODO's alone (#1373)", () => {
  /*
   * Seeded rather than driven: no UI gesture can complete an event any more,
   * but the MCP set_schedule_complete tool still writes the column, so this
   * is the only way the rule can be checked at all.
   */
  it("strikes a completed TODO chip and never a completed EVENT one", () => {
    renderGrid({
      items: [
        {
          id: "done-event",
          date: "2026-07-09",
          title: "Retro",
          variant: "event",
          completed: true,
        },
        {
          id: "done-todo",
          date: "2026-07-09",
          title: "Write report",
          variant: "task",
          completed: true,
        },
      ],
    });
    expect(screen.getByTitle("Retro").className).not.toContain("line-through");
    expect(screen.getByTitle("Write report").className).toContain(
      "line-through",
    );
  });
});

/*
 * #1584 — the Desktop create gesture.
 *
 * It used to be the cell's whole invisible face: nothing told you a cell could
 * be pressed, and a press aimed at a chip opened the creation panel behind the
 * bubble instead. Desktop now draws an explicit + in each cell's corner and
 * passes no face callback at all, so "click the blank part of a cell" simply
 * does nothing.
 *
 * Narrow is untouched — its cell still means "show me this day" (#1148) and a
 * second target in a ~51px-wide cell would be neither hittable nor unambiguous.
 * That is the split every case below is really about.
 *
 * jsdom has no layout, so the hover/focus reveal is asserted on the classes
 * that produce it — the same convention the #1401 clipping cases above use.
 */
describe("MonthGrid — the Desktop + button (#1584)", () => {
  const renderCreatable = (
    props?: Partial<Parameters<typeof MonthGrid>[0]>,
  ) => {
    const onCreateDay = vi.fn();
    const onSelectItem = vi.fn();
    render(
      <MonthGrid
        monthKey="2026-07-15"
        items={ITEMS}
        todayKey="2026-07-09"
        weekdayLabels={WEEKDAYS}
        onCreateDay={onCreateDay}
        onSelectItem={onSelectItem}
        formatMoreCount={(n) => `+${n} more`}
        formatCreateLabel={(k) => `add on ${k}`}
        {...props}
      />,
    );
    return { onCreateDay, onSelectItem };
  };

  it("gives every cell a + that hands back that cell's day", () => {
    const { onCreateDay } = renderCreatable();
    expect(screen.getAllByRole("button", { name: /^add on / })).toHaveLength(
      35,
    );
    fireEvent.click(screen.getByRole("button", { name: "add on 2026-07-20" }));
    expect(onCreateDay).toHaveBeenCalledWith("2026-07-20");
  });

  it("draws no full-face target when the host passes no onSelectDay", () => {
    renderCreatable();
    // The bare day key was the face button's accessible name. Its absence is
    // what makes a click on the blank part of a cell a no-op.
    expect(screen.queryByRole("button", { name: "2026-07-20" })).toBeNull();
  });

  it("names the + by its day, so 42 of them are not 42 identical stops", () => {
    renderCreatable();
    const names = screen
      .getAllByRole("button", { name: /^add on / })
      .map((b) => b.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(names.length);
  });

  it("hides the + until hover or focus, without leaving the tab order", () => {
    renderCreatable();
    const plus = screen.getByRole("button", { name: "add on 2026-07-20" });
    // `opacity-0` rather than `hidden`: the button stays in the a11y tree and
    // in the tab order, so the mouse one and the keyboard one are one button.
    expect(plus.className).toContain("opacity-0");
    expect(plus.className).toContain("group-hover/cell:opacity-100");
    expect(plus.className).toContain("focus-visible:opacity-100");
    expect(plus.className).not.toContain("hidden");
    expect(plus.getAttribute("tabindex")).toBeNull();
  });

  it("keeps a chip press off the +", () => {
    const { onCreateDay, onSelectItem } = renderCreatable();
    fireEvent.click(screen.getByRole("button", { name: "Gym" }));
    expect(onSelectItem).toHaveBeenCalledWith("a");
    expect(onCreateDay).not.toHaveBeenCalled();
  });

  it("draws no + in compact mode, even when the host offers one", () => {
    renderCreatable({ compact: true, onSelectDay: vi.fn() });
    expect(screen.queryByRole("button", { name: /^add on / })).toBeNull();
    // The narrow cell still means "show me this day".
    expect(screen.getByRole("button", { name: "2026-07-20" })).toBeTruthy();
  });

  it("lets both callbacks coexist, which is what keeps narrow unchanged", () => {
    const onSelectDay = vi.fn();
    const { onCreateDay } = renderCreatable({ onSelectDay });
    fireEvent.click(screen.getByRole("button", { name: "2026-07-20" }));
    expect(onSelectDay).toHaveBeenCalledWith("2026-07-20");
    expect(onCreateDay).not.toHaveBeenCalled();
  });
});

/*
 * #1584 — a chip is pressable, and now says so. Tailwind's preflight resets
 * every <button> to the default arrow, so the chips read as decoration until
 * something was clicked by accident.
 */
describe("MonthGrid — chips carry the pointer cursor (#1584)", () => {
  it("puts cursor-pointer on an item chip", () => {
    renderGrid();
    expect(screen.getByRole("button", { name: "Gym" }).className).toContain(
      "cursor-pointer",
    );
    // The todo chip is a different branch of the same className call.
    expect(
      screen.getByRole("button", { name: "Write report" }).className,
    ).toContain("cursor-pointer");
  });
});

/*
 * #1580 → #2623 — a tag's colour on the item itself.
 *
 * #1580 let the tag colour REPLACE the variant face ("種別の色より優先"). #2623
 * kept the priority and moved it: the face is always the kind's light token
 * pair, and the tag colour is the 3px left line. So each case checks both
 * halves — the tag colour lands on the line, and the face (and with it the
 * ink) is still the kind's, never the tag's.
 */
describe("MonthGrid — tag colour on the chip's line (#1580 / #2623)", () => {
  const TAGGED: MonthGridItem[] = [
    {
      id: "e1",
      date: "2026-07-09",
      title: "Dentist",
      variant: "event",
      tagColor: "#1e3a8a",
    },
    { id: "e2", date: "2026-07-09", title: "Gym", variant: "routine" },
  ];

  it("draws a Desktop chip's tag colour on its left line, over the kind's face", () => {
    renderGrid({ items: TAGGED });
    const chip = screen.getByRole("button", { name: "Dentist" });
    expect(chip.style.borderLeftColor).toBe("rgb(30, 58, 138)");
    expect(chip.className).toContain("border-l-[3px]");
    // The face and the ink stay the kind's: no fill, no flipped ink.
    expect(chip.style.backgroundColor).toBe("");
    expect(chip.style.color).toBe("");
    expect(chip.className).toContain("bg-lumen-chip-event-bg");
    expect(chip.className).toContain("text-lumen-chip-event-fg");
    // The kind's line colour gives way to the tag's.
    expect(chip.className).not.toContain("border-l-lumen-chip-event-dot");
  });

  it("draws an untagged chip's line in its kind's colour", () => {
    renderGrid({ items: TAGGED });
    const chip = screen.getByRole("button", { name: "Gym" });
    expect(chip.style.borderLeftColor).toBe("");
    expect(chip.className).toContain("border-l-[3px]");
    expect(chip.className).toContain("border-l-lumen-chip-routine-dot");
    expect(chip.className).toContain("bg-lumen-chip-routine-bg");
  });

  it("falls back to the kind's line for a colour that is not a hex", () => {
    renderGrid({
      items: [{ ...TAGGED[0]!, tagColor: "rebeccapurple" }],
    });
    const chip = screen.getByRole("button", { name: "Dentist" });
    expect(chip.style.borderLeftColor).toBe("");
    expect(chip.className).toContain("border-l-lumen-chip-event-dot");
  });

  it("draws a compact title line the same way", () => {
    renderGrid({ compact: true, items: TAGGED });
    // The face is on the chip BOX; the text sits one span deeper since #1516.
    const face = screen.getByText("Dentist").parentElement as HTMLElement;
    expect(face.style.borderLeftColor).toBe("rgb(30, 58, 138)");
    expect(face.style.backgroundColor).toBe("");
    expect(face.className).toContain("border-l-[3px]");
    expect(face.className).toContain("bg-lumen-chip-event-bg");
    const plain = screen.getByText("Gym").parentElement as HTMLElement;
    expect(plain.className).toContain("border-l-lumen-chip-routine-dot");
  });

  it("keeps the todo mark and the strike-through on a coloured chip", () => {
    // The colour answers "which tag"; the glyph and the line-through answer
    // "what kind" and "is it done". Moving the colour must not swallow either.
    renderGrid({
      items: [
        {
          id: "t1",
          date: "2026-07-09",
          title: "Write report",
          variant: "task",
          completed: true,
          tagColor: "#fde68a",
        },
      ],
    });
    const chip = screen.getByRole("button", { name: "Write report" });
    expect(chip.style.borderLeftColor).toBe("rgb(253, 230, 138)");
    expect(chip.className).toContain("bg-lumen-chip-task-bg");
    expect(chip.querySelector("svg")).not.toBeNull();
    expect(chip.className).toContain("line-through");
  });

  it("draws a holiday in its Settings colour as a light face and a line (#1626)", () => {
    renderGrid({
      items: [
        {
          id: "holiday-2026-07-20",
          date: "2026-07-20",
          title: "Marine Day",
          variant: "holiday",
          isAllDay: true,
          tagColor: "#e03e3e",
        },
      ],
    });
    const chip = screen.getByText("Marine Day");
    expect(chip.style.borderLeftColor).toBe("rgb(224, 62, 62)");
    expect(chip.className).toContain("border-l-[3px]");
    // The page's ink, which the light wash of any colour keeps readable.
    expect(chip.className).toContain("text-lumen-text");
    expect(chip.style.color).toBe("");
  });
});

/*
 * #2565 — a holiday chip opens a read-only bubble. It hands the host its own
 * `holiday-YYYY-MM-DD` id through the same activation callback the event chips
 * use, keeps the press off the cell's create, and is never a selection.
 */
describe("MonthGrid — the holiday chip is pressable (#2565)", () => {
  const HOLIDAY: MonthGridItem = {
    id: "holiday-2026-07-20",
    date: "2026-07-20",
    title: "Marine Day",
    variant: "holiday",
    isAllDay: true,
  };

  it("is a button that hands its id to onItemActivate, not to the create", () => {
    const onItemActivate = vi.fn();
    const onCreateDay = vi.fn();
    const { onSelectItem } = renderGrid({
      items: [HOLIDAY],
      onItemActivate,
      onCreateDay,
    });
    const chip = screen.getByRole("button", { name: "Marine Day" });
    expect(chip.getAttribute("data-holiday-chip")).toBe("2026-07-20");
    expect(chip.getAttribute("type")).toBe("button");
    expect(chip.className).toContain("cursor-pointer");
    expect(chip.className).toContain("focus-visible:ring-2");
    fireEvent.click(chip, { clientX: 30, clientY: 40 });
    expect(onItemActivate).toHaveBeenCalledWith("holiday-2026-07-20", {
      x: 30,
      y: 40,
    });
    expect(onCreateDay).not.toHaveBeenCalled();
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it("is not a selection when the host passes no onItemActivate", () => {
    const { onSelectItem } = renderGrid({ items: [HOLIDAY] });
    fireEvent.click(screen.getByRole("button", { name: "Marine Day" }));
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it("hands a right-click to onItemContextMenu", () => {
    const onItemContextMenu = vi.fn();
    renderGrid({ items: [HOLIDAY], onItemContextMenu });
    fireEvent.contextMenu(screen.getByRole("button", { name: "Marine Day" }), {
      clientX: 5,
      clientY: 6,
    });
    expect(onItemContextMenu).toHaveBeenCalledWith("holiday-2026-07-20", {
      x: 5,
      y: 6,
    });
  });

  it("leaves the compact (phone) title a plain span", () => {
    renderGrid({ items: [HOLIDAY], compact: true, onItemActivate: vi.fn() });
    expect(screen.queryByRole("button", { name: "Marine Day" })).toBeNull();
  });
});

/*
 * #1581 — the phone's calendar was cramped: 70px cells that fitted three title
 * lines with nothing to spare, under a date badge sized for Desktop.
 *
 * Both halves are asserted on classes, because jsdom has no layout — the same
 * convention the #1401 clipping case above uses. What matters is that the two
 * densities are told apart at all: every value here has a Desktop counterpart
 * that must NOT move, and one shared class string would move both.
 */
describe("MonthGrid — compact room and date size (#1581)", () => {
  const cellOf = (dateKey: string) =>
    screen.getByRole("button", { name: dateKey }).closest("[role='gridcell']");

  it("gives a compact cell 88px, and leaves Desktop's floor alone", () => {
    renderGrid({ compact: true });
    const compactCell = cellOf("2026-07-20");
    expect(compactCell?.className).toContain("h-[5.5rem]");
    // Still a fixed height that clips: #1401's rule, not a floor that grows.
    expect(compactCell?.className).toContain("overflow-hidden");
    expect(compactCell?.className).not.toContain("min-h-[10.25rem]");

    cleanup();
    renderGrid();
    const wideCell = cellOf("2026-07-20");
    // #2049: five chips and the remainder line (MonthGrid has the sum).
    expect(wideCell?.className).toContain("min-h-[10.25rem]");
    expect(wideCell?.className).not.toContain("h-[5.5rem]");
  });

  it("shrinks the compact date badge and leaves Desktop's at text-xs", () => {
    renderGrid({ compact: true });
    // 7/20 is an ordinary day — today's badge carries the accent fill on top.
    const compactBadge = screen.getByText("20");
    expect(compactBadge.className).toContain("text-[0.625rem]");
    expect(compactBadge.className).toContain("h-4");
    expect(compactBadge.className).not.toContain("text-xs");

    cleanup();
    renderGrid();
    const wideBadge = screen.getByText("20");
    expect(wideBadge.className).toContain("text-xs");
    expect(wideBadge.className).toContain("h-5");
    expect(wideBadge.className).not.toContain("text-[0.625rem]");
  });

  /*
   * `cn` is a plain string join, so two utilities for one property are settled
   * by Tailwind's emit order rather than by call order (#830). The badge used
   * to carry `self-start` unconditionally with `self-center` added on top in
   * compact; the branches are exclusive now, and this says so.
   */
  it("emits exactly one self-* on the badge", () => {
    renderGrid({ compact: true });
    const compactBadge = screen.getByText("20");
    expect(compactBadge.className).toContain("self-center");
    expect(compactBadge.className).not.toContain("self-start");

    cleanup();
    renderGrid();
    const wideBadge = screen.getByText("20");
    expect(wideBadge.className).toContain("self-start");
    expect(wideBadge.className).not.toContain("self-center");
  });

  it("uses the extra room for a fourth title line", () => {
    renderGrid({
      compact: true,
      items: Array.from({ length: 4 }, (_, i) => ({
        id: `n${i}`,
        date: "2026-07-20",
        title: `Item ${i}`,
        variant: "event" as const,
      })),
    });
    // The fourth title is drawn rather than folded into a count — that is the
    // information the taller cell buys.
    expect(screen.getByText("Item 3")).toBeInTheDocument();
    expect(screen.queryByText(/more$/)).toBeNull();
  });
});

/*
 * #3002 — the slide strip is the phone's alone. Desktop's month (not
 * `compact`) draws exactly as it did: the day cells are the grid's second
 * child, straight under the weekday row, with nothing that moves.
 */
describe("MonthGrid — the slide strip is compact-only (#3002)", () => {
  const slide = { strip: vi.fn(), neighbours: true };

  it("ignores `slide` on Desktop: no strip, no neighbouring months", () => {
    renderGrid({ slide });
    const grid = screen.getByRole("grid");
    expect(grid.querySelector("[data-month-strip]")).toBeNull();
    expect(grid.querySelector("[data-month-neighbour]")).toBeNull();
    expect(slide.strip).not.toHaveBeenCalled();
    const days = grid.children[1] as HTMLElement;
    expect(days.className).toBe("grid flex-1 auto-rows-fr grid-cols-7");
    expect(days.querySelectorAll("[data-month-cell]")).toHaveLength(35);
    expect(grid.querySelectorAll("[style]")).toHaveLength(0);
  });

  it("draws Desktop's month the same with or without `slide`", () => {
    renderGrid();
    const before = screen.getByRole("grid").outerHTML;
    cleanup();
    renderGrid({ slide });
    expect(screen.getByRole("grid").outerHTML).toBe(before);
  });

  it("draws no strip on a compact grid the host does not slide", () => {
    renderGrid({ compact: true });
    const grid = screen.getByRole("grid");
    expect(grid.querySelector("[data-month-strip]")).toBeNull();
    expect(grid.children[1]?.className).toBe(
      "grid flex-1 auto-rows-fr grid-cols-7",
    );
  });

  it("puts the compact day cells on the strip, and the neighbours only when asked", () => {
    renderGrid({ compact: true, slide: { ...slide, neighbours: false } });
    const strip = screen
      .getByRole("grid")
      .querySelector<HTMLElement>("[data-month-strip]");
    expect(strip).not.toBeNull();
    expect(slide.strip).toHaveBeenCalledWith(strip);
    expect(strip!.querySelectorAll("[data-month-cell]")).toHaveLength(35);
    expect(strip!.querySelector("[data-month-neighbour]")).toBeNull();
    for (const header of screen.getAllByRole("columnheader")) {
      expect(strip!.contains(header)).toBe(false);
    }
  });
});
