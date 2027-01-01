import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { ScheduleItem } from "@life-editor/shared";
import { CalendarTab } from "../src/schedule/CalendarTab";
import { stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #3181 — an event of several days is drawn on every day it covers, on every
 * surface Schedule has: both grids, the picked day's list on narrow and
 * today's list on Desktop.
 *
 * Read off what CalendarTab hands its parts, because the cut into days is the
 * host's: each part draws the rows it is given and knows nothing of the event
 * behind them.
 */

const { load } = vi.hoisted(() => ({
  load: async (
    key: keyof typeof import("./helpers/calendarTabHarness").modules,
  ) => (await import("./helpers/calendarTabHarness")).modules[key],
}));
vi.mock("@life-editor/shared", async (orig) =>
  (await import("./helpers/calendarTabHarness")).mockShared(
    await orig<object>(),
  ),
);
vi.mock("../src/schedule/useScheduleMutations", () => load("mutations"));
vi.mock("../src/schedule/useVisibleRangeItems", () => load("range"));
vi.mock("../src/schedule/useTodoLinking", () => load("todoLinking"));
vi.mock("../src/schedule/useCreatePanelNotes", () => load("panelNotes"));
vi.mock("../src/schedule/ScheduleOverlayHost", () => load("overlays"));
vi.mock("../src/schedule/ScheduleSidebar", () => load("sidebar"));
vi.mock("../src/schedule/CalendarNarrowLayout", () => load("narrow"));
vi.mock("../src/schedule/CalendarDesktopLayout", () => load("desktop"));

/** The harness's today, a Saturday: the last column of its week. */
const TODAY = "2026-09-26";

function event(over: Partial<ScheduleItem> & { id: string }): ScheduleItem {
  return {
    date: TODAY,
    title: over.id,
    startTime: "09:00",
    endTime: "10:00",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...over,
  };
}

/** Four days, starting before today and ending after it. */
const TRIP = event({
  id: "trip",
  date: "2026-09-24",
  endDate: "2026-09-27",
  startTime: "00:00",
  isAllDay: true,
});
/** Overnight into today. */
const BUS = event({
  id: "bus",
  date: "2026-09-25",
  startTime: "22:30",
  endDate: TODAY,
  endTime: "07:10",
});
/** Timed, with today in the middle. */
const CAMP = event({
  id: "camp",
  date: "2026-09-25",
  startTime: "10:00",
  endDate: "2026-09-27",
  endTime: "15:00",
});

beforeEach(() => {
  resetHarness();
  harness.range.rangeItems = [TRIP, BUS, CAMP] as never[];
  harness.scheduleItems.items = [TRIP, BUS, CAMP] as never[];
});

function mount(isWide: boolean) {
  harness.isWide = isWide;
  render(<CalendarTab dataService={stubDataService()} />);
  return harness.props;
}

interface Row {
  id: string;
  date: string;
}
const daysOf = (rows: readonly Row[], id: string) =>
  rows.filter((r) => r.id === id).map((r) => r.date);

const TRIP_DAYS = ["2026-09-24", "2026-09-25", "2026-09-26", "2026-09-27"];

describe("an event of several days, across Schedule (#3181)", () => {
  it("is in every one of its cells on the month, on both widths", () => {
    const narrow = mount(false).narrow!;
    expect(daysOf(narrow.month.items, "trip")).toEqual(TRIP_DAYS);
    expect(daysOf(narrow.month.items, "bus")).toEqual(["2026-09-25", TODAY]);

    const desktop = mount(true).desktop!;
    expect(daysOf(desktop.data.monthItems, "trip")).toEqual(TRIP_DAYS);
  });

  it("is in every one of its columns on the week, cut to each day's hours", () => {
    const { gridItems } = mount(true).desktop!.data;
    expect(daysOf(gridItems, "trip").filter((d) => d <= TODAY)).toEqual(
      TRIP_DAYS.slice(0, 3),
    );
    expect(
      gridItems
        .filter((r) => r.id === "bus")
        .map((r) => [
          r.date,
          r.startTime,
          r.endTime,
          !!r.isAllDay,
          r.daySpan?.day,
        ]),
    ).toEqual([
      ["2026-09-25", "22:30", "24:00", false, 1],
      [TODAY, "00:00", "07:10", false, 2],
    ]);
    // A day with the event on both sides of it is a whole day.
    expect(
      gridItems.find((r) => r.id === "camp" && r.date === TODAY)?.isAllDay,
    ).toBe(true);
  });

  it("is in the picked day's list on narrow and today's list on Desktop", () => {
    const expected = [
      ["trip", true],
      ["camp", true],
      ["bus", false],
    ];
    for (const isWide of [false, true]) {
      const { agenda } = mount(isWide).sidebar!.flow;
      expect(agenda.map((r) => [r.id, !!r.isAllDay])).toEqual(expected);
      // Today holds the end of the overnight one, from midnight.
      expect(agenda.find((r) => r.id === "bus")).toMatchObject({
        startTime: "00:00",
        endTime: "07:10",
      });
    }
  });
});
