import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { WeekTimeGrid, type WeekTimeGridItem } from "../src/components";

/*
 * WeekTimeGrid (W8) — pure presentational grid. It does NOT call useMediaQuery
 * (the host switches wide↔narrow), so no matchMedia mock is needed; it renders
 * identically under jsdom. We assert the header, its all-day chips, timed events,
 * and that clicking an event reports its id back to the host.
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const items: WeekTimeGridItem[] = [
  {
    id: "a",
    date: "2026-06-14",
    title: "Standup",
    startTime: "09:00",
    endTime: "09:30",
  },
  {
    id: "b",
    date: "2026-06-15",
    title: "Vacation",
    startTime: "00:00",
    endTime: "23:59",
    isAllDay: true,
  },
  {
    id: "c",
    date: "2026-06-14",
    title: "Review",
    startTime: "09:15",
    endTime: "10:00",
  },
];

/**
 * #893 folded the grid's props into bundles (`data` / `labels` / `handlers` /
 * `display` / `format`). The cases below still describe their setup in flat
 * terms and are unchanged from before that refactor — the folding happens
 * here, which keeps "same cases, same assertions, still green" a usable
 * no-behaviour-change proof.
 */
function renderGrid(props?: { days?: number }) {
  const onSelectItem = vi.fn();
  render(
    <WeekTimeGrid
      data={{
        weekStart: "2026-06-14",
        items,
        todayKey: "2026-06-14",
        days: props?.days,
      }}
      labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      handlers={{ onSelectItem }}
    />,
  );
  return { onSelectItem };
}

/** The one-line day headings, left to right. */
function dateLines(container: HTMLElement = document.body): string[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>("[data-week-grid-date]"),
  ).map((el) => el.textContent ?? "");
}

describe("WeekTimeGrid", () => {
  // #2988: the date and the weekday share one line, "6/14(Sun)".
  it("renders a one-line date heading for all seven days", () => {
    renderGrid();
    expect(dateLines()).toEqual([
      "6/14(Sun)",
      "6/15(Mon)",
      "6/16(Tue)",
      "6/17(Wed)",
      "6/18(Thu)",
      "6/19(Fri)",
      "6/20(Sat)",
    ]);
  });

  it("puts the host's date format before the weekday", () => {
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items, days: 2 }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        format={{ dayDate: (key) => `D${key.slice(5)}` }}
      />,
    );
    expect(dateLines()).toEqual(["D06-14(Sun)", "D06-15(Mon)"]);
  });

  /*
   * #2988: no separate all-day row. Each chip sits in its day's cell, under
   * that day's date, and the row label is left to screen readers.
   */
  it("puts an all-day event under its date, with no separate all-day row", () => {
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      />,
    );
    expect(container.querySelector('[data-week-grid="allday"]')).toBeNull();
    const cell = screen
      .getByText("Vacation")
      .closest<HTMLElement>("[data-week-grid-allday]");
    expect(cell?.getAttribute("data-week-grid-allday")).toBe("2026-06-15");
    // The date comes first in the cell, the chip after it.
    const date = cell?.querySelector("[data-week-grid-date]");
    expect(date?.textContent).toBe("6/15(Mon)");
    expect(cell?.firstElementChild).toBe(date);
    // The cell is in the header band, which is the sticky one.
    const header = container.querySelector('[data-week-grid="header"]');
    expect(header?.contains(cell as HTMLElement)).toBe(true);
    expect(header?.className).toContain("sticky");
    expect(screen.getByText("All-day").className).toContain("sr-only");
  });

  /*
   * #2991: the grid has no outer frame. Only the rules inside it remain — the
   * header's bottom line, the column lines and the hour lines.
   */
  it("draws no outer frame but keeps the hour and day rules", () => {
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    const rootClasses = Array.from(root.classList);
    expect(rootClasses.filter((c) => c.startsWith("border"))).toEqual([]);
    expect(rootClasses.filter((c) => c.startsWith("rounded"))).toEqual([]);
    // The clip stays: it keeps the sticky band and the blocks inside the grid.
    expect(rootClasses).toContain("overflow-hidden");

    const header = container.querySelector<HTMLElement>(
      '[data-week-grid="header"]',
    );
    expect(header?.classList.contains("border-b")).toBe(true);
    const dayCells = container.querySelectorAll<HTMLElement>(
      "[data-week-grid-allday]",
    );
    expect(dayCells).toHaveLength(7);
    for (const cell of dayCells) {
      expect(cell.classList.contains("border-r")).toBe(true);
    }
    const scroll = container.querySelector<HTMLElement>(
      '[data-week-grid="scroll"]',
    );
    expect(scroll?.querySelectorAll(".border-t").length).toBeGreaterThan(0);
  });

  it("marks today's date heading in the accent", () => {
    renderGrid();
    const [today, other] = Array.from(
      document.querySelectorAll<HTMLElement>("[data-week-grid-date]"),
    );
    expect(today.className).toContain("text-lumen-accent");
    expect(other.className).not.toContain("text-lumen-accent");
  });

  it("renders timed events", () => {
    renderGrid();
    expect(screen.getByText("Standup")).toBeInTheDocument();
    expect(screen.getByText("Review")).toBeInTheDocument();
  });

  it("reports the clicked event id to the host", () => {
    const { onSelectItem } = renderGrid();
    fireEvent.click(screen.getByText("Standup"));
    expect(onSelectItem).toHaveBeenCalledWith("a");
  });

  it("reports the clicked all-day event id to the host", () => {
    const { onSelectItem } = renderGrid();
    fireEvent.click(screen.getByText("Vacation"));
    expect(onSelectItem).toHaveBeenCalledWith("b");
  });

  it("supports a single-day column via days={1}", () => {
    renderGrid({ days: 1 });
    // Only Sunday's column (2026-06-14) is present.
    expect(dateLines()).toEqual(["6/14(Sun)"]);
  });
});

