import { describe, it, expect, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  SupabaseRoutinesService,
  SupabaseScheduleItemsService,
} from "../src/services/SupabaseDataService";
import { scheduleItemToRows } from "../src/services/scheduleItemMapper";
import { useScheduleItemsRoutineSync } from "../src/hooks/useScheduleItemsRoutineSync";
import { useRoutinesAPI } from "../src/hooks/useRoutinesAPI";
import type { DataService } from "../src/services/DataService";
import type { RoutineNode } from "../src/types/routine";
import type { ScheduleItem } from "../src/types/schedule";
import { stubDataService } from "./helpers/dataServiceStub";
import { createBumpableSync } from "./helpers/bumpableSync";
import { makeFakePostgrest, type FakePostgrest } from "./helpers/fakePostgrest";
import {
  RoutineSplitPartialError,
  isRoutineSplitPartial,
} from "../src/services/routineSplitPartial";

/*
 * #2924 — the two series splits a repeat change or "none" asks for.
 *
 *   endRoutineSeries         "this and following": the series ends the day
 *                            before the open occurrence and STAYS live.
 *   releaseRoutineOccurrence "this one only": one row leaves the series and a
 *                            dismissed row keeps the series off that day.
 *
 * Both run against one in-memory PostgREST, so the second half of the skip —
 * the generator not making the day again — is checked against the real
 * insert path rather than a stub that agrees with this file.
 */

const USER = "user-1";
const ROUTINE = "routine-1";
const NOW = "2026-12-01T00:00:00.000Z";

function seedRoutine(
  fake: FakePostgrest,
  over: { start?: string | null; end?: string | null } = {},
): void {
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
    frequency_start_date: over.start ?? "2026-11-01",
    frequency_end_date: over.end ?? null,
    reminder_enabled: false,
    reminder_offset: null,
  });
}

function seedEvent(
  fake: FakePostgrest,
  id: string,
  date: string,
  over: { done?: boolean; routineId?: string | null } = {},
): void {
  const item = {
    id,
    date,
    title: "Morning run",
    startTime: "07:00",
    endTime: "07:30",
    completed: over.done ?? false,
    completedAt: null,
    routineId: over.routineId === undefined ? ROUTINE : over.routineId,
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
    source_date: item.routineId ? date : null,
    is_deleted_cache: false,
  });
}

function seedTag(fake: FakePostgrest, itemId: string, tagId: string): void {
  fake.tables.wiki_tag_assignments.push({
    id: `ta-${itemId}-${tagId}`,
    item_id: itemId,
    tag_id: tagId,
    is_display_color: false,
    is_deleted: false,
  });
}

const payload = (fake: FakePostgrest, id: string) =>
  fake.tables.events_payload.find((p) => p.item_id === id);
const meta = (fake: FakePostgrest, id: string) =>
  fake.tables.items_meta.find((m) => m.id === id);
const liveTags = (fake: FakePostgrest, itemId: string) =>
  fake.tables.wiki_tag_assignments
    .filter((t) => t.item_id === itemId && t.is_deleted === false)
    .map((t) => t.tag_id);
const orphanMetas = (fake: FakePostgrest) =>
  fake.tables.items_meta.filter(
    (m) =>
      m.role === "event" &&
      !fake.tables.events_payload.some((p) => p.item_id === m.id),
  );
const OFFLINE = { code: "08006", message: "connection lost" };

/** Settle a promise into its rejection, failing the case if it resolved. */
async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected a rejection");
}

