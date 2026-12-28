import type { TodoNode, TodoNodeType, TodoStatus } from "../types/todoTree";
import {
  ITEMS_META_COLUMNS,
  assertItemsMetaPair,
  toItemsMetaInsertRow,
  toItemsMetaPatch,
  type ItemsMetaRow,
  type ItemsMetaInsertRow,
  type ItemsMetaUpdatePatch,
  type ItemsMetaPatchInput,
} from "./itemsMeta";

/*
 * Pure TodoNode <-> 2-row (items_meta + tasks_payload) mappers (DU-B-2).
 *
 * Historical context: DU-A migrated the legacy `public.todos` single-table
 * shape (0003) into the unified items_meta (role discriminator) +
 * tasks_payload (per-role business columns) split (0008). The 0009
 * migration further hardens parent_item_id with a composite FK that
 * blocks cross-role parenting at the DB layer.
 *
 * What this module owns:
 *   - The `tasks_payload` shape for SELECTs (`TasksPayloadRow`) and its
 *     WRITE shape (no `parent_item_role` — it is a generated stored
 *     column the client cannot supply).
 *   - SELECT column lists for items_meta (role=todo) + tasks_payload.
 *   - `rowsToTodoNode` / `todoNodeToRows` (INSERT) / `todoUpdatesToPatches`
 *     (UPDATE). All pure: zero `new Date()`, zero Supabase, zero I/O.
 *
 * What this module does NOT own:
 *   - The `items_meta` row / insert / patch shapes and their SELECT column
 *     list. They are role-independent and live in `itemsMeta.ts` — keeping
 *     them here made the other 4 role mappers import a shared type from the
 *     Todos module, which reads as a dependency that does not exist
 *     (#670 C3 PR 2).
 *   - The orphan-cleanup `try/catch` after a failed payload INSERT
 *     (R2 → DU-B-3 SupabaseTodosService.createTodo).
 *   - The descendants-first hard-delete order for permanentDelete (Tauri
 *     parity now that the composite FK is `ON DELETE NO ACTION`, v3-rev2).
 *   - The `items_meta.updated_at = now()` bump call itself — but this
 *     module's `todoUpdatesToPatches` ALWAYS emits the bump into
 *     `metaPatch.updated_at` regardless of which payload columns changed,
 *     so SupabaseTodosService cannot accidentally forget it (DB-Q2 / R3).
 *
 * Carries NO `@supabase/supabase-js` dependency: the roundtrip harness
 * runs under plain Node ESM. The 0008 + 0009 migrations are the SSOT for
 * column types and nullability — keep this file in lockstep with them.
 */

// ---------------------------------------------------------------------------
// 1. Row shapes (matches 0008 + 0009 schema verbatim)
// ---------------------------------------------------------------------------

/**
 * Row shape of `public.tasks_payload`. `parent_item_role` is a generated
 * STORED column (`generated always as ('task')`); it is readable via
 * SELECT but PG rejects it from INSERT/UPDATE statements (SQLSTATE
 * 42601). The WRITE type below strips it.
 */
export interface TasksPayloadRow {
  item_id: string;
  user_id: string;
  parent_item_id: string | null;
  /** Generated stored column — SELECT-only. */
  parent_item_role: "task";
  task_type: "folder" | "task" | null;
  folder_type: "normal" | "complete" | null;
  start_at: string | null;
  due_at: string | null;
  /**
   * The retired "IN_PROGRESS" stays in the row type for the same reason
   * `task_type` keeps "folder": the CHECK constraint still accepts it and rows
   * written before #873 still carry it. `toStatus` folds it into NOT_STARTED.
   */
  status: TodoStatus | "IN_PROGRESS" | null;
  is_expanded: boolean;
  content: string | null;
  /**
   * Legacy column, retired with Todo work time (#2718). The column stays in the
   * table and in the SELECT, but nothing reads it and no write carries it, so
   * values written before #2718 are left where they are.
   */
  work_duration_minutes: number | null;
  color: string | null;
  icon: string | null;
  time_memo: string | null;
  priority: 1 | 2 | 3 | 4 | null;
  reminder_enabled: boolean;
  reminder_offset: number | null;
  scheduled_at: string | null;
  scheduled_end_at: string | null;
  is_all_day: boolean;
  completed_at: string | null;
  original_parent_id: string | null;
  sort_order: number;
  /** 0048 (#3213). Written by an UPDATE alone — see `TasksPayloadWriteRow`. */
  chart_order: number | null;
}

