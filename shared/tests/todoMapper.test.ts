// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, it, expect } from "vitest";
import type { TodoNode } from "../src/types/todoTree";
import {
  rowsToTodoNode,
  todoNodeToRows,
  todoUpdatesToPatches,
  toNodeType,
  toStatus,
  isLegacyFolderRow,
  type TasksPayloadRow,
  type TasksPayloadWriteRow,
} from "../src/services/todoMapper";
import type { ItemsMetaRow } from "../src/services/itemsMeta";

/*
 * todoMapper vitest suite (DU-B-4 — 2026-05-23). Complements
 * `todoMapper.roundtrip.ts` (standalone Node harness with `console.assert`)
 * by integrating the same invariants into the project's vitest run so
 * `npm test` covers them alongside the rest of the shared suite.
 *
 * Five mandatory cases per DU-B 子計画書 §DU-B-4:
 *   1. roundtrip across all 5 (status × type) shapes
 *   2. DB-Q2 updated_at bump enforcement (3 sub-cases)
 *   3. parent_item_role write-row type guard (compile + runtime)
 *   4. soft-delete patch shape
 *   5. order ↔ sort_order rename (3 paths)
 *
 * The mapper is pure (zero `new Date()`, zero Supabase, zero I/O) so the
 * tests construct rows by hand without any DB fixture or mock layer.
 */

const TEST_USER_ID = "00000000-0000-0000-0000-000000000000";
const NOW = "2026-05-23T12:00:00.000Z";

/**
 * Re-attach server-derived items_meta columns (created_at / updated_at)
 * so the INSERT row produced by `todoNodeToRows` can feed back into
 * `rowsToTodoNode`. The DB DEFAULT `now()` would do this on a real
 * INSERT; the helper emulates that for the round-trip.
 */
function reattachMetaServerCols(
  insertRow: ReturnType<typeof todoNodeToRows>["meta"],
  node: TodoNode,
): ItemsMetaRow {
  return {
    ...insertRow,
    created_at: node.createdAt,
    updated_at: node.updatedAt ?? node.createdAt,
  };
}

/**
 * Re-attach the generated `parent_item_role` column to a write-row, as
 * PG exposes it on SELECT (always 'task' for tasks_payload, 0009
 * generated stored), plus the two columns the write-row leaves out and which a
 * fresh row therefore reads back as NULL: `work_duration_minutes` (#2718) and
 * `chart_order` (#3213).
 */
function reattachPayloadGeneratedCols(
  writeRow: TasksPayloadWriteRow,
): TasksPayloadRow {
  return {
    ...writeRow,
    parent_item_role: "task",
    work_duration_minutes: null,
    chart_order: null,
  };
}

function roundtrip(node: TodoNode): TodoNode {
  const { meta, payload } = todoNodeToRows(node, TEST_USER_ID);
  return rowsToTodoNode(
    reattachMetaServerCols(meta, node),
    reattachPayloadGeneratedCols(payload),
  );
}

// ---------------------------------------------------------------------------
// 1. roundtrip across all 5 (status × type) shapes
// ---------------------------------------------------------------------------