describe("endRoutineSeries — 'this and following' (#2924)", () => {
  function fixture() {
    const fake = makeFakePostgrest(USER);
    seedRoutine(fake);
    seedEvent(fake, "e-before", "2026-12-05");
    seedEvent(fake, "e-open", "2027-01-10");
    seedEvent(fake, "e-after", "2027-01-11");
    seedEvent(fake, "e-after-done", "2027-01-12", { done: true });
    seedTag(fake, ROUTINE, "tag-a");
    return { fake, svc: new SupabaseRoutinesService(fake.client) };
  }

  it("leaves every day before the open one in the series, and ends the series the day before it", async () => {
    const { fake, svc } = fixture();
    const result = await svc.endRoutineSeries(ROUTINE, "2027-01-10", {
      keepItemIds: ["e-open"],
    });
    // A next-month occurrence: the days from today up to it stay as they
    // were — neither trashed nor cut loose (the bug the old "none" had).
    expect(meta(fake, "e-before")?.is_deleted).toBe(false);
    expect(payload(fake, "e-before")?.routine_item_id).toBe(ROUTINE);
    // The routine is not trashed; it ends.
    expect(meta(fake, ROUTINE)?.is_deleted).toBe(false);
    expect(fake.tables.routines_payload[0].frequency_end_date).toBe(
      "2027-01-09",
    );
    expect(result.previousEndDate).toBeNull();
    expect(result.deletedScheduleItemIds).toEqual(["e-after"]);
  });

  it("keeps the open row and the done one as one-offs that still show the series' tags", async () => {
    const { fake, svc } = fixture();
    const result = await svc.endRoutineSeries(ROUTINE, "2027-01-10", {
      keepItemIds: ["e-open"],
    });
    expect(meta(fake, "e-open")?.is_deleted).toBe(false);
    expect(payload(fake, "e-open")?.routine_item_id).toBeNull();
    expect(payload(fake, "e-after-done")?.routine_item_id).toBeNull();
    expect(result.detachedItems).toEqual([
      { id: "e-open", sourceDate: "2027-01-10" },
      { id: "e-after-done", sourceDate: "2027-01-12" },
    ]);
    expect(liveTags(fake, "e-open")).toEqual(["tag-a"]);
    // Copied, not moved: the days the series keeps still show it.
    expect(liveTags(fake, ROUTINE)).toEqual(["tag-a"]);
  });

  it("never pushes an end date that is already earlier further out", async () => {
    const fake = makeFakePostgrest(USER);
    seedRoutine(fake, { end: "2026-12-20" });
    const svc = new SupabaseRoutinesService(fake.client);
    const result = await svc.endRoutineSeries(ROUTINE, "2027-01-10");
    expect(fake.tables.routines_payload[0].frequency_end_date).toBe(
      "2026-12-20",
    );
    expect(result.previousEndDate).toBe("2026-12-20");
  });

  /*
   * The rows fail after the end date is in. Left there, the server would hold
   * the new end date while the hook painted the old one back and the toast
   * said nothing changed.
   */
  it("puts the rows, the links and the end date back when the rows fail, then throws", async () => {
    const { fake, svc } = fixture();
    // The unlink comes after the trash, so the trash has landed by then.
    fake.failWrite.current = (table, op, values) =>
      table === "events_payload" &&
      op === "update" &&
      values.routine_item_id === null
        ? OFFLINE
        : null;
    const err = await rejection(
      svc.endRoutineSeries(ROUTINE, "2027-01-10", { keepItemIds: ["e-open"] }),
    );
    expect(isRoutineSplitPartial(err)).toBe(false);
    expect(fake.tables.routines_payload[0].frequency_end_date).toBeNull();
    expect(meta(fake, "e-after")?.is_deleted).toBe(false);
    expect(payload(fake, "e-after")?.is_deleted_cache).toBe(false);
    expect(payload(fake, "e-open")).toMatchObject({
      routine_item_id: ROUTINE,
      source_date: "2027-01-10",
    });
  });

  it("throws RoutineSplitPartialError, keeping the new end date, when the end date cannot be put back", async () => {
    const { fake, svc } = fixture();
    fake.failWrite.current = (table, op, values) => {
      if (op !== "update") return null;
      if (table === "events_payload" && values.routine_item_id === null)
        return OFFLINE;
      // The roll-back's end-date write.
      if (table === "routines_payload" && values.frequency_end_date === null)
        return OFFLINE;
      return null;
    };
    const err = await rejection(
      svc.endRoutineSeries(ROUTINE, "2027-01-10", { keepItemIds: ["e-open"] }),
    );
    expect(isRoutineSplitPartial(err)).toBe(true);
    expect(fake.tables.routines_payload[0].frequency_end_date).toBe(
      "2027-01-09",
    );
  });
});

