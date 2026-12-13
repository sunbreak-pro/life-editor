import { describe, it, expect } from "vitest";
import type { RoutineNode } from "@life-editor/shared";
import { buildRepeatRows, type RepeatRowCopy } from "../src/schedule/repeatRows";

/*
 * #3040 — the repeat rows as one pure function, shared by the Schedule's
 * sidebar tab and the Settings card. What has to hold for both: every routine
 * gets a row (the list exists to reach the ones the calendar cannot show),
 * the order is the routines' own `order`, and a routine that fires on no day
 * says so with a null date rather than a wrong one.
 */

function routine(id: string, over: Partial<RoutineNode> = {}): RoutineNode {
  return {
    id,
    title: id,
    startTime: "08:00",
    endTime: "09:00",
    isArchived: false,
    isVisible: true,
    isDeleted: false,
    deletedAt: null,
    order: 0,
    frequencyType: "daily",
    frequencyDays: [],
    frequencyInterval: null,
    frequencyStartDate: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  };
}

const COPY: RepeatRowCopy = {
  freq: {
    daily: "Daily",
    weekdaysFallback: "Weekdays",
    intervalEvery: "Every",
    intervalDays: "days",
  },
  weekdayLabels: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
  formatFullDay: (key) => `day:${key}`,
  untitled: "Untitled repeat",
  weekly: (days) => `weekly ${days}`,
};

const TODAY = "2026-08-16"; // a Sunday

describe("buildRepeatRows (#3040)", () => {
  it("sorts by order and spells each row", () => {
    const rows = buildRepeatRows(
      [
        routine("b", { order: 2, title: "Run" }),
        routine("a", {
          order: 1,
          title: "",
          frequencyType: "weekdays",
          frequencyDays: [3, 1],
          startTime: null,
          endTime: null,
        }),
      ],
      TODAY,
      COPY,
    );

    expect(rows).toEqual([
      {
        id: "a",
        title: "Untitled repeat",
        timeLabel: "",
        endTimeLabel: "",
        frequencyLabel: "Mo・We",
        cycleLabel: "weekly Mo・We",
        nextLabel: "day:2026-08-17",
      },
      {
        id: "b",
        title: "Run",
        timeLabel: "08:00",
        endTimeLabel: "09:00",
        frequencyLabel: "Daily",
        cycleLabel: "Daily",
        nextLabel: "day:2026-08-16",
      },
    ]);
  });

  it("gives a repeat that fires on no day a null date", () => {
    const rows = buildRepeatRows(
      [routine("dead", { frequencyType: "weekdays", frequencyDays: [] })],
      TODAY,
      COPY,
    );

    expect(rows[0].frequencyLabel).toBe("Weekdays");
    expect(rows[0].nextLabel).toBeNull();
  });

  it("does not reorder the caller's array", () => {
    const input = [routine("b", { order: 2 }), routine("a", { order: 1 })];
    buildRepeatRows(input, TODAY, COPY);

    expect(input.map((r) => r.id)).toEqual(["b", "a"]);
  });
});
