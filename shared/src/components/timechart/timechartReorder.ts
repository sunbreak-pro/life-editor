import type { Goal } from "../../types/goal";
import type { TodoNode } from "../../types/todoTree";
import {
  compareChartOrder,
  timechartParentGoalId,
  type TimechartLink,
  type TimechartRow,
} from "./buildTimechartRows";

/*
 * Putting the timechart's rows in an order by hand (#3213): which rows may
 * trade places, where a dragged row would land, and which numbers a move
 * writes.
 *
 * A row moves only among its siblings: the goals at the top, the goals under
 * one goal, the todos of one goal, or the todos linked to no goal. A goal and
 * a todo never trade places. What sits under a goal goes with it, since the
 * rows under it are its own, not siblings.
 *
 * Places are counted in rows, never in pixels: a row is dropped ON another
 * one and takes its place, so the row it lands on moves up or down by one.
 * The caller names both rows by key and nothing here needs a layout.
 *
 * Pure: no React, no clock, no I/O.
 */

/** The siblings a row is arranged among; it says where their order is kept. */
export type TimechartRowGroup =
  /** Goals under one goal, or at the top (null). */
  | { kind: "goals"; parentGoalId: string | null }
  /** The todos linked to one goal. */
  | { kind: "goalTodos"; goalId: string }
  /** The todos linked to no goal that is drawn. */
  | { kind: "looseTodos" };

/** One row put in another place among its siblings. */
export interface TimechartRowMove {
  group: TimechartRowGroup;
  /** The goal or todo that moved. */
  id: string;
  /** The drawn siblings' ids in their new order, the moved one included. */
  order: readonly string[];
}

/** One number a move writes, and the one it replaces. */
export interface TimechartOrderWrite {
  /** The goal's id, or the todo's. */
  id: string;
  before: number | null;
  after: number;
}

/** Where the line of a drop is drawn: along one edge of one row. */
export interface TimechartDropLine {
  rowKey: string;
  edge: "top" | "bottom";
}

export interface TimechartOrderSources {
  goals: readonly Goal[];
  links: readonly TimechartLink[];
  todos: readonly TodoNode[];
}

/** The group a row is arranged in and its id there; null for a heading. */
function rowPlace(
  row: TimechartRow,
): { group: TimechartRowGroup; id: string } | null {
  if (row.kind === "looseHead") return null;
  if (row.kind === "goal") {
    return {
      group: { kind: "goals", parentGoalId: row.parentId },
      id: row.goal.id,
    };
  }
  return {
    group:
      row.goalId === null
        ? { kind: "looseTodos" }
        : { kind: "goalTodos", goalId: row.goalId },
    id: row.todoId,
  };
}

function groupName(group: TimechartRowGroup): string {
  if (group.kind === "goals") return `goals:${group.parentGoalId ?? ""}`;
  if (group.kind === "goalTodos") return `todos:${group.goalId}`;
  return "loose";
}

/**
 * Every movable row's siblings as drawn, itself included, by row key. A row
 * alone in its list has nowhere to go.
 */
export function timechartSiblings(
  rows: readonly TimechartRow[],
): ReadonlyMap<string, readonly string[]> {
  const byGroup = new Map<string, string[]>();
  const siblings = new Map<string, readonly string[]>();
  for (const row of rows) {
    const place = rowPlace(row);
    if (!place) continue;
    const name = groupName(place.group);
    const keys = byGroup.get(name) ?? [];
    keys.push(row.key);
    byGroup.set(name, keys);
    siblings.set(row.key, keys);
  }
  return siblings;
}

/** `keys` with `key` taken out and put back in the `to`-th place. */
function withKeyAt(
  keys: readonly string[],
  key: string,
  to: number,
): string[] {
  const next = keys.filter((k) => k !== key);
  next.splice(to, 0, key);
  return next;
}

/** The loose heading closes every goal above it. */
function rowDepth(row: TimechartRow | undefined): number {
  return !row || row.kind === "looseHead" ? -1 : row.depth;
}

/** The index just past the row at `start` and everything drawn under it. */
function blockEnd(rows: readonly TimechartRow[], start: number): number {
  const depth = rowDepth(rows[start]);
  let end = start + 1;
  while (end < rows.length && rowDepth(rows[end]) > depth) end += 1;
  return end;
}

/**
 * The place `key` would take if it were dropped on the row `overKey`: that
 * row's, or that of the sibling the row sits under. Null where it cannot go
 * (another parent's rows, a heading) and where it already is.
 */
export function timechartDropIndex(
  rows: readonly TimechartRow[],
  key: string,
  overKey: string,
): number | null {
  const siblings = timechartSiblings(rows).get(key);
  const over = rows.findIndex((row) => row.key === overKey);
  if (!siblings || over === -1) return null;
  const to = siblings.findIndex((sibling) => {
    const start = rows.findIndex((row) => row.key === sibling);
    return start <= over && over < blockEnd(rows, start);
  });
  return to === -1 || siblings[to] === key ? null : to;
}

/**
 * The edge the moved row would land on: above the row whose place it takes
 * when it goes up, below everything under that row when it goes down.
 */
