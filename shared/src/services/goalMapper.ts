import type {
  Goal,
  GoalKind,
  GoalPeriodEndDecision,
  GoalPeriodKind,
  GoalTodoLink,
} from "../types/goal";
import { goalKindOf, isGoalPeriodKey } from "../utils/goalAchievement";
import {
  ITEMS_META_COLUMNS,
  assertItemsMetaPair,
  toItemsMetaInsertRow,
  toItemsMetaPatch,
  type ItemsMetaInsertRow,
  type ItemsMetaPatchInput,
  type ItemsMetaRow,
  type ItemsMetaUpdatePatch,
} from "./itemsMeta";

/*
 * Goals (#2103) — pure mapping between the domain `Goal` and the 2-row split
 * of migration 0034: `items_meta` (role `goal`: title, soft delete, the LWW
 * cursor) + `goals_payload` (everything else). Same shape as the other role
 * mappers; SupabaseGoalsService is the I/O layer.
 *
 * `goals_payload` has no `updated_at` (db-conventions §10 DB-Q2), so every
 * UPDATE goes through `toItemsMetaPatch`, which always sets
 * `items_meta.updated_at` — a payload-only change (sort order, the hand mark,
 * the period-end answer) still moves the cursor the other devices sync on.
 *
 * `goal_todo_links` is a relation table with its own `updated_at`, like
 * `wiki_tag_connections`; its row mapping lives here too.
 *
 * Plan (SSOT): .claude/docs/vision/plans/2026-10-03-briefing-goals-redesign.md
 */

export type ItemsMetaGoalRow = ItemsMetaRow<"goal">;
export type ItemsMetaGoalInsertRow = ItemsMetaInsertRow<"goal">;

export interface GoalsPayloadRow {
  item_id: string;
  user_id: string;
  /** Both, or both NULL for a goal with no period (0047, #3123). */
  period_kind: GoalPeriodKind | null;
  period_key: string | null;
  sort_order: number;
  parent_goal_id: string | null;
  manual_achieved_at: string | null;
  period_end_decision: GoalPeriodEndDecision | null;
  decided_at: string | null;
  carried_from_goal_id: string | null;
  legacy_key: string | null;
  /** 0044 (#2366). Both or neither; absent on a row read before it. */
  start_date?: string | null;
  end_date?: string | null;
  /** 0047 (#3004 / #3123); absent on a row read before it. */
  has_timechart?: boolean;
  /** 0048 (#3213); absent on a row read before it, and on every INSERT. */
  chart_order?: number | null;
}

/** `parent_goal_role` is a generated column (0034) — never written. */
export type GoalsPayloadUpdatePatch = Partial<
  Omit<GoalsPayloadRow, "item_id" | "user_id">
>;

export const ITEMS_META_GOAL_COLUMNS = ITEMS_META_COLUMNS;

export const GOALS_PAYLOAD_COLUMNS =
  "item_id, user_id, period_kind, period_key, sort_order, parent_goal_id, " +
  "manual_achieved_at, period_end_decision, decided_at, " +
  "carried_from_goal_id, legacy_key, start_date, end_date, has_timechart, " +
  "chart_order";

export interface GoalTodoLinkRow {
  id: string;
  user_id: string;
  goal_id: string;
  todo_id: string;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
  deleted_at: string | null;
  /** 0048 (#3213); absent on a row read before it. */
  chart_order?: number | null;
}

export const GOAL_TODO_LINK_COLUMNS =
  "id, user_id, goal_id, todo_id, created_at, updated_at, is_deleted, " +
  "deleted_at, chart_order";

// ---------------------------------------------------------------------------
// Rules the DB cannot hold (0034 header: "DB で守らないこと")
// ---------------------------------------------------------------------------

/**
 * The kinds a goal's parent may be: always a longer period (#2399). A week may
 * sit under a month or directly under a year. A goal with no period (#3123)
 * may be the parent of any of the three, and is itself always at the top: its
 * days are its own, so no period can be said to hold it. Which free goal a
 * period goal may hang under (one whose days overlap) is the screen's offer,
 * not a rule the writes check.
 *
 * mcp-server/src/handlers/goalHandlers.ts holds the same table (PARENT_KINDS).
 */
export const GOAL_PARENT_KINDS: Readonly<
  Record<GoalKind, readonly GoalKind[]>
> = {
  week: ["month", "year", "free"],
  month: ["year", "free"],
  year: ["free"],
  free: [],
};

/**
 * Throw unless `key` is a valid key for `kind`. Stricter than the DB CHECK:
 * a week key must be a real Sunday (`isGoalPeriodKey`, #2102).
 */
export function assertGoalPeriod(
  label: string,
  kind: GoalPeriodKind,
  key: string,
): void {
  if (!isGoalPeriodKey(kind, key)) {
    throw new Error(`${label}: "${key}" is not a ${kind} period key`);
  }
}