/*
 * #563 — column alignment. jsdom has no layout (every rect is 0 and there is no
 * scrollbar), so the misalignment itself cannot be reproduced here. What CAN be
 * pinned is the structure that makes it impossible: the header (which carries
 * the all-day chips since #2988) and the time grid must divide ONE width inside
 * ONE scroll box. When only the time grid sat inside the scroll box it alone
 * lost the scrollbar's width, and each `1fr` column drifted a fraction of it
 * further left than the band above.
 */
describe("WeekTimeGrid — column alignment (#563)", () => {
  const BANDS = ["header", "time"] as const;

  function bands(container: HTMLElement) {
    return BANDS.map((band) => {
      const el = container.querySelector<HTMLElement>(
        `[data-week-grid="${band}"]`,
      );
      expect(el, `missing band: ${band}`).not.toBeNull();
      return el as HTMLElement;
    });
  }

  it("puts both bands in the same scroll box", () => {
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      />,
    );
    const scroll = container.querySelector<HTMLElement>(
      '[data-week-grid="scroll"]',
    );
    expect(scroll).not.toBeNull();
    // Exactly one scrolling box: a second one would give its subtree a private
    // scrollbar and reintroduce the mismatch.
    expect(container.querySelectorAll(".overflow-y-auto")).toHaveLength(1);
    for (const band of bands(container)) {
      expect(band.closest(".overflow-y-auto")).toBe(scroll);
    }
  });

  it("gives both bands the same column template", () => {
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", days: 5, items }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      />,
    );
    const templates = bands(container).map(
      (band) => band.style.gridTemplateColumns,
    );
    expect(templates[0]).not.toBe("");
    expect(new Set(templates).size).toBe(1);
    // The template follows `days`, so a 5-day view splits five columns in
    // both bands rather than only in the one that happens to be visible.
    expect(templates[0]).toContain("repeat(5,");
  });
});

/*
 * Interactive editing (W8 salvage). The grid stays presentational: the host
 * injects onCreateAt / onMoveItem / onResizeItem and the grid reports snapped
 * results back. Geometry under jsdom: getBoundingClientRect() is all-zero, so a
 * vertical pixel offset maps through pxToMinutes(y, hourHeight=48) at 1.25
 * min/px. Drag move/resize attach native pointermove/up listeners to `window`,
 * so those are dispatched on window (wrapped in act) after the pointerdown.
 */
