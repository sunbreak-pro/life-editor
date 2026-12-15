import { WEEK_STARTS_ON } from "../../utils/scheduleGridLayout";

/*
 * The time axis of the Schedule timechart (#3003): which days a scale shows,
 * where a day sits on the track, and the ticks and grid lines over it.
 *
 * Every position is a PERCENT of the track, never a px offset: the track's
 * width is the only px number (days × px per day, chosen by the view), so the
 * view writes `left: N%` and a test can read the same number off `style`
 * without a layout engine (jsdom has none — CLAUDE.md §7.1).
 *
 * Days are counted on UTC midnights of the `YYYY-MM-DD` string, so the answer
 * depends only on the key and never on the machine's time zone. "Today" and a
 * todo's day are already local date keys when they arrive here.
 *
 * Pure: no React, no clock, no I/O.
 */

export type TimechartScale = "week" | "month" | "year";

export const TIMECHART_SCALES: readonly TimechartScale[] = [
  "week",
  "month",
  "year",
];

/** The days on the track: `start` up to, not including, `end`. */
export interface TimechartRange {
  start: string;
  /** Exclusive. */
  end: string;
  /** The last day shown (`end` minus one day). */
  last: string;
  days: number;
}

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a `YYYY-MM-DD` key. */
export function dayNumber(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Math.floor(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / DAY_MS);
}

