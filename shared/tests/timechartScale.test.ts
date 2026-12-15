// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import {
  barSpan,
  dayCenterPct,
  overlapsRange,
  timechartAxis,
  timechartRange,
} from "../src";
import { dayKey, dayNumber } from "../src/components/timechart/timechartScale";

/*
 * The timechart's axis (#3003). Positions are percents of the track, so the
 * numbers here are the very values the view writes into `style`.
 *
 * Today is Wednesday 2026-12-16 unless a case says otherwise; its week starts
 * on Sunday 12-13 (WEEK_STARTS_ON = 0).
 */

const TODAY = "2026-12-16";

describe("timechartRange", () => {
  it("shows five weeks from the Sunday of the week before", () => {
    expect(timechartRange("week", TODAY)).toEqual({
      start: "2026-12-06",
      end: "2027-01-10",
      last: "2027-01-09",
      days: 35,
    });
  });

  it("starts the week on Sunday even when today is the Sunday", () => {
    expect(timechartRange("week", "2026-12-13").start).toBe("2026-12-06");
    expect(timechartRange("week", "2026-12-19").start).toBe("2026-12-06");
  });

  it("shows four months from the month before", () => {
    expect(timechartRange("month", TODAY)).toEqual({
      start: "2026-11-01",
      end: "2027-03-01",
      last: "2027-02-28",
      days: 30 + 31 + 31 + 28,
    });
  });

  it("shows fifteen months from January", () => {
    expect(timechartRange("year", TODAY)).toEqual({
      start: "2026-01-01",
      end: "2027-04-01",
      last: "2027-03-31",
      days: 365 + 31 + 28 + 31,
    });
  });

  it("moves a week, a month or three months per step", () => {
    expect(timechartRange("week", TODAY, 1).start).toBe("2026-12-13");
    expect(timechartRange("week", TODAY, -1).start).toBe("2026-11-29");
    expect(timechartRange("month", TODAY, 1).start).toBe("2026-12-01");
    expect(timechartRange("month", TODAY, -2).start).toBe("2026-09-01");
    expect(timechartRange("year", TODAY, 1).start).toBe("2026-04-01");
    expect(timechartRange("year", TODAY, -1)).toMatchObject({
      start: "2025-10-01",
      end: "2027-01-01",
    });
  });

  it("crosses the year in January", () => {
    expect(timechartRange("month", "2027-01-05")).toMatchObject({
      start: "2026-12-01",
      end: "2027-04-01",
    });
    expect(timechartRange("week", "2027-01-02")).toMatchObject({
      start: "2026-12-20",
      last: "2027-01-23",
    });
  });
});

describe("timechartRange — widened into the past (#3118)", () => {
  it("moves only the week start back, 28 days a press, from a Sunday", () => {
    const base = timechartRange("week", TODAY);
    expect(timechartRange("week", TODAY, 0, 1)).toEqual({
      start: "2026-11-08",
      end: base.end,
      last: base.last,
      days: 35 + 28,
    });
    expect(timechartRange("week", TODAY, 0, 2)).toMatchObject({
      start: "2026-10-11",
      end: base.end,
      days: 35 + 56,
    });
  });

  it("moves only the month start back, two months a press, on the 1st", () => {
    expect(timechartRange("month", TODAY, 0, 1)).toEqual({
      start: "2026-09-01",
      end: "2027-03-01",
      last: "2027-02-28",
      days: 120 + 30 + 31,
    });
    expect(timechartRange("month", TODAY, 0, 3)).toMatchObject({
      start: "2026-05-01",
      end: "2027-03-01",
    });
    // Across the turn of the year.
    expect(timechartRange("month", "2027-01-05", 0, 1)).toMatchObject({
      start: "2026-10-01",
      end: "2027-04-01",
    });
  });

  it("moves only the year start back, six months a press, on the 1st", () => {
    expect(timechartRange("year", TODAY, 0, 1)).toMatchObject({
      start: "2025-07-01",
      end: "2027-04-01",
      last: "2027-03-31",
    });
    expect(timechartRange("year", TODAY, 0, 2)).toMatchObject({
      start: "2025-01-01",
      end: "2027-04-01",
    });
  });

  it("widens a shifted range from its own start", () => {
    expect(timechartRange("month", TODAY, -1, 1)).toMatchObject({
      start: "2026-08-01",
      end: "2027-02-01",
    });
    expect(timechartRange("week", TODAY, 2, 1)).toMatchObject({
      start: "2026-11-22",
      end: "2027-01-24",
    });
  });

  it("is the range it always was with no press", () => {
    for (const scale of ["week", "month", "year"] as const) {
      expect(timechartRange(scale, TODAY, 0, 0)).toEqual(
        timechartRange(scale, TODAY),
      );
      expect(timechartRange(scale, TODAY, -3, 0)).toEqual(
        timechartRange(scale, TODAY, -3),
      );
    }
  });
});

describe("day arithmetic", () => {
  it("rolls over month ends and leap days", () => {
    expect(dayKey(dayNumber("2026-02-28") + 1)).toBe("2026-03-01");
    expect(dayKey(dayNumber("2028-02-28") + 1)).toBe("2028-02-29");
    expect(dayKey(dayNumber("2026-12-31") + 1)).toBe("2027-01-01");
    expect(dayNumber("2026-03-01") - dayNumber("2026-02-01")).toBe(28);
  });
});