/**
 * Throw unless the goal's period pair holds together: both set and a valid
 * key, or both null with both days set (0047's goals_payload_period_pair).
 */
export function assertGoalPeriodPair(
  label: string,
  kind: GoalPeriodKind | null,
  key: string | null,
  startDate: string | null | undefined,
  endDate: string | null | undefined,
): void {
  if (kind === null || key === null) {
    if (kind !== null || key !== null) {
      throw new Error(
        `${label}: period kind and period key are set together or not at all`,
      );
    }
    if (!startDate || !endDate) {
      throw new Error(
        `${label}: a goal with no period needs its first and last day`,
      );
    }
    return;
  }
  assertGoalPeriod(label, kind, key);
}

/** Throw unless a `parentKind` goal may be the parent of a `childKind` one. */
export function assertGoalParentKind(
  label: string,
  childPeriodKind: GoalPeriodKind | null,
  parentPeriodKind: GoalPeriodKind | null,
): void {
  const childKind = goalKindOf(childPeriodKind);
  const parentKind = goalKindOf(parentPeriodKind);
  const allowed = GOAL_PARENT_KINDS[childKind];
  if (!allowed.includes(parentKind)) {
    throw new Error(
      `${label}: a ${childKind} goal cannot have a ${parentKind} parent` +
        (allowed.length > 0
          ? ` (expected ${allowed.join(" or ")})`
          : " (it has no parent)"),
    );
  }
}

// ---------------------------------------------------------------------------
// SELECT: 2 rows -> Goal
// ---------------------------------------------------------------------------

export function rowsToGoal(
  meta: ItemsMetaGoalRow,
  payload: GoalsPayloadRow,
): Goal {
  assertItemsMetaPair("goalMapper", "goal", meta, payload);
  return {
    id: meta.id,
    title: meta.title,
    periodKind: payload.period_kind,
    periodKey: payload.period_key,
    sortOrder: payload.sort_order,
    parentGoalId: payload.parent_goal_id,
    manualAchievedAt: payload.manual_achieved_at,
    periodEndDecision: payload.period_end_decision,
    decidedAt: payload.decided_at,
    carriedFromGoalId: payload.carried_from_goal_id,
    legacyKey: payload.legacy_key,
    startDate: payload.start_date ?? null,
    endDate: payload.end_date ?? null,
    hasTimechart: payload.has_timechart ?? false,
    chartOrder: payload.chart_order ?? null,
    isDeleted: meta.is_deleted,
    createdAt: meta.created_at,
    updatedAt: meta.updated_at,
  };
}

export function rowToGoalTodoLink(row: GoalTodoLinkRow): GoalTodoLink {
  return {
    id: row.id,
    goalId: row.goal_id,
    todoId: row.todo_id,
    chartOrder: row.chart_order ?? null,
    isDeleted: row.is_deleted,
  };
}

// ---------------------------------------------------------------------------
// INSERT: create input -> { meta, payload }
// ---------------------------------------------------------------------------

/** What a caller supplies to create a goal. The rest starts empty. */
export interface GoalCreateInput {
  id: string;
  title: string;
  /** Both, or both null for a goal with no period (#3123). */
  periodKind: GoalPeriodKind | null;
  periodKey: string | null;
  sortOrder?: number;
  /** Always absent or null for a goal with no period. */
  parentGoalId?: string | null;
  carriedFromGoalId?: string | null;
  legacyKey?: string | null;
  /** A range of its own (#2366); both or neither, and both with no period. */
  startDate?: string | null;
  endDate?: string | null;
  /** Listed as a chart of its own (#3004). Absent, false. */
  hasTimechart?: boolean;
}

/** Throw unless the range is both-or-neither and does not run backwards. */
export function assertGoalDateRange(
  label: string,
  startDate: string | null | undefined,
  endDate: string | null | undefined,
): void {
  const start = startDate ?? null;
  const end = endDate ?? null;
  if ((start === null) !== (end === null)) {
    throw new Error(`${label}: a date range needs both a start and an end`);
  }
  if (start !== null && end !== null && end < start) {
    throw new Error(
      `${label}: the range ends (${end}) before it starts (${start})`,
    );
  }
}

