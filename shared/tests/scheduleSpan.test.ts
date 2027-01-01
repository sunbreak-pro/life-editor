// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, it, expect } from "vitest";
import {
  allDayEndDate,
  expandScheduleItems,
  scheduleItemLastDate,
  scheduleItemOverlaps,
  shiftScheduleItem,
  timedEndDate,
} from "../src/utils/scheduleSpan";
import { daysBetweenKeys } from "../src/utils/scheduleGridLayout";
import type { ScheduleDisplayItem, ScheduleItem } from "../src/types/schedule";

/*
 * Events that run over several days (#3181): which days one covers, the rows a
 * calendar draws for it, and a move of the whole of it. Every screen and every
 * read leans on these, so the edges are pinned here once: an end at 0:00, a
 * range that cuts the event, and a day that is 23 or 25 hours long.
 */

function item(over: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: "event-1",
    date: "2026-10-10",
    title: "Trip",
    startTime: "18:00",
    endTime: "09:30",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isAllDay: false,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...over,
  };
}

const trip = item({ endDate: "2026-10-13" });
/** 20:00 to midnight: its last day is over as it begins. */
const party = item({
  id: "party",
  startTime: "20:00",
  endTime: "00:00",
  endDate: "2026-10-11",
});

const MONTH = ["2026-10-01", "2026-10-31"] as const;
const cut = (rows: ScheduleDisplayItem[]) =>
  rows.map((r) => [r.date, r.startTime, r.endTime, r.isAllDay]);

describe("scheduleItemLastDate", () => {
  it.each([
    ["no end date", undefined, "2026-10-10"],
    ["an end date on the first day", "2026-10-10", "2026-10-10"],
    ["an end date before the first day", "2026-10-08", "2026-10-10"],
    ["a later end date", "2026-10-13", "2026-10-13"],
  ])("with %s", (_name, endDate, last) => {
    expect(scheduleItemLastDate(item({ endDate }))).toBe(last);
  });
});

describe("scheduleItemOverlaps", () => {
  it.each([
    ["starts before, ends inside", "2026-10-12", "2026-10-20", true],
    ["starts inside, ends after", "2026-10-01", "2026-10-11", true],
    ["covers the whole range", "2026-10-11", "2026-10-12", true],
    ["touches the range with its last day", "2026-10-13", "2026-10-13", true],
    ["touches the range with its first day", "2026-10-09", "2026-10-10", true],
    ["is over before it", "2026-10-14", "2026-10-20", false],
    ["starts after it", "2026-10-01", "2026-10-09", false],
  ])("an event that %s", (_name, from, to, expected) => {
    expect(scheduleItemOverlaps(trip, from, to)).toBe(expected);
  });

  it("does not count the day an event ends on at 0:00", () => {
    expect(scheduleItemOverlaps(party, "2026-10-11", "2026-10-11")).toBe(false);
    expect(scheduleItemOverlaps(party, "2026-10-10", "2026-10-10")).toBe(true);
  });

  it("counts the last day of an all-day event whatever its times hold", () => {
    const allDay = item({
      isAllDay: true,
      startTime: "00:00",
      endTime: "00:00",
      endDate: "2026-10-11",
    });
    expect(scheduleItemOverlaps(allDay, "2026-10-11", "2026-10-11")).toBe(true);
  });
});