export function timechartDropLine(
  rows: readonly TimechartRow[],
  key: string,
  to: number,
): TimechartDropLine | null {
  const siblings = timechartSiblings(rows).get(key);
  const target = siblings?.[to];
  if (!siblings || target === undefined || target === key) return null;
  if (to < siblings.indexOf(key)) return { rowKey: target, edge: "top" };
  const start = rows.findIndex((row) => row.key === target);
  const last = rows[blockEnd(rows, start) - 1];
  return last ? { rowKey: last.key, edge: "bottom" } : null;
}

/**
 * The rows with `key`, and everything under it, in the `to`-th place among its
 * siblings: how a move is drawn before it is saved.
 */
export function moveTimechartRow(
  rows: readonly TimechartRow[],
  key: string,
  to: number,
): readonly TimechartRow[] {
  const siblings = timechartSiblings(rows).get(key);
  const target = siblings?.[to];
  if (!siblings || target === undefined || target === key) return rows;
  const start = rows.findIndex((row) => row.key === key);
  const end = blockEnd(rows, start);
  const block = rows.slice(start, end);
  const rest = [...rows.slice(0, start), ...rows.slice(end)];
  const targetAt = rest.findIndex((row) => row.key === target);
  const at =
    to > siblings.indexOf(key) ? blockEnd(rest, targetAt) : targetAt;
  return [...rest.slice(0, at), ...block, ...rest.slice(at)];
}

/** What the host saves for that move; null when it moves nothing. */
export function timechartRowMove(
  rows: readonly TimechartRow[],
  key: string,
  to: number,
): TimechartRowMove | null {
  const siblings = timechartSiblings(rows).get(key);
  if (!siblings || !(to in siblings) || siblings[to] === key) return null;
  const places = new Map(rows.map((row) => [row.key, rowPlace(row)]));
  const moved = places.get(key);
  if (!moved) return null;
  return {
    group: moved.group,
    id: moved.id,
    order: withKeyAt(siblings, key, to).flatMap(
      (sibling) => places.get(sibling)?.id ?? [],
    ),
  };
}

/** The number each live member of the group holds now, drawn or not. */
function currentOrders(
  { group, order }: TimechartRowMove,
  { goals, links, todos }: TimechartOrderSources,
): Map<string, number | null> {
  const orders = new Map<string, number | null>();
  const liveGoalById = new Map(
    goals.filter((g) => !g.isDeleted).map((g) => [g.id, g]),
  );
  const liveTodos = todos.filter((t) => !t.isDeleted);
  if (group.kind === "goals") {
    for (const goal of liveGoalById.values()) {
      if (timechartParentGoalId(goal, liveGoalById) === group.parentGoalId) {
        orders.set(goal.id, goal.chartOrder ?? null);
      }
    }
  } else if (group.kind === "goalTodos") {
    const liveIds = new Set(liveTodos.map((t) => t.id));
    for (const link of links) {
      if (link.isDeleted || link.goalId !== group.goalId) continue;
      if (liveIds.has(link.todoId)) {
        orders.set(link.todoId, link.chartOrder ?? null);
      }
    }
  } else {
    // A todo linked only to goals out of the shown range is drawn here too.
    const drawn = new Set(order);
    const linked = new Set(
      links
        .filter((l) => !l.isDeleted && liveGoalById.has(l.goalId))
        .map((l) => l.todoId),
    );
    for (const todo of liveTodos) {
      if (drawn.has(todo.id) || !linked.has(todo.id)) {
        orders.set(todo.id, todo.chartOrder ?? null);
      }
    }
  }
  return orders;
}

/**
 * The numbers to write so the chart draws the move, in the order of the rows.
 *
 * Counted from 0 down to the last row that needs a number: the moved one, or
 * one arranged before. The rows after it were never arranged and keep NULL, so
 * a goal or a todo added later still takes its place among them by its day.
 *
 * An arranged sibling that is not drawn (out of the range, or filtered away)
 * keeps its place between the others, or it would share a number with one of
 * them. Those never arranged come after every drawn row, so they are among the
 * ones left alone.
 */
export function planTimechartOrder(
  move: TimechartRowMove,
  sources: TimechartOrderSources,
): TimechartOrderWrite[] {
  const orders = currentOrders(move, sources);
  const orderOf = (id: string): number | null => orders.get(id) ?? null;
  const drawn = new Set(move.order);
  const hidden = [...orders.keys()].filter((id) => !drawn.has(id));
  // The sort is stable, so drawn rows the numbers cannot tell apart stay as
  // they are drawn, ahead of the hidden ones.
  const sequence = [...move.order.filter((id) => id !== move.id), ...hidden];
  sequence.sort((a, b) => compareChartOrder(orderOf(a), orderOf(b)));

  const at = move.order.indexOf(move.id);
  const above = move.order[at - 1];
  const below = move.order[at + 1];
  if (at === -1 || (above === undefined && below === undefined)) return [];
  sequence.splice(
    above !== undefined
      ? sequence.indexOf(above) + 1
      : sequence.indexOf(below as string),
    0,
    move.id,
  );

  let last = sequence.length - 1;
  while (sequence[last] !== move.id && orderOf(sequence[last] ?? "") === null) {
    last -= 1;
  }
  return sequence.slice(0, last + 1).flatMap((id, after) => {
    const before = orderOf(id);
    return before === after ? [] : [{ id, before, after }];
  });
}