export function goalCreateToRows(
  input: GoalCreateInput,
  userId: string,
): { meta: ItemsMetaGoalInsertRow; payload: GoalsPayloadRow } {
  assertGoalPeriodPair(
    "goalCreateToRows",
    input.periodKind,
    input.periodKey,
    input.startDate,
    input.endDate,
  );
  assertGoalDateRange("goalCreateToRows", input.startDate, input.endDate);
  if (input.periodKind === null && (input.parentGoalId ?? null) !== null) {
    throw new Error(
      "goalCreateToRows: a goal with no period has no goal above it",
    );
  }
  return {
    meta: toItemsMetaInsertRow({
      id: input.id,
      userId,
      role: "goal",
      title: input.title,
    }),
    payload: {
      item_id: input.id,
      user_id: userId,
      period_kind: input.periodKind,
      period_key: input.periodKey,
      sort_order: input.sortOrder ?? 0,
      parent_goal_id: input.parentGoalId ?? null,
      manual_achieved_at: null,
      period_end_decision: null,
      decided_at: null,
      carried_from_goal_id: input.carriedFromGoalId ?? null,
      legacy_key: input.legacyKey ?? null,
      has_timechart: input.hasTimechart ?? false,
      // No chart_order: a new goal has not been arranged, and the column's
      // NULL says so (#3213).
      // Only when set: a goal without a range leaves both columns NULL.
      ...(input.startDate && input.endDate
        ? { start_date: input.startDate, end_date: input.endDate }
        : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// UPDATE: Partial<Goal> -> { metaPatch, payloadPatch }
// ---------------------------------------------------------------------------

/**
 * What may change after creation. The period kind changes only when the user
 * picks another one on the goal's panel (#3123): `periodKind` and `periodKey`
 * then come as a pair, with the days and the goal above that go with them.
 * Moving a goal to the NEXT period of the same kind is still a carry-over,
 * which creates a new goal (`carriedFromGoalId`), so the history of the old
 * one stays put.
 */
export type GoalUpdates = Partial<
  Pick<
    Goal,
    | "title"
    | "periodKind"
    | "periodKey"
    | "sortOrder"
    | "parentGoalId"
    | "manualAchievedAt"
    | "periodEndDecision"
    | "startDate"
    | "endDate"
    | "hasTimechart"
    | "chartOrder"
  >
>;

/**
 * `decided_at` is not a caller field: it is stamped with `now` whenever a
 * period-end answer is set and cleared with it, which keeps the 0034 pair
 * CHECK (`goals_payload_decision_pair`) true by construction.
 */
export function goalUpdatesToPatches(
  updates: GoalUpdates,
  now: string,
): { metaPatch: ItemsMetaUpdatePatch; payloadPatch: GoalsPayloadUpdatePatch } {
  const metaFields: ItemsMetaPatchInput = {};
  if ("title" in updates) metaFields.title = updates.title;
  // DB-Q2: updated_at is set here whatever else is (or is not) patched.
  const metaPatch = toItemsMetaPatch(metaFields, now);

  // An `undefined` value means "not mentioned", never "clear": clearing is
  // an explicit null. A spread form value with an unset field must not wipe
  // the parent or the hand mark on every device.
  const payloadPatch: GoalsPayloadUpdatePatch = {};
  // The period moves as a pair (0047's CHECK). Going to no period needs the
  // days in the same write, since the mapper cannot see the row's: the CHECK
  // would refuse the row left without them.
  if (updates.periodKind !== undefined || updates.periodKey !== undefined) {
    if (updates.periodKind === undefined || updates.periodKey === undefined) {
      throw new Error(
        "goalUpdatesToPatches: period kind and period key change together",
      );
    }
    assertGoalPeriodPair(
      "goalUpdatesToPatches",
      updates.periodKind,
      updates.periodKey,
      updates.startDate,
      updates.endDate,
    );
    payloadPatch.period_kind = updates.periodKind;
    payloadPatch.period_key = updates.periodKey;
    if (updates.periodKind === null) {
      if (updates.parentGoalId) {
        throw new Error(
          "goalUpdatesToPatches: a goal with no period has no goal above it",
        );
      }
      // Not mentioned still means none: a goal with no period is at the top.
      payloadPatch.parent_goal_id = null;
    }
  }
  if (updates.sortOrder !== undefined)
    payloadPatch.sort_order = updates.sortOrder;
  if (updates.parentGoalId !== undefined && updates.periodKind !== null)
    payloadPatch.parent_goal_id = updates.parentGoalId;
  if (updates.hasTimechart !== undefined)
    payloadPatch.has_timechart = updates.hasTimechart;
  if (updates.chartOrder !== undefined)
    payloadPatch.chart_order = updates.chartOrder;
  if (updates.manualAchievedAt !== undefined)
    payloadPatch.manual_achieved_at = updates.manualAchievedAt;
  // The range moves as a pair (0044's CHECK): one end alone is refused.
  if (updates.startDate !== undefined || updates.endDate !== undefined) {
    assertGoalDateRange(
      "goalUpdatesToPatches",
      updates.startDate,
      updates.endDate,
    );
    payloadPatch.start_date = updates.startDate ?? null;
    payloadPatch.end_date = updates.endDate ?? null;
  }
  if (updates.periodEndDecision !== undefined) {
    const decision = updates.periodEndDecision;
    payloadPatch.period_end_decision = decision;
    payloadPatch.decided_at = decision === null ? null : now;
  }
  return { metaPatch, payloadPatch };
}
