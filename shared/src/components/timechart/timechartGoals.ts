import type { Goal, GoalPeriodKind, GoalTodoLink } from "../../types/goal";
import type { TodoNode } from "../../types/todoTree";
import { goalPeriodKey, judgeGoals } from "../../utils/goalAchievement";
import {
  compareGoals,
  goalParentOptions,
  type GoalTreeNode,
  type GoalTreeTodo,
} from "../goalTree/buildGoalTreeModel";

/*
 * The goal side of the Schedule timechart's panel and add box (#3068).
 *
 * The panel is the shared `GoalDetailPanel`, which reads a `GoalTreeNode`.
 * The goal tree model builds nodes only for this period's goals; the
 * timechart can pick any goal on any page, so its node is built here, for the
 * one goal, judged over everything as the bars are.
 *
 * A goal added from the timechart lands in the period holding today, as one
 * added on the morning paper does; its parent is offered from the longer
 * periods that hold that period (`goalParentOptions`). A goal added with no
 * period (#3123) takes the days typed for it and no parent.
 *
 * Pure: no React, no clock (the host passes `todayKey`), no I/O.
 */

export interface TimechartGoalNodeInput {
  goalId: string;
  goals: readonly Goal[];
  links: readonly Pick<GoalTodoLink, "goalId" | "todoId" | "isDeleted">[];
  todos: readonly TodoNode[];
  untitled: string;
}

/**
 * The panel's node for one live goal: its achievement, its linked todos and
 * its child goals (every live one, of any period). Null when the goal is
 * gone.
 */
export function timechartGoalNode({
  goalId,
  goals,
  links,
  todos,
  untitled,
}: TimechartGoalNodeInput): GoalTreeNode | null {
  const liveGoals = goals.filter((g) => !g.isDeleted);
  const goal = liveGoals.find((g) => g.id === goalId);
  if (!goal) return null;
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
  const todoById = new Map(liveTodos.map((t) => [t.id, t]));
  const todosOf = (id: string): GoalTreeTodo[] => {
    const list: GoalTreeTodo[] = [];
    for (const link of links) {
      if (link.isDeleted || link.goalId !== id) continue;
      const todo = todoById.get(link.todoId);
      if (!todo || list.some((t) => t.id === todo.id)) continue;
      list.push({
        id: todo.id,
        title: todo.title || untitled,
        status: todo.status ?? "NOT_STARTED",
      });
    }
    return list;
  };
  const node = (g: Goal, children: GoalTreeNode[]): GoalTreeNode | null => {
    const judged = achievement[g.id];
    return judged
      ? { goal: g, achievement: judged, todos: todosOf(g.id), children }
      : null;
  };
  // A week never has children (the hierarchy stops there — judgeGoals).
  const children =
    goal.periodKind === "week"
      ? []
      : liveGoals
          .filter((g) => g.parentGoalId === goal.id)
          .sort(compareGoals)
          .map((g) => node(g, []))
          .filter((n): n is GoalTreeNode => n !== null);
  return node(goal, children);
}

/** The period key a new `kind` goal gets: the one holding today. */
export function newGoalPeriodKey(
  kind: GoalPeriodKind,
  todayKey: string,
): string {
  return goalPeriodKey(kind, todayKey);
}

/** The goals a new `kind` goal may hang under, longest period first. */
export function newGoalParentOptions(
  goals: readonly Goal[],
  kind: GoalPeriodKind,
  todayKey: string,
): Goal[] {
  const draft: Goal = {
    id: "",
    title: "",
    periodKind: kind,
    periodKey: newGoalPeriodKey(kind, todayKey),
    sortOrder: 0,
    parentGoalId: null,
    manualAchievedAt: null,
    periodEndDecision: null,
    decidedAt: null,
    carriedFromGoalId: null,
    legacyKey: null,
    isDeleted: false,
    createdAt: "",
    updatedAt: "",
  };
  return goalParentOptions(goals, draft);
}

/**
 * The sort order that puts a new goal last in its period; with no period
 * (both null, #3123), last among the goals with none.
 */
export function newGoalSortOrder(
  goals: readonly Goal[],
  kind: GoalPeriodKind | null,
  periodKey: string | null,
): number {
  return goals.filter(
    (g) => !g.isDeleted && g.periodKind === kind && g.periodKey === periodKey,
  ).length;
}