describe("rowsToTodoNode ∘ todoNodeToRows roundtrip — 5 shapes", () => {
  it("minimal NOT_STARTED todo", () => {
    const node: TodoNode = {
      id: "task-1",
      type: "task",
      title: "alpha",
      parentId: null,
      order: 0,
      status: "NOT_STARTED",
      createdAt: "2026-05-23T10:00:00.000Z",
    };
    expect(roundtrip(node)).toEqual(roundtrip(node));
    const recovered = roundtrip(node);
    expect(recovered.id).toBe("task-1");
    expect(recovered.type).toBe("task");
    expect(recovered.status).toBe("NOT_STARTED");
    expect(recovered.parentId).toBeNull();
    expect(recovered.order).toBe(0);
  });

  it("fully populated NOT_STARTED todo — every optional field present", () => {
    const node: TodoNode = {
      id: "task-2",
      type: "task",
      title: "beta",
      parentId: "task-parent",
      order: 3,
      status: "NOT_STARTED",
      isExpanded: true,
      isDeleted: false,
      createdAt: "2026-05-23T10:00:00.000Z",
      scheduledAt: "2026-05-24T09:00:00.000Z",
      scheduledEndAt: "2026-05-24T10:00:00.000Z",
      isAllDay: false,
      content: "body text",
      color: "#ff0000",
      icon: "star",
      timeMemo: "memo",
      updatedAt: "2026-05-23T11:00:00.000Z",
      priority: 2,
      reminderEnabled: true,
      reminderOffset: 15,
    };
    const r = roundtrip(node);
    expect(r).toEqual(node);
  });

  it("DONE todo with completedAt", () => {
    const node: TodoNode = {
      id: "task-3",
      type: "task",
      title: "gamma",
      parentId: null,
      order: 1,
      status: "DONE",
      completedAt: "2026-05-23T12:00:00.000Z",
      createdAt: "2026-05-23T10:00:00.000Z",
    };
    const r = roundtrip(node);
    expect(r.status).toBe("DONE");
    expect(r.completedAt).toBe("2026-05-23T12:00:00.000Z");
  });

  it("soft-deleted todo round-trips with deletedAt", () => {
    // Replaces the retired "folder complete (soft-deleted)" case (S3 #225):
    // folders are gone, but soft-delete + restore must still round-trip.
    const node: TodoNode = {
      id: "task-5",
      type: "task",
      title: "Done bucket",
      parentId: null,
      order: 2,
      status: "DONE",
      isDeleted: true,
      deletedAt: "2026-05-23T11:00:00.000Z",
      createdAt: "2026-05-23T10:00:00.000Z",
    };
    const r = roundtrip(node);
    expect(r.type).toBe("task");
    expect(r.isDeleted).toBe(true);
    expect(r.deletedAt).toBe("2026-05-23T11:00:00.000Z");
  });
});

// ---------------------------------------------------------------------------
// 1b. life-tags S3 (#225): folder_type / original_parent_id are always NULL
//     on client-written rows, and legacy folder rows are detectable.
// ---------------------------------------------------------------------------

describe("S3 folder retirement — write shape + legacy detection", () => {
  it("todoNodeToRows writes folder_type=null and original_parent_id=null", () => {
    const node: TodoNode = {
      id: "task-s3",
      type: "task",
      title: "plain",
      parentId: "task-parent",
      order: 0,
      createdAt: "2026-07-11T10:00:00.000Z",
    };
    const { payload } = todoNodeToRows(node, TEST_USER_ID);
    expect(payload.task_type).toBe("task");
    expect(payload.folder_type).toBeNull();
    expect(payload.original_parent_id).toBeNull();
  });

  it("isLegacyFolderRow flags task_type='folder' only (NULL is a todo)", () => {
    expect(isLegacyFolderRow({ task_type: "folder" })).toBe(true);
    expect(isLegacyFolderRow({ task_type: "task" })).toBe(false);
    expect(isLegacyFolderRow({ task_type: null })).toBe(false);
  });

  it("toNodeType coerces a legacy 'folder' value to 'task'", () => {
    // Defence-in-depth: folder rows are excluded upstream, but if one reaches
    // the mapper it must not throw — it materialises as a plain todo.
    expect(toNodeType("folder")).toBe("task");
    expect(toNodeType("task")).toBe("task");
    expect(toNodeType(null)).toBe("task");
    expect(() => toNodeType("weird")).toThrow();
  });
});

// ---------------------------------------------------------------------------
// 1c. #873: the domain is two-valued, but rows written under the old three
//     values are still in the DB (the CHECK constraint was left alone).
// ---------------------------------------------------------------------------

describe("#873 two-valued status — legacy row handling", () => {
  it("toStatus folds a legacy IN_PROGRESS row into NOT_STARTED", () => {
    expect(toStatus("IN_PROGRESS")).toBe("NOT_STARTED");
    expect(toStatus("NOT_STARTED")).toBe("NOT_STARTED");
    expect(toStatus("DONE")).toBe("DONE");
    expect(toStatus(null)).toBeUndefined();
    expect(() => toStatus("weird")).toThrow();
  });

  it("a legacy IN_PROGRESS row materialises as an unfinished todo", () => {
    const meta: ItemsMetaRow = {
      id: "task-legacy",
      user_id: TEST_USER_ID,
      role: "task",
      title: "written before #873",
      is_deleted: false,
      deleted_at: null,
      created_at: "2026-08-01T10:00:00.000Z",
      updated_at: "2026-08-01T10:00:00.000Z",
    };
    const { payload } = todoNodeToRows(
      {
        id: "task-legacy",
        type: "task",
        title: "written before #873",
        parentId: null,
        order: 0,
        createdAt: "2026-08-01T10:00:00.000Z",
      },
      TEST_USER_ID,
    );
    const legacyRow = reattachPayloadGeneratedCols({
      ...payload,
      status: "IN_PROGRESS",
    });
    expect(rowsToTodoNode(meta, legacyRow).status).toBe("NOT_STARTED");
  });
});

