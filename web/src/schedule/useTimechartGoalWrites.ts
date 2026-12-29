import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  buildGoalDeleteTree,
  generateId,
  generateTodoId,
  goalPeriodChange,
  newGoalPeriodKey,
  newGoalSortOrder,
  planGoalDelete,
  useToastOptional,
  useTranslation,
  useUndoRedoOptional,
  type DataService,
  type Goal,
  type GoalDeleteGoalRow,
  type GoalKind,
  type GoalLinkDiff,
  type GoalTodoLink,
  type TimechartChartDraft,
  type TimechartNewGoal,
  type TimechartNewTodo,
  type TodoNode,
  type TodoStatus,
  type TranslationKey,
} from "@life-editor/shared";
import {
  GOALS_UNDO_DOMAIN,
  useGoalsUndo,
  type GoalsUndoLabel,
  type GoalsUndoStep,
} from "../goals/useGoalsUndo";
import { todoScheduleWrite } from "./todoChipUndoWiring";
import { sourcesOnceSaved } from "./useTimechartReorder";

type GoalUpdates = Parameters<DataService["updateGoal"]>[1];

/*
 * The writes behind the Schedule timechart's side panel and add box (#3068):
 * a goal's title, its goal above, its kind (#3123), its hand mark and its
 * delete; a linked
 * todo's tick; a new goal and a new todo; and, since Connect's goal tab went
 * (#3005), the todos linked from the panel's 「Todo をつなぐ」.
 *
 * Each goes on the header's Undo as one command through `useGoalsUndo`: one
 * per thing the user did, however many writes it took, and only once
 * something changed. A failed write says so with a toast, and every write
 * re-reads the chart either way.
 *
 * Two writes also hold the chart's reads back:
 *   - a tick is painted at once and laid over every read until its write
 *     settles (`pendingTicks`). `updateTodo` is several requests in a row, so
 *     a read started by its own Realtime echo can land before the status does
 *     and would un-tick the box for a moment;
 *   - a link save patches each link in as it lands, and a read that started
 *     before the latest patch is dropped (`linkWriteFence`): it may hold the
 *     links from before that one, and landing it would wipe the patch. The
 *     end of the save asks for one fresh read.
 * The host's read goes through `readFence` and `applyRead` for both.
 *
 * The list of charts (#3004) writes the same way. Listing or unlisting a goal
 * is painted at once and laid over every read until its write settles, as a
 * tick is; when it settles the fence moves, so a read started before it
 * cannot put the old mark back. A chart made with a new goal puts the goal
 * the service returned into the chart under the fence, so the chart it opens
 * has its goal before the re-read lands. Each is one undo.
 *
 * The range (the two date fields) is not here: it goes through the bar's own
 * path, `useTimechartGoalMoves`, so a typed range and a dragged bar are drawn,
 * undone and put back alike.
 */

export interface TimechartSources {
  goals: readonly Goal[];
  links: readonly GoalTodoLink[];
  todos: readonly TodoNode[];
}

export interface UseTimechartGoalWritesOptions {
  dataService: DataService;
  sources: TimechartSources;
  /** The host's sources, which the tick and the link save patch. */
  setSources: Dispatch<SetStateAction<TimechartSources>>;
  todayKey: string;
  reload: () => void;
}