/** The `YYYY-MM-DD` key of a day number. */
export function dayKey(n: number): string {
  const date = new Date(n * DAY_MS);
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 0 (Sunday) – 6 (Saturday). 1970-01-01 was a Thursday. */
function weekday(n: number): number {
  return (((n + 4) % 7) + 7) % 7;
}

/** The first day of the month `monthOffset` months after January of `year`. */
function monthStart(year: number, monthOffset: number): number {
  return Math.floor(Date.UTC(year, monthOffset, 1) / DAY_MS);
}

function rangeOf(start: number, end: number): TimechartRange {
  return {
    start: dayKey(start),
    end: dayKey(end),
    last: dayKey(end - 1),
    days: end - start,
  };
}

/**
 * How far one press of 「もっと見る」 moves the start back (#3118): four
 * weeks, two months or half a year. Days on the week scale, months on the
 * others, so a month or year range still opens on the 1st.
 */
export const TIMECHART_EARLIER_STEP: Readonly<
  Record<TimechartScale, { days: number; months: number }>
> = {
  week: { days: 28, months: 0 },
  month: { days: 0, months: 2 },
  year: { days: 0, months: 6 },
};

/**
 * The days a scale shows around `todayKey`, moved `shift` steps:
 *
 *   - week:  from the week before this one, 5 weeks (a step is a week)
 *   - month: from the month before this one, 4 months (a step is a month)
 *   - year:  from January of this year, 15 months (a step is 3 months)
 *
 * The prototype's ranges, except that a week starts on the app's week start
 * (Sunday, `WEEK_STARTS_ON`) rather than on Monday: a week goal runs Sunday to
 * Saturday, and on Monday lines every one of its bars would straddle one.
 *
 * `earlier` widens the range into the past only (#3118, the 「もっと見る」
 * band): each step moves the start back by `TIMECHART_EARLIER_STEP` and leaves
 * the end where it was, so what the user was looking at stays on the track.
 * On the month and year scales the start stays on the 1st of a month.
 */
export function timechartRange(
  scale: TimechartScale,
  todayKey: string,
  shift = 0,
  earlier = 0,
): TimechartRange {
  const today = dayNumber(todayKey);
  const [y, m] = todayKey.split("-").map(Number);
  const year = y ?? 1970;
  const month0 = (m ?? 1) - 1;
  const step = TIMECHART_EARLIER_STEP[scale];
  if (scale === "week") {
    const weekStart = today - ((weekday(today) - WEEK_STARTS_ON + 7) % 7);
    const start = weekStart - 7 + shift * 7;
    return rangeOf(start - earlier * step.days, start + 35);
  }
  if (scale === "month") {
    const from = month0 - 1 + shift;
    return rangeOf(
      monthStart(year, from - earlier * step.months),
      monthStart(year, from + 4),
    );
  }
  const from = shift * 3;
  return rangeOf(
    monthStart(year, from - earlier * step.months),
    monthStart(year, from + 15),
  );
}

/** True when `[startKey, endKey]` (both inclusive) shares a day with the range. */
export function overlapsRange(
  startKey: string,
  endKey: string,
  range: TimechartRange,
): boolean {
  return startKey < range.end && endKey >= range.start;
}

/** The middle of a day, or null when the day is off the track. */
export function dayCenterPct(key: string, range: TimechartRange): number | null {
  const offset = dayNumber(key) - dayNumber(range.start);
  if (offset < 0 || offset >= range.days) return null;
  return ((offset + 0.5) / range.days) * 100;
}

export interface TimechartSpan {
  leftPct: number;
  widthPct: number;
  /** The bar starts before the track and is cut at its left edge. */
  clippedStart: boolean;
  /** The bar ends after the track and is cut at its right edge. */
  clippedEnd: boolean;
}

/**
 * Where a bar over `[startKey, endKey]` (both inclusive) sits, cut to the
 * track. Null when it shares no day with the track, or when the end comes
 * before the start (bad data has no bar to draw).
 */
export function barSpan(
  startKey: string,
  endKey: string,
  range: TimechartRange,
): TimechartSpan | null {
  const origin = dayNumber(range.start);
  const from = dayNumber(startKey) - origin;
  const to = dayNumber(endKey) - origin + 1;
  if (to <= from) return null;
  const left = Math.max(from, 0);
  const right = Math.min(to, range.days);
  if (right <= left) return null;
  return {
    leftPct: (left / range.days) * 100,
    widthPct: ((right - left) / range.days) * 100,
    clippedStart: from < 0,
    clippedEnd: to > range.days,
  };
}

/**
 * How a tick's date is written. The view formats it, since the words are the
 * catalog's and the locale's (§6.4):
 *
 *   - yearMonth: the month with its year ("2026年12月")
 *   - month:     the month alone
 *   - monthDay:  month and day ("12/13")
 *   - day:       the day of the month alone
 *   - year:      the year alone
 */
export type TimechartTickFormat =
  | "yearMonth"
  | "month"
  | "monthDay"
  | "day"
  | "year";

export interface TimechartTick {
  key: string;
  format: TimechartTickFormat;
  leftPct: number;
  /** Set on a day label, which is centred in its day rather than started at it. */
  widthPct?: number;
  /** 1 = the upper line of the axis, 2 = the lower. */
  row: 1 | 2;
  strong: boolean;
  /** A Saturday or a Sunday, drawn quieter. */
  weekend?: boolean;
}

export interface TimechartGridLine {
  leftPct: number;
  /** Solid; a minor line is dotted. */
  major: boolean;
}

export interface TimechartShade {
  leftPct: number;
  widthPct: number;
}

export interface TimechartAxis {
  ticks: TimechartTick[];
  lines: TimechartGridLine[];
  /** The weekend days, on the week scale only. */
  shades: TimechartShade[];
}

export interface TimechartAxisOptions {
  /**
   * On the month scale, skip a week label closer than this many days to the
   * one before it. The view derives it from its px per day, so a phone, where
   * a week is too narrow for a label, labels every other week.
   */
  minLabelGapDays?: number;
}

/**
 * The ticks and grid lines of a scale's range (the prototype's axis):
 *
 *   - week:  every day numbered; the month named where it starts; a solid
 *            line at each week start; the weekend shaded
 *   - month: each month named with a solid line; each week start labelled
 *            "m/d" with a dotted line
 *   - year:  each month named; the year named at January; a solid line at
 *            January, a dotted one at the other months
 *
 * No line at the very left edge: the label column's border is there already.
 */
export function timechartAxis(
  scale: TimechartScale,
  range: TimechartRange,
  { minLabelGapDays = 0 }: TimechartAxisOptions = {},
): TimechartAxis {
  const origin = dayNumber(range.start);
  const pct = (n: number): number => ((n - origin) / range.days) * 100;
  const dayPct = 100 / range.days;
  const ticks: TimechartTick[] = [];
  const lines: TimechartGridLine[] = [];
  const shades: TimechartShade[] = [];
  let lastWeekLabel = -Infinity;

  for (let n = origin; n < origin + range.days; n++) {
    const key = dayKey(n);
    const date = Number(key.slice(8, 10));
    const month = Number(key.slice(5, 7));
    const first = n === origin;
    const dow = weekday(n);

    if (scale === "week") {
      if (first || date === 1) {
        ticks.push({
          key,
          format: first || month === 1 ? "yearMonth" : "month",
          leftPct: pct(n),
          row: 1,
          strong: true,
        });
      }
      const weekend = dow === 0 || dow === 6;
      ticks.push({
        key,
        format: "day",
        leftPct: pct(n),
        widthPct: dayPct,
        row: 2,
        strong: false,
        weekend,
      });
      if (dow === WEEK_STARTS_ON && !first) {
        lines.push({ leftPct: pct(n), major: true });
      }
      if (weekend) shades.push({ leftPct: pct(n), widthPct: dayPct });
    } else if (scale === "month") {
      if (date === 1) {
        ticks.push({
          key,
          format: first || month === 1 ? "yearMonth" : "month",
          leftPct: pct(n),
          row: 1,
          strong: true,
        });
        if (!first) lines.push({ leftPct: pct(n), major: true });
      }
      if (dow === WEEK_STARTS_ON) {
        if (n - lastWeekLabel >= minLabelGapDays) {
          lastWeekLabel = n;
          ticks.push({
            key,
            format: "monthDay",
            leftPct: pct(n),
            row: 2,
            strong: false,
          });
        }
        // A month line already marks a week that starts on the 1st.
        if (!first && date !== 1) lines.push({ leftPct: pct(n), major: false });
      }
    } else if (date === 1) {
      if (first || month === 1) {
        ticks.push({
          key,
          format: "year",
          leftPct: pct(n),
          row: 1,
          strong: true,
        });
      }
      ticks.push({
        key,
        format: "month",
        leftPct: pct(n),
        row: 2,
        strong: false,
      });
      if (!first) lines.push({ leftPct: pct(n), major: month === 1 });
    }
  }
  return { ticks, lines, shades };
}

/** Px per day on each scale (the prototype's), wide and on a phone. */
export const TIMECHART_PX_PER_DAY: Readonly<
  Record<TimechartScale, { wide: number; narrow: number }>
> = {
  week: { wide: 34, narrow: 26 },
  month: { wide: 7, narrow: 6 },
  year: { wide: 1.9, narrow: 1.4 },
};