describe("expandScheduleItems", () => {
  it("returns a one-day event as the same object", () => {
    const one = item({ endTime: "19:00" });
    const sameDay = item({ id: "same-day", endDate: "2026-10-10" });
    const rows = expandScheduleItems([one, sameDay], ...MONTH);
    expect(rows[0]).toBe(one);
    expect(rows[1]).toBe(sameDay);
  });

  it("cuts a timed event: to 24:00, whole days, then from 0:00", () => {
    expect(cut(expandScheduleItems([trip], ...MONTH))).toEqual([
      ["2026-10-10", "18:00", "24:00", false],
      ["2026-10-11", "00:00", "24:00", true],
      ["2026-10-12", "00:00", "24:00", true],
      ["2026-10-13", "00:00", "09:30", false],
    ]);
  });

  it("draws nothing on the last day of an event that ends at 0:00", () => {
    expect(cut(expandScheduleItems([party], ...MONTH))).toEqual([
      ["2026-10-10", "20:00", "24:00", false],
    ]);
    // With a day between, the last one drawn is a whole day.
    expect(
      cut(expandScheduleItems([{ ...party, endDate: "2026-10-12" }], ...MONTH)),
    ).toEqual([
      ["2026-10-10", "20:00", "24:00", false],
      ["2026-10-11", "00:00", "24:00", true],
    ]);
  });

  it("keeps every day of an all-day event all day", () => {
    const rows = expandScheduleItems(
      [item({ isAllDay: true, endDate: "2026-10-12" })],
      ...MONTH,
    );
    expect(rows.map((r) => [r.date, r.isAllDay])).toEqual([
      ["2026-10-10", true],
      ["2026-10-11", true],
      ["2026-10-12", true],
    ]);
  });

  it("gives only the days in the range, still numbered from the first", () => {
    const rows = expandScheduleItems([trip], "2026-10-12", "2026-10-31");
    expect(rows.map((r) => r.daySpan)).toEqual([
      { startDate: "2026-10-10", days: 4, day: 3 },
      { startDate: "2026-10-10", days: 4, day: 4 },
    ]);
    // The range's edge is not the event's: the first row is a whole day.
    expect(cut(rows)[0]).toEqual(["2026-10-12", "00:00", "24:00", true]);
  });

  it("leaves out what is not shown in the range, and keeps the order", () => {
    const outside = item({ id: "outside", date: "2026-11-02" });
    const later = item({ id: "later", date: "2026-10-11", endTime: "19:00" });
    const rows = expandScheduleItems(
      [later, outside, trip],
      "2026-10-11",
      "2026-10-12",
    );
    expect(rows.map((r) => `${r.id} ${r.date}`)).toEqual([
      "later 2026-10-11",
      "event-1 2026-10-11",
      "event-1 2026-10-12",
    ]);
  });

  it("carries the event's other fields, but not its end date", () => {
    const [row] = expandScheduleItems(
      [{ ...trip, memo: "tickets", completed: true }],
      ...MONTH,
    );
    expect(row).toMatchObject({
      id: "event-1",
      title: "Trip",
      memo: "tickets",
      completed: true,
    });
    expect(row.endDate).toBeUndefined();
  });

  it("does not let a cut row stand in for the event in a write", () => {
    const write = (target: ScheduleItem) => target.id;
    const [row] = expandScheduleItems([trip], ...MONTH);
    // @ts-expect-error a ScheduleDayRow is for display only
    write(row);
    if (row.daySpan === undefined) write(row);
  });
});

