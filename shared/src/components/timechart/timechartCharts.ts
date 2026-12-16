import type { Goal, GoalKind, GoalTodoLink } from "../../types/goal";
import type { TodoNode } from "../../types/todoTree";
import { goalKindOf } from "../../utils/goalAchievement";
import { compareGoals } from "../goalTree/buildGoalTreeModel";
import { timechartGoalSpan, timechartGoalSubtree } from "./buildTimechartRows";
import { dayNumber, type TimechartScale } from "./timechartScale";

/*
 * The list of timecharts (#3004): the cards the Timechart tab opens on, and
 * how a chart opens.
 *
 * Two kinds of chart. "All" is every goal and todo, as the tab drew before
 * #3004; it is not stored and is always first. A goal's chart is that goal
 * and the goals and todos under it; a goal is listed as one when it carries
 * the mark `hasTimechart` (0047). Opening a goal's chart from its row or its
 * details does not list it.
 *
 * A card says the chart's days, how many goals and todos it holds, how many
 * of those todos are done, and where today falls in its days. A goal's chart
 * opens on the scale that fits its length, on today when today is inside it
 * and on its first day otherwise.
 *
 * Pure: no React, no clock (the host passes `todayKey`), no I/O.
 */

/** Which chart is open: everything, or one goal's. */
export type TimechartChart = { kind: "all" } | { kind: "goal"; goalId: string };

export interface TimechartCard {
  /** Null for the "all" card. */
  goalId: string | null;
  title: string;
  /** Null for the "all" card. */
  kind: GoalKind | null;
  /** First and last day, both inclusive; null when there is no goal at all. */
  start: string | null;
  end: string | null;
  goalCount: number;
  todoCount: number;
  todoDone: number;
  /**
   * Today's place in the days, as a percent of them (the middle of today);
   * null when today is outside them or there are none.
   */
  todayPct: number | null;
}

export interface TimechartCards {
  all: TimechartCard;
  /** The listed goals, the earliest first day first. */
  goals: TimechartCard[];
}

export interface BuildTimechartCardsInput {
  goals: readonly Goal[];
  links: readonly Pick<GoalTodoLink, "goalId" | "todoId" | "isDeleted">[];
  todos: readonly TodoNode[];
  todayKey: string;
  /** The "all" card's title, already translated. */
  allTitle: string;
  untitled: string;
}

function todayPctOf(
  start: string,
  end: string,
  todayKey: string,
): number | null {
  const first = dayNumber(start);
  const days = dayNumber(end) - first + 1;
  const offset = dayNumber(todayKey) - first;
  if (days <= 0 || offset < 0 || offset >= days) return null;
  return ((offset + 0.5) / days) * 100;
}

export function buildTimechartCards({
  goals,
  links,
  todos,
  todayKey,
  allTitle,
  untitled,
}: BuildTimechartCardsInput): TimechartCards {
  const liveGoals = goals.filter((g) => !g.isDeleted);
  const liveTodos = todos.filter((t) => !t.isDeleted);
  const doneById = new Map(liveTodos.map((t) => [t.id, t.status === "DONE"]));
  const spans = new Map(
    liveGoals.map((g) => [g.id, timechartGoalSpan(g)] as const),
  );

  let allStart: string | null = null;
  let allEnd: string | null = null;
  for (const span of spans.values()) {
    if (!span) continue;
    if (allStart === null || span.start < allStart) allStart = span.start;
    if (allEnd === null || span.end > allEnd) allEnd = span.end;
  }
  const all: TimechartCard = {
    goalId: null,
    title: allTitle,
    kind: null,
    start: allStart,
    end: allEnd,
    goalCount: liveGoals.length,
    todoCount: liveTodos.length,
    todoDone: liveTodos.filter((t) => t.status === "DONE").length,
    todayPct:
      allStart !== null && allEnd !== null
        ? todayPctOf(allStart, allEnd, todayKey)
        : null,
  };

  const card = (goal: Goal): TimechartCard => {
    const span = spans.get(goal.id) ?? null;
    const subtree = timechartGoalSubtree(liveGoals, goal.id);
    // A todo linked to two goals of the chart is one todo.
    const todoIds = new Set<string>();
    for (const link of links) {
      if (link.isDeleted || !subtree.has(link.goalId)) continue;
      if (doneById.has(link.todoId)) todoIds.add(link.todoId);
    }
    let done = 0;
    for (const id of todoIds) if (doneById.get(id)) done += 1;
    return {
      goalId: goal.id,
      title: goal.title || untitled,
      kind: goalKindOf(goal.periodKind),
      start: span?.start ?? null,
      end: span?.end ?? null,
      goalCount: subtree.size,
      todoCount: todoIds.size,
      todoDone: done,
      todayPct: span ? todayPctOf(span.start, span.end, todayKey) : null,
    };
  };

  const listed = liveGoals
    .filter((g) => g.hasTimechart === true)
    .sort((a, b) => {
      const sa = spans.get(a.id)?.start ?? "";
      const sb = spans.get(b.id)?.start ?? "";
      return (sa === sb ? 0 : sa < sb ? -1 : 1) || compareGoals(a, b);
    });
  return { all, goals: listed.map(card) };
}

/** Where a chart opens: its scale, and the day the range is laid around. */
export interface TimechartOpening {
  scale: TimechartScale;
  /** Null to follow today, as the "all" chart and the 今日 button do. */
  anchorKey: string | null;
}

/** A goal longer than this many days opens on the year scale. */
export const TIMECHART_OPEN_YEAR_AFTER_DAYS = 120;
/** A goal longer than this many days (and not a year's) opens on the month. */
export const TIMECHART_OPEN_MONTH_AFTER_DAYS = 35;

/**
 * How a chart opens (the prototype's rule): the "all" chart on the month
 * around today; a goal's on the year scale past 120 days, the month past 35
 * and the week otherwise, counted from its first day to its last. When today
 * is outside the goal's days, the range is laid around its first day.
 */
export function timechartOpening(
  goal: Goal | null,
  todayKey: string,
): TimechartOpening {
  const span = goal ? timechartGoalSpan(goal) : null;
  if (!span) return { scale: "month", anchorKey: null };
  const length = dayNumber(span.end) - dayNumber(span.start);
  const scale: TimechartScale =
    length > TIMECHART_OPEN_YEAR_AFTER_DAYS
      ? "year"
      : length > TIMECHART_OPEN_MONTH_AFTER_DAYS
        ? "month"
        : "week";
  const inside = span.start <= todayKey && todayKey <= span.end;
  return { scale, anchorKey: inside ? null : span.start };
}