describe("releaseRoutineOccurrence — 'this one only' (#2924)", () => {
  function fixture() {
    const fake = makeFakePostgrest(USER);
    seedRoutine(fake);
    seedEvent(fake, "e-open", "2026-12-03");
    seedTag(fake, ROUTINE, "tag-a");
    return { fake, svc: new SupabaseRoutinesService(fake.client) };
  }

  it("cuts the row loose and holds its day with a dismissed row of the series", async () => {
    const { fake, svc } = fixture();
    const result = await svc.releaseRoutineOccurrence("e-open");
    expect(result).toMatchObject({
      routineId: ROUTINE,
      sourceDate: "2026-12-03",
    });
    expect(payload(fake, "e-open")?.routine_item_id).toBeNull();
    const skip = payload(fake, result!.placeholderId);
    expect(skip).toMatchObject({
      routine_item_id: ROUTINE,
      source_date: "2026-12-03",
      start_at: "2026-12-03",
      is_dismissed: true,
      is_deleted_cache: false,
    });
    expect(meta(fake, result!.placeholderId)?.title).toBe("Morning run");
    expect(liveTags(fake, "e-open")).toEqual(["tag-a"]);
    expect(liveTags(fake, ROUTINE)).toEqual(["tag-a"]);
  });

  it("answers null for a row in no series, writing nothing", async () => {
    const fake = makeFakePostgrest(USER);
    seedEvent(fake, "e-plain", "2026-12-03", { routineId: null });
    const svc = new SupabaseRoutinesService(fake.client);
    const before = fake.tables.events_payload.length;
    expect(await svc.releaseRoutineOccurrence("e-plain")).toBeNull();
    expect(fake.tables.events_payload).toHaveLength(before);
  });

  it("skips the row the generator slipped in first when the day is taken (23505)", async () => {
    const { fake, svc } = fixture();
    // The always-on generator makes the day between the unlink and the skip.
    fake.beforeInsert.current = (table) => {
      if (table !== "items_meta") return;
      fake.beforeInsert.current = null;
      seedEvent(fake, "e-generated", "2026-12-03");
    };
    const result = await svc.releaseRoutineOccurrence("e-open");
    expect(result?.placeholderId).toBe("e-generated");
    expect(payload(fake, "e-generated")?.is_dismissed).toBe(true);
    // The placeholder whose payload was refused leaves no meta behind (R2).
    const orphans = fake.tables.items_meta.filter(
      (m) =>
        m.role === "event" &&
        !fake.tables.events_payload.some((p) => p.item_id === m.id),
    );
    expect(orphans).toEqual([]);
  });

  /*
   * The skip cannot be written. A one-off with no skip would have the next
   * generator pass make the day again beside it, while the toast said the
   * repeat was unchanged - so the link goes back first.
   */
  it.each([
    ["the skip's meta INSERT", "items_meta"],
    ["the skip's payload INSERT (not 23505)", "events_payload"],
  ])(
    "links the row back and throws a plain error when %s fails",
    async (_label, failing) => {
      const { fake, svc } = fixture();
      fake.failWrite.current = (table, op) =>
        table === failing && op === "insert" ? OFFLINE : null;
      const err = await rejection(svc.releaseRoutineOccurrence("e-open"));
      expect(isRoutineSplitPartial(err)).toBe(false);
      expect(payload(fake, "e-open")).toMatchObject({
        routine_item_id: ROUTINE,
        source_date: "2026-12-03",
      });
      expect(fake.tables.events_payload).toHaveLength(1);
      // R2 still holds on this path: no meta without its payload.
      expect(orphanMetas(fake)).toEqual([]);
    },
  );

  it("throws RoutineSplitPartialError when the link cannot be put back either", async () => {
    const { fake, svc } = fixture();
    fake.failWrite.current = (table, op, values) => {
      if (table === "events_payload" && op === "insert") return OFFLINE;
      // The roll-back's relink.
      if (
        table === "events_payload" &&
        op === "update" &&
        values.routine_item_id === ROUTINE
      )
        return OFFLINE;
      return null;
    };
    const err = await rejection(svc.releaseRoutineOccurrence("e-open"));
    expect(isRoutineSplitPartial(err)).toBe(true);
    expect(payload(fake, "e-open")?.routine_item_id).toBeNull();
    expect(orphanMetas(fake)).toEqual([]);
  });

  it("keeps the series from making that day again", async () => {
    const { fake, svc } = fixture();
    await svc.releaseRoutineOccurrence("e-open");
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
      (p) => p.routine_item_id === ROUTINE && p.start_at === "2026-12-03",
    );
    // Only the skip: no live occurrence of the series came back.
    expect(onTheDay).toHaveLength(1);
    expect(onTheDay[0].is_dismissed).toBe(true);
    // The days around it were made as usual.
    const made = fake.tables.events_payload
      .filter((p) => p.routine_item_id === ROUTINE && p.is_dismissed === false)
      .map((p) => p.start_at)
      .sort();
    expect(made).toEqual(["2026-12-02", "2026-12-04"]);
  });
});

