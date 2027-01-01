import { addDays, assertDateKey } from "./localDate.js";

/*
 * Events that run over several days (#3181 / 0049). `events_payload.end_date`
 * is the last day, inclusive; NULL means a one-day event, and `end_time` is the
 * time on the last day.
 *
 * The app's side of the same rules is shared/src/utils/scheduleSpan.ts. This
 * package is deployed on its own and does not import shared, so the few lines
 * it needs are written out here.
 */

/** The columns that say which days an event is on. */
export interface EventSpanRow {
  start_at: string | null;
  end_date: string | null;
  end_time: string | null;
  is_all_day: boolean;
}

/** The stored end date, or null for a one-day event. */
export function eventEndDate(
  row: Pick<EventSpanRow, "start_at" | "end_date">,
): string | null {
  return row.start_at !== null &&
    row.end_date !== null &&
    row.end_date > row.start_at
    ? row.end_date
    : null;
}

/**
 * The `.or()` expression for "reaches `date` or later": it starts on that day
 * or after, or started before and ends on it or after. With
 * `start_at <= <last day>` beside it, that is every event overlapping the
 * period. `.or()` takes raw filter text, hence the check.
 */
export function reachesDate(date: string): string {
  assertDateKey(date);
  return `start_at.gte.${date},end_date.gte.${date}`;
}

/**
 * Whether the calendar shows the event on any day of [startDate, endDate].
 * One ending at 0:00 is over the moment its last day begins, so it is not
 * shown on that day; the query cannot tell, which is why rows are checked
 * again after it.
 */
export function eventOverlaps(
  row: EventSpanRow,
  startDate: string,
  endDate: string,
): boolean {
  if (row.start_at === null || row.start_at > endDate) return false;
  const last = eventEndDate(row);
  if (last === null) return row.start_at >= startDate;
  const endsAtMidnight = !row.is_all_day && row.end_time === "00:00";
  return (endsAtMidnight ? addDays(last, -1) : last) >= startDate;
}

/** `endDate` moved by as many days as the event goes from `from` to `to`. */
export function shiftEndDate(
  endDate: string,
  from: string,
  to: string,
): string {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return addDays(endDate, Math.round(days));
}