/**
 * Writable subset for INSERT/UPDATE on tasks_payload. `parent_item_role`
 * is a generated stored column and PG rejects any client-supplied value
 * for it — keep it OFF the write type by construction (type-level guard,
 * not runtime check). DU-B-3 callers should not be able to even type
 * the field.
 *
 * `chart_order` is off it too (#3213): syncTodoTree upserts whole rows built
 * from the todo tree, and a node that does not carry the order would put every
 * hand-arranged todo back to NULL. A column the upsert does not name is left
 * as it is.
 */
export type TasksPayloadWriteRow = Omit<
  TasksPayloadRow,
  "parent_item_role" | "work_duration_minutes" | "chart_order"
>;

/** UPDATE patch for tasks_payload. `item_id` / `user_id` /
 * `parent_item_role` are never patched. */
export type TasksPayloadUpdatePatch = Partial<
  Omit<
    TasksPayloadRow,
    "item_id" | "user_id" | "parent_item_role" | "work_duration_minutes"
  >
>;

// ---------------------------------------------------------------------------
// 2. SELECT column lists (literal strings to keep query intent reviewable)
// ---------------------------------------------------------------------------

/** Role-scoped alias of `ITEMS_META_COLUMNS` for Todos call sites. */
export const ITEMS_META_TASK_COLUMNS = ITEMS_META_COLUMNS;

/**
 * SELECT column list for `tasks_payload`. Includes `parent_item_role`
 * (the generated column) so callers can verify the FK invariant if
 * they want; INSERT/UPDATE paths must not include it (use
 * `TasksPayloadWriteRow`).
 */
export const TASKS_PAYLOAD_COLUMNS =
  "item_id, user_id, parent_item_id, parent_item_role, task_type, " +
  "folder_type, start_at, due_at, status, is_expanded, content, " +
  "work_duration_minutes, color, icon, time_memo, priority, " +
  "reminder_enabled, reminder_offset, scheduled_at, scheduled_end_at, " +
  "is_all_day, completed_at, original_parent_id, sort_order, chart_order";

// ---------------------------------------------------------------------------
// 3. Runtime validators (defence-in-depth; CHECK constraints already enforce
//    these at the DB layer, but a corrupt/legacy row should fail loud).
// ---------------------------------------------------------------------------

// NODE_TYPES still includes the legacy "folder" value: the DB column keeps
// it (rollback), and a folder row must be *recognisable* (isLegacyFolderRow)
// even though it can no longer be materialised as a distinct TodoNodeType.
const NODE_TYPES: ReadonlySet<string> = new Set(["folder", "task"]);
const TODO_STATUSES: ReadonlySet<string> = new Set(["NOT_STARTED", "DONE"]);
const PRIORITIES: ReadonlySet<number> = new Set([1, 2, 3, 4]);

/**
 * Narrow a DB `task_type` value to the `TodoNodeType` union.
 *
 * life-tags S3 (#225): TodoNodeType is now single-valued ("task"). The DB column
 * still carries a legacy "folder" value for rows created before the
 * retirement; those rows are excluded upstream by the fetch filter
 * (`isLegacyFolderRow` / SupabaseDataService.fetchTodoTree), so this narrower
 * normally only ever sees "task" | null. A stray "folder" that reaches here
 * is coerced to "task" (defence-in-depth — it has already been filtered out
 * of every UI-facing fetch). A genuinely unknown value still throws.
 */
export function toNodeType(value: string | null): TodoNodeType {
  if (value === null) return "task"; // legacy / unset → todo
  if (NODE_TYPES.has(value)) return "task"; // "task" | legacy "folder" → todo
  throw new Error(
    `tasks_payload: invalid task_type "${value}" (expected folder|todo)`,
  );
}