// ---------------------------------------------------------------------------
// 2. DB-Q2 updated_at bump enforcement
// ---------------------------------------------------------------------------

describe("todoUpdatesToPatches — DB-Q2 updated_at bump", () => {
  it("metaPatch.updated_at === now when title changes (meta path)", () => {
    const { metaPatch, payloadPatch } = todoUpdatesToPatches(
      { title: "renamed" },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
    expect(metaPatch.title).toBe("renamed");
    expect(Object.keys(payloadPatch).length).toBe(0);
  });

  it("metaPatch.updated_at === now even for payload-only change (status)", () => {
    // The regression this guards: a caller that only changes a payload
    // column (e.g. status) must still bump items_meta.updated_at so
    // Cloud Sync's LWW cursor advances. The mapper centralises this.
    const { metaPatch, payloadPatch } = todoUpdatesToPatches(
      { status: "DONE" },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
    expect(Object.keys(metaPatch)).toEqual(["updated_at"]);
    expect(payloadPatch.status).toBe("DONE");
  });

  it("metaPatch.updated_at === now even for an empty update", () => {
    const { metaPatch, payloadPatch } = todoUpdatesToPatches(
      {},
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.updated_at).toBe(NOW);
    expect(Object.keys(metaPatch)).toEqual(["updated_at"]);
    expect(Object.keys(payloadPatch).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 3. parent_item_role write-row type guard (runtime fallback)
// ---------------------------------------------------------------------------

describe("parent_item_role guard — generated column excluded from write rows", () => {
  it("todoNodeToRows().payload does not own parent_item_role", () => {
    const node: TodoNode = {
      id: "task-6",
      type: "task",
      title: "x",
      parentId: null,
      order: 0,
      createdAt: "2026-05-23T10:00:00.000Z",
    };
    const { payload } = todoNodeToRows(node, TEST_USER_ID);
    expect(
      Object.prototype.hasOwnProperty.call(payload, "parent_item_role"),
    ).toBe(false);
    // Defence-in-depth: also probe via JSON serialisation in case a
    // future refactor flips the field to a non-enumerable property.
    expect(JSON.stringify(payload).includes("parent_item_role")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 4. soft-delete patch shape
// ---------------------------------------------------------------------------

describe("todoUpdatesToPatches — soft-delete shape", () => {
  it("emits is_deleted + deleted_at + updated_at on meta; empty payload", () => {
    const deletedAt = "2026-05-23T11:30:00.000Z";
    const { metaPatch, payloadPatch } = todoUpdatesToPatches(
      { isDeleted: true, deletedAt, updatedAt: NOW },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.is_deleted).toBe(true);
    expect(metaPatch.deleted_at).toBe(deletedAt);
    // DB-Q2: updated_at is set from the `now` argument, not from
    // `updates.updatedAt` (mapper owns the bump unconditionally).
    expect(metaPatch.updated_at).toBe(NOW);
    expect(Object.keys(payloadPatch).length).toBe(0);
  });

  it("restore path: is_deleted=false + deleted_at=null + updated_at bump", () => {
    const { metaPatch, payloadPatch } = todoUpdatesToPatches(
      { isDeleted: false, deletedAt: undefined },
      TEST_USER_ID,
      NOW,
    );
    expect(metaPatch.is_deleted).toBe(false);
    expect(metaPatch.deleted_at).toBeNull();
    expect(metaPatch.updated_at).toBe(NOW);
    expect(Object.keys(payloadPatch).length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 5. order ↔ sort_order rename (3 paths)
// ---------------------------------------------------------------------------

describe("order ↔ sort_order rename", () => {
  it("write: node.order=5 -> payload.sort_order=5", () => {
    const node: TodoNode = {
      id: "task-7",
      type: "task",
      title: "ord",
      parentId: null,
      order: 5,
      createdAt: "2026-05-23T10:00:00.000Z",
    };
    const { payload } = todoNodeToRows(node, TEST_USER_ID);
    expect(payload.sort_order).toBe(5);
  });

  it("read: payload.sort_order=7 -> node.order=7", () => {
    const meta: ItemsMetaRow = {
      id: "task-8",
      user_id: TEST_USER_ID,
      role: "task",
      title: "read",
      is_deleted: false,
      deleted_at: null,
      created_at: "2026-05-23T10:00:00.000Z",
      updated_at: "2026-05-23T10:00:00.000Z",
    };
    const payload: TasksPayloadRow = {
      item_id: "task-8",
      user_id: TEST_USER_ID,
      parent_item_id: null,
      parent_item_role: "task",
      task_type: "task",
      folder_type: null,
      start_at: null,
      due_at: null,
      status: null,
      is_expanded: false,
      content: null,
      work_duration_minutes: null,
      color: null,
      icon: null,
      time_memo: null,
      priority: null,
      reminder_enabled: false,
      reminder_offset: null,
      scheduled_at: null,
      scheduled_end_at: null,
      is_all_day: false,
      completed_at: null,
      original_parent_id: null,
      sort_order: 7,
      chart_order: null,
    };
    const node = rowsToTodoNode(meta, payload);
    expect(node.order).toBe(7);
  });

  it("patch: { order: 9 } -> payloadPatch.sort_order=9", () => {
    const { payloadPatch } = todoUpdatesToPatches(
      { order: 9 },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch.sort_order).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// #2718: work_duration_minutes is neither read nor written
// ---------------------------------------------------------------------------

describe("work_duration_minutes (retired by #2718)", () => {
  const meta: ItemsMetaRow = {
    id: "task-9",
    user_id: TEST_USER_ID,
    role: "task",
    title: "legacy",
    is_deleted: false,
    deleted_at: null,
    created_at: "2026-05-23T10:00:00.000Z",
    updated_at: "2026-05-23T10:00:00.000Z",
  };
  const node: TodoNode = {
    id: "task-9",
    type: "task",
    title: "legacy",
    parentId: null,
    order: 0,
    createdAt: "2026-05-23T10:00:00.000Z",
  };

  it("ignores a value a row written before #2718 still carries", () => {
    const { payload } = todoNodeToRows(node, TEST_USER_ID);
    const read = rowsToTodoNode(meta, {
      ...payload,
      parent_item_role: "task",
      work_duration_minutes: 90,
      chart_order: null,
    });
    expect(read).not.toHaveProperty("workDurationMinutes");
  });

  // Leaving the column out of the row, rather than writing NULL, is what keeps
  // an UPSERT from wiping the value an older row holds.
  it("leaves the column out of the insert row and of every patch", () => {
    const { payload } = todoNodeToRows(node, TEST_USER_ID);
    expect(payload).not.toHaveProperty("work_duration_minutes");
    const { payloadPatch } = todoUpdatesToPatches(
      { title: "renamed", content: "body", order: 2 },
      TEST_USER_ID,
      NOW,
    );
    expect(payloadPatch).not.toHaveProperty("work_duration_minutes");
  });
});

// ---------------------------------------------------------------------------
// #3213: chart_order, the todo's place on the timechart
// ---------------------------------------------------------------------------

describe("chart_order (#3213)", () => {
  const node: TodoNode = {
    id: "task-10",
    type: "task",
    title: "arranged",
    parentId: null,
    order: 0,
    createdAt: "2026-05-23T10:00:00.000Z",
    chartOrder: 4,
  };

  it("reads the number, and leaves the key off a todo never arranged", () => {
    const { meta, payload } = todoNodeToRows(node, TEST_USER_ID);
    const read = (chart_order: number | null): TodoNode =>
      rowsToTodoNode(reattachMetaServerCols(meta, node), {
        ...reattachPayloadGeneratedCols(payload),
        chart_order,
      });
    expect(read(0).chartOrder).toBe(0);
    expect(read(null)).not.toHaveProperty("chartOrder");
  });

  // syncTodoTree upserts whole rows from a tree that may be older than the
  // last arrangement: the column in the row would put the old order back.
  it("leaves the column out of the whole-row write", () => {
    const { payload } = todoNodeToRows(node, TEST_USER_ID);
    expect(payload).not.toHaveProperty("chart_order");
  });

  it("writes a number, clears on an explicit null, and skips a patch without it", () => {
    const patch = (updates: Partial<TodoNode>): object =>
      todoUpdatesToPatches(updates, TEST_USER_ID, NOW).payloadPatch;
    expect(patch({ chartOrder: 0 })).toEqual({ chart_order: 0 });
    expect(patch({ chartOrder: null })).toEqual({ chart_order: null });
    expect(patch({ order: 2 })).not.toHaveProperty("chart_order");
  });
});