describe("WeekTimeGrid — interactions", () => {
  const oneItem: WeekTimeGridItem[] = [
    {
      id: "a",
      date: "2026-06-14",
      title: "Standup",
      startTime: "09:00",
      endTime: "09:30",
    },
  ];

  // jsdom has no PointerEvent, and RTL's fireEvent.pointerDown drops `button`
  // (→ beginDrag's `e.button !== 0` guard would early-return). Dispatch a native
  // MouseEvent typed "pointerdown" so React's onPointerDown sees button=0 and
  // real coordinates. Wrapped in act() to flush the setDragging() that attaches
  // the window pointermove/up listeners.
  function firePointerDown(el: Element, clientX: number, clientY: number) {
    act(() => {
      el.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX,
          clientY,
        }),
      );
    });
  }

  it("reports a snapped create on an empty-slot click", () => {
    const onCreateAt = vi.fn();
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: [] }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onCreateAt }}
      />,
    );
    // Per-column catcher has aria-label `Create on <key>` (default). y=96px →
    // 96 * 1.25 = 120min → snap30 = 120 (02:00).
    fireEvent.click(screen.getByLabelText("Create on 2026-06-14"), {
      clientY: 96,
    });
    expect(onCreateAt).toHaveBeenCalledWith("2026-06-14", 120);
  });

  it("reports a moved event (vertical drag = new time) on pointer-up", () => {
    const onMoveItem = vi.fn();
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: oneItem }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem }}
      />,
    );
    // pointerdown on the event body, then drag down 48px (= +60min) and release.
    firePointerDown(screen.getByText("Standup"), 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 58 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    // 09:00–09:30 shifted +60min → 10:00–10:30, same day (colWidth=0 in jsdom).
    expect(onMoveItem).toHaveBeenCalledWith(
      "a",
      "2026-06-14",
      "10:00",
      "10:30",
    );
  });

  it("reports a resized event (bottom-handle drag = new end) on pointer-up", () => {
    const onResizeItem = vi.fn();
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: oneItem }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onResizeItem }}
      />,
    );
    const handle = container.querySelector("span.cursor-ns-resize");
    expect(handle).not.toBeNull();
    firePointerDown(handle as Element, 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 58 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    // End 09:30 dragged down +60min → 10:30; start unchanged.
    expect(onResizeItem).toHaveBeenCalledWith("a", "10:30");
  });

  /*
   * #562 — drop on the all-day lane. jsdom rects are all-zero, so the scroll
   * body's top is 0 and "above the time body" is any negative clientY. The
   * zone test is the same one the browser runs (pointer above the body top),
   * just with the jsdom geometry.
   */
  it("reports an all-day drop (not a move) when released over the lane", () => {
    const onMoveItem = vi.fn();
    const onDropAllDay = vi.fn();
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: oneItem }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem, onDropAllDay }}
      />,
    );
    firePointerDown(screen.getByText("Standup"), 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: -40 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onDropAllDay).toHaveBeenCalledWith("a", "2026-06-14");
    expect(onMoveItem).not.toHaveBeenCalled();
  });

  it("clamps an overshooting move inside the window when onDropAllDay is absent", () => {
    const onMoveItem = vi.fn();
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: oneItem }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem }}
      />,
    );
    // Drag 09:00–09:30 far above the top edge: pre-#562 the snap went negative
    // and minutesToTime flattened both ends to 00:00 (the inverted band).
    firePointerDown(screen.getByText("Standup"), 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: -500 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onMoveItem).toHaveBeenCalledWith(
      "a",
      "2026-06-14",
      "00:00",
      "00:30",
    );
  });

  it("writes nothing when a place drag returns to the all-day lane", () => {
    const onMoveItem = vi.fn();
    const onDropAllDay = vi.fn();
    const chip: WeekTimeGridItem[] = [
      {
        id: "tc",
        date: "2026-06-14",
        title: "Candidate",
        startTime: "00:00",
        endTime: "00:00",
        isAllDay: true,
        variant: "task",
      },
    ];
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: chip }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem, onDropAllDay }}
        display={{ todoInteractive: true }}
      />,
    );
    firePointerDown(screen.getByText("Candidate"), 10, 10);
    act(() => {
      // Down into the time body first (a real "place" gesture in progress)…
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 100 }),
      );
      // …then back up over the lane and release: the chip never stopped
      // being all-day, so neither callback fires.
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: -20 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onMoveItem).not.toHaveBeenCalled();
    expect(onDropAllDay).not.toHaveBeenCalled();
  });

  it("treats a sub-threshold pointer drag as a selection, not a move", () => {
    const onMoveItem = vi.fn();
    const onSelectItem = vi.fn();
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: oneItem }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem, onSelectItem }}
      />,
    );
    firePointerDown(screen.getByText("Standup"), 10, 10);
    act(() => {
      // 2px move < DRAG_THRESHOLD_PX(4) → never counts as a drag.
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 11, clientY: 11 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onMoveItem).not.toHaveBeenCalled();
    expect(onSelectItem).toHaveBeenCalledWith("a");
  });

  /*
   * #563 — the two drag reference points that moved when the header/all-day
   * band went inside the scroll box. The all-zero jsdom rects cannot tell the
   * scroll box's top apart from the band's bottom (both 0), so these two hand
   * the drag the geometry of a REAL week view instead: the scroll box starts at
   * the viewport top, the sticky band occupies 0–80, and the time grid has
   * scrolled 200px up under it (80 - 200 = -120). Reading the wrong element
   * then lands on a different answer, which is what these assert.
   *
   * Since #2988 the dates and the all-day chips are ONE band, so only the
   * header is stubbed. A lane ref left off that band would hand the drag no
   * boundary at all, and the release below would read as a plain time move.
   */
  const SCROLL_TOP = 200;
  const BAND_BOTTOM = 80; // = the header band's bottom edge
  const TIME_TOP = BAND_BOTTOM - SCROLL_TOP; // grid origin, scrolled out of view

  function stubGridGeometry(container: HTMLElement) {
    const rectAt = (top: number, height: number) => () =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 0,
        width: 0,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
    const band = (name: string) => {
      const el = container.querySelector<HTMLElement>(
        `[data-week-grid="${name}"]`,
      );
      expect(el, `missing band: ${name}`).not.toBeNull();
      return el as HTMLElement;
    };
    const scroll = band("scroll");
    scroll.getBoundingClientRect = rectAt(0, 600);
    Object.defineProperty(scroll, "scrollTop", {
      configurable: true,
      get: () => SCROLL_TOP,
      set: () => {},
    });
    band("header").getBoundingClientRect = rectAt(0, BAND_BOTTOM);
    band("time").getBoundingClientRect = rectAt(TIME_TOP, 24 * 48);
  }

  /*
   * #564 — every all-day chip reports its click gestures.
   *
   * The Issue reported the lane as having no affordance at all, so the grid's
   * half of that is pinned per gesture and per chip kind. The two kinds take
   * DIFFERENT routes to the same callback: an events/routines chip has a plain
   * onClick, while a todo chip's click is the pointer-up of a place drag that
   * never moved (#297 guard), so a regression in either one is invisible from
   * the other.
   */
  const allDayChips: WeekTimeGridItem[] = [
    {
      id: "ev",
      date: "2026-06-14",
      title: "Vacation",
      startTime: "00:00",
      endTime: "23:59",
      isAllDay: true,
      variant: "event",
    },
    {
      id: "tc",
      date: "2026-06-14",
      title: "Candidate",
      startTime: "00:00",
      endTime: "00:00",
      isAllDay: true,
      variant: "task",
    },
  ];

  function renderAllDayLane() {
    const handlers = {
      onItemActivate: vi.fn(),
      onItemContextMenu: vi.fn(),
      onItemDoubleClick: vi.fn(),
    };
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: allDayChips }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem: vi.fn(), ...handlers }}
        display={{ todoInteractive: true }}
      />,
    );
    return handlers;
  }

  it("activates an all-day event chip on a plain click", () => {
    const { onItemActivate } = renderAllDayLane();
    fireEvent.click(screen.getByText("Vacation"), { clientX: 7, clientY: 9 });
    expect(onItemActivate).toHaveBeenCalledWith("ev", { x: 7, y: 9 });
  });

  it("activates an all-day todo chip when its place drag never moves", () => {
    const { onItemActivate } = renderAllDayLane();
    // The chip is draggable, so it has no onClick — the gesture is a press and
    // release below the drag threshold.
    firePointerDown(screen.getByText("Candidate"), 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointerup", { clientX: 10, clientY: 10 }),
      );
    });
    expect(onItemActivate).toHaveBeenCalledWith("tc", { x: 10, y: 10 });
  });

  it("reports a right-click on either kind of all-day chip", () => {
    const { onItemContextMenu } = renderAllDayLane();
    fireEvent.contextMenu(screen.getByText("Vacation"), {
      clientX: 1,
      clientY: 2,
    });
    fireEvent.contextMenu(screen.getByText("Candidate"), {
      clientX: 3,
      clientY: 4,
    });
    expect(onItemContextMenu).toHaveBeenNthCalledWith(1, "ev", { x: 1, y: 2 });
    expect(onItemContextMenu).toHaveBeenNthCalledWith(2, "tc", { x: 3, y: 4 });
  });

  it("reports a double-click on either kind of all-day chip", () => {
    const { onItemDoubleClick } = renderAllDayLane();
    fireEvent.doubleClick(screen.getByText("Vacation"));
    // Pre-#564 the draggable chip had no dblclick handler at all, which left
    // the detail hand-off unreachable from the lane.
    fireEvent.doubleClick(screen.getByText("Candidate"));
    expect(onItemDoubleClick).toHaveBeenNthCalledWith(1, "ev");
    expect(onItemDoubleClick).toHaveBeenNthCalledWith(2, "tc");
  });

  it("still swallows the activation when a place drag actually moves", () => {
    const onMoveItem = vi.fn();
    const onItemActivate = vi.fn();
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: allDayChips }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem, onItemActivate }}
        display={{ todoInteractive: true }}
      />,
    );
    firePointerDown(screen.getByText("Candidate"), 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 100 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onMoveItem).toHaveBeenCalled();
    expect(onItemActivate).not.toHaveBeenCalled();
  });

  /*
   * #2565 — a holiday chip opens its read-only bubble through the same
   * activation callback, but has no row behind it: it must not drag, and a
   * double-click has nothing to open.
   */
  const holidayChip: WeekTimeGridItem = {
    id: "holiday-2026-07-20",
    date: "2026-06-15",
    title: "Marine Day",
    startTime: "00:00",
    endTime: "23:59",
    isAllDay: true,
    variant: "holiday",
  };

  function renderHolidayLane() {
    const handlers = {
      onItemActivate: vi.fn(),
      onItemContextMenu: vi.fn(),
      onItemDoubleClick: vi.fn(),
      onMoveItem: vi.fn(),
    };
    render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: [holidayChip] }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={handlers}
        display={{ todoInteractive: true }}
      />,
    );
    return handlers;
  }

  it("activates a holiday chip on a plain click (#2565)", () => {
    const { onItemActivate } = renderHolidayLane();
    const chip = screen.getByRole("button", { name: "Marine Day" });
    expect(chip.getAttribute("data-holiday-chip")).toBe("2026-06-15");
    expect(chip.className).toContain("cursor-pointer");
    expect(chip.className).toContain("focus-visible:ring-2");
    fireEvent.click(chip, { clientX: 7, clientY: 9 });
    expect(onItemActivate).toHaveBeenCalledWith("holiday-2026-07-20", {
      x: 7,
      y: 9,
    });
  });

  it("reports a right-click on a holiday chip (#2565)", () => {
    const { onItemContextMenu } = renderHolidayLane();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Marine Day" }), {
      clientX: 1,
      clientY: 2,
    });
    expect(onItemContextMenu).toHaveBeenCalledWith("holiday-2026-07-20", {
      x: 1,
      y: 2,
    });
  });

  it("never drags or double-clicks a holiday chip (#2565)", () => {
    const { onMoveItem, onItemDoubleClick } = renderHolidayLane();
    const chip = screen.getByRole("button", { name: "Marine Day" });
    firePointerDown(chip, 10, 10);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 100 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    fireEvent.doubleClick(chip);
    expect(onMoveItem).not.toHaveBeenCalled();
    expect(onItemDoubleClick).not.toHaveBeenCalled();
  });

  it("treats the header band's bottom edge, where the all-day chips sit, as the drop-to-all-day boundary", () => {
    const onMoveItem = vi.fn();
    const onDropAllDay = vi.fn();
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: oneItem }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem, onDropAllDay }}
      />,
    );
    stubGridGeometry(container);
    // Drag the block up from inside the time body to y=40, i.e. onto the band
    // (0–80) but BELOW the scroll box's top (0) — the old reference point would
    // read this as a plain time move.
    firePointerDown(screen.getByText("Standup"), 10, 300);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 40 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onDropAllDay).toHaveBeenCalledWith("a", "2026-06-14");
    expect(onMoveItem).not.toHaveBeenCalled();
  });

  it("maps a place drop through the time grid's own origin, not the scroll box", () => {
    const onMoveItem = vi.fn();
    const chip: WeekTimeGridItem[] = [
      {
        id: "tc",
        date: "2026-06-14",
        title: "Candidate",
        startTime: "00:00",
        endTime: "00:00",
        isAllDay: true,
        variant: "task",
      },
    ];
    const { container } = render(
      <WeekTimeGrid
        data={{ weekStart: "2026-06-14", items: chip }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem }}
        display={{ todoInteractive: true }}
      />,
    );
    stubGridGeometry(container);
    // Release at y=100: 100 - (-120) = 220px into the grid → 275min → snap30 →
    // 270 = 04:30 (+ the 60min default duration). Going through the scroll box
    // instead (100 - 0 + scrollTop 200 = 300px) would land on 06:30.
    firePointerDown(screen.getByText("Candidate"), 10, 60);
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 100 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onMoveItem).toHaveBeenCalledWith(
      "tc",
      "2026-06-14",
      "04:30",
      "05:30",
    );
  });
});

