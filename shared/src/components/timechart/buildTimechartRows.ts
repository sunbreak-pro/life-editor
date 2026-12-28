import type { Goal, GoalKind, GoalTodoLink } from "../../types/goal";
import type { TodoNode, TodoStatus } from "../../types/todoTree";
import {
  goalKindOf,
  judgeGoals,
  type GoalAchievement,
} from "../../utils/goalAchievement";
import { todoScheduleSlot } from "../../utils/todoCalendarChips";
import {
  compareGoals,
  goalDaySpan,
  goalProgress,
} from "../goalTree/buildGoalTreeModel";
import { overlapsRange, type TimechartRange } from "./timechartScale";

/*
 * The rows of the Schedule timechart (#3003): the goal tree with each goal's
 * linked todos under it, then the todos linked to no goal.
 *
 * Achievement is `judgeGoals` over every live goal, todo and link — the rule
 * the Briefing papers and the MCP tools share — so a bar's colour never
 * disagrees with the papers' 達成 mark.
 *
 * What is drawn is narrower than what is judged: the goals whose period
 * shares a day with the shown range, plus their ancestors so a week is still
 * drawn under its month. A goal outside the range is not a row at all, which
 * is what keeps a long history from turning into hundreds of empty rows. A
 * goal with no period (#3123) is drawn over its own days, above the years.
 *
 * A goal's own chart (#3004, `rootGoalId`) draws that goal and every goal and
 * todo under it, whatever the shown range, and no todo linked to no goal: the
 * chart is about that goal, so paging the axis must not take its rows away.
 *
 * Goals under one parent (and the top ones) follow `sort` (#3005): the
 * standard order, the most progress first, or by name. A tie keeps the
 * standard order, so a sort never shuffles goals it cannot tell apart.
 *
 * The order given by hand (#3213, `chartOrder`) comes before all of the
 * standard order: the arranged rows first, by their number, then the others as
 * they always were. Goals under one parent, one goal's todos, and the todos
 * linked to no goal are each arranged on their own (`timechartReorder`).
 *
 * Pure: no React, no clock (the host passes `todayKey`), no I/O.
 */

/**
 * How a goal's bar is drawn: `now` its period holds today, `future` it starts
 * later, `late` it ended without being achieved, `done` achieved.
 */
export type TimechartBarState = "now" | "future" | "late" | "done";

/**
 * How a todo's mark is drawn. `undated` has no day, so it gets the
 * 「日付なし」 tag instead of a ◆; a done todo is `done` with or without one.
 */
export type TimechartMarkState = "scheduled" | "late" | "done" | "undated";

export interface TimechartGoalRow {
  kind: "goal";
  key: string;
  depth: number;
  goal: Goal;
  title: string;
  /** First and last day, both inclusive. */
  start: string;
  end: string;
  /**
   * The goal has a range of its own (#2366) rather than its period's; always
   * true for a goal with no period (#3123).
   */
  ownRange: boolean;
  state: TimechartBarState;
  progress: { done: number; total: number };
  /** The goal it is nested under as drawn (`timechartParentGoalId`). */
  parentId: string | null;
  hasChildren: boolean;
  collapsed: boolean;
}

export interface TimechartTodoRow {
  kind: "todo";
  key: string;
  depth: number;
  todoId: string;
  title: string;
  status: TodoStatus;
  /** The local day of `scheduledAt`, or null. */
  date: string | null;
  state: TimechartMarkState;
  /** The goal row it hangs under; null for a todo linked to no goal. */
  goalId: string | null;
}

/** The heading over the todos linked to no goal. */
export interface TimechartLooseHeadRow {
  kind: "looseHead";
  key: string;
  /** Its todos are folded away (`foldTimechartRows`, #3068). */
  collapsed?: boolean;
  /** How many todos it holds, folded or not (`foldTimechartRows`). */
  count?: number;
}

export type TimechartRow =
  | TimechartGoalRow
  | TimechartTodoRow
  | TimechartLooseHeadRow;

