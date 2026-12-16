import type { StatusLabelSet } from "../todoStatusVisuals";
import type { GoalKind } from "../../types/goal";

/**
 * The goal copy the detail panel, its status chip and the delete dialog's
 * host share (#2108). The hosts are the Schedule timechart and the morning
 * paper's goals panel; both resolve it in web/src/goals/useGoalTreeLabels.ts.
 */
export interface GoalTreeLabels {
  /**
   * "Year" / "Month" / "Week", and "Own dates" for a goal with no period
   * (#3123) — a goal's kind, spoken and in the period line.
   */
  kinds: Record<GoalKind, string>;
  /** "10/28 – 11/15" — a goal's own range (#2366), in the panel's period line. */
  formatDateRange: (startDate: string, endDate: string) => string;
  achieved: string;
  unconnected: string;
  formatProgress: (done: number, total: number) => string;
  status: string;
  statusLabels: StatusLabelSet;
  /** "Edit todo: Long run" — a linked todo's pencil. */
  formatOpenTodo: (title: string) => string;
  /** "Mark as done: Long run" — a todo's name, while it is open. */
  formatMarkTodoDone: (title: string) => string;
  /** "Mark as not done: Long run" — a todo's name, once it is done. */
  formatMarkTodoOpen: (title: string) => string;
  /** "Week goal" — a goal row's kind in the delete dialog, given `kinds`. */
  formatChildGoal: (kind: string) => string;
}
