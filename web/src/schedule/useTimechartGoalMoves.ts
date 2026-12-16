import { useCallback, useMemo, useState } from "react";
import {
  useToastOptional,
  useTranslation,
  type DataService,
  type Goal,
  type TimechartGoalMove,
} from "@life-editor/shared";
import { useGoalsUndo, type GoalsUndoStep } from "../goals/useGoalsUndo";

/*
 * Saving a goal bar moved on the Schedule timechart (#3067).
 *
 * What a move writes is the goal's own range, `startDate` and `endDate`, as a
 * pair (0044's CHECK refuses one alone). The period key never moves: it is
 * what the goal tree and the achievement rule hang on (the 2026-12-13
 * decision). A goal that had no range of its own gets the two days it was
 * moved to, and undoing that move clears both again, back to its period's.
 *
 * The bar is drawn where it went at once: the move is laid over the goals
 * read until the write settles. Landed, the same values go into the host's
 * goals and a re-read follows, so neither a re-read already on its way nor
 * the Realtime echo of the write puts the bar back for a moment. Refused, the
 * overlay is simply dropped — the bar is where it was — and the toast the
 * panel's goal writes show for a failed write says so.
 *
 * The side panel's two date fields (#3068) write through the same path,
 * `saveRange`, so a range typed there is drawn at once, undone in one step and
 * put back on a refused write just as a moved bar is. Clearing both fields is
 * the one write a bar cannot make: back to the period's days.
 *
 * Undo goes on the header's history as the panel's goal writes do
 * (`useGoalsUndo`, #2880): one command per move, holding the values before
 * and after, never a snapshot. The step is written here in the shape of
 * `useTimechartGoalWrites`' `goalUpdated` rather than shared with it, since
 * that one lives inside that hook.
 */

/** The two fields a move writes: both days, or both null for no range. */
export interface GoalRangeFields {
  startDate: string | null;
  endDate: string | null;
}

/** A goal's range as the pair a write takes back to; null for neither. */
export function goalRangeFields(goal: Goal): GoalRangeFields {
  return goal.startDate && goal.endDate
    ? { startDate: goal.startDate, endDate: goal.endDate }
    : { startDate: null, endDate: null };
}

/** One range write and the write that takes it back. */
export function goalRangeStep(
  dataService: DataService,
  goalId: string,
  before: GoalRangeFields,
  after: GoalRangeFields,
): GoalsUndoStep {
  return {
    undo: () => dataService.updateGoal(goalId, before),
    redo: () => dataService.updateGoal(goalId, after),
  };
}

export interface UseTimechartGoalMovesOptions {
  dataService: DataService;
  /** The goals as last read. */
  goals: readonly Goal[];
  /** Put a landed move into the host's goals until the re-read brings it. */
  patchGoal: (goalId: string, fields: GoalRangeFields) => void;
  /** Read the chart's sources again. */
  reload: () => void;
}

export interface TimechartGoalMoves {
  /** `goals`, with each move still being saved drawn where it is going. */
  goals: readonly Goal[];
  moveGoal: (move: TimechartGoalMove) => Promise<void>;
  /** Write a goal's range, both days or both null, as one undo step. */
  saveRange: (goal: Goal, after: GoalRangeFields) => Promise<void>;
}

export function useTimechartGoalMoves({
  dataService,
  goals,
  patchGoal,
  reload,
}: UseTimechartGoalMovesOptions): TimechartGoalMoves {
  const { t } = useTranslation();
  const toast = useToastOptional();
  const { record } = useGoalsUndo(reload);
  const [saving, setSaving] = useState<ReadonlyMap<string, GoalRangeFields>>(
    () => new Map(),
  );

  const shownGoals = useMemo(
    () =>
      saving.size === 0
        ? goals
        : goals.map((goal) => {
            const fields = saving.get(goal.id);
            return fields ? { ...goal, ...fields } : goal;
          }),
    [goals, saving],
  );

  const saveRange = useCallback(
    async (goal: Goal, after: GoalRangeFields): Promise<void> => {
      // `goal` is the one the bar or the panel drew, and a bar takes no move
      // while its last one is saving, so this is what the server holds.
      const before = goalRangeFields(goal);
      setSaving((prev) => new Map(prev).set(goal.id, after));
      try {
        await dataService.updateGoal(goal.id, after);
        patchGoal(goal.id, after);
        record("changeGoalDates", [
          goalRangeStep(dataService, goal.id, before, after),
        ]);
      } catch (err) {
        console.error("[TimechartTab] moving a goal failed", err);
        toast?.showToast("danger", t("connect.goals.writeFailed"));
      } finally {
        setSaving((prev) => {
          const next = new Map(prev);
          next.delete(goal.id);
          return next;
        });
        reload();
      }
    },
    [dataService, patchGoal, record, reload, t, toast],
  );
  const moveGoal = useCallback(
    ({ goal, startDate, endDate }: TimechartGoalMove): Promise<void> =>
      saveRange(goal, { startDate, endDate }),
    [saveRange],
  );

  return { goals: shownGoals, moveGoal, saveRange };
}
