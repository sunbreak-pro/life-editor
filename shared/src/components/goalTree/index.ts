/*
 * Goal sub-barrel (#2108): the goal tree model, the goal panel and the delete
 * dialog. Pure and injection-only; the hosts are the Schedule timechart
 * (web/src/schedule/TimechartTab.tsx) and the morning paper's goals panel.
 *
 * The goal types ride along because the web host names them and the root
 * barrel does not export them yet (the goal groundwork, #2101–#2103, kept
 * them package-internal).
 */
export type {
  Goal,
  GoalDateRange,
  GoalKind,
  GoalPeriodKind,
  GoalTodoLink,
} from "../../types/goal";
export {
  buildGoalTreeModel,
  goalProgress,
  goalDaySpan,
  goalParentOptions,
  goalPeriodBounds,
  type BuildGoalTreeModelInput,
  type GoalTreeModel,
  type GoalTreeNode,
  type GoalTreeTodo,
} from "./buildGoalTreeModel";
export type { GoalTreeLabels } from "./goalTreeLabels";
export {
  GoalDeleteDialog,
  type GoalDeleteDialogLabels,
  type GoalDeleteDialogProps,
} from "./GoalDeleteDialog";
export {
  buildGoalDeleteTree,
  planGoalDelete,
  type BuildGoalDeleteTreeInput,
  type GoalDeleteGoalRow,
  type GoalDeletePlan,
  type GoalDeleteTodoRow,
} from "./goalDeleteTree";
export {
  formatGoalPeriod,
  GoalDetailPanel,
  type GoalDetailKind,
  type GoalDetailKindLabels,
  type GoalDetailLabels,
  type GoalDetailPanelProps,
  type GoalParentOption,
} from "./GoalDetailPanel";
export {
  GOAL_KIND_CHOICES,
  goalKindChoices,
  goalPeriodChange,
  goalPeriodFields,
  type GoalKindChoice,
  type GoalPeriodFields,
} from "./goalPeriodChange";
export { goalKindOf } from "../../utils/goalAchievement";