describe("useRoutinesAPI — the reversals the splits hand back (#2924)", () => {
  const { wrapper } = createBumpableSync();
  function hook(ds: DataService) {
    return renderHook(() => useRoutinesAPI({ dataService: ds }), { wrapper });
  }

  it("undoes 'this and following' rows → links → end date", async () => {
    const calls: string[] = [];
    const ds = stubDataService({
      fetchAllRoutines: vi.fn(async () => []),
      endRoutineSeries: vi.fn(async () => {
        calls.push("end");
        return {
          deletedScheduleItemIds: ["e-after"],
          detachedItems: [{ id: "e-open", sourceDate: "2027-01-10" }],
          previousEndDate: null,
        };
      }),
      bulkRestoreScheduleItems: vi.fn(async () => {
        calls.push("restore");
        return { restoredIds: ["e-after"], conflictedIds: [] };
      }),
      reattachRoutineOccurrences: vi.fn(async () => {
        calls.push("relink");
        return { reattachedIds: ["e-open"], conflictedIds: [] };
      }),
      updateRoutine: vi.fn(async () => {
        calls.push("end-date");
        return {};
      }),
    });
    const { result } = hook(ds);
    let reversal: { undo: () => Promise<void> } | null = null;
    await act(async () => {
      reversal = (
        await result.current.endRoutineSeries(ROUTINE, "2027-01-10", {
          keepItemIds: ["e-open"],
        })
      ).reversal;
    });
    await act(async () => {
      await reversal!.undo();
    });
    expect(calls).toEqual(["end", "restore", "relink", "end-date"]);
    expect(ds.updateRoutine).toHaveBeenCalledWith(ROUTINE, {
      frequencyEndDate: null,
    });
  });

  describe("the end date the list shows when the split fails", () => {
    const ROUTINE_NODE: RoutineNode = {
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
      frequencyEndDate: null,
      createdAt: NOW,
      updatedAt: NOW,
    };

    async function endAndFail(failure: Error) {
      const ds = stubDataService({
        fetchAllRoutines: vi.fn(async () => [ROUTINE_NODE]),
        endRoutineSeries: vi.fn(async () => {
          throw failure;
        }),
      });
      const { result } = hook(ds);
      await waitFor(() => expect(result.current.routines).toHaveLength(1));
      let thrown: unknown = null;
      await act(async () => {
        thrown = await rejection(
          result.current.endRoutineSeries(ROUTINE, "2027-01-10"),
        );
      });
      return { thrown, end: result.current.routines[0].frequencyEndDate };
    }

    it("paints the old end date back when the service rolled the split back", async () => {
      const { thrown, end } = await endAndFail(new Error("offline"));
      expect(thrown).toBeInstanceOf(Error);
      expect(end).toBeNull();
    });

    it("keeps the new end date when the split half landed, as the server does", async () => {
      const { thrown, end } = await endAndFail(
        new RoutineSplitPartialError("endRoutineSeries", new Error("offline")),
      );
      expect(isRoutineSplitPartial(thrown)).toBe(true);
      expect(end).toBe("2027-01-09");
    });
  });

  it("undoes 'this one only' by dropping the skip before relinking", async () => {
    const calls: string[] = [];
    const ds = stubDataService({
      fetchAllRoutines: vi.fn(async () => []),
      releaseRoutineOccurrence: vi.fn(async () => ({
        routineId: ROUTINE,
        sourceDate: "2026-12-03",
        placeholderId: "si-skip",
      })),
      bulkSoftDeleteScheduleItems: vi.fn(async (ids: string[]) => {
        calls.push(`trash:${ids.join(",")}`);
        return ids.length;
      }),
      reattachRoutineOccurrences: vi.fn(async () => {
        calls.push("relink");
        return { reattachedIds: ["e-open"], conflictedIds: [] };
      }),
    });
    const { result } = hook(ds);
    let reversal: { undo: () => Promise<void> } | null = null;
    await act(async () => {
      reversal = (await result.current.releaseRoutineOccurrence("e-open"))!
        .reversal;
    });
    await act(async () => {
      await reversal!.undo();
    });
    // Two rows cannot hold the same (routine, day) at once.
    expect(calls).toEqual(["trash:si-skip", "relink"]);
    expect(ds.reattachRoutineOccurrences).toHaveBeenCalledWith(ROUTINE, [
      { id: "e-open", sourceDate: "2026-12-03" },
    ]);
  });
});
