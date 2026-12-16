import type { GoalKind } from "../../types/goal";
import { goalKindOf } from "../../utils/goalAchievement";
import type { TimechartRow } from "./buildTimechartRows";

/*
 * What the Schedule timechart draws of its rows (#3068): the kinds shown, the
 * achieved goals and done todos, and the tags. Kept apart from the
 * calendar's filters, whose kinds (events / todos) are another set, and never
 * saved: a filter restored on the next visit hides rows the user forgot.
 *
 * The rows are filtered after they are built, never the build's input: the
 * achievement and the progress on a bar are judged over every goal, todo and
 * link (`judgeGoals`), so hiding a week goal must not change its month's 2/3.
 *
 * The tree keeps its shape (the prototype's rule):
 *   - a hidden goal takes its own todos with it, and its child goals move up
 *     into its place, one level shallower;
 *   - with tags picked, a goal stays when it or anything under it carries one
 *     of them — tags go on todos, and the goal is the way to that todo;
 *   - the heading over the todos linked to no goal goes when none of them is
 *     left.
 *
 * Folding runs after the filter (`foldTimechartRows`), so a goal whose
 * children were all filtered away draws no fold button.
 *
 * Pure: no React, no I/O.
 */

/**
 * A kind the filter shows or hides: a goal's period, a goal with no period
 * (#3123), or todos.
 */
export type TimechartKind = GoalKind | "todo";

export const TIMECHART_KINDS: readonly TimechartKind[] = [
  "free",
  "year",
  "month",
  "week",
  "todo",
];

export interface TimechartFilter {
  /** The kinds drawn; every one of TIMECHART_KINDS is no filter. */
  kinds: readonly TimechartKind[];
  /** Draw achieved goals and done todos. */
  showDone: boolean;
  /** Draw only what carries one of these; empty is no filter. */
  tagIds: readonly string[];
}

export const DEFAULT_TIMECHART_FILTER: TimechartFilter = {
  kinds: TIMECHART_KINDS,
  showDone: true,
  tagIds: [],
};

/**
 * How many filters are on — the badge on the filter button. A hidden kind and
 * hidden done items count one each, and each picked tag one, as the
 * calendar's badge counts its tags (#1639).
 */
export function timechartFilterCount(filter: TimechartFilter): number {
  const hiddenKinds = TIMECHART_KINDS.filter(
    (kind) => !filter.kinds.includes(kind),
  ).length;
  return hiddenKinds + (filter.showDone ? 0 : 1) + filter.tagIds.length;
}

/** The depth a row sits at; the loose heading closes every goal above it. */
function rowDepth(row: TimechartRow): number {
  return row.kind === "looseHead" ? -1 : row.depth;
}

function rowItemId(row: TimechartRow): string | null {
  if (row.kind === "goal") return row.goal.id;
  if (row.kind === "todo") return row.todoId;
  return null;
}

/**
 * The rows `filter` leaves, depths closed up where a goal was hidden.
 * `tagMembers` is the ids carrying one of the filter's tags
 * (`buildTagMemberIds`); null, or a filter with no tags, picks no tag.
 *
 * Takes the rows unfolded (`buildTimechartRows` with nothing collapsed).
 */
export function filterTimechartRows(
  rows: readonly TimechartRow[],
  filter: TimechartFilter,
  tagMembers: ReadonlySet<string> | null,
): TimechartRow[] {
  const kinds = new Set(filter.kinds);
  const tagged = filter.tagIds.length > 0 ? (tagMembers ?? new Set()) : null;

  // Which goal rows hold a tagged item, themselves included.
  const holdsTag = new Set<number>();
  if (tagged) {
    const open: { index: number; depth: number }[] = [];
    rows.forEach((row, index) => {
      const depth = rowDepth(row);
      while (open.length > 0 && (open[open.length - 1]?.depth ?? 0) >= depth) {
        open.pop();
      }
      if (row.kind === "goal") open.push({ index, depth });
      const id = rowItemId(row);
      if (id !== null && tagged.has(id)) {
        for (const entry of open) holdsTag.add(entry.index);
      }
    });
  }

  const out: TimechartRow[] = [];
  const open: { depth: number; hidden: boolean }[] = [];
  rows.forEach((row, index) => {
    const depth = rowDepth(row);
    while (open.length > 0 && (open[open.length - 1]?.depth ?? 0) >= depth) {
      open.pop();
    }
    if (row.kind === "looseHead") {
      out.push(row);
      return;
    }
    const lift = open.filter((entry) => entry.hidden).length;
    if (row.kind === "goal") {
      const shown =
        kinds.has(goalKindOf(row.goal.periodKind)) &&
        (filter.showDone || row.state !== "done") &&
        (tagged === null || holdsTag.has(index));
      open.push({ depth, hidden: !shown });
      if (shown) out.push(lift > 0 ? { ...row, depth: depth - lift } : row);
      return;
    }
    // A todo under a goal goes with it when that goal is hidden.
    if (row.goalId !== null && open[open.length - 1]?.hidden) return;
    const shown =
      kinds.has("todo") &&
      (filter.showDone || row.status !== "DONE") &&
      (tagged === null || tagged.has(row.todoId));
    if (shown) out.push(lift > 0 ? { ...row, depth: depth - lift } : row);
  });

  // The loose heading stays only over a todo of its own.
  const head = out.findIndex((row) => row.kind === "looseHead");
  if (head !== -1 && head === out.length - 1) out.pop();
  return out;
}

/**
 * Fold the filtered rows: a goal in `collapsed` hides what sits under it, and
 * the loose heading's key there hides the loose todos. `hasChildren` and
 * `collapsed` are set from what the filter left; the loose heading gets the
 * count of its todos, so a folded one still says how many it holds.
 */
export function foldTimechartRows(
  rows: readonly TimechartRow[],
  collapsed: ReadonlySet<string>,
): TimechartRow[] {
  const out: TimechartRow[] = [];
  let skipBelow: number | null = null;
  let skipLoose = false;
  rows.forEach((row, index) => {
    if (row.kind === "looseHead") {
      skipBelow = null;
      const count = rows
        .slice(index + 1)
        .filter((r) => r.kind === "todo").length;
      const folded = collapsed.has(row.key);
      skipLoose = folded;
      out.push({ ...row, collapsed: folded, count });
      return;
    }
    if (skipLoose) return;
    if (skipBelow !== null) {
      if (row.depth > skipBelow) return;
      skipBelow = null;
    }
    if (row.kind === "todo") {
      out.push(row);
      return;
    }
    const next = rows[index + 1];
    const hasChildren =
      next !== undefined && next.kind !== "looseHead" && next.depth > row.depth;
    const folded = hasChildren && collapsed.has(row.goal.id);
    if (folded) skipBelow = row.depth;
    out.push(
      row.hasChildren === hasChildren && row.collapsed === folded
        ? row
        : { ...row, hasChildren, collapsed: folded },
    );
  });
  return out;
}
