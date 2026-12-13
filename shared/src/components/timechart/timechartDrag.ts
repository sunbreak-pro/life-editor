import { dayKey, dayNumber } from "./timechartScale";

/*
 * Moving a goal's bar on the Schedule timechart (#3067): how far a pointer
 * travelled in days, and where that puts the bar's first and last day.
 *
 * The bar component only hands over a px difference and the px a day takes on
 * the track; every rule that turns those into dates lives here, where a test
 * can pin it without a layout engine (jsdom has none — CLAUDE.md §7.1).
 *
 * Days are counted on UTC midnights of the `YYYY-MM-DD` key, as in
 * `timechartScale`, so a month end or a new year never depends on the
 * machine's time zone or a daylight-saving jump.
 *
 * Pure: no React, no clock, no I/O.
 */

/**
 * What a drag moves: the whole bar, or one of its ends. The keyboard uses
 * `move` for ← / → and `end` for Shift + ← / →.
 */
export type TimechartDragMode = "move" | "start" | "end";

/** A bar's first and last day, both `YYYY-MM-DD` and both inclusive. */
export interface TimechartDaySpan {
  start: string;
  end: string;
}

/**
 * How far a pointer has to travel before a press becomes a drag. Below it the
 * press stays a press, so a small wobble while tapping does not move a goal.
 * The prototype's 4px.
 */
export const TIMECHART_DRAG_THRESHOLD_PX = 4;

/** True once a pointer has travelled far enough to count as a drag. */
export function passedDragThreshold(dxPx: number): boolean {
  return Math.abs(dxPx) >= TIMECHART_DRAG_THRESHOLD_PX;
}

/**
 * Whole days for a horizontal travel of `dxPx` on a track of `pxPerDay`.
 *
 * Rounded to the nearest day, and the same way in both directions: half a
 * day to the left is one day back exactly as half a day to the right is one
 * day forward (`Math.round` alone would send -0.5 to 0 but 0.5 to 1, so a bar
 * would lag a day behind the pointer only when dragged left).
 */
export function dragDayDelta(dxPx: number, pxPerDay: number): number {
  if (!(pxPerDay > 0) || !Number.isFinite(dxPx)) return 0;
  const days = Math.round(Math.abs(dxPx) / pxPerDay);
  // `+ 0` turns a -0 into 0, so "no move" compares equal to 0 everywhere.
  return (dxPx < 0 ? -days : days) + 0;
}

/** The first and last day shown on the track, both inclusive. */
export interface TimechartDayBounds {
  first: string;
  last: string;
}

/**
 * The span after moving `origin` by `days` with `mode`:
 *
 *   - move:  both days shift, so the length stays
 *   - start: only the first day shifts, never past the last day
 *   - end:   only the last day shifts, never before the first day
 *
 * The end never comes before the start, which is also what the database
 * refuses (0044's CHECK).
 *
 * With `bounds`, the result keeps at least one day on the track: a bar
 * dragged wholly off it would no longer be drawn, and the element holding
 * the pointer (or the focus) would go with it mid-move. Past that point the
 * bar stops at the edge; paging the chart lets it go further.
 */
export function moveDaySpan(
  origin: TimechartDaySpan,
  mode: TimechartDragMode,
  days: number,
  bounds?: TimechartDayBounds,
): TimechartDaySpan {
  const start = dayNumber(origin.start);
  const end = Math.max(dayNumber(origin.end), start);
  const first = bounds ? dayNumber(bounds.first) : -Infinity;
  const last = bounds ? dayNumber(bounds.last) : Infinity;
  if (mode === "move") {
    // The shift that keeps `end >= first` and `start <= last`; a bar already
    // off the track (bad input) is left where it is rather than flung back.
    const lo = first - end;
    const hi = last - start;
    const shift = lo > hi ? 0 : Math.min(Math.max(days, lo), hi);
    return { start: dayKey(start + shift), end: dayKey(end + shift) };
  }
  if (mode === "start") {
    const next = Math.min(start + days, end, Math.max(last, start));
    return { start: dayKey(next), end: dayKey(end) };
  }
  const next = Math.max(end + days, start, Math.min(first, end));
  return { start: dayKey(start), end: dayKey(next) };
}

/** True when two spans cover the same days. */
export function sameDaySpan(a: TimechartDaySpan, b: TimechartDaySpan): boolean {
  return a.start === b.start && a.end === b.end;
}