/*
 * #2221 — overlapping blocks are stacked with a right offset instead of being
 * split into equal columns, and a busy all-day lane folds into "他 N 件".
 * jsdom has no layout, so the geometry is read off the inline style the grid
 * writes; the percentages themselves are pinned in scheduleGridLayout.test.ts.
 */
describe("WeekTimeGrid — stacked overlaps and the all-day fold (#2221)", () => {
  const timed = (id: string, start: string, end: string): WeekTimeGridItem => ({
    id,
    date: "2026-06-14",
    title: id,
    startTime: start,
    endTime: end,
  });
  const allDay = (id: string): WeekTimeGridItem => ({
    id,
    date: "2026-06-15",
    title: id,
    startTime: "00:00",
    endTime: "23:59",
    isAllDay: true,
  });
  const block = (title: string) =>
    screen.getByText(title).closest("button") as HTMLButtonElement;

  it("draws the later of two overlapping blocks 14% right, above the earlier one", () => {
    render(
      <WeekTimeGrid
        data={{
          weekStart: "2026-06-14",
          items: [timed("Early", "09:00", "11:00"), timed("Late", "09:30", "10:00")],
        }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      />,
    );
    expect(block("Early").style.left).toBe("calc(0% + 1px)");
    expect(block("Early").style.width).toBe("calc(100% - 2px)");
    expect(block("Late").style.left).toBe("calc(14% + 1px)");
    expect(block("Late").style.width).toBe("calc(86% - 2px)");
    const z = (el: HTMLElement) =>
      Number(el.style.getPropertyValue("--block-z"));
    expect(z(block("Late"))).toBeGreaterThan(z(block("Early")));
    expect(block("Late").dataset.weekGridDepth).toBe("1");
  });

  it("still drags the block underneath", () => {
    const onMoveItem = vi.fn();
    render(
      <WeekTimeGrid
        data={{
          weekStart: "2026-06-14",
          items: [timed("Early", "09:00", "11:00"), timed("Late", "09:30", "10:00")],
        }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        handlers={{ onMoveItem }}
      />,
    );
    act(() => {
      block("Early").dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: 10,
          clientY: 10,
        }),
      );
    });
    act(() => {
      window.dispatchEvent(
        new MouseEvent("pointermove", { clientX: 10, clientY: 58 }),
      );
      window.dispatchEvent(new MouseEvent("pointerup", {}));
    });
    expect(onMoveItem).toHaveBeenCalledWith(
      "Early",
      "2026-06-14",
      "10:00",
      "12:00",
    );
  });

  function renderLane(count: number) {
    const onSelectItem = vi.fn();
    render(
      <WeekTimeGrid
        data={{
          weekStart: "2026-06-14",
          items: Array.from({ length: count }, (_, i) => allDay(`AD${i + 1}`)),
        }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day", close: "Close" }}
        handlers={{ onSelectItem }}
        format={{
          allDayMore: (n) => `他 ${n} 件`,
          allDayMoreTitle: (key) => `${key} の残りの終日の予定`,
        }}
      />,
    );
    return { onSelectItem };
  }

  it("shows all three items on a day with three", () => {
    renderLane(3);
    for (const t of ["AD1", "AD2", "AD3"])
      expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.queryByText(/^他 \d+ 件$/)).not.toBeInTheDocument();
  });

  it("folds a day with four into two items and 他 2 件", () => {
    renderLane(4);
    expect(screen.getByText("AD1")).toBeInTheDocument();
    expect(screen.getByText("AD2")).toBeInTheDocument();
    expect(screen.queryByText("AD3")).not.toBeInTheDocument();
    expect(screen.queryByText("AD4")).not.toBeInTheDocument();
    expect(screen.getByText("他 2 件")).toBeInTheDocument();
  });

  it("does not fold when the host gives no fold line", () => {
    render(
      <WeekTimeGrid
        data={{
          weekStart: "2026-06-14",
          items: [1, 2, 3, 4].map((i) => allDay(`AD${i}`)),
        }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
      />,
    );
    for (const t of ["AD1", "AD2", "AD3", "AD4"])
      expect(screen.getByText(t)).toBeInTheDocument();
  });

  it("opens the day's folded all-day items from 他 N 件 and closes on Escape", () => {
    renderLane(5);
    const more = screen.getByText("他 3 件");
    expect(more).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more);
    const dialog = screen.getByRole("dialog", {
      name: "2026-06-15 の残りの終日の予定",
    });
    expect(dialog).toHaveTextContent("AD3");
    expect(dialog).toHaveTextContent("AD4");
    expect(dialog).toHaveTextContent("AD5");
    expect(more).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the list from its close button", () => {
    renderLane(4);
    fireEvent.click(screen.getByText("他 2 件"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hands an item pressed in the list to the host and closes the list", () => {
    const { onSelectItem } = renderLane(4);
    fireEvent.click(screen.getByText("他 2 件"));
    fireEvent.click(screen.getByText("AD4"));
    expect(onSelectItem).toHaveBeenCalledWith("AD4");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

/*
 * #2563 — the hour axis leaves 0 時 blank, and the opening scroll leaves 1.5
 * hours above the now-line. The scroll re-runs on `scrollToNowSignal` (the
 * host's「今日」) and on nothing else. jsdom keeps a written scrollTop, which
 * is all these read.
 */
describe("WeekTimeGrid — the axis's top and the opening scroll (#2563)", () => {
  const scrollBox = (container: HTMLElement): HTMLElement =>
    container.querySelector<HTMLElement>('[data-week-grid="scroll"]')!;

  function renderAt(nowMinutes: number, signal?: number) {
    return (
      <WeekTimeGrid
        data={{
          weekStart: "2026-06-14",
          items,
          todayKey: "2026-06-14",
          nowMinutes,
        }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        display={{ scrollToNowSignal: signal }}
      />
    );
  }

  it("draws no label at 0 時, and the rest as before", () => {
    const { container } = render(renderAt(600));
    const axis = container.querySelector('[data-week-grid="time"]')!
      .firstElementChild!;
    const labels = Array.from(axis.querySelectorAll(":scope > div")).map(
      (row) => row.textContent,
    );
    expect(labels[0]).toBe("");
    expect(labels[1]).toBe("01:00");
    expect(labels).toHaveLength(24);
    expect(screen.queryByText("00:00")).toBeNull();
  });

  it("opens with the now-line 1.5 hours below the top", () => {
    const { container } = render(renderAt(600)); // 10:00 at 48px/hour = 480px
    expect(scrollBox(container).scrollTop).toBe(480 - 72);
  });

  it("scrolls back on the「今日」signal, and not on a clock tick", () => {
    const { container, rerender } = render(renderAt(600, 0));
    const box = scrollBox(container);
    expect(box.scrollTop).toBe(408);
    // The user scrolls away; a tick of the clock alone must not yank it back.
    box.scrollTop = 100;
    rerender(renderAt(601, 0));
    expect(box.scrollTop).toBe(100);
    // The host's「今日」: back to the opening position, at the live time.
    rerender(renderAt(660, 1)); // 11:00 = 528px
    expect(box.scrollTop).toBe(528 - 72);
  });
});

/*
 * #2695 — the all-day chips land a render after the opening scroll and grow
 * the sticky band. Browser scroll anchoring added that growth to scrollTop, so
 * the now-line opened ~0.93 hours below the band instead of 1.5. jsdom has no
 * layout and no anchoring, so the opt-out is pinned as the class that carries
 * it, and the late rows are checked not to re-run (or undo) the opening scroll.
 */
describe("WeekTimeGrid — the opening scroll survives late all-day chips (#2695)", () => {
  const scrollBox = (container: HTMLElement): HTMLElement =>
    container.querySelector<HTMLElement>('[data-week-grid="scroll"]')!;

  const allDayChips: WeekTimeGridItem[] = [
    {
      id: "late-1",
      date: "2026-06-14",
      startTime: "",
      endTime: "",
      isAllDay: true,
      title: "Late 1",
      variant: "task",
    },
    {
      id: "late-2",
      date: "2026-06-14",
      startTime: "",
      endTime: "",
      isAllDay: true,
      title: "Late 2",
      variant: "task",
    },
  ];

  function renderWith(rows: WeekTimeGridItem[], signal = 0) {
    return (
      <WeekTimeGrid
        data={{
          weekStart: "2026-06-14",
          items: rows,
          todayKey: "2026-06-14",
          nowMinutes: 719, // 11:59
        }}
        labels={{ weekdays: WEEKDAYS, allDay: "All-day" }}
        display={{ scrollToNowSignal: signal }}
      />
    );
  }

  it("turns scroll anchoring off on the one scroll box", () => {
    const { container } = render(renderWith([]));
    expect(scrollBox(container).className.split(" ")).toContain(
      "[overflow-anchor:none]",
    );
  });

  it.each([
    ["no all-day chips", [] as WeekTimeGridItem[]],
    ["two all-day chips", allDayChips],
  ])("keeps the 1.5-hour lead when %s land after mount", (_, late) => {
    const { container, rerender } = render(renderWith([]));
    const box = scrollBox(container);
    const opening = 719 * (48 / 60) - 72;
    expect(box.scrollTop).toBeCloseTo(opening);
    rerender(renderWith(late));
    expect(box.scrollTop).toBeCloseTo(opening);
    // 「今日」lands on the same place it always did.
    rerender(renderWith(late, 1));
    expect(box.scrollTop).toBeCloseTo(opening);
  });
});
