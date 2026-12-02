import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  SupabaseRoutinesService,
  SupabaseScheduleItemsService,
} from "../src/services/SupabaseDataService";
import {
  ItemConversionError,
  SupabaseItemConversionService,
} from "../src/services/SupabaseItemConversionService";
import { scheduleItemToRows } from "../src/services/scheduleItemMapper";
import { useScheduleItemsRoutineSync } from "../src/hooks/useScheduleItemsRoutineSync";
import type { DataService } from "../src/services/DataService";
import type { RoutineNode } from "../src/types/routine";
import type { ScheduleItem } from "../src/types/schedule";
import { stubDataService } from "./helpers/dataServiceStub";
import { makeFakePostgrest, type FakePostgrest } from "./helpers/fakePostgrest";

/*
 * #2934 — an occurrence of a series becomes a Todo in two steps: it leaves
 * its series (the #2924 split), then the plain conversion runs on the row,
 * which still refuses one that is linked to a routine.
 *
 * Run on one in-memory PostgREST with the real routine, conversion and
 * schedule services, so "the series does not make that day again" is checked
 * against the generator's real insert path after the row has really changed
 * role, not against a stub that agrees with this file.
 */

const USER = "user-1";
const ROUTINE = "routine-1";
const NOW = "2026-12-01T00:00:00.000Z";
const DAY = "2026-12-03";

function seed(fake: FakePostgrest): void {
  fake.tables.items_meta.push({
    id: ROUTINE,
    user_id: USER,
    role: "routine",
    title: "Morning run",
    is_deleted: false,
    deleted_at: null,
    created_at: NOW,
    updated_at: NOW,
  });
  fake.tables.routines_payload.push({
    item_id: ROUTINE,
    user_id: USER,
    start_time: "07:00",
    end_time: "07:30",
    is_archived: false,
    is_visible: true,
    sort_order: 0,
    frequency_type: "daily",
    frequency_days: [],
    frequency_interval: null,
    frequency_start_date: "2026-11-01",
    frequency_end_date: null,
    reminder_enabled: false,
    reminder_offset: null,
  });
  const item = {
    id: "e-open",
    date: DAY,
    title: "Morning run",
    startTime: "07:00",
    endTime: "07:30",
    completed: false,
    completedAt: null,
    routineId: ROUTINE,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isDeleted: false,
    isDismissed: false,
    isAllDay: false,
    createdAt: NOW,
    updatedAt: NOW,
  } as ScheduleItem;
  const { meta, payload } = scheduleItemToRows(item, USER);
  fake.tables.items_meta.push({ ...meta, created_at: NOW, updated_at: NOW });
  fake.tables.events_payload.push({
    ...payload,
    source_date: DAY,
    is_deleted_cache: false,
  });
}

const routine: RoutineNode = {
  id: ROUTINE,
  title: "Morning run",
  startTime: "07:00",
  endTime: "07:30",
  isArchived: false,
  isVisible: true,
  isDeleted: false,
  deletedAt: null,
  order: 0,
  frequencyType: "daily",
  frequencyDays: [],
  frequencyInterval: null,
  frequencyStartDate: "2026-11-01",
  createdAt: NOW,
  updatedAt: NOW,
};

function fixture() {
  const fake = makeFakePostgrest(USER);
  seed(fake);
  return {
    fake,
    routines: new SupabaseRoutinesService(fake.client),
    conversion: new SupabaseItemConversionService(fake.client),
  };
}

describe("an occurrence of a series becomes a Todo (#2934)", () => {
  it("is still refused while the row is linked to its series", async () => {
    const { fake, conversion } = fixture();
    await expect(
      conversion.convertEventToTodo("e-open", { order: 0 }),
    ).rejects.toBeInstanceOf(ItemConversionError);
    expect(fake.tables.tasks_payload).toEqual([]);
    expect(
      fake.tables.items_meta.find((m) => m.id === "e-open")?.role,
    ).toBe("event");
  });

  it("converts once the row has left its series, and the day is not made again", async () => {
    const { fake, routines, conversion } = fixture();

    await routines.releaseRoutineOccurrence("e-open");
    const todo = await conversion.convertEventToTodo("e-open", { order: 0 });

    expect(todo).toMatchObject({ id: "e-open", title: "Morning run" });
    expect(
      fake.tables.items_meta.find((m) => m.id === "e-open")?.role,
    ).toBe("task");
    expect(
      fake.tables.events_payload.some((p) => p.item_id === "e-open"),
    ).toBe(false);

    const schedule = new SupabaseScheduleItemsService(fake.client);
    const ds = stubDataService({
      fetchScheduleItemsByDateRange: (s: string, e: string) =>
        schedule.fetchScheduleItemsByDateRange(s, e),
      bulkCreateScheduleItems: (
        items: Parameters<DataService["bulkCreateScheduleItems"]>[0],
      ) => schedule.bulkCreateScheduleItems(items),
      bulkSoftDeleteScheduleItems: (ids: string[]) =>
        schedule.bulkSoftDeleteScheduleItems(ids),
    });
    const { result } = renderHook(() =>
      useScheduleItemsRoutineSync({ dataService: ds }),
    );
    let ok = false;
    await act(async () => {
      ok = await result.current.ensureRoutineItemsForDateRange(
        "2026-12-02",
        "2026-12-04",
        [routine],
      );
    });
    expect(ok).toBe(true);

    const onTheDay = fake.tables.events_payload.filter(
      (p) => p.routine_item_id === ROUTINE && p.start_at === DAY,
    );
    // Only the skip the split left: the series did not come back on the day
    // the Todo took.
    expect(onTheDay).toHaveLength(1);
    expect(onTheDay[0].is_dismissed).toBe(true);
    const live = fake.tables.events_payload
      .filter((p) => p.routine_item_id === ROUTINE && p.is_dismissed === false)
      .map((p) => p.start_at)
      .sort();
    expect(live).toEqual(["2026-12-02", "2026-12-04"]);
  });
});
