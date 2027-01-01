import { describe, it, expect, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { WeekTimeGrid, type WeekTimeGridItem } from "../src/components";

/*
 * #3181 — one event in several columns of the week.
 *
 * The host cuts the event into one row a day, and every row carries the
 * event's own id, so anything in the grid that looks a row up by id alone
 * finds the first of them. What follows from that is pinned here: each day is
 * drawn with its own hours, and pressing one day does not scroll the grid to
 * another.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEK = "2026-06-14"; // a Sunday

/** 22:30 on Monday to 07:10 on Tuesday, as the host cuts it. */
const BUS: WeekTimeGridItem[] = [
  {
    id: "bus",
    date: "2026-06-15",
    title: "Night bus",
    startTime: "22:30",
    endTime: "24:00",
    daySpan: { day: 1, days: 2 },
  },
  {
    id: "bus",
    date: "2026-06-16",
    title: "Night bus",
    startTime: "00:00",
    endTime: "07:10",
    daySpan: { day: 2, days: 2 },
  },
];

const column = (container: HTMLElement, day: string) =>
  container.querySelector<HTMLElement>(`[data-week-grid-day="${day}"]`)!;
const scrollBox = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-week-grid="scroll"]')!;

function grid(
  rows: WeekTimeGridItem[],
  selectedId: string | null = null,
  handlers = {},
) {
  return (
    <WeekTimeGrid
      data={{ weekStart: WEEK, items: rows, selectedId, nowMinutes: 420 }}
      labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      handlers={handlers}
    />
  );
}

/** See weekTimeGrid.test.tsx: fireEvent.pointerDown drops `button`. */
function press(el: Element) {
  act(() => {
    el.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
    );
  });
  // Its own act(): the grid listens for the release only once it has rendered.
  act(() => {
    window.dispatchEvent(new MouseEvent("pointerup", {}));
  });
}

describe("WeekTimeGrid — the days of one event", () => {
  it("draws each day with its own hours", () => {
    const { container } = render(grid(BUS));
    const height = (day: string) =>
      column(container, day).querySelector<HTMLElement>(
        "[data-week-grid-depth]",
      )!.style.height;
    expect(height("2026-06-15")).toBe(`${(90 / 1440) * 100}%`);
    expect(height("2026-06-16")).toBe(`${(430 / 1440) * 100}%`);
  });

  it("stays where it is when a day of it is pressed", () => {
    // Opened on the morning, with the bus's last hours in view; its first row
    // is at 22:30 and its last starts at 0:00, both off screen.
    const onSelectItem = vi.fn();
    const handlers = { onSelectItem, onMoveItem: vi.fn() };
    const { container, rerender } = render(grid(BUS, null, handlers));
    const opening = scrollBox(container).scrollTop;
    press(
      column(container, "2026-06-16").querySelector("[data-week-grid-depth]")!,
    );
    expect(onSelectItem).toHaveBeenCalledWith("bus");
    rerender(grid(BUS, "bus", handlers));
    expect(scrollBox(container).scrollTop).toBe(opening);
  });

  it("scrolls to the first of its days on screen when selected elsewhere", () => {
    // The day before the week's first column is not one of them.
    const rows: WeekTimeGridItem[] = [
      { ...BUS[0], date: "2026-06-13", startTime: "20:00" },
      { ...BUS[1], date: WEEK, startTime: "03:00" },
    ];
    const { container, rerender } = render(grid(rows));
    rerender(grid(rows, "bus"));
    expect(scrollBox(container).scrollTop).toBe(3 * 48 - 48);
  });

  it("names a whole day of it in the lane", () => {
    render(
      grid([
        {
          ...BUS[0],
          title: "Trip",
          isAllDay: true,
          daySpan: { day: 2, days: 4 },
        },
      ]),
    );
    expect(
      screen.getByText("Trip").closest("[data-week-grid-allday]"),
    ).toHaveAttribute("data-week-grid-allday", "2026-06-15");
  });
});
