import type { Goal, GoalKind, GoalPeriodKind } from "../../types/goal";
import { goalKindOf, goalPeriodKey } from "../../utils/goalAchievement";
import { GOAL_PARENT_KINDS } from "../../services/goalMapper";
import { goalDaySpan, goalPeriodBounds } from "./buildGoalTreeModel";

/*
 * Changing a goal's kind on its panel (#3123): none (a free period), year,
 * month or week. Pure, so the panel's choice, the write and its undo come from
 * one place and are tested without a screen.
 *
 * The change is ONE update holding every field it moves, and its undo is the
 * same five fields as they were: 0047's CHECKs see the row after each UPDATE,
 * so a goal written to no period without its days, or with its parent still
 * on, would be refused half-way.
 *
 *   - To no period: the days the goal covers now (its own, else its period's)
 *     become its own, and the goal above is taken off — a goal with no period
 *     is always at the top.
 *   - To a year, month or week: the period holding the goal's first day, and
 *     the goal's own days are cleared, so it covers that whole period. The
 *     goal above stays when it may still hold the new kind and its days still
 *     meet the new period's; otherwise it is taken off.
 *
 * A kind its child goals could not sit under is not offered: a month under a
 * goal turned into a month or a week would break the rule the writes check
 * (GOAL_PARENT_KINDS). The choice says which child kind is in the way.
 */

/** The fields a kind change writes, all five every time. */
export interface GoalPeriodFields {
  periodKind: GoalPeriodKind | null;
  periodKey: string | null;
  startDate: string | null;
  endDate: string | null;
  parentGoalId: string | null;
}

/** The kinds in the order the panel offers them. */
export const GOAL_KIND_CHOICES: readonly GoalKind[] = [
  "free",
  "year",
  "month",
  "week",
];

const LONGEST_FIRST: Readonly<Record<GoalKind, number>> = {
  free: 0,
  year: 1,
  month: 2,
  week: 3,
};

export interface GoalKindChoice {
  kind: GoalKind;
  /** The goal's kind now. */
  current: boolean;
  /**
   * The longest kind among the child goals that could not sit under this
   * kind; null when the kind may be picked.
   */
  blockedBy: GoalKind | null;
}

/** The goal's five fields as they are: what an undo writes back. */
export function goalPeriodFields(goal: Goal): GoalPeriodFields {
  return {
    periodKind: goal.periodKind,
    periodKey: goal.periodKey,
    startDate: goal.startDate ?? null,
    endDate: goal.endDate ?? null,
    parentGoalId: goal.parentGoalId,
  };
}

function liveChildren(goal: Goal, goals: readonly Goal[]): Goal[] {
  return goals.filter((g) => !g.isDeleted && g.parentGoalId === goal.id);
}

/** Each kind the panel offers, with whether it may be picked and why not. */
export function goalKindChoices(
  goal: Goal,
  goals: readonly Goal[],
): GoalKindChoice[] {
  const childKinds = liveChildren(goal, goals).map((g) =>
    goalKindOf(g.periodKind),
  );
  const currentKind = goalKindOf(goal.periodKind);
  return GOAL_KIND_CHOICES.map((kind) => {
    const blocking = childKinds
      .filter((child) => !GOAL_PARENT_KINDS[child].includes(kind))
      .sort((a, b) => LONGEST_FIRST[a] - LONGEST_FIRST[b]);
    return {
      kind,
      current: kind === currentKind,
      blockedBy: blocking[0] ?? null,
    };
  });
}

/**
 * The update that turns `goal` into a `next` goal, and the one that undoes
 * it; null when nothing would change or the kind may not be picked.
 */
export function goalPeriodChange(
  goal: Goal,
  goals: readonly Goal[],
  next: GoalKind,
): { before: GoalPeriodFields; after: GoalPeriodFields } | null {
  const choice = goalKindChoices(goal, goals).find((c) => c.kind === next);
  if (!choice || choice.current || choice.blockedBy !== null) return null;
  const span = goalDaySpan(goal);
  if (!span) return null;
  const before = goalPeriodFields(goal);

  if (next === "free") {
    return {
      before,
      after: {
        periodKind: null,
        periodKey: null,
        startDate: span.start,
        endDate: span.end,
        parentGoalId: null,
      },
    };
  }

  const periodKey = goalPeriodKey(next, span.start);
  const bounds = goalPeriodBounds(next, periodKey);
  const parent =
    goal.parentGoalId === null
      ? undefined
      : goals.find((g) => g.id === goal.parentGoalId && !g.isDeleted);
  const parentSpan = parent ? goalDaySpan(parent) : null;
  const parentFits =
    parent !== undefined &&
    parentSpan !== null &&
    GOAL_PARENT_KINDS[next].includes(goalKindOf(parent.periodKind)) &&
    parentSpan.start <= bounds.end &&
    bounds.start <= parentSpan.end;
  return {
    before,
    after: {
      periodKind: next,
      periodKey,
      startDate: null,
      endDate: null,
      parentGoalId: parentFits ? parent.id : null,
    },
  };
}