/**
 * True when a tasks_payload row is a legacy folder (task_type = 'folder').
 * life-tags S3 retired the folder node type, but prod still has a handful of
 * such rows (active + soft-deleted) until the user runs the data migration.
 * The fetch paths use this to exclude them from the materialised TodoNode set
 * so they never surface as phantom nodes. A NULL task_type is NOT a folder
 * (legacy / unset rows default to a plain todo).
 */
export function isLegacyFolderRow(
  payload: Pick<TasksPayloadRow, "task_type">,
): boolean {
  return payload.task_type === "folder";
}

/**
 * Narrow a DB `status` value to the `TodoStatus` union.
 *
 * #873 (D-20260815-materials-1 = B): the domain dropped IN_PROGRESS, but the
 * CHECK constraint still accepts it and rows written before the change still
 * carry it. Those fold into NOT_STARTED here — a todo that was mid-flight is
 * simply not done — the same defence-in-depth shape `toNodeType` uses for the
 * legacy "folder". The value is only rewritten in the DB when the user next
 * touches that todo's status, so no data migration is required.
 */
export function toStatus(value: string | null): TodoStatus | undefined {
  if (value === null) return undefined;
  if (TODO_STATUSES.has(value)) return value as TodoStatus;
  if (value === "IN_PROGRESS") return "NOT_STARTED"; // legacy 3-value row
  throw new Error(
    `tasks_payload: invalid status "${value}" (expected NOT_STARTED|DONE)`,
  );
}

export function toPriority(value: number | null): 1 | 2 | 3 | 4 | null {
  if (value === null) return null;
  if (PRIORITIES.has(value)) return value as 1 | 2 | 3 | 4;
  throw new Error(`tasks_payload: invalid priority ${value} (expected 1..4)`);
}

// ---------------------------------------------------------------------------
// 4. SELECT: 2 rows -> TodoNode
// ---------------------------------------------------------------------------

/**
 * Materialise a domain TodoNode from one items_meta row (role='task') +
 * its matching tasks_payload row. Optional fields are only set when the
 * underlying column is non-null so `todoNodeToRows ∘ rowsToTodoNode`
 * round-trips without manufacturing `undefined`-vs-absent differences.
 * NOT-NULL columns (is_expanded / is_deleted / is_all_day /
 * reminder_enabled) are always materialised.
 *
 * Naming mapping (TS camelCase <-> DB snake_case + 2-table split):
 *   meta.title           <- title
 *   meta.is_deleted      <- isDeleted
 *   meta.deleted_at      <- deletedAt
 *   meta.created_at      <- createdAt
 *   meta.updated_at      <- updatedAt
 *   payload.parent_item_id <- parentId
 *   payload.task_type    <- type             (S3: only 'task' now; legacy
 *                                             'folder' rows are excluded
 *                                             upstream — see isLegacyFolderRow)
 *   payload.sort_order   <- order            (DU-A m1 rename)
 *   payload.is_expanded  <- isExpanded
 *   payload.is_all_day   <- isAllDay
 *   payload.reminder_enabled <- reminderEnabled
 *   payload.reminder_offset  <- reminderOffset
 *   payload.scheduled_at     <- scheduledAt
 *   payload.scheduled_end_at <- scheduledEndAt
 *   payload.completed_at     <- completedAt
 *   payload.work_duration_minutes — ignored on read (#2718)
 *   payload.time_memo        <- timeMemo
 *   payload.chart_order      <- chartOrder   (#3213; UPDATE only, never in
 *                                             `todoNodeToRows`)
 *   payload.{content,color,icon,priority,status} pass-through
 *   payload.{start_at,due_at}  — NOT YET surfaced (no TodoNode field;
 *     reserved for future scheduling work, written as NULL by
 *     `todoNodeToRows`).
 */