/** What the chart reads of a goal ↔ todo link. */
export type TimechartLink = Pick<
  GoalTodoLink,
  "goalId" | "todoId" | "isDeleted" | "chartOrder"
>;

export interface BuildTimechartRowsInput {
  goals: readonly Goal[];
  links: readonly TimechartLink[];
  todos: readonly TodoNode[];
  /** `YYYY-MM-DD` — the day the states are judged against. */
  todayKey: string;
  range: TimechartRange;
  /** Goals whose children are folded away. */
  collapsed?: ReadonlySet<string>;
  /** How goals under one parent are ordered. Absent, the standard order. */
  sort?: TimechartGoalSort;
  /**
   * Draw only this goal and what is under it (#3004), whatever the range.
   * Absent or null, every goal the range meets and the todos linked to none.
   */
  rootGoalId?: string | null;
  untitled: string;
}

/**
 * The goal orders (#3005): "standard" is the order given by hand (#3213),
 * then by period, then the first day, then the goal's own order; "progress"
 * puts the furthest along first; "name" is by title, with the numbers in it
 * read as numbers.
 */
export type TimechartGoalSort = "standard" | "progress" | "name";

export const TIMECHART_GOAL_SORTS: readonly TimechartGoalSort[] = [
  "standard",
  "progress",
  "name",
];

/** Achieved reads as 1 whatever its count says; nothing connected, as -1. */
function progressRatio(achievement: GoalAchievement): number {
  if (achievement.achieved) return 1;
  const { done, total } = goalProgress(achievement);
  return total === 0 ? -1 : done / total;
}

/* Longest first, a goal with no period before the years (compareGoals). */
const KIND_RANK: Record<GoalKind, number> = {
  free: 0,
  year: 1,
  month: 2,
  week: 3,
};

/**
 * A goal's first and last day: its own range when it has one, else its
 * period's. Null for a goal with neither (bad data — 0047's CHECK refuses
 * it), which then draws no row.
 */
export function timechartGoalSpan(goal: Goal): {
  start: string;
  end: string;
  ownRange: boolean;
} | null {
  const span = goalDaySpan(goal);
  if (!span) return null;
  return { ...span, ownRange: !!(goal.startDate && goal.endDate) };
}

/**
 * The goal `goal` is nested under: its parent while that one is live and may
 * hold goals. A week never has children (the hierarchy stops there —
 * judgeGoals), so a goal under one is drawn at the top.
 */
export function timechartParentGoalId(
  goal: Goal,
  liveGoalById: ReadonlyMap<string, Goal>,
): string | null {
  const parent = goal.parentGoalId
    ? liveGoalById.get(goal.parentGoalId)
    : undefined;
  return parent && parent.periodKind !== "week" ? parent.id : null;
}

/**
 * The live goal and every live goal under it, as the rows nest them: a week
 * holds no goal (judgeGoals), so the walk stops there. Empty when the goal is
 * gone.
 */
export function timechartGoalSubtree(
  goals: readonly Goal[],
  rootGoalId: string,
): Set<string> {
  const live = goals.filter((g) => !g.isDeleted);
  const root = live.find((g) => g.id === rootGoalId);
  const ids = new Set<string>();
  if (!root) return ids;
  const queue: Goal[] = [root];
  ids.add(root.id);
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i];
    if (!parent || parent.periodKind === "week") continue;
    for (const child of live) {
      if (child.parentGoalId !== parent.id || ids.has(child.id)) continue;
      ids.add(child.id);
      queue.push(child);
    }
  }
  return ids;
}

export function timechartBarState(
  span: { start: string; end: string },
  achieved: boolean,
  todayKey: string,
): TimechartBarState {
  if (achieved) return "done";
  if (span.end < todayKey) return "late";
  if (span.start <= todayKey) return "now";
  return "future";
}

