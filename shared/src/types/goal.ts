/*
 * Goals linked to Todos (#2101 / #2102) — the domain shape of one goal.
 *
 * Storage is the 2-row split (0034): `items_meta` (role `goal`) holds the
 * title, the soft delete and the LWW cursor; `goals_payload` holds the rest.
 * The DataService and its mapper come with a later Issue (plan Step 3); this
 * file only fixes the vocabulary the pure helpers in
 * `utils/goalAchievement.ts` and the MCP server share.
 *
 * Plan (SSOT): .claude/docs/vision/plans/2026-10-03-briefing-goals-redesign.md
 */

/** year → `YYYY`, month → `YYYY-MM`, week → the week's Sunday `YYYY-MM-DD`. */
export type GoalPeriodKind = "year" | "month" | "week";

/**
 * A goal's kind as the screens name it: its period's, or `free` for a goal
 * with no period, only days of its own (#3123). The DB holds `free` as a NULL
 * period kind; `goalKindOf` maps one to the other.
 */
export type GoalKind = GoalPeriodKind | "free";

/** The answer to the end-of-period review. `achieved` overrides the links. */
export type GoalPeriodEndDecision = "carried" | "dropped" | "achieved";

export interface Goal {
  id: string;
  title: string;
  /**
   * Both set, or both null for a goal with no period (#3123, 0047), whose
   * `startDate` and `endDate` are then always set.
   */
  periodKind: GoalPeriodKind | null;
  periodKey: string | null;
  sortOrder: number;
  /**
   * A longer period: a week's month or year, a month's year; or a goal with
   * no period over any of the three (#3123). Null at the top, and always
   * null on a goal with no period.
   */
  parentGoalId: string | null;
  /** Set by hand, and only honoured while the goal is unconnected. */
  manualAchievedAt: string | null;
  periodEndDecision: GoalPeriodEndDecision | null;
  decidedAt: string | null;
  /** The goal this one was carried over from. */
  carriedFromGoalId: string | null;
  /** The `note-goals` section it was migrated from, so it moves only once. */
  legacyKey: string | null;
  /**
   * A date range set by hand (#2366, 0044), both `YYYY-MM-DD` or both null.
   * Null keeps the period's own range. Optional so the rows and fixtures
   * written before 0044 still type.
   */
  startDate?: string | null;
  endDate?: string | null;
  /**
   * The goal is listed as a chart of its own on the timechart (0047, used by
   * #3004). Optional for the same reason as the range.
   */
  hasTimechart?: boolean;
  /**
   * Its place among the goals beside it on the timechart, given by hand
   * (#3213, 0048). Null for a goal never arranged, which follows the arranged
   * ones. Read by the timechart alone; `sortOrder` orders every other list.
   */
  chartOrder?: number | null;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A goal's own range (#2366): first and last day, both `YYYY-MM-DD`. */
export interface GoalDateRange {
  startDate: string;
  endDate: string;
}

/** One goal ↔ todo edge (`goal_todo_links`). */
export interface GoalTodoLink {
  id: string;
  goalId: string;
  todoId: string;
  /**
   * The todo's place among this goal's todos on the timechart (#3213, 0048),
   * null when never arranged. On the link, since one todo can hang under
   * several goals at a different place in each.
   */
  chartOrder?: number | null;
  isDeleted: boolean;
}

/**
 * A live link seen from its todo (#3256): what the question before a
 * conversion names, and what its undo puts back.
 */
export interface TodoGoalLink {
  goalId: string;
  goalTitle: string;
  /** The goal is in Trash. Its links are left as they are, so one still counts. */
  goalInTrash: boolean;
  /** See GoalTodoLink. */
  chartOrder: number | null;
}
