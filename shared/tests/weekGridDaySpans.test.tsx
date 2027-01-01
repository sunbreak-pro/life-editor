import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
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

/** A four-day trip, Sunday to Wednesday, all in the lane. */
const TRIP: WeekTimeGridItem[] = [14, 15, 16, 17].map((d, i) => ({
  id: "trip",
  date: `2026-06-${d}`,
  title: "Trip",
  startTime: "00:00",
  endTime: "24:00",
  isAllDay: true,
  daySpan: { day: i + 1, days: 4 },
}));

const lane = (container: HTMLElement, day: string) =>
  container.querySelector<HTMLElement>(`[data-week-grid-allday="${day}"]`)!;
const lanesWith = (container: HTMLElement, title: string) =>
  Array.from(container.querySelectorAll("[data-week-grid-allday]"))
    .filter((cell) => cell.textContent?.includes(title))
    .map((cell) => cell.getAttribute("data-week-grid-allday"));

/** One day column is 100px wide. jsdom measures every box as zero. */
function giveWidth(container: HTMLElement) {
  for (const cell of container.querySelectorAll<HTMLElement>(
    "[data-week-grid-allday], [data-week-grid-day]",
  )) {
    cell.getBoundingClientRect = () => ({ width: 100 }) as DOMRect;
  }
  // A block's column is its offsetParent, which jsdom never answers.
  for (const block of container.querySelectorAll<HTMLElement>(
    "[data-week-grid-depth]",
  )) {
    Object.defineProperty(block, "offsetParent", {
      configurable: true,
      get: () => block.closest("[data-week-grid-day]"),
    });
  }
}

function grab(el: Element, x: number, y: number) {
  act(() => {
    el.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: x,
        clientY: y,
      }),
    );
  });
}
const dragTo = (x: number, y: number) =>
  act(() => {
    window.dispatchEvent(
      new MouseEvent("pointermove", { clientX: x, clientY: y }),
    );
  });
const release = () =>
  act(() => {
    window.dispatchEvent(new MouseEvent("pointerup", {}));
  });

describe("WeekTimeGrid — dragging one day of an event (#3181)", () => {
  function setup(rows: WeekTimeGridItem[]) {
    const handlers = {
      onItemActivate: vi.fn(),
      onMoveItem: vi.fn(),
      onShiftItem: vi.fn(),
      onResizeItem: vi.fn(),
      onDropAllDay: vi.fn(),
    };
    const { container } = render(grid(rows, null, handlers));
    giveWidth(container);
    return { container, handlers };
  }

  it("moves only the day that was grabbed, and reports how far", () => {
    const { container, handlers } = setup(TRIP);
    grab(lane(container, "2026-06-16").querySelector("button")!, 250, 10);
    dragTo(450, 10);
    // Tuesday's has gone to Thursday; the other three have not moved.
    expect(lanesWith(container, "Trip")).toEqual([
      "2026-06-14",
      "2026-06-15",
      "2026-06-17",
      "2026-06-18",
    ]);
    release();
    expect(handlers.onShiftItem).toHaveBeenCalledWith("trip", {
      days: 2,
      minutes: 0,
    });
    expect(handlers.onMoveItem).not.toHaveBeenCalled();
    expect(handlers.onItemActivate).not.toHaveBeenCalled();
  });

  it("keeps two of its days apart while one passes over the other", () => {
    const { container } = setup(TRIP);
    grab(lane(container, "2026-06-14").querySelector("button")!, 50, 10);
    dragTo(150, 10);
    expect(
      lane(container, "2026-06-15").querySelectorAll("button"),
    ).toHaveLength(2);
  });

  it("writes nothing for a day put back where it was", () => {
    const { container, handlers } = setup(TRIP);
    grab(lane(container, "2026-06-16").querySelector("button")!, 250, 10);
    dragTo(350, 10);
    dragTo(250, 10);
    release();
    expect(handlers.onShiftItem).not.toHaveBeenCalled();
  });

  it("opens from a press and from the keyboard, once each", () => {
    const { container, handlers } = setup(TRIP);
    const chip = lane(container, "2026-06-16").querySelector("button")!;
    grab(chip, 250, 10);
    release();
    // The click a mouse press ends in carries a count; a key's has none.
    fireEvent.click(chip, { detail: 1 });
    expect(handlers.onItemActivate).toHaveBeenCalledTimes(1);
    fireEvent.click(chip, { detail: 0 });
    expect(handlers.onItemActivate).toHaveBeenCalledTimes(2);
  });

  it("moves the whole event by the minutes either end was dragged", () => {
    const { container, handlers } = setup(BUS);
    const block = (day: string) =>
      column(container, day).querySelector("[data-week-grid-depth]")!;
    grab(block("2026-06-16"), 250, 100);
    dragTo(250, 148); // +48px = +1 hour
    release();
    expect(handlers.onShiftItem).toHaveBeenLastCalledWith("bus", {
      days: 0,
      minutes: 60,
    });
    grab(block("2026-06-15"), 150, 1000);
    dragTo(50, 952);
    release();
    expect(handlers.onShiftItem).toHaveBeenLastCalledWith("bus", {
      days: -1,
      minutes: -60,
    });
    expect(handlers.onMoveItem).not.toHaveBeenCalled();
  });

  it("resizes from its last day only, naming that day", () => {
    const { container, handlers } = setup(BUS);
    const handles = (day: string) =>
      column(container, day).querySelectorAll("span.cursor-ns-resize");
    expect(handles("2026-06-15")).toHaveLength(0);
    grab(handles("2026-06-16")[0], 250, 344);
    dragTo(250, 392);
    release();
    expect(handlers.onResizeItem).toHaveBeenCalledWith(
      "bus",
      "08:00",
      "2026-06-16",
    );
  });

  it("names the day it was grabbed on when dropped on the lane", () => {
    const { container, handlers } = setup(BUS);
    grab(
      column(container, "2026-06-16").querySelector("[data-week-grid-depth]")!,
      250,
      100,
    );
    dragTo(350, -20); // above the lane's bottom edge, which jsdom puts at 0
    release();
    expect(handlers.onDropAllDay).toHaveBeenCalledWith(
      "bus",
      "2026-06-17",
      "2026-06-16",
    );
    expect(handlers.onShiftItem).not.toHaveBeenCalled();
  });

  it("is not draggable for a host that cannot move a whole event", () => {
    const onMoveItem = vi.fn();
    const { container } = render(grid(BUS, null, { onMoveItem }));
    grab(
      column(container, "2026-06-16").querySelector("[data-week-grid-depth]")!,
      250,
      100,
    );
    dragTo(250, 148);
    release();
    expect(onMoveItem).not.toHaveBeenCalled();
  });
});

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
    const handlers = { onSelectItem, onShiftItem: vi.fn() };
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
