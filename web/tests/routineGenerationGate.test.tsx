import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import {
  RoutineProvider,
  addDaysKey,
  clearDomainSnapshots,
  setSessionUnreachable,
  todayDateKey,
  useRoutineContext,
  useScheduleItemsRoutineSync,
  writeDomainSnapshot,
  type DataService,
  type RoutineNode,
} from "@life-editor/shared";
import { createBumpableSync, stubDataService } from "./helpers";
import { RoutineScheduleSync } from "../src/schedule/RoutineScheduleSync";
import { useRoutineRangeFill } from "../src/schedule/useRoutineRangeFill";

/*
 * #2951 — the occurrence generators wait for the server's routine list.
 *
 * At boot the routine list is replayed from the previous session's snapshot
 * before the refetch lands. Both generators used to run off that replay, so a
 * routine trashed (or ended with "this and following", #2924) on another
 * device got its occurrences written again — 26 rows in one burst on real data.
 *
 * The routine Provider here is the real one, with a snapshot in its slot and a
 * refetch the test releases by hand. The two generators are the real ones too:
 * RoutineScheduleSync (today) and the range fill wired the way CalendarTab
 * wires it. Only the schedule-items context (the today generator's date) is
 * replaced. Writes are counted where they land: `bulkCreateScheduleItems`.
 */

const ctx = vi.hoisted(() => ({
  date: "",
  loadDate: (): Promise<void> => Promise.resolve(),
}));

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useScheduleItemsContext: () => ({ date: ctx.date, loadDate: ctx.loadDate }),
}));

const { wrapper: SyncWrapper } = createBumpableSync();

const TODAY = todayDateKey();
const RANGE_START = addDaysKey(TODAY, -3);
const RANGE_END = addDaysKey(TODAY, 10);

function makeRoutine(
  id: string,
  overrides: Partial<RoutineNode> = {},
): RoutineNode {
  return {
    id,
    title: id,
    startTime: "08:00",
    endTime: "08:30",
    isArchived: false,
    isVisible: true,
    isDeleted: false,
    deletedAt: null,
    order: 0,
    frequencyType: "daily",
    frequencyDays: [],
    frequencyInterval: null,
    frequencyStartDate: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

/** The range fill exactly as CalendarTab wires it, minus the grid. */
function RangeFill({ dataService }: { dataService: DataService }): null {
  const { routines, routinesConfirmed } = useRoutineContext();
  const { fillRoutineItemsForDateRange } = useScheduleItemsRoutineSync({
    dataService,
  });
  useRoutineRangeFill({
    routines,
    confirmed: routinesConfirmed,
    rangeStart: RANGE_START,
    rangeEnd: RANGE_END,
    today: TODAY,
    fill: fillRoutineItemsForDateRange,
    reload: () => {},
  });
  return null;
}

interface Written {
  routineId?: string | null;
  date: string;
}

function setup(snapshot: RoutineNode[]) {
  let release: (list: RoutineNode[]) => void = () => {};
  const fetchAllRoutines = vi.fn(
    () =>
      new Promise<RoutineNode[]>((resolve) => {
        release = resolve;
      }),
  );
  const fetchScheduleItemsByDate = vi.fn(async (): Promise<unknown[]> => []);
  const fetchScheduleItemsByDateRange = vi.fn(
    async (): Promise<unknown[]> => [],
  );
  const written: Written[] = [];
  const bulkCreateScheduleItems = vi.fn(async (rows: Written[]) => {
    written.push(...rows);
  });
  const ds = stubDataService({
    fetchAllRoutines,
    fetchScheduleItemsByDate,
    fetchScheduleItemsByDateRange,
    bulkCreateScheduleItems,
  });
  // The previous session's list, as the boot replay finds it: not filed as
  // fresh, so the Provider replays it and still reads.
  writeDomainSnapshot("routines", ds, undefined, snapshot);
  render(
    <SyncWrapper>
      <RoutineProvider dataService={ds}>
        <RoutineScheduleSync dataService={ds} />
        <RangeFill dataService={ds} />
      </RoutineProvider>
    </SyncWrapper>,
  );
  return {
    fetchAllRoutines,
    fetchScheduleItemsByDate,
    fetchScheduleItemsByDateRange,
    bulkCreateScheduleItems,
    written,
    /** Land the refetch with `list`, then let both generators run. */
    refetch: async (list: RoutineNode[]) => {
      await act(async () => release(list));
      await settle();
    },
  };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(async () => undefined);
}

beforeEach(() => {
  clearDomainSnapshots();
  setSessionUnreachable(false);
  ctx.date = TODAY;
});

afterEach(() => {
  setSessionUnreachable(false);
  vi.restoreAllMocks();
});

describe("occurrence generation waits for the server's routine list (#2951)", () => {
  it("writes nothing from the replayed list, then runs once with the refetched one", async () => {
    const t = setup([makeRoutine("routine-a")]);
    await settle();

    // Both generators had the replayed list and stayed off the database.
    expect(t.fetchAllRoutines).toHaveBeenCalledTimes(1);
    expect(t.fetchScheduleItemsByDate).not.toHaveBeenCalled();
    expect(t.fetchScheduleItemsByDateRange).not.toHaveBeenCalled();
    expect(t.bulkCreateScheduleItems).not.toHaveBeenCalled();

    await t.refetch([makeRoutine("routine-a")]);

    // One today pass and one range pass, both from the refetched list.
    expect(t.fetchScheduleItemsByDate).toHaveBeenCalledTimes(1);
    expect(t.fetchScheduleItemsByDate).toHaveBeenCalledWith(TODAY);
    expect(t.fetchScheduleItemsByDateRange).toHaveBeenCalledTimes(1);
    expect(t.written.length).toBeGreaterThan(0);
    expect(t.written.every((row) => row.routineId === "routine-a")).toBe(true);
    // Today from the today generator, tomorrow onwards from the range fill.
    expect(t.written.map((row) => row.date)).toContain(TODAY);
    expect(t.written.map((row) => row.date)).toContain(RANGE_END);
  });

  it("never writes a routine the refetch no longer has", async () => {
    const t = setup([makeRoutine("routine-gone"), makeRoutine("routine-kept")]);
    await settle();
    expect(t.bulkCreateScheduleItems).not.toHaveBeenCalled();

    await t.refetch([makeRoutine("routine-kept")]);

    expect(t.written.length).toBeGreaterThan(0);
    const ids = new Set(t.written.map((row) => row.routineId));
    expect(ids).toEqual(new Set(["routine-kept"]));
  });

  it("writes nothing after the end date the refetch brought", async () => {
    const end = addDaysKey(TODAY, 2);
    const t = setup([makeRoutine("routine-a")]);
    await settle();
    expect(t.bulkCreateScheduleItems).not.toHaveBeenCalled();

    await t.refetch([makeRoutine("routine-a", { frequencyEndDate: end })]);

    const dates = t.written.map((row) => row.date).sort();
    expect(dates).toEqual([TODAY, addDaysKey(TODAY, 1), end]);
  });

  it("writes nothing on an offline boot, where the refetch never lands", async () => {
    setSessionUnreachable(true);
    const t = setup([makeRoutine("routine-a")]);
    await settle();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(t.fetchAllRoutines).not.toHaveBeenCalled();
    expect(t.fetchScheduleItemsByDate).not.toHaveBeenCalled();
    expect(t.fetchScheduleItemsByDateRange).not.toHaveBeenCalled();
    expect(t.bulkCreateScheduleItems).not.toHaveBeenCalled();
  });
});
