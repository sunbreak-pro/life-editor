import type { ScheduleDisplayItem, ScheduleItem } from "../types/schedule";
import {
  addDaysKey,
  daysBetweenKeys,
  minutesFromMidnight,
  minutesToTime,
} from "./scheduleGridLayout";

/*
 * Events that run over several days (#3181): which days one covers, how it is
 * cut into one row a day for a calendar, and how the whole of it is moved.
 *
 * Pure, and in the DB's own terms: YYYY-MM-DD and HH:MM strings, with no
 * instant in between, so a time zone or a DST change has nothing to shift.
 *
 * One event stays ONE row in every store, cache and table. The rows
 * `expandScheduleItems` makes are for drawing only. Saving one would write a
 * middle day's "all day", or the 24:00 a first day is cut at, over the event —
 * which is why they have a type of their own (ScheduleDayRow).
 */

const MINUTES_PER_DAY = 24 * 60;
const DAY_START = "00:00";
const DAY_END = "24:00";

/** The fields that say when an event is. */
export type ScheduleItemSpan = Pick<
  ScheduleItem,
  "date" | "startTime" | "endTime" | "endDate" | "isAllDay"
>;

/**
 * `endDate` when it is later than `date`, otherwise undefined. An end on the
 * start day is a one-day event, which is stored as no end date at all; an
 * earlier one says nothing that can be drawn, and is read the same way.
 */
export function laterEndDate(
  date: string,
  endDate: string | null | undefined,
): string | undefined {
  return endDate && date !== "" && endDate > date ? endDate : undefined;
}

/** The last day of an event, inclusive: its own day when it has no end date. */
export function scheduleItemLastDate(
  item: Pick<ScheduleItem, "date" | "endDate">,
): string {
  return laterEndDate(item.date, item.endDate) ?? item.date;
}

/**
 * The last day an event is SHOWN on. An event ending at 0:00 is over the
 * moment its last day begins, so that day gets no row.
 */
function lastShownDate(item: ScheduleItemSpan): string {
  const last = scheduleItemLastDate(item);
  return last > item.date && !item.isAllDay && item.endTime === DAY_START
    ? addDaysKey(last, -1)
    : last;
}

/**
 * The end date of an event as it becomes all-day, so that it stays on the days
 * it is shown on. An all-day event is shown on every day it has, and a last
 * day hidden by an end at 0:00 would come out as a day nobody saw.
 */
export function allDayEndDate(item: ScheduleItemSpan): string | undefined {
  return laterEndDate(item.date, lastShownDate(item));
}

/**
 * The same as it gets its times back: an end at 0:00 is the end of the last
 * day shown, so it belongs to the day after. The inverse of `allDayEndDate`,
 * except that one day holding 0:00 twice is a row that never had times.
 */
export function timedEndDate(item: ScheduleItemSpan): string | undefined {
  const last = scheduleItemLastDate(item);
  const hasSpan = last > item.date || item.startTime > DAY_START;
  return hasSpan && item.endTime === DAY_START
    ? addDaysKey(last, 1)
    : laterEndDate(item.date, last);
}

/** Whether an event is shown on any day of [startKey, endKey], inclusive. */
export function scheduleItemOverlaps(
  item: ScheduleItemSpan,
  startKey: string,
  endKey: string,
): boolean {
  return item.date <= endKey && lastShownDate(item) >= startKey;
}

/** The part of a several-day event that falls on `day`. */
function hoursOnDay(
  item: ScheduleItemSpan,
  day: string,
  lastShown: string,
): Pick<ScheduleItem, "startTime" | "endTime" | "isAllDay"> {
  const { startTime, endTime, isAllDay } = item;
  if (isAllDay) return { startTime, endTime, isAllDay };
  if (day === item.date) return { startTime, endTime: DAY_END, isAllDay };
  // Only the event's real last day carries its end time. When that day is
  // hidden (an end at 0:00), the last shown one is a whole day like the rest.
  if (day === lastShown && lastShown === scheduleItemLastDate(item))
    return { startTime: DAY_START, endTime, isAllDay };
  return { startTime: DAY_START, endTime: DAY_END, isAllDay: true };
}

/**
 * The rows a calendar draws for [startKey, endKey], inclusive: one a day for
 * an event that runs over several, and a one-day event as the object it came
 * in as. Events shown on no day of the range are left out. Input order is
 * kept, with the days of one event in order.
 */
export function expandScheduleItems(
  items: readonly ScheduleItem[],
  startKey: string,
  endKey: string,
): ScheduleDisplayItem[] {
  const rows: ScheduleDisplayItem[] = [];
  for (const item of items) {
    if (!scheduleItemOverlaps(item, startKey, endKey)) continue;
    if (scheduleItemLastDate(item) === item.date) {
      rows.push(item);
      continue;
    }
    const lastShown = lastShownDate(item);
    const from = item.date > startKey ? item.date : startKey;
    const to = lastShown < endKey ? lastShown : endKey;
    const days = daysBetweenKeys(item.date, lastShown) + 1;
    for (let date = from; date <= to; date = addDaysKey(date, 1)) {
      rows.push({
        ...item,
        ...hoursOnDay(item, date, lastShown),
        date,
        endDate: undefined,
        daySpan: {
          startDate: item.date,
          days,
          day: daysBetweenKeys(item.date, date) + 1,
        },
      });
    }
  }
  return rows;
}

/** Where a moved event is. `endDate` is always present, so it can be a patch. */
export interface ScheduleItemPlacement {
  date: string;
  startTime: string;
  endTime: string;
  endDate: string | undefined;
}

/**
 * Move an event as a whole by days, minutes or both; its length stays.
 *
 * A move by days alone leaves the times as they are, and an all-day event has
 * no time to move, so `minutes` is ignored for it. A time pushed past midnight
 * carries its day along. `endDate` comes back undefined, which clears the
 * column, when the event ends on the day it starts.
 */
export function shiftScheduleItem(
  item: ScheduleItemSpan,
  by: { days?: number; minutes?: number },
): ScheduleItemPlacement {
  const days = by.days ?? 0;
  const minutes = item.isAllDay ? 0 : (by.minutes ?? 0);
  const last = scheduleItemLastDate(item);

  const moved = (date: string, time: string) => {
    if (minutes === 0) return { date: addDaysKey(date, days), time };
    const total = minutesFromMidnight(time) + minutes;
    const carried = Math.floor(total / MINUTES_PER_DAY);
    return {
      date: addDaysKey(date, days + carried),
      time: minutesToTime(total - carried * MINUTES_PER_DAY),
    };
  };
  const start = moved(item.date, item.startTime);
  const end = moved(last, item.endTime);

  // A one-day event pushed to end at midnight stays a one-day event: "24:00"
  // is how the grid already stores that end.
  if (
    last === item.date &&
    end.time === DAY_START &&
    end.date === addDaysKey(start.date, 1)
  ) {
    return {
      date: start.date,
      startTime: start.time,
      endTime: DAY_END,
      endDate: undefined,
    };
  }
  return {
    date: start.date,
    startTime: start.time,
    endTime: end.time,
    endDate: laterEndDate(start.date, end.date),
  };
}
