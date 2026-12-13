import { describe, expect, it } from "vitest";
import {
  dragDayDelta,
  moveDaySpan,
  passedDragThreshold,
  sameDaySpan,
  TIMECHART_DRAG_THRESHOLD_PX,
} from "../src/components/timechart/timechartDrag";

/*
 * #3067 — the date rules behind moving a timechart bar. The bar only hands
 * over a px difference and the px a day takes, so everything a drag decides
 * is pinned here, with no layout involved.
 */

describe("dragDayDelta — px travelled → whole days", () => {
  it("rounds to the nearest day", () => {
    // The month scale's 7px a day.
    expect(dragDayDelta(0, 7)).toBe(0);
    expect(dragDayDelta(3, 7)).toBe(0);
    expect(dragDayDelta(4, 7)).toBe(1);
    expect(dragDayDelta(14, 7)).toBe(2);
    expect(dragDayDelta(17.4, 7)).toBe(2);
    expect(dragDayDelta(17.5, 7)).toBe(3);
  });

  it("rounds the same way to the left as to the right", () => {
    expect(dragDayDelta(-3, 7)).toBe(0);
    // Half a day back is a day back, as half a day forward is a day forward.
    expect(dragDayDelta(-3.5, 7)).toBe(-1);
    expect(dragDayDelta(3.5, 7)).toBe(1);
    expect(dragDayDelta(-14, 7)).toBe(-2);
    expect(Object.is(dragDayDelta(-1, 7), 0)).toBe(true);
  });

  it("works on a fractional px per day (the year scale)", () => {
    expect(dragDayDelta(19, 1.9)).toBe(10);
    expect(dragDayDelta(-57, 1.9)).toBe(-30);
  });

  it("moves nothing on a track with no width", () => {
    expect(dragDayDelta(40, 0)).toBe(0);
    expect(dragDayDelta(40, Number.NaN)).toBe(0);
    expect(dragDayDelta(Number.NaN, 7)).toBe(0);
  });
});

describe("passedDragThreshold — a press or a drag", () => {
  it("stays a press below the threshold, either way", () => {
    expect(passedDragThreshold(0)).toBe(false);
    expect(passedDragThreshold(TIMECHART_DRAG_THRESHOLD_PX - 1)).toBe(false);
    expect(passedDragThreshold(-(TIMECHART_DRAG_THRESHOLD_PX - 1))).toBe(false);
    expect(passedDragThreshold(TIMECHART_DRAG_THRESHOLD_PX)).toBe(true);
    expect(passedDragThreshold(-TIMECHART_DRAG_THRESHOLD_PX)).toBe(true);
  });
});

describe("moveDaySpan — the three ways to move a bar", () => {
  const december = { start: "2026-12-01", end: "2026-12-31" };

  it("moves the whole period and keeps its length", () => {
    expect(moveDaySpan(december, "move", 3)).toEqual({
      start: "2026-12-04",
      end: "2027-01-03",
    });
    expect(moveDaySpan(december, "move", -1)).toEqual({
      start: "2026-11-30",
      end: "2026-12-30",
    });
  });

  it("moves only the first day by its start", () => {
    expect(moveDaySpan(december, "start", 5)).toEqual({
      start: "2026-12-06",
      end: "2026-12-31",
    });
    expect(moveDaySpan(december, "start", -2)).toEqual({
      start: "2026-11-29",
      end: "2026-12-31",
    });
  });

  it("moves only the last day by its end", () => {
    expect(moveDaySpan(december, "end", -10)).toEqual({
      start: "2026-12-01",
      end: "2026-12-21",
    });
    expect(moveDaySpan(december, "end", 1)).toEqual({
      start: "2026-12-01",
      end: "2027-01-01",
    });
  });

  it("never lets the start pass the end", () => {
    expect(moveDaySpan(december, "start", 40)).toEqual({
      start: "2026-12-31",
      end: "2026-12-31",
    });
  });

  it("never lets the end come before the start", () => {
    expect(moveDaySpan(december, "end", -40)).toEqual({
      start: "2026-12-01",
      end: "2026-12-01",
    });
    // A one-day bar cannot shrink further.
    const oneDay = { start: "2026-12-05", end: "2026-12-05" };
    expect(moveDaySpan(oneDay, "end", -1)).toEqual(oneDay);
  });

  it("does nothing for zero days", () => {
    for (const mode of ["move", "start", "end"] as const) {
      expect(moveDaySpan(december, mode, 0)).toEqual(december);
    }
  });
});

