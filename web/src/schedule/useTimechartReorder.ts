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
  planTimechartOrder,
  useToastOptional,
  useTranslation,
  type DataService,
  type TimechartOrderWrite,
  type TimechartRowGroup,
  type TimechartRowMove,
} from "@life-editor/shared";
import { useGoalsUndo } from "../goals/useGoalsUndo";
import type { TimechartSources } from "./useTimechartGoalWrites";

/*
 * Saving the order given to the timechart's rows by hand (#3213).
 *
 * A move is a number on each row it touches (`planTimechartOrder`), kept in
 * one of three places: on the goal, on the goal ↔ todo link, or on the todo
 * when no goal holds it. It is one undo, which writes back the numbers from
 * before, NULL where a row had never been arranged.
 *
 * Drawn at once, as a tick is (`pendingTicks` in useTimechartGoalWrites): the
 * numbers being saved are laid over whatever is read until their write
 * settles. When it does, they go into the host's sources and the read fence
 * moves, so a read begun before that cannot put the old order back.
 *
 * Saves run one at a time, in the order they were made. Two moves in one list
 * write the same rows, and a save is several requests, so two at once could
 * leave the numbers of both mixed. An undo or a redo waits its turn as well.
 *
 * A refused save puts back what it had already written and takes the moves
 * waiting behind it off the screen too: their numbers were counted on top of
 * the ones that did not land.
 */

export interface UseTimechartReorderOptions {
  dataService: DataService;
  /** The chart's sources as last read. */
  sources: TimechartSources;
  setSources: Dispatch<SetStateAction<TimechartSources>>;
  /** Drop the reads already on their way (useTimechartGoalWrites). */
  moveReadFence: () => void;
  /** Read the chart's sources again. */
  reload: () => void;
}

export interface TimechartReorder {
  /** `sources`, with the orders still being saved laid over them. */
  sources: TimechartSources;
  moveRow: (move: TimechartRowMove) => void;
}

interface OrderSave {
  group: TimechartRowGroup;
  writes: readonly TimechartOrderWrite[];
}

/** `sources` with the numbers of one save in them. */
function withOrders(
  sources: TimechartSources,
  { group, writes }: OrderSave,
): TimechartSources {
  const next = new Map(writes.map((w) => [w.id, w.after]));
  switch (group.kind) {
    case "goals":
      return {
        ...sources,
        goals: sources.goals.map((g) =>
          next.has(g.id) ? { ...g, chartOrder: next.get(g.id) } : g,
        ),
      };
    case "goalTodos":
      return {
        ...sources,
        links: sources.links.map((l) =>
          l.goalId === group.goalId && next.has(l.todoId)
            ? { ...l, chartOrder: next.get(l.todoId) }
            : l,
        ),
      };
    case "looseTodos":
      return {
        ...sources,
        todos: sources.todos.map((n) =>
          next.has(n.id) ? { ...n, chartOrder: next.get(n.id) } : n,
        ),
      };
  }
}

export function useTimechartReorder({
  dataService,
  sources,
  setSources,
  moveReadFence,
  reload,
}: UseTimechartReorderOptions): TimechartReorder {
  const { t } = useTranslation();
  const toast = useToastOptional();
  const { record } = useGoalsUndo(reload);
  const [pending, setPending] = useState<readonly OrderSave[]>([]);
  const drawn = useMemo(
    () => pending.reduce(withOrders, sources),
    [pending, sources],
  );
  // What is on screen when a row is moved: the numbers the move is counted
  // from, and the ones its undo goes back to.
  const drawnRef = useRef(drawn);
  useLayoutEffect(() => {
    drawnRef.current = drawn;
  });

  // The end of the last write asked for; it never rejects.
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback((run: () => Promise<void>): Promise<void> => {
    const turn = tail.current.then(run);
    tail.current = turn.catch(() => undefined);
    return turn;
  }, []);
  // Bumped by a refused save; the saves asked for before it are skipped.
  const refusals = useRef(0);

  const writeOrder = useCallback(
    async (
      group: TimechartRowGroup,
      id: string,
      chartOrder: number | null,
    ): Promise<void> => {
      if (group.kind === "goals") {
        await dataService.updateGoal(id, { chartOrder });
      } else if (group.kind === "goalTodos") {
        await dataService.setGoalTodoLinkOrder(group.goalId, id, chartOrder);
      } else {
        await dataService.updateTodo(id, { chartOrder });
      }
    },
    [dataService],
  );

  const moveRow = useCallback(
    (move: TimechartRowMove): void => {
      const writes = planTimechartOrder(move, drawnRef.current);
      if (writes.length === 0) return;
      const save: OrderSave = { group: move.group, writes };
      const asked = refusals.current;
      setPending((prev) => [...prev, save]);

      const writeAll = async (side: "before" | "after"): Promise<void> => {
        for (const w of writes) await writeOrder(save.group, w.id, w[side]);
      };
      void inTurn(async () => {
        if (refusals.current !== asked) return;
        const landed: TimechartOrderWrite[] = [];
        try {
          for (const w of writes) {
            await writeOrder(save.group, w.id, w.after);
            landed.push(w);
          }
        } catch (err) {
          console.error("[TimechartTab] arranging the rows failed", err);
          refusals.current += 1;
          setPending([]);
          toast?.showToast("danger", t("timechart.reorderFailed"));
          for (const w of landed.reverse()) {
            // Refused as well, the re-read below shows what the service holds.
            await writeOrder(save.group, w.id, w.before).catch(() => undefined);
          }
          moveReadFence();
          reload();
          return;
        }
        setSources((prev) => withOrders(prev, save));
        setPending((prev) => prev.filter((p) => p !== save));
        moveReadFence();
        record("reorderTimechart", [
          {
            undo: () => inTurn(() => writeAll("before")),
            redo: () => inTurn(() => writeAll("after")),
          },
        ]);
        reload();
      });
    },
    [inTurn, writeOrder, setSources, moveReadFence, record, reload, toast, t],
  );

  return { sources: drawn, moveRow };
}