export interface TimechartGoalWrites {
  /** Read at the start of a read, and handed back with it to `applyRead`. */
  readFence: () => number;
  /**
   * Land a read: dropped when a link save moved the fence under it, and with
   * the ticks still being written laid over it. Says whether it landed.
   */
  applyRead: (next: TimechartSources, fence: number) => boolean;
  /**
   * Drop the reads already on their way, for a write made outside this hook
   * whose old value they may hold (`useTimechartReorder`, #3213).
   */
  moveReadFence: () => void;
  renameGoal: (goalId: string, title: string) => void;
  changeParent: (goalId: string, parentGoalId: string | null) => void;
  /**
   * Turn the goal into a goal of `kind` (#3123): ONE update holding the kind,
   * the key, the days and the goal above, so 0047's CHECKs never see half of
   * it, and its undo is one update back.
   */
  changeKind: (goalId: string, kind: GoalKind) => void;
  setManualAchieved: (goalId: string, achieved: boolean) => void;
  setTodoStatus: (todoId: string, status: TodoStatus) => void;
  /** Resolves to the new goal's id, or null when the write failed. */
  createGoal: (goal: TimechartNewGoal) => Promise<string | null>;
  /**
   * 「タイムチャートを作る」 (#3004): list an existing goal, or make a new
   * goal already listed. Resolves to the chart's goal id, or null when the
   * write failed.
   */
  createChart: (draft: TimechartChartDraft) => Promise<string | null>;
  /** List a goal as a chart of its own, or take it off. Resolves to landed. */
  setGoalListed: (goalId: string, listed: boolean) => Promise<boolean>;
  /** Resolves to the new todo's id, or null when nothing was created. */
  createTodo: (
    todo: TimechartNewTodo,
    linkGoalId: string | null,
  ) => Promise<string | null>;
  /**
   * The linking screen's save. It rejects on a failed write, for the screen
   * to say so; what landed before the failure is still one undo.
   */
  saveLinks: (goalId: string, diff: GoalLinkDiff) => Promise<void>;
  /** Opens the delete dialog for a goal. */
  askDeleteGoal: (goal: Goal) => void;
  /** The dialog's tree while it is open. */
  deleteTree: GoalDeleteGoalRow | null;
  deleting: boolean;
  /** Deletes what the dialog left ticked; resolves to the deleted goal ids. */
  confirmDelete: (keptIds: ReadonlySet<string>) => Promise<readonly string[]>;
  cancelDelete: () => void;
}

function findLink(
  links: readonly GoalTodoLink[],
  goalId: string,
  todoId: string,
): GoalTodoLink | undefined {
  return links.find(
    (l) => l.goalId === goalId && l.todoId === todoId && !l.isDeleted,
  );
}

