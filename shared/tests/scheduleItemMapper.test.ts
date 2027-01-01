// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, it, expect } from "vitest";
import type { ScheduleItem } from "../src/types/schedule";
import {
  rowsToScheduleItem,
  scheduleItemToRows,
  scheduleItemUpdatesToPatches,
  type ItemsMetaEventRow,
  type EventsPayloadRow,
  type EventsPayloadWriteRow,
} from "../src/services/scheduleItemMapper";

/*
 * scheduleItemMapper vitest suite (DU-C-2 — 2026-05-24). Mirrors the
 * todoMapper.test.ts / routineMapper.test.ts structure: 2-row mapper
 * invariants exercised end-to-end without any DB fixture or mock layer.
 *
 * Mandatory cases per DU-C 子計画書 §"Acceptance Criteria":
 *   1. roundtrip across 5+ shapes (manual / routine-generated /
 *      all-day / completed / dismissed / soft-deleted)
 *   2. DB-Q2 updated_at bump enforcement
 *   3. reminderEnabled DERIVED from reminder_at !== null (Phase 2 compat)
 *   4. WRITE row stripping (routine_item_role / is_deleted_cache absent
 *      on EventsPayloadWriteRow — type-level guard exercised at runtime)
 *   5. routineId / source_date pass-through (Issue 011 partial UNIQUE
 *      generator contract)
 *
 * 0008 events_payload omits content / note_id / template_id / reminder_*
 * by design. Those domain fields are kept on the type for back-compat
 * but the mapper writes null / drops on update — covered by case 6.
 */

const TEST_USER_ID = "00000000-0000-0000-0000-000000000000";
const NOW = "2026-05-24T12:00:00.000Z";

/** Re-attach server-managed events_payload columns (routine_item_role
 *  generated stored = 'routine' or null when routine_item_id is null;
 *  is_deleted_cache from items_meta.is_deleted via trigger) so the
 *  WRITE-row produced by scheduleItemToRows can feed rowsToScheduleItem.
 */
function reattachPayloadServerCols(
  writeRow: EventsPayloadWriteRow,
  metaIsDeleted: boolean,
): EventsPayloadRow {
  return {
    ...writeRow,
    routine_item_role: writeRow.routine_item_id !== null ? "routine" : null,
    is_deleted_cache: metaIsDeleted,
  };
}

