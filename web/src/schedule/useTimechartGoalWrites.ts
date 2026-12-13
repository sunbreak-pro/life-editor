import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  buildGoalDeleteTree,
  generateId,
  generateTodoId,
  newGoalPeriodKey,
  newGoalSortOrder,
  planGoalDelete,
  useToastOptional,
  useTranslation,
  type DataService,
  type Goal,
  type GoalDeleteGoalRow,
  type GoalTodoLink,
  type TimechartNewGoal,
  type TimechartNewTodo,
  type TodoNode,
  type TodoStatus,
  type TranslationKey,
} from "@life-editor/shared";
import {
  useGoalsUndo,
  type GoalsUndoLabel,
  type GoalsUndoStep,
} from "../connect/useGoalsUndo";
import { todoScheduleWrite } from "./todoChipUndoWiring";

type GoalUpdates = Parameters<DataService["updateGoal"]>[1];

/*
 * The writes behind the Schedule timechart's side panel and add box (#3068):
 * a goal's title, its goal above, its hand mark and its delete; a linked
 * todo's tick; a new goal and a new todo.
 *
 * Written in the shape of Connect's "Goals & Todos" tab (GoalsTodosScreen)
 * rather than shared with it: those writes live inside that screen, which this
 * issue does not touch. Each goes on the header's Undo as one step through the
 * same `useGoalsUndo`, under the label Connect gives the same act, so undoing
 * reads the same in both places. A failed write says so with Connect's toast,
 * and every write re-reads the chart either way.
 *
 * The range (the two date fields) is not here: it goes through the bar's own
 * path, `useTimechartGoalMoves`, so a typed range and a dragged bar are drawn,
 * undone and put back alike.
 */

interface TimechartWriteSources {
  goals: readonly Goal[];
  links: readonly GoalTodoLink[];
  todos: readonly TodoNode[];
}

export interface UseTimechartGoalWritesOptions {
  dataService: DataService;
  sources: TimechartWriteSources;
  todayKey: string;
  reload: () => void;
}

export interface TimechartGoalWrites {
  renameGoal: (goalId: string, title: string) => void;
  changeParent: (goalId: string, parentGoalId: string | null) => void;
  setManualAchieved: (goalId: string, achieved: boolean) => void;
  setTodoStatus: (todoId: string, status: TodoStatus) => void;
  /** Resolves to the new goal's id, or null when the write failed. */
  createGoal: (goal: TimechartNewGoal) => Promise<string | null>;
  /** Resolves to the new todo's id, or null when nothing was created. */
  createTodo: (
    todo: TimechartNewTodo,
    linkGoalId: string | null,
  ) => Promise<string | null>;
  /** Opens the delete dialog for a goal. */
  askDeleteGoal: (goal: Goal) => void;
  /** The dialog's tree while it is open. */
  deleteTree: GoalDeleteGoalRow | null;
  deleting: boolean;
  /** Deletes what the dialog left ticked; resolves to the deleted goal ids. */
  confirmDelete: (keptIds: ReadonlySet<string>) => Promise<readonly string[]>;
  cancelDelete: () => void;
}

