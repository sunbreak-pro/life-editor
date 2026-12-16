import { goalProgress, type GoalTreeNode } from "./buildGoalTreeModel";
import type { GoalTreeLabels } from "./goalTreeLabels";

type StatusLabels = Pick<
  GoalTreeLabels,
  "achieved" | "unconnected" | "formatProgress"
>;

/** Achieved / unconnected chip, or the n/m count with its bar. */
export function GoalStatus({
  node,
  labels,
}: {
  node: GoalTreeNode;
  labels: StatusLabels;
}): React.JSX.Element {
  const { achievement } = node;
  if (achievement.achieved) {
    return (
      <span
        data-goal-achieved
        className="inline-flex shrink-0 items-center rounded-full bg-lumen-success-subtle px-2 py-0.5 text-xs font-medium text-lumen-success"
      >
        {labels.achieved}
      </span>
    );
  }
  if (!achievement.connected) {
    return (
      <span className="shrink-0 rounded-full border border-lumen-border px-2 py-0.5 text-xs text-lumen-text-tertiary">
        {labels.unconnected}
      </span>
    );
  }
  const { done, total } = goalProgress(achievement);
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span
        aria-hidden
        className="h-1.5 w-14 overflow-hidden rounded-full bg-lumen-bg-secondary"
      >
        <span
          className="block h-full rounded-full bg-lumen-accent-secondary"
          style={{ width: `${total === 0 ? 0 : (done / total) * 100}%` }}
        />
      </span>
      <span
        data-goal-progress
        className="shrink-0 text-xs tabular-nums text-lumen-text-secondary"
      >
        {labels.formatProgress(done, total)}
      </span>
    </span>
  );
}