function reattachMetaServerCols(
  insertRow: ReturnType<typeof scheduleItemToRows>["meta"],
  item: ScheduleItem,
): ItemsMetaEventRow {
  return {
    ...insertRow,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

function roundtrip(item: ScheduleItem): ScheduleItem {
  const { meta, payload } = scheduleItemToRows(item, TEST_USER_ID);
  return rowsToScheduleItem(
    reattachMetaServerCols(meta, item),
    reattachPayloadServerCols(payload, item.isDeleted ?? false),
  );
}

// ---------------------------------------------------------------------------
// 1. roundtrip across 5+ shapes
// ---------------------------------------------------------------------------

describe("rowsToScheduleItem ∘ scheduleItemToRows roundtrip — 5 shapes", () => {
  it("manual event, incomplete, with memo", () => {
    const item: ScheduleItem = {
      id: "event-1",
      date: "2026-05-24",
      title: "Lunch",
      startTime: "12:00",
      endTime: "13:00",
      completed: false,
      completedAt: null,
      routineId: null,
      templateId: null,
      memo: "with team",
      noteId: null,
      content: null,
      isDeleted: false,
      isDismissed: false,
      isAllDay: false,
      reminderEnabled: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const got = roundtrip(item);
    // deletedAt is intentionally absent when null (round-trip diff
    // contract — see header in mapper); compare without it.
    expect(got).toEqual(item);
  });

  it("routine-generated event with source_date", () => {
    const item: ScheduleItem = {
      id: "event-2",
      date: "2026-05-24",
      title: "Morning workout",
      startTime: "07:00",
      endTime: "07:30",
      completed: false,
      completedAt: null,
      routineId: "routine-100",
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      isDeleted: false,
      isDismissed: false,
      isAllDay: false,
      reminderEnabled: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const got = roundtrip(item);
    expect(got.routineId).toBe("routine-100");
    expect(got).toEqual(item);
  });

  it("all-day completed event", () => {
    const item: ScheduleItem = {
      id: "event-3",
      date: "2026-05-24",
      title: "Holiday",
      startTime: "00:00",
      endTime: "23:59",
      completed: true,
      completedAt: "2026-05-24T20:00:00.000Z",
      routineId: null,
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      isDeleted: false,
      isDismissed: false,
      isAllDay: true,
      reminderEnabled: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(roundtrip(item)).toEqual(item);
  });

  it("dismissed routine-generated event", () => {
    const item: ScheduleItem = {
      id: "event-4",
      date: "2026-05-24",
      title: "Skipped meeting",
      startTime: "15:00",
      endTime: "16:00",
      completed: false,
      completedAt: null,
      routineId: "routine-200",
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      isDeleted: false,
      isDismissed: true,
      isAllDay: false,
      reminderEnabled: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(roundtrip(item)).toEqual(item);
  });

  it("soft-deleted event with deletedAt", () => {
    const item: ScheduleItem = {
      id: "event-5",
      date: "2026-05-23",
      title: "Trashed",
      startTime: "10:00",
      endTime: "11:00",
      completed: false,
      completedAt: null,
      routineId: null,
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      isDeleted: true,
      deletedAt: "2026-05-23T15:00:00.000Z",
      isDismissed: false,
      isAllDay: false,
      reminderEnabled: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(roundtrip(item)).toEqual(item);
  });
});

// ---------------------------------------------------------------------------
// 2. DB-Q2 enforcement (updated_at ALWAYS bumped)
// ---------------------------------------------------------------------------

describe("scheduleItemUpdatesToPatches — DB-Q2 updated_at bump", () => {
  it("bumps updated_at on payload-only patch (completed flip)", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { completed: true, completedAt: NOW },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
    expect(payloadPatch.done).toBe(true);
    expect(payloadPatch.completed_at).toBe(NOW);
    expect(metaPatch.title).toBeUndefined();
  });

  it("bumps updated_at on meta+payload mixed patch (title + date)", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { title: "Renamed", date: "2026-05-25" },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
    expect(metaPatch.title).toBe("Renamed");
    expect(payloadPatch.start_at).toBe("2026-05-25");
  });

  it("bumps updated_at on dismiss-only path (Issue 017 defence)", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { isDismissed: true },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
    expect(payloadPatch.is_dismissed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. reminder offset round-trip (#1374 / 0027)
// ---------------------------------------------------------------------------

describe("reminder offset round-trip (#1374)", () => {
  function buildMeta(id: string): ItemsMetaEventRow {
    return {
      id,
      user_id: TEST_USER_ID,
      role: "event",
      title: "X",
      is_deleted: false,
      deleted_at: null,
      created_at: NOW,
      updated_at: NOW,
    };
  }
  function buildPayload(
    id: string,
    reminderOffsetMin: number | null,
  ): EventsPayloadRow {
    return {
      item_id: id,
      user_id: TEST_USER_ID,
      start_at: "2026-05-24",
      end_date: null,
      start_time: "10:00",
      end_time: "11:00",
      is_all_day: false,
      done: false,
      completed_at: null,
      is_dismissed: false,
      // Retained-but-unread since #1374 — every writer sets it null.
      reminder_at: null,
      reminder_offset_min: reminderOffsetMin,
      memo: null,
      routine_item_id: null,
      routine_item_role: null,
      source_date: null,
      is_deleted_cache: false,
    };
  }

  it("reminder_offset_min non-null → the flag AND the minutes come back", () => {
    const item = rowsToScheduleItem(
      buildMeta("event-r1"),
      buildPayload("event-r1", 15),
    );
    expect(item.reminderEnabled).toBe(true);
    expect(item.reminderOffset).toBe(15);
  });

  it("reminder_offset_min null → flag false, and the field is ABSENT", () => {
    // Absent rather than null: the same round-trip diff contract deletedAt
    // and sourceDate follow, so a re-read does not look like an edit.
    const item = rowsToScheduleItem(
      buildMeta("event-r2"),
      buildPayload("event-r2", null),
    );
    expect(item.reminderEnabled).toBe(false);
    expect("reminderOffset" in item).toBe(false);
  });

  it("UPDATE reminderOffset=15 writes reminder_offset_min", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { reminderOffset: 15 },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch.reminder_offset_min).toBe(15);
  });

  it("UPDATE reminderOffset=null CLEARS it — present-and-null means clear", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { reminderOffset: null },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch.reminder_offset_min).toBeNull();
  });

  it("bumps items_meta.updated_at for a payload-only reminder change (DB-Q2)", () => {
    const { metaPatch } = scheduleItemUpdatesToPatches(
      { reminderOffset: 30 },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
  });

  it("UPDATE reminderEnabled=false still clears the retained reminder_at", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { reminderEnabled: false },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch.reminder_at).toBeNull();
  });
});

describe("the last day of an event (#3181)", () => {
  const trip: ScheduleItem = {
    id: "event-trip",
    date: "2026-05-24",
    title: "Trip",
    startTime: "22:00",
    endTime: "06:00",
    endDate: "2026-05-26",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isDeleted: false,
    isDismissed: false,
    isAllDay: false,
    reminderEnabled: false,
    createdAt: NOW,
    updatedAt: NOW,
  };
  const stored = (endDate: string | null): ScheduleItem => {
    const { meta, payload } = scheduleItemToRows(trip, TEST_USER_ID);
    return rowsToScheduleItem(reattachMetaServerCols(meta, trip), {
      ...reattachPayloadServerCols(payload, false),
      end_date: endDate,
    });
  };
  const patchOf = (
    updates: Parameters<typeof scheduleItemUpdatesToPatches>[0],
  ) => scheduleItemUpdatesToPatches(updates, TEST_USER_ID, NOW);

  it("round-trips", () => {
    expect(roundtrip(trip)).toEqual(trip);
  });

  it.each([
    ["NULL", null],
    ["the first day", "2026-05-24"],
    ["a day before the first", "2026-05-20"],
  ])("is ABSENT when the column holds %s", (_name, endDate) => {
    expect("endDate" in stored(endDate)).toBe(false);
  });

  it.each([
    ["absent", undefined],
    ["the first day", "2026-05-24"],
    ["before the first day", "2026-05-20"],
  ])("INSERT writes NULL when it is %s", (_name, endDate) => {
    const { payload } = scheduleItemToRows({ ...trip, endDate }, TEST_USER_ID);
    expect(payload.end_date).toBeNull();
  });

  it("UPDATE writes it and bumps items_meta.updated_at (DB-Q2)", () => {
    const { metaPatch, payloadPatch } = patchOf({ endDate: "2026-05-27" });
    expect(payloadPatch).toEqual({ end_date: "2026-05-27" });
    expect(metaPatch.updated_at).toBe(NOW);
  });

  it("UPDATE with the key present and undefined CLEARS it", () => {
    expect(patchOf({ endDate: undefined }).payloadPatch).toEqual({
      end_date: null,
    });
  });

  it("UPDATE without the key leaves the column alone", () => {
    expect("end_date" in patchOf({ date: "2026-05-25" }).payloadPatch).toBe(
      false,
    );
  });

  it("UPDATE of both writes NULL when they are the same day", () => {
    expect(
      patchOf({ date: "2026-05-27", endDate: "2026-05-27" }).payloadPatch,
    ).toEqual({ start_at: "2026-05-27", end_date: null });
  });
});

// ---------------------------------------------------------------------------
// 4. WRITE row stripping (routine_item_role / is_deleted_cache absent)
// ---------------------------------------------------------------------------

describe("WRITE row stripping (server-managed columns)", () => {
  it("scheduleItemToRows omits routine_item_role from payload write row", () => {
    const item: ScheduleItem = {
      id: "event-w1",
      date: "2026-05-24",
      title: "X",
      startTime: "10:00",
      endTime: "11:00",
      completed: false,
      completedAt: null,
      routineId: "routine-1",
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const { payload } = scheduleItemToRows(item, TEST_USER_ID);
    // routine_item_role and is_deleted_cache are SELECT-only — the
    // EventsPayloadWriteRow type strips them. The runtime object should
    // not contain those keys (PG would reject INSERT with them).
    expect(payload).not.toHaveProperty("routine_item_role");
    expect(payload).not.toHaveProperty("is_deleted_cache");
  });
});

// ---------------------------------------------------------------------------
// 5. routineId / source_date pass-through (Issue 011 partial UNIQUE
//    generator contract — the (routine_item_id, source_date) pair is the
//    partial-unique key for live routine-generated events).
// ---------------------------------------------------------------------------

describe("routine event generator pass-through", () => {
  it("routineId writes to events_payload.routine_item_id", () => {
    const item: ScheduleItem = {
      id: "event-gen-1",
      date: "2026-05-24",
      title: "Generated",
      startTime: "07:00",
      endTime: "07:30",
      completed: false,
      completedAt: null,
      routineId: "routine-source-1",
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const { payload } = scheduleItemToRows(item, TEST_USER_ID);
    expect(payload.routine_item_id).toBe("routine-source-1");
  });

  it("manual events (routineId=null) write routine_item_id=null", () => {
    const item: ScheduleItem = {
      id: "event-manual-1",
      date: "2026-05-24",
      title: "Manual",
      startTime: "12:00",
      endTime: "13:00",
      completed: false,
      completedAt: null,
      routineId: null,
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const { payload } = scheduleItemToRows(item, TEST_USER_ID);
    expect(payload.routine_item_id).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 6. dropped fields (content / noteId / templateId / reminderOffset have
//    no events_payload columns — UPDATE patch drops them silently).
// ---------------------------------------------------------------------------

describe("dropped fields (no events_payload columns)", () => {
  it("UPDATE content is silently dropped from payloadPatch", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { content: "<p>RichText</p>" },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).not.toHaveProperty("content");
  });

  it("UPDATE noteId is silently dropped from payloadPatch", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { noteId: "note-x" },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).not.toHaveProperty("note_id");
  });

  it("UPDATE templateId is silently dropped", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { templateId: "template-x" },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).not.toHaveProperty("template_id");
  });
});

// ---------------------------------------------------------------------------
// 7. defensive validation
// ---------------------------------------------------------------------------

describe("defensive validation", () => {
  it("throws if meta.id != payload.item_id", () => {
    const meta: ItemsMetaEventRow = {
      id: "event-mismatch-a",
      user_id: TEST_USER_ID,
      role: "event",
      title: "X",
      is_deleted: false,
      deleted_at: null,
      created_at: NOW,
      updated_at: NOW,
    };
    const payload: EventsPayloadRow = {
      item_id: "event-mismatch-b",
      user_id: TEST_USER_ID,
      start_at: null,
      end_date: null,
      start_time: null,
      end_time: null,
      is_all_day: false,
      done: false,
      completed_at: null,
      is_dismissed: false,
      reminder_at: null,
      reminder_offset_min: null,
      memo: null,
      routine_item_id: null,
      routine_item_role: null,
      source_date: null,
      is_deleted_cache: false,
    };
    expect(() => rowsToScheduleItem(meta, payload)).toThrow(/row mismatch/);
  });
});

// ---------------------------------------------------------------------------
// 7. Whitelist / partial-clobber safety (Issue 020)
//
// Ported from the retired `scheduleMapper.test.ts` when the single-row
// shims were deleted (#670 C3 PR 1). A date-only move must not null the
// title, and a partial update must never clobber an untouched column.
// ---------------------------------------------------------------------------

describe("scheduleItemUpdatesToPatches — date/title/time partial safety", () => {
  it("a date-only move emits ONLY start_at (title/time untouched)", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { date: "2026-06-01" },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).toEqual({ start_at: "2026-06-01" });
    expect(metaPatch).toEqual({ updated_at: NOW });
    expect("title" in metaPatch).toBe(false);
  });

  it("a title-only rename emits ONLY title (date/time untouched)", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { title: "Renamed" },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch).toEqual({ title: "Renamed", updated_at: NOW });
    expect(payloadPatch).toEqual({});
  });

  it("a time edit emits ONLY the times", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { startTime: "10:00", endTime: "11:00" },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).toEqual({ start_time: "10:00", end_time: "11:00" });
    expect(metaPatch).toEqual({ updated_at: NOW });
  });

  it("drops smuggled routineId / id / version (generator-owned keys)", () => {
    const sneaky = {
      completed: true,
      routineId: "routine-evil",
      id: "si-evil",
    } as unknown as Parameters<typeof scheduleItemUpdatesToPatches>[0];
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      sneaky,
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).toEqual({ done: true });
    expect("routine_item_id" in payloadPatch).toBe(false);
    expect(metaPatch).toEqual({ updated_at: NOW });
    expect("id" in metaPatch).toBe(false);
    expect("version" in metaPatch).toBe(false);
  });

  it("ignores undefined for required-string fields", () => {
    const { metaPatch, payloadPatch } = scheduleItemUpdatesToPatches(
      { title: undefined, startTime: undefined, date: undefined },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).toEqual({});
    expect(metaPatch).toEqual({ updated_at: NOW });
  });

  it("maps a nullable optional with explicit null (memo)", () => {
    const { payloadPatch } = scheduleItemUpdatesToPatches(
      { memo: null },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).toEqual({ memo: null });
  });
});