export function rowsToTodoNode(
  meta: ItemsMetaRow,
  payload: TasksPayloadRow,
): TodoNode {
  assertItemsMetaPair("todoMapper", "task", meta, payload);

  const node: TodoNode = {
    id: meta.id,
    type: toNodeType(payload.task_type),
    title: meta.title,
    parentId: payload.parent_item_id,
    order: payload.sort_order,
    createdAt: meta.created_at,
  };

  const status = toStatus(payload.status);
  if (status !== undefined) node.status = status;
  node.isExpanded = payload.is_expanded;
  node.isDeleted = meta.is_deleted;
  if (meta.deleted_at !== null) node.deletedAt = meta.deleted_at;
  if (payload.completed_at !== null) node.completedAt = payload.completed_at;
  // items_meta.updated_at is NOT NULL — always surface it.
  node.updatedAt = meta.updated_at;
  if (payload.scheduled_at !== null) node.scheduledAt = payload.scheduled_at;
  if (payload.scheduled_end_at !== null)
    node.scheduledEndAt = payload.scheduled_end_at;
  node.isAllDay = payload.is_all_day;
  if (payload.content !== null) node.content = payload.content;
  if (payload.color !== null) node.color = payload.color;
  if (payload.icon !== null) node.icon = payload.icon;
  if (payload.time_memo !== null) node.timeMemo = payload.time_memo;
  node.priority = toPriority(payload.priority);
  node.reminderEnabled = payload.reminder_enabled;
  if (payload.reminder_offset !== null)
    node.reminderOffset = payload.reminder_offset;
  if (payload.chart_order !== null) node.chartOrder = payload.chart_order;

  return node;
}

// ---------------------------------------------------------------------------
// 5. INSERT: TodoNode -> { meta, payload }
// ---------------------------------------------------------------------------

/**
 * Project a TodoNode into the 2 INSERT rows. `created_at` /
 * `updated_at` are deliberately NOT included on the meta row — let the
 * column DEFAULT `now()` handle the first write (DB-Q2 only applies on
 * UPDATE). The payload row excludes `parent_item_role` by type
 * construction (generated stored column).
 *
 * DU-B-3 callers must INSERT items_meta first, then tasks_payload (FK
 * `tasks_payload.item_id -> items_meta.id` enforces this order). If the
 * payload INSERT fails, the caller must hard-delete the orphan
 * items_meta row (R2 Recovery Playbook — v2 改訂: NOT soft-delete, to
 * avoid polluting other devices' TrashView with a same-session ghost).
 */
export function todoNodeToRows(
  node: TodoNode,
  userId: string,
): { meta: ItemsMetaInsertRow; payload: TasksPayloadWriteRow } {
  const meta: ItemsMetaInsertRow = toItemsMetaInsertRow({
    id: node.id,
    userId,
    role: "task",
    title: node.title,
    isDeleted: node.isDeleted,
    deletedAt: node.deletedAt,
  });

  const payload: TasksPayloadWriteRow = {
    item_id: node.id,
    user_id: userId,
    parent_item_id: node.parentId,
    // S3: TodoNodeType is single-valued, so task_type is always 'task' and
    // folder_type is always NULL for client-written rows. The columns
    // survive for rollback / legacy-row detection only.
    task_type: node.type,
    folder_type: null,
    // start_at / due_at have no TodoNode field yet — write NULL so an
    // UPSERT fully specifies the row without clobbering future data.
    start_at: null,
    due_at: null,
    status: node.status ?? null,
    is_expanded: node.isExpanded ?? false,
    content: node.content ?? null,
    color: node.color ?? null,
    icon: node.icon ?? null,
    time_memo: node.timeMemo ?? null,
    priority: node.priority ?? null,
    reminder_enabled: node.reminderEnabled ?? false,
    reminder_offset: node.reminderOffset ?? null,
    scheduled_at: node.scheduledAt ?? null,
    scheduled_end_at: node.scheduledEndAt ?? null,
    is_all_day: node.isAllDay ?? false,
    completed_at: node.completedAt ?? null,
    original_parent_id: null,
    sort_order: node.order,
  };

  return { meta, payload };
}

// ---------------------------------------------------------------------------
// 6. UPDATE: Partial<TodoNode> -> { metaPatch, payloadPatch }
// ---------------------------------------------------------------------------