describe("positions", () => {
  const month = timechartRange("month", TODAY); // 2026-11-01 .. 2027-02-28

  it("puts a day's middle at (offset + ½) / days", () => {
    expect(dayCenterPct("2026-11-01", month)).toBeCloseTo((0.5 / 120) * 100);
    expect(dayCenterPct("2026-12-16", month)).toBeCloseTo((45.5 / 120) * 100);
    expect(dayCenterPct("2027-02-28", month)).toBeCloseTo((119.5 / 120) * 100);
  });

  it("has no position for a day off the track", () => {
    expect(dayCenterPct("2026-10-31", month)).toBeNull();
    expect(dayCenterPct("2027-03-01", month)).toBeNull();
  });

  it("spans a bar over its days, both ends included", () => {
    expect(barSpan("2026-11-01", "2026-11-30", month)).toEqual({
      leftPct: 0,
      widthPct: 25,
      clippedStart: false,
      clippedEnd: false,
    });
    const single = barSpan("2026-12-16", "2026-12-16", month);
    expect(single?.leftPct).toBeCloseTo((45 / 120) * 100);
    expect(single?.widthPct).toBeCloseTo((1 / 120) * 100);
  });

  it("cuts a bar at the edge it runs past and says which", () => {
    const early = barSpan("2026-10-15", "2026-11-10", month);
    expect(early).toMatchObject({ leftPct: 0, clippedStart: true });
    expect(early?.clippedEnd).toBe(false);
    expect(early?.widthPct).toBeCloseTo((10 / 120) * 100);

    // 2026-11-01 → 2027-02-20 is 111 days.
    const late = barSpan("2027-02-20", "2027-03-10", month);
    expect(late).toMatchObject({ clippedStart: false, clippedEnd: true });
    expect(late?.leftPct).toBeCloseTo(92.5);
    expect(late?.widthPct).toBeCloseTo(7.5);

    expect(barSpan("2026-01-01", "2027-12-31", month)).toEqual({
      leftPct: 0,
      widthPct: 100,
      clippedStart: true,
      clippedEnd: true,
    });
  });

  it("has no bar outside the track, or for an end before the start", () => {
    expect(barSpan("2026-09-01", "2026-10-31", month)).toBeNull();
    expect(barSpan("2027-03-01", "2027-03-31", month)).toBeNull();
    expect(barSpan("2026-12-20", "2026-12-10", month)).toBeNull();
  });

  it("knows which spans share a day with the range", () => {
    expect(overlapsRange("2026-10-01", "2026-11-01", month)).toBe(true);
    expect(overlapsRange("2026-10-01", "2026-10-31", month)).toBe(false);
    expect(overlapsRange("2027-02-28", "2027-04-01", month)).toBe(true);
    expect(overlapsRange("2027-03-01", "2027-04-01", month)).toBe(false);
  });
});

describe("timechartAxis", () => {
  it("numbers every day of a week scale and lines each Sunday", () => {
    const range = timechartRange("week", TODAY);
    const { ticks, lines, shades } = timechartAxis("week", range);

    expect(ticks.filter((t) => t.format === "day")).toHaveLength(35);
    // The range opens on a Sunday, so its own edge gets no line: four inside.
    expect(lines).toHaveLength(4);
    expect(lines.every((l) => l.major)).toBe(true);
    expect(lines[0]?.leftPct).toBeCloseTo((7 / 35) * 100);
    // Saturday and Sunday of five weeks.
    expect(shades).toHaveLength(10);

    const months = ticks.filter((t) => t.row === 1);
    expect(months.map((t) => [t.key, t.format])).toEqual([
      ["2026-12-06", "yearMonth"],
      ["2027-01-01", "yearMonth"],
    ]);
  });

  it("names each month of a month scale and lines its weeks", () => {
    const range = timechartRange("month", TODAY);
    const { ticks, lines } = timechartAxis("month", range);

    expect(
      ticks.filter((t) => t.row === 1).map((t) => [t.key, t.format]),
    ).toEqual([
      ["2026-11-01", "yearMonth"],
      ["2026-12-01", "month"],
      ["2027-01-01", "yearMonth"],
      ["2027-02-01", "month"],
    ]);
    expect(lines.filter((l) => l.major).map((l) => l.leftPct)).toEqual([
      (30 / 120) * 100,
      (61 / 120) * 100,
      (92 / 120) * 100,
    ]);
    // Every Sunday labelled "m/d" with a dotted line.
    const weeks = ticks.filter((t) => t.format === "monthDay");
    expect(weeks[0]?.key).toBe("2026-11-01");
    expect(weeks).toHaveLength(18);
    expect(lines.filter((l) => !l.major)).toHaveLength(17);
  });

  it("skips week labels closer than the gap asked for", () => {
    const range = timechartRange("month", TODAY);
    const weeks = timechartAxis("month", range, { minLabelGapDays: 14 })
      .ticks.filter((t) => t.format === "monthDay")
      .map((t) => t.key);
    expect(weeks.slice(0, 3)).toEqual([
      "2026-11-01",
      "2026-11-15",
      "2026-11-29",
    ]);
  });

  it("names the months and the years of a year scale", () => {
    const range = timechartRange("year", TODAY);
    const { ticks, lines } = timechartAxis("year", range);

    expect(ticks.filter((t) => t.format === "month")).toHaveLength(15);
    expect(ticks.filter((t) => t.format === "year").map((t) => t.key)).toEqual(
      ["2026-01-01", "2027-01-01"],
    );
    expect(lines).toHaveLength(14);
    expect(lines.filter((l) => l.major).map((l) => l.leftPct)).toEqual([
      (365 / range.days) * 100,
    ]);
  });
});