export function useTimechartGoalWrites({
  dataService,
  sources,
  setSources,
  todayKey,
  reload,
}: UseTimechartGoalWritesOptions): TimechartGoalWrites {
  const { t } = useTranslation();
  const toast = useToastOptional();
  const { record } = useGoalsUndo(reload);
  // What is on screen when the user acts: the value an undo goes back to.
  // A layout effect (#2908): React may run passive effects in a later task
  // than the commit that painted the rows, and a press landing in between
  // would read the sources from before it.
  const sourcesRef = useRef(sources);
  useLayoutEffect(() => {
    sourcesRef.current = sources;
  });

  const pendingTicks = useRef(
    new Map<string, { token: number; patch: Partial<TodoNode> }>(),
  );
  const tickToken = useRef(0);
  // The list marks being written (#3004), by goal, laid over reads as ticks.
  const pendingListing = useRef(
    new Map<string, { token: number; listed: boolean }>(),
  );
  const overlayTicks = useCallback(
    (next: TimechartSources): TimechartSources => {
      const pending = pendingTicks.current;
      const listing = pendingListing.current;
      if (pending.size === 0 && listing.size === 0) return next;
      return {
        ...next,
        goals:
          listing.size === 0
            ? next.goals
            : next.goals.map((g) => {
                const mark = listing.get(g.id);
                return mark ? { ...g, hasTimechart: mark.listed } : g;
              }),
        todos:
          pending.size === 0
            ? next.todos
            : next.todos.map((n) => {
                const tick = pending.get(n.id);
                return tick ? { ...n, ...tick.patch } : n;
              }),
      };
    },
    [],
  );

  const linkWriteFence = useRef(0);
  const readFence = useCallback(() => linkWriteFence.current, []);
  const moveReadFence = useCallback(() => {
    linkWriteFence.current += 1;
  }, []);
  const applyRead = useCallback(
    (next: TimechartSources, fence: number): boolean => {
      if (fence !== linkWriteFence.current) return false;
      setSources(overlayTicks(next));
      return true;
    },
    [setSources, overlayTicks],
  );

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
      // Linking again makes a new row, which holds no place on the chart:
      // `chartOrder` is the one the old row had (#3251).
      unlinked: (
        goalId: string,
        todoId: string,
        chartOrder: number | null,
      ): GoalsUndoStep => ({
        undo: async () => {
          await dataService.linkGoalTodo(goalId, todoId);
          if (chartOrder !== null) {
            await dataService.setGoalTodoLinkOrder(goalId, todoId, chartOrder);
          }
        },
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

  const changeKind = useCallback(
    (goalId: string, kind: GoalKind) => {
      const goal = findGoal(goalId);
      if (!goal) return;
      const change = goalPeriodChange(goal, sourcesRef.current.goals, kind);
      if (!change) return;
      updateGoal(goalId, "changeGoalKind", change.after, change.before);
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
      // Read before the paint below writes the new status over it.
      const shown = sourcesRef.current.todos.find((n) => n.id === todoId);
      // The key is always there: updateTodo clears a missing completedAt.
      const before: Partial<TodoNode> | null =
        shown && shown.status !== status
          ? { status: shown.status, completedAt: shown.completedAt }
          : null;
      // Painted first, so the bar's progress follows the tick at once.
      const token = ++tickToken.current;
      pendingTicks.current.set(todoId, { token, patch });
      setSources((prev) => overlayTicks(prev));
      void (async () => {
        const ok = await write(async () => {
          try {
            await dataService.updateTodo(todoId, patch);
          } finally {
            // A later tick on the same todo owns the entry now.
            if (pendingTicks.current.get(todoId)?.token === token) {
              pendingTicks.current.delete(todoId);
            }
          }
        });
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
    [write, dataService, record, setSources, overlayTicks],
  );

  /*
   * Not through `write`: the linking screen says a failure itself, so it
   * needs the rejection, and it drops its draft on resolve, so each link is
   * patched in as it lands rather than after the re-read.
   */
  const saveLinks = useCallback(
    async (goalId: string, diff: GoalLinkDiff): Promise<void> => {
      const without = (
        links: readonly GoalTodoLink[],
        todoId: string,
      ): GoalTodoLink[] =>
        links.filter((l) => l.goalId !== goalId || l.todoId !== todoId);
      // Read before the patches below change it. A pick that matches what is
      // already there changed nothing, so it gets no step.
      const before = sourcesRef.current.links;
      const wasLinked = new Set(
        diff.link
          .concat(diff.unlink)
          .filter((todoId) => findLink(before, goalId, todoId) !== undefined),
      );
      // The writes that landed, so a save that fails part-way can still be
      // undone as far as it got.
      const landed: GoalsUndoStep[] = [];
      // The fence moves with every patch, not only around the save: a read
      // started by an earlier link's own Realtime echo can land mid-save
      // without the later ones.
      const patchLinks = (
        patch: (links: readonly GoalTodoLink[]) => GoalTodoLink[],
      ): void => {
        linkWriteFence.current += 1;
        setSources((prev) => ({ ...prev, links: patch(prev.links) }));
      };
      linkWriteFence.current += 1;
      try {
        for (const todoId of diff.link) {
          const row = await dataService.linkGoalTodo(goalId, todoId);
          if (!wasLinked.has(todoId)) landed.push(steps.linked(goalId, todoId));
          patchLinks((links) => [...without(links, todoId), row]);
        }
        for (const todoId of diff.unlink) {
          // Before the write: a read landing during it may drop the link.
          const { links } = await sourcesOnceSaved(
            dataService,
            sourcesRef.current,
          );
          const chartOrder =
            findLink(links, goalId, todoId)?.chartOrder ?? null;
          await dataService.unlinkGoalTodo(goalId, todoId);
          if (wasLinked.has(todoId)) {
            landed.push(steps.unlinked(goalId, todoId, chartOrder));
          }
          patchLinks((links) => without(links, todoId));
        }
      } finally {
        linkWriteFence.current += 1;
        record("linkGoalTodos", landed);
        reload();
      }
    },
    [dataService, record, reload, setSources, steps],
  );

  /**
   * One new goal, as one undo. `listed` makes it a chart of its own in the
   * same write (#3004), and puts the goal the service returned into the chart
   * at once, under the fence.
   */
  const insertGoal = useCallback(
    async (
      { title, periodKind, parentGoalId, range }: TimechartNewGoal,
      listed: boolean,
    ): Promise<string | null> => {
      const id = generateId("goal");
      // A goal with no period (#3123) has no key; its days are `range`.
      const periodKey =
        periodKind === null ? null : newGoalPeriodKey(periodKind, todayKey);
      const ok = await write(async () => {
        const created = await dataService.createGoal({
          id,
          title,
          periodKind,
          periodKey,
          sortOrder: newGoalSortOrder(
            sourcesRef.current.goals,
            periodKind,
            periodKey,
          ),
          parentGoalId: periodKind === null ? null : parentGoalId,
          ...(periodKind === null && range
            ? { startDate: range.startDate, endDate: range.endDate }
            : {}),
          ...(listed ? { hasTimechart: true } : {}),
        });
        if (listed && created) {
          linkWriteFence.current += 1;
          setSources((prev) =>
            prev.goals.some((g) => g.id === created.id)
              ? prev
              : { ...prev, goals: [...prev.goals, created] },
          );
        }
      });
      if (!ok) return null;
      record("createGoal", [steps.goalCreated(id)]);
      return id;
    },
    [write, dataService, todayKey, record, steps, setSources],
  );
  const createGoal = useCallback(
    (goal: TimechartNewGoal) => insertGoal(goal, false),
    [insertGoal],
  );

  /*
   * The list mark's undo. Pushed here rather than through `useGoalsUndo`,
   * whose labels (GOALS_UNDO_LABELS, web/src/goals) have no name for it yet;
   * the command is the same shape: by id, safe to run twice, and a re-read
   * after either way.
   */
  const undoRedo = useUndoRedoOptional();
  const undoRedoRef = useRef(undoRedo);
  useLayoutEffect(() => {
    undoRedoRef.current = undoRedo;
  });
  const recordListing = useCallback(
    (goalId: string, listed: boolean): void => {
      const run = async (value: boolean): Promise<void> => {
        try {
          await dataService.updateGoal(goalId, { hasTimechart: value });
        } finally {
          reload();
        }
      };
      undoRedoRef.current?.push(GOALS_UNDO_DOMAIN, {
        label: listed ? "listGoalChart" : "unlistGoalChart",
        undo: () => run(!listed),
        redo: () => run(listed),
      });
    },
    [dataService, reload],
  );

  const setGoalListed = useCallback(
    async (goalId: string, listed: boolean): Promise<boolean> => {
      const goal = findGoal(goalId);
      if (goal && (goal.hasTimechart === true) === listed) return true;
      const token = ++tickToken.current;
      pendingListing.current.set(goalId, { token, listed });
      setSources((prev) => overlayTicks(prev));
      const patchMark = (value: boolean): void =>
        setSources((prev) => ({
          ...prev,
          goals: prev.goals.map((g) =>
            g.id === goalId ? { ...g, hasTimechart: value } : g,
          ),
        }));
      const ok = await write(async () => {
        try {
          await dataService.updateGoal(goalId, { hasTimechart: listed });
        } finally {
          // A later press on the same goal owns the entry now.
          if (pendingListing.current.get(goalId)?.token === token) {
            pendingListing.current.delete(goalId);
            // A read begun while the write was on its way may hold the old
            // mark; only the re-read after this one is landed.
            linkWriteFence.current += 1;
          }
        }
      });
      // Where it settled, until the re-read brings the same.
      if (pendingListing.current.get(goalId) === undefined) {
        patchMark(ok ? listed : !listed);
      }
      if (ok) recordListing(goalId, listed);
      return ok;
    },
    [findGoal, setSources, overlayTicks, write, dataService, recordListing],
  );

  const createChart = useCallback(
    async (draft: TimechartChartDraft): Promise<string | null> => {
      if (draft.kind === "existing") {
        return (await setGoalListed(draft.goalId, true)) ? draft.goalId : null;
      }
      return insertGoal(draft.goal, true);
    },
    [setGoalListed, insertGoal],
  );

  // At the top of the Todos root like the Briefing's quick add; a day makes
  // it an all-day todo on that day.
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
   * Deleting a goal (#2405): the dialog lists what goes with it, fixed when
   * it opens, and the writes run one at a time so a failure leaves the goal
   * asked about on the chart.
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
      const { links } = await sourcesOnceSaved(dataService, sourcesRef.current);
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
          steps.unlinked(
            goalId,
            todoId,
            findLink(links, goalId, todoId)?.chartOrder ?? null,
          ),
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
    [deleteTree, dataService, write, findGoal, record, steps],
  );

  return {
    readFence,
    applyRead,
    moveReadFence,
    saveLinks,
    renameGoal,
    changeParent,
    changeKind,
    setManualAchieved,
    setTodoStatus,
    createGoal,
    createChart,
    setGoalListed,
    createTodo,
    askDeleteGoal,
    deleteTree,
    deleting,
    confirmDelete,
    cancelDelete,
  };
}