/**
 * Build snake_case PATCH objects for items_meta + tasks_payload from a
 * partial TodoNode update. Only keys explicitly present on `updates`
 * are emitted so a partial UPDATE never clobbers untouched columns.
 *
 * DB-Q2 contract — `metaPatch.updated_at = now` is ALWAYS set,
 * regardless of which payload columns the caller changed. Reason: Sync
 * uses `items_meta.updated_at` as its LWW cursor, and tasks_payload has
 * no own `updated_at` column (single-owner via the 1:1 FK). If a caller
 * patches only payload columns and forgets to bump meta, other devices
 * will never pull the change. Centralising the bump here makes "forgot
 * to bump" structurally impossible — see `todoMapper.test.ts` for the
 * regression case.
 *
 * `now` is injected (not `new Date().toISOString()`) so:
 *   - the mapper stays pure / side-effect-free (testability);
 *   - SupabaseTodosService can supply a single consistent timestamp for
 *     a batch operation.
 */
export function todoUpdatesToPatches(
  updates: Partial<TodoNode>,
  userId: string,
  now: string,
): { metaPatch: ItemsMetaUpdatePatch; payloadPatch: TasksPayloadUpdatePatch } {
  // -- meta side --
  // DB-Q2's `updated_at` bump lives in `toItemsMetaPatch` (#890) — one
  // implementation for all five roles. Presence is forwarded key by key so a
  // partial UPDATE still touches only the columns the caller named.
  const metaFields: ItemsMetaPatchInput = {};
  if ("title" in updates) metaFields.title = updates.title;
  if ("isDeleted" in updates) metaFields.isDeleted = updates.isDeleted;
  if ("deletedAt" in updates) metaFields.deletedAt = updates.deletedAt;
  const metaPatch: ItemsMetaUpdatePatch = toItemsMetaPatch(metaFields, now);

  // -- payload side --
  const payloadPatch: TasksPayloadUpdatePatch = {};
  // `userId` is currently only used if the caller updates row identity
  // (it never does on this code path) — keep the parameter in the
  // signature for future symmetry with `todoNodeToRows` and to make the
  // mapper self-documenting about *whose* update it is.
  void userId;

  if ("type" in updates && updates.type !== undefined)
    payloadPatch.task_type = updates.type;
  if ("parentId" in updates)
    payloadPatch.parent_item_id = updates.parentId ?? null;
  if ("order" in updates && updates.order !== undefined)
    payloadPatch.sort_order = updates.order;
  if ("status" in updates) payloadPatch.status = updates.status ?? null;
  if ("isExpanded" in updates)
    payloadPatch.is_expanded = updates.isExpanded ?? false;
  if ("completedAt" in updates)
    payloadPatch.completed_at = updates.completedAt ?? null;
  if ("scheduledAt" in updates)
    payloadPatch.scheduled_at = updates.scheduledAt ?? null;
  if ("scheduledEndAt" in updates)
    payloadPatch.scheduled_end_at = updates.scheduledEndAt ?? null;
  if ("isAllDay" in updates)
    payloadPatch.is_all_day = updates.isAllDay ?? false;
  if ("content" in updates) payloadPatch.content = updates.content ?? null;
  if ("color" in updates) payloadPatch.color = updates.color ?? null;
  if ("icon" in updates) payloadPatch.icon = updates.icon ?? null;
  if ("timeMemo" in updates) payloadPatch.time_memo = updates.timeMemo ?? null;
  // S3: folderType / originalParentId are no longer TodoNode fields, so no
  // update path emits folder_type / original_parent_id patches.
  if ("priority" in updates) payloadPatch.priority = updates.priority ?? null;
  if ("reminderEnabled" in updates)
    payloadPatch.reminder_enabled = updates.reminderEnabled ?? false;
  if ("reminderOffset" in updates)
    payloadPatch.reminder_offset = updates.reminderOffset ?? null;
  if ("chartOrder" in updates)
    payloadPatch.chart_order = updates.chartOrder ?? null;

  return { metaPatch, payloadPatch };
}