export function timechartMarkState(
  date: string | null,
  status: TodoStatus,
  todayKey: string,
): TimechartMarkState {
  if (status === "DONE") return "done";
  if (date === null) return "undated";
  return date < todayKey ? "late" : "scheduled";
}

/** Rows arranged by hand by their number, the rest after them (#3213). */
export function compareChartOrder(
  a: number | null | undefined,
  b: number | null | undefined,
): number {
  if (a == null || b == null) return (a == null ? 1 : 0) - (b == null ? 1 : 0);
  return a - b;
}

interface TodoEntry {
  id: string;
  title: string;
  status: TodoStatus;
  date: string | null;
  /** Its place in the list it is in: the link's, or the todo's own. */
  chartOrder: number | null;
  index: number;
}

/**
 * The order given by hand, then by day, undated last; ties keep the todo
 * list's own order.
 */
function compareTodos(a: TodoEntry, b: TodoEntry): number {
  const arranged = compareChartOrder(a.chartOrder, b.chartOrder);
  if (arranged !== 0) return arranged;
  if (a.date !== b.date) {
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return a.date < b.date ? -1 : 1;
  }
  return a.index - b.index;
}

export function buildTimechartRows({
  goals,
  links,
  todos,
  todayKey,
  range,
  collapsed = new Set<string>(),
  sort = "standard",
  rootGoalId = null,
  untitled,
}: BuildTimechartRowsInput): TimechartRow[] {
  const liveGoals = goals.filter((g) => !g.isDeleted);
  const liveTodos = todos.filter((t) => !t.isDeleted);
  const achievement = judgeGoals({
    goals: liveGoals,
    todos: liveTodos.map((t) => ({
      id: t.id,
      done: t.status === "DONE",
      isDeleted: false,
    })),
    links,
  });

  const spans = new Map<string, NonNullable<ReturnType<typeof timechartGoalSpan>>>();
  for (const goal of liveGoals) {
    const span = timechartGoalSpan(goal);
    if (span) spans.set(goal.id, span);
  }
  const goalById = new Map(liveGoals.map((g) => [g.id, g]));

  const subtree =
    rootGoalId === null ? null : timechartGoalSubtree(liveGoals, rootGoalId);
  const shown = new Set<string>(subtree ?? []);
  for (const goal of subtree ? [] : liveGoals) {
    const span = spans.get(goal.id);
    if (!span || !overlapsRange(span.start, span.end, range)) continue;
    // The goal and its ancestors; the guard stops on a (bad-data) cycle.
    let cursor: Goal | undefined = goal;
    while (cursor && !shown.has(cursor.id)) {
      shown.add(cursor.id);
      cursor = cursor.parentGoalId
        ? goalById.get(cursor.parentGoalId)
        : undefined;
    }
  }

  const todoEntries = new Map<string, TodoEntry>();
  liveTodos.forEach((t, index) => {
    todoEntries.set(t.id, {
      id: t.id,
      title: t.title || untitled,
      status: t.status ?? "NOT_STARTED",
      date: todoScheduleSlot(t)?.date ?? null,
      chartOrder: t.chartOrder ?? null,
      index,
    });
  });

  const todosByGoal = new Map<string, TodoEntry[]>();
  const linkedTodoIds = new Set<string>();
  for (const link of links) {
    if (link.isDeleted || !goalById.has(link.goalId)) continue;
    const todo = todoEntries.get(link.todoId);
    if (!todo) continue;
    // Only a link to a goal drawn here keeps the todo out of the loose list,
    // as on the morning paper: one tied only to goals outside the range would
    // otherwise be on no row at all, even with its day inside the range.
    if (shown.has(link.goalId)) linkedTodoIds.add(todo.id);
    const list = todosByGoal.get(link.goalId) ?? [];
    if (!list.some((t) => t.id === todo.id)) {
      list.push({ ...todo, chartOrder: link.chartOrder ?? null });
    }
    todosByGoal.set(link.goalId, list);
  }

  const compareStandard = (a: Goal, b: Goal): number => {
    const sa = spans.get(a.id)?.start ?? "";
    const sb = spans.get(b.id)?.start ?? "";
    return (
      compareChartOrder(a.chartOrder, b.chartOrder) ||
      KIND_RANK[goalKindOf(a.periodKind)] -
        KIND_RANK[goalKindOf(b.periodKind)] ||
      (sa === sb ? 0 : sa < sb ? -1 : 1) ||
      compareGoals(a, b)
    );
  };
  const compareShown = (a: Goal, b: Goal): number => {
    if (sort === "progress") {
      const ja = achievement[a.id];
      const jb = achievement[b.id];
      const diff =
        (jb ? progressRatio(jb) : -1) - (ja ? progressRatio(ja) : -1);
      if (diff !== 0) return diff;
    } else if (sort === "name") {
      const diff = a.title.localeCompare(b.title, undefined, {
        numeric: true,
      });
      if (diff !== 0) return diff;
    }
    return compareStandard(a, b);
  };

  const childrenOf = new Map<string, Goal[]>();
  const roots: Goal[] = [];
  for (const goal of liveGoals) {
    if (!shown.has(goal.id)) continue;
    const parentId = timechartParentGoalId(goal, goalById);
    if (parentId !== null && shown.has(parentId)) {
      const list = childrenOf.get(parentId) ?? [];
      list.push(goal);
      childrenOf.set(parentId, list);
    } else {
      roots.push(goal);
    }
  }

  const todoRow = (
    todo: TodoEntry,
    depth: number,
    goalId: string | null,
  ): TimechartTodoRow => ({
    kind: "todo",
    key: goalId ? `g:${goalId}:t:${todo.id}` : `loose:t:${todo.id}`,
    depth,
    todoId: todo.id,
    title: todo.title,
    status: todo.status,
    date: todo.date,
    state: timechartMarkState(todo.date, todo.status, todayKey),
    goalId,
  });

  const rows: TimechartRow[] = [];
  const visiting = new Set<string>();
  const walk = (goal: Goal, depth: number, parentId: string | null): void => {
    if (visiting.has(goal.id)) return;
    visiting.add(goal.id);
    const judged = achievement[goal.id];
    const span = spans.get(goal.id);
    if (!judged || !span) return;
    const childGoals = (childrenOf.get(goal.id) ?? []).sort(compareShown);
    const ownTodos = (todosByGoal.get(goal.id) ?? []).sort(compareTodos);
    const isCollapsed = collapsed.has(goal.id);
    rows.push({
      kind: "goal",
      key: `g:${goal.id}`,
      depth,
      goal,
      title: goal.title || untitled,
      start: span.start,
      end: span.end,
      ownRange: span.ownRange,
      state: timechartBarState(span, judged.achieved, todayKey),
      progress: goalProgress(judged),
      parentId,
      hasChildren: childGoals.length + ownTodos.length > 0,
      collapsed: isCollapsed,
    });
    if (isCollapsed) return;
    for (const child of childGoals) walk(child, depth + 1, goal.id);
    for (const todo of ownTodos) rows.push(todoRow(todo, depth + 1, goal.id));
  };
  for (const root of roots.sort(compareShown)) walk(root, 0, null);
  // A goal's own chart lists only what hangs under that goal.
  if (subtree) return rows;

  /*
   * A todo linked to no goal drawn here is listed when it is still open (dated
   * or not — an overdue one is exactly the one to see), or when it was done on
   * a day inside the range. Old done todos would otherwise fill the list
   * forever.
   */
  const loose = [...todoEntries.values()]
    .filter(
      (t) =>
        !linkedTodoIds.has(t.id) &&
        (t.status !== "DONE" ||
          (t.date !== null && t.date >= range.start && t.date < range.end)),
    )
    .sort(compareTodos);
  if (loose.length > 0) {
    rows.push({ kind: "looseHead", key: "head:loose" });
    for (const todo of loose) rows.push(todoRow(todo, 0, null));
  }
  return rows;
}