describe("shiftScheduleItem", () => {
  const evening = item({ startTime: "20:00", endTime: "22:00" });

  it("moves by days with the times and the length as they are", () => {
    expect(shiftScheduleItem(trip, { days: 5 })).toEqual({
      date: "2026-10-15",
      startTime: "18:00",
      endTime: "09:30",
      endDate: "2026-10-18",
    });
    expect(shiftScheduleItem(trip, { days: -10 })).toMatchObject({
      date: "2026-09-30",
      endDate: "2026-10-03",
    });
  });

  it("moves by minutes within the days it has", () => {
    expect(shiftScheduleItem(trip, { minutes: 90 })).toEqual({
      date: "2026-10-10",
      startTime: "19:30",
      endTime: "11:00",
      endDate: "2026-10-13",
    });
  });

  it("carries a day when a time passes 0:00, each end on its own", () => {
    // The start goes back over midnight, the end does not.
    expect(
      shiftScheduleItem(
        item({ startTime: "00:30", endTime: "09:00", endDate: "2026-10-12" }),
        { minutes: -60 },
      ),
    ).toEqual({
      date: "2026-10-09",
      startTime: "23:30",
      endTime: "08:00",
      endDate: "2026-10-12",
    });
    // A one-day event pushed past midnight runs over two days.
    expect(shiftScheduleItem(evening, { minutes: 180 })).toEqual({
      date: "2026-10-10",
      startTime: "23:00",
      endTime: "01:00",
      endDate: "2026-10-11",
    });
  });

  it("takes days and minutes together", () => {
    expect(shiftScheduleItem(evening, { days: 2, minutes: 300 })).toEqual({
      date: "2026-10-13",
      startTime: "01:00",
      endTime: "03:00",
      endDate: undefined,
    });
  });

  it("drops the end date once the event fits in one day", () => {
    const overnight = item({
      startTime: "22:00",
      endTime: "02:00",
      endDate: "2026-10-11",
    });
    const moved = shiftScheduleItem(overnight, { minutes: -180 });
    expect(moved).toEqual({
      date: "2026-10-10",
      startTime: "19:00",
      endTime: "23:00",
      endDate: undefined,
    });
    // The key has to be there: it is what makes the mapper write NULL.
    expect("endDate" in moved).toBe(true);
  });

  it("keeps a one-day event pushed to end at midnight in its day", () => {
    expect(shiftScheduleItem(evening, { minutes: 120 })).toEqual({
      date: "2026-10-10",
      startTime: "22:00",
      endTime: "24:00",
      endDate: undefined,
    });
    expect(
      shiftScheduleItem(item({ startTime: "22:00", endTime: "24:00" }), {
        minutes: 60,
      }),
    ).toMatchObject({
      date: "2026-10-10",
      startTime: "23:00",
      endTime: "01:00",
      endDate: "2026-10-11",
    });
  });

  it("has no time to move on an all-day event", () => {
    expect(
      shiftScheduleItem(
        item({
          isAllDay: true,
          startTime: "00:00",
          endTime: "00:00",
          endDate: "2026-10-12",
        }),
        { days: 1, minutes: 600 },
      ),
    ).toEqual({
      date: "2026-10-11",
      startTime: "00:00",
      endTime: "00:00",
      endDate: "2026-10-13",
    });
  });

  it("returns to where it was when moved there and back", () => {
    for (const minutes of [15, 375, 1440, 4000]) {
      const there = shiftScheduleItem(trip, { days: 3, minutes });
      const back = shiftScheduleItem(
        { ...trip, ...there },
        { days: -3, minutes: -minutes },
      );
      expect(back).toEqual({
        date: trip.date,
        startTime: trip.startTime,
        endTime: trip.endTime,
        endDate: trip.endDate,
      });
    }
  });
});

describe("daysBetweenKeys", () => {
  it("counts calendar days over DST changes, month ends and leap days", () => {
    expect(daysBetweenKeys("2026-03-07", "2026-03-09")).toBe(2);
    expect(daysBetweenKeys("2026-10-31", "2026-11-02")).toBe(2);
    expect(daysBetweenKeys("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetweenKeys("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetweenKeys("2026-10-13", "2026-10-10")).toBe(-3);
    expect(daysBetweenKeys("2026-10-10", "2026-10-10")).toBe(0);
  });
});

describe("all-day on and off", () => {
  const days = (i: ScheduleItem) =>
    expandScheduleItems([i], ...MONTH).map((r) => r.date);

  it.each([
    ["ends in the day", trip],
    ["ends at 0:00", item({ endTime: "00:00", endDate: "2026-10-13" })],
    ["ends at 0:00 of the next day", party],
    ["is one day", item({ endTime: "19:00" })],
  ])("keeps the days of an event that %s, both ways", (_name, timed) => {
    const allDay = {
      ...timed,
      isAllDay: true,
      endDate: allDayEndDate(timed),
    };
    expect(days(allDay)).toEqual(days(timed));
    expect(timedEndDate(allDay)).toBe(timed.endDate);
  });

  it("leaves an all-day event's end date alone when it is on already", () => {
    const allDay = item({
      isAllDay: true,
      endTime: "00:00",
      endDate: "2026-10-13",
    });
    expect(allDayEndDate(allDay)).toBe("2026-10-13");
  });

  it("gives no second day to a one-day row that holds 0:00 twice", () => {
    const row = item({ isAllDay: true, startTime: "00:00", endTime: "00:00" });
    expect(timedEndDate(row)).toBeUndefined();
  });
});