export function useTimechartGoalWrites({
  dataService,
  sources,
  todayKey,
  reload,
}: UseTimechartGoalWritesOptions): TimechartGoalWrites {
  const { t } = useTranslation();
  const toast = useToastOptional();
  const { record } = useGoalsUndo(reload);
  // What is on screen when the user acts: the value an undo goes back to.
  // A layout effect, as in Connect (#2908), so a press right after a paint
  // never reads the sources from before it.
  const sourcesRef = useRef(sources);
  useLayoutEffect(() => {
    sourcesRef.current = sources;
  });

  /** Run one write, say so if it fails, and re-read either way. */
  const write = useCallback(
    async (
      run: () => Promise<unknown>,
      failedKey:
        | TranslationKey
        | (() => TranslationKey) = "connect.goals.writeFailed",
    ): Promise<boolean> => {
      try {
        await run();
        return true;
      } catch (err) {
        console.error("[TimechartTab] write failed", err);
        toast?.showToast(
          "danger",
          t(typeof failedKey === "function" ? failedKey() : failedKey),
        );
        return false;
      } finally {
        reload();
      }
    },
    [reload, t, toast],
  );

  const steps = useMemo(
    () => ({
      goalCreated: (id: string): GoalsUndoStep => ({
        undo: () => dataService.softDeleteGoal(id),
        redo: () => dataService.restoreGoal(id),
      }),
      goalDeleted: (id: string): GoalsUndoStep => ({
        undo: () => dataService.restoreGoal(id),
        redo: () => dataService.softDeleteGoal(id),
      }),
      goalUpdated: (
        id: string,
        before: GoalUpdates,
        after: GoalUpdates,
      ): GoalsUndoStep => ({
        undo: () => dataService.updateGoal(id, before),
        redo: () => dataService.updateGoal(id, after),
      }),
      todoCreated: (id: string): GoalsUndoStep => ({
        undo: () => dataService.softDeleteTodo(id),
        redo: () => dataService.restoreTodo(id),
      }),
      todoDeleted: (id: string): GoalsUndoStep => ({
        undo: () => dataService.restoreTodo(id),
        redo: () => dataService.softDeleteTodo(id),
      }),
      linked: (goalId: string, todoId: string): GoalsUndoStep => ({
        undo: () => dataService.unlinkGoalTodo(goalId, todoId),
        redo: () => dataService.linkGoalTodo(goalId, todoId),
      }),
      unlinked: (goalId: string, todoId: string): GoalsUndoStep => ({
        undo: () => dataService.linkGoalTodo(goalId, todoId),
        redo: () => dataService.unlinkGoalTodo(goalId, todoId),
      }),
    }),
    [dataService],
  );

  const findGoal = useCallback(
    (goalId: string): Goal | undefined =>
      sourcesRef.current.goals.find((g) => g.id === goalId),
    [],
  );

  /** One goal update; `before` null leaves the history alone (no change). */
  const updateGoal = useCallback(
    (
      goalId: string,
      label: GoalsUndoLabel,
      after: GoalUpdates,
      before: GoalUpdates | null,
    ): void => {
      void (async () => {
        const ok = await write(() => dataService.updateGoal(goalId, after));
        if (ok && before) {
          record(label, [steps.goalUpdated(goalId, before, after)]);
        }
      })();
    },
    [write, dataService, record, steps],
  );

  const renameGoal = useCallback(
    (goalId: string, title: string) => {
      const goal = findGoal(goalId);
      updateGoal(
        goalId,
        "renameGoal",
        { title },
        goal && goal.title !== title ? { title: goal.title } : null,
      );
    },
    [findGoal, updateGoal],
  );

  const changeParent = useCallback(
    (goalId: string, parentGoalId: string | null) => {
      const goal = findGoal(goalId);
      const before = goal ? (goal.parentGoalId ?? null) : parentGoalId;
      updateGoal(
        goalId,
        "moveGoal",
        { parentGoalId },
        before === parentGoalId ? null : { parentGoalId: before },
      );
    },
    [findGoal, updateGoal],
  );

  const setManualAchieved = useCallback(
    (goalId: string, achieved: boolean) => {
      const goal = findGoal(goalId);
      const was = goal ? (goal.manualAchievedAt ?? null) : null;
      updateGoal(
        goalId,
        "toggleGoalAchieved",
        { manualAchievedAt: achieved ? new Date().toISOString() : null },
        goal && (was !== null) !== achieved ? { manualAchievedAt: was } : null,
      );
    },
    [findGoal, updateGoal],
  );

  const setTodoStatus = useCallback(
    (todoId: string, status: TodoStatus) => {
      const patch = {
        status,
        completedAt: status === "DONE" ? new Date().toISOString() : undefined,
      };
      const shown = sourcesRef.current.todos.find((n) => n.id === todoId);
      // The key is always there: updateTodo clears a missing completedAt.
      const before: Partial<TodoNode> | null =
        shown && shown.status !== status
          ? { status: shown.status, completedAt: shown.completedAt }
          : null;
      void (async () => {
        const ok = await write(() => dataService.updateTodo(todoId, patch));
        if (ok && before) {
          record("todoTreeChange", [
            {
              undo: () => dataService.updateTodo(todoId, before),
              redo: () => dataService.updateTodo(todoId, patch),
            },
          ]);
        }
      })();
    },
    [write, dataService, record],
  );

  const createGoal = useCallback(
    async ({
      title,
      periodKind,
      parentGoalId,
    }: TimechartNewGoal): Promise<string | null> => {
      const id = generateId("goal");
      const periodKey = newGoalPeriodKey(periodKind, todayKey);
      const ok = await write(() =>
        dataService.createGoal({
          id,
          title,
          periodKind,
          periodKey,
          sortOrder: newGoalSortOrder(
            sourcesRef.current.goals,
            periodKind,
            periodKey,
          ),
          parentGoalId,
        }),
      );
      if (!ok) return null;
      record("createGoal", [steps.goalCreated(id)]);
      return id;
    },
    [write, dataService, todayKey, record, steps],
  );

  // At the top of the Todos root like Connect's "+ Todo" (and the Briefing's
  // quick add); a day makes it an all-day todo on that day.
  const createTodo = useCallback(
    async (
      { title, date }: TimechartNewTodo,
      linkGoalId: string | null,
    ): Promise<string | null> => {
      const now = new Date().toISOString();
      // `task-<ts+counter>`, the TodoNode id form (CLAUDE.md §4 / #1116).
      const id = generateTodoId("task");
      const landed: GoalsUndoStep[] = [];
      const ok = await write(
        async () => {
          await dataService.createTodo({
            id,
            type: "task",
            title,
            status: "NOT_STARTED",
            parentId: null,
            order: 0,
            createdAt: now,
            updatedAt: now,
            ...(date
              ? todoScheduleWrite({
                  date,
                  startTime: "00:00",
                  endTime: "00:00",
                  isAllDay: true,
                })
              : {}),
          });
          landed.push(steps.todoCreated(id));
          if (linkGoalId) {
            await dataService.linkGoalTodo(linkGoalId, id);
            landed.push(steps.linked(linkGoalId, id));
          }
        },
        () =>
          landed.length > 0
            ? "connect.goals.writeFailed"
            : "timechart.add.todoFailed",
      );
      // A todo created whose link then failed is still a todo the user can
      // take back.
      record("todoTreeChange", landed);
      return ok || landed.length > 0 ? id : null;
    },
    [write, dataService, record, steps],
  );

  /*
   * Deleting a goal, as Connect does (#2405): the dialog lists what goes with
   * it, fixed when it opens, and the writes run one at a time so a failure
   * leaves the goal asked about on the chart.
   */
  const [deleteTree, setDeleteTree] = useState<GoalDeleteGoalRow | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const deleteClaimed = useRef(false);
  const askDeleteGoal = useCallback(
    (goal: Goal) => {
      const current = sourcesRef.current;
      setDeleteTree(
        buildGoalDeleteTree({
          goal,
          goals: [...current.goals],
          links: [...current.links],
          todos: [...current.todos],
          untitled: t("common.untitled"),
        }),
      );
    },
    [t],
  );
  const cancelDelete = useCallback(() => setDeleteTree(null), []);
  const confirmDelete = useCallback(
    async (keptIds: ReadonlySet<string>): Promise<readonly string[]> => {
      if (!deleteTree || deleteClaimed.current) return [];
      deleteClaimed.current = true;
      setDeleting(true);
      const plan = planGoalDelete(deleteTree, keptIds);
      // Each write is its own redo; undo runs the list backwards, so the
      // goals come back before a kept goal is hung under its parent again.
      const writes: GoalsUndoStep[] = [
        ...plan.detachGoalIds.map((id) =>
          steps.goalUpdated(
            id,
            { parentGoalId: findGoal(id)?.parentGoalId ?? null },
            { parentGoalId: null },
          ),
        ),
        ...plan.unlinks.map(({ goalId, todoId }) =>
          steps.unlinked(goalId, todoId),
        ),
        ...plan.deleteTodoIds.map((id) => steps.todoDeleted(id)),
        ...plan.deleteGoalIds.map((id) => steps.goalDeleted(id)),
      ];
      const landed: GoalsUndoStep[] = [];
      const ok = await write(
        async () => {
          for (const step of writes) {
            await step.redo();
            landed.push(step);
          }
        },
        () =>
          landed.length > 0
            ? "connect.goals.deleteDialog.failed"
            : "connect.goals.deleteDialog.failedNothingDeleted",
      );
      record("deleteGoal", landed);
      deleteClaimed.current = false;
      setDeleting(false);
      setDeleteTree(null);
      return ok ? plan.deleteGoalIds : [];
    },
    [deleteTree, write, findGoal, record, steps],
  );

  return {
    renameGoal,
    changeParent,
    setManualAchieved,
    setTodoStatus,
    createGoal,
    createTodo,
    askDeleteGoal,
    deleteTree,
    deleting,
    confirmDelete,
    cancelDelete,
  };
}