describe("moveDaySpan — month ends, leap days and new years", () => {
  it("crosses a month end", () => {
    expect(
      moveDaySpan({ start: "2026-01-30", end: "2026-01-31" }, "move", 1),
    ).toEqual({ start: "2026-01-31", end: "2026-02-01" });
    expect(
      moveDaySpan({ start: "2026-03-01", end: "2026-03-07" }, "start", -1),
    ).toEqual({ start: "2026-02-28", end: "2026-03-07" });
  });

  it("knows a leap year's February", () => {
    expect(
      moveDaySpan({ start: "2028-02-28", end: "2028-02-28" }, "move", 1),
    ).toEqual({ start: "2028-02-29", end: "2028-02-29" });
    expect(
      moveDaySpan({ start: "2027-02-28", end: "2027-02-28" }, "move", 1),
    ).toEqual({ start: "2027-03-01", end: "2027-03-01" });
  });

  it("crosses into the next year and back", () => {
    expect(
      moveDaySpan({ start: "2026-12-27", end: "2027-01-02" }, "move", 7),
    ).toEqual({ start: "2027-01-03", end: "2027-01-09" });
    expect(
      moveDaySpan({ start: "2027-01-01", end: "2027-01-31" }, "start", -1),
    ).toEqual({ start: "2026-12-31", end: "2027-01-31" });
    expect(
      moveDaySpan({ start: "2026-12-01", end: "2026-12-31" }, "end", 1),
    ).toEqual({ start: "2026-12-01", end: "2027-01-01" });
  });
});

describe("moveDaySpan — kept on the shown track", () => {
  // The month scale opened on 2026-12-16: 2026-11-01 to 2027-02-28.
  const bounds = { first: "2026-11-01", last: "2027-02-28" };

  it("stops a whole move with one day still on the track", () => {
    const span = { start: "2026-11-10", end: "2026-11-20" };
    expect(moveDaySpan(span, "move", -60, bounds)).toEqual({
      start: "2026-10-22",
      end: "2026-11-01",
    });
    const late = { start: "2027-02-20", end: "2027-02-27" };
    expect(moveDaySpan(late, "move", 30, bounds)).toEqual({
      start: "2027-02-28",
      end: "2027-03-07",
    });
  });

  it("lets a move run off one side while a day stays on", () => {
    const span = { start: "2026-11-10", end: "2026-11-20" };
    expect(moveDaySpan(span, "move", -15, bounds)).toEqual({
      start: "2026-10-26",
      end: "2026-11-05",
    });
  });

  it("stops an end at the edge of the track", () => {
    // Cut at its left edge: pulling the end back stops on the first day shown.
    const cut = { start: "2026-10-01", end: "2026-11-15" };
    expect(moveDaySpan(cut, "end", -60, bounds)).toEqual({
      start: "2026-10-01",
      end: "2026-11-01",
    });
    const cutRight = { start: "2027-02-10", end: "2027-04-01" };
    expect(moveDaySpan(cutRight, "start", 60, bounds)).toEqual({
      start: "2027-02-28",
      end: "2027-04-01",
    });
  });

  it("changes nothing inside the track", () => {
    const span = { start: "2026-12-01", end: "2026-12-31" };
    expect(moveDaySpan(span, "move", 5, bounds)).toEqual(
      moveDaySpan(span, "move", 5),
    );
  });
});

describe("sameDaySpan", () => {
  it("compares both days", () => {
    const a = { start: "2026-12-01", end: "2026-12-31" };
    expect(sameDaySpan(a, { ...a })).toBe(true);
    expect(sameDaySpan(a, { ...a, end: "2027-01-01" })).toBe(false);
    expect(sameDaySpan(a, { ...a, start: "2026-12-02" })).toBe(false);
  });
});
