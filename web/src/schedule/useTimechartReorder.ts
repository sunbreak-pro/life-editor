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
  useUndoRedoOptional,
  type DataService,
  type TimechartRowGroup,
  type TimechartRowMove,
} from "@life-editor/shared";
import type { GoalsUndoLabel } from "../goals/useGoalsUndo";
import type { TimechartSources } from "./useTimechartGoalWrites";

/*
 * Saving the order given to the timechart's rows by hand (#3213).
 *
 * A move is a number on each row it touches (`planTimechartOrder`), kept in
 * one of three places: on the goal, on the goal ↔ todo link, or on the todo
 * when no goal holds it. It is one undo, which writes back the numbers from
 * before, NULL where a row had never been arranged.
 *
 * A move, its undo and its redo are each a turn in one queue. Turns are
 * written one at a time, in the order they were asked for: two moves in one
 * list write the same rows, and a turn is several requests, so two at once
 * could leave the numbers of both mixed. The queue belongs to the service, not
 * to the tab, which is taken down on every switch to another one while its
 * last turn may still be on its way.
 *
 * Turns are drawn at once, as a tick is (`pendingTicks` in
 * useTimechartGoalWrites): the numbers of every turn not over yet are laid
 * over whatever is read, and the next move is counted from what is drawn. So a
 * read may land in the middle of a turn. When a turn is over, its numbers go
 * into the sources of the chart on screen and the read fence moves, so a read
 * begun before that cannot put the old order back.
 *
 * A move goes on the history when it is made, not when its save lands. Undo
 * pressed in between would otherwise take back the move before it, whose
 * numbers say nothing about where this one put the rows. For the same reason a
 * command does not carry its own move: Undo takes back the last move drawn and
 * Redo makes the next one again. The history puts a command down only once its
 * write is over, so a move made during a redo sits under it there, and the
 * command on top is then not the last move.
 *
 * A refused turn puts back what it had already written, and takes with it the
 * turns that were counted on top of it.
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

/** One row's number, before a turn and after it. */
interface OrderWrite {
  id: string;
  before: number | null;
  after: number | null;
}

/**
 * One set of numbers to write. They only make sense on the arrangement they
 * were counted from, so a turn names that one and the one it leads to. An undo
 * is the same turn the other way round.
 */
interface OrderTurn {
  group: TimechartRowGroup;
  writes: readonly OrderWrite[];
  from: number;
  to: number;
}

interface OrderQueue {
  /** The turns not over yet, oldest first. */
  turns: readonly OrderTurn[];
  /** The arrangement the last turn that is over left the rows in. */
  saved: number;
  /** The moves made, oldest first, taken back or not; never a refused one. */
  moves: readonly OrderTurn[];
  /** The end of the last write asked for; it never rejects. */
  tail: Promise<void>;
  /** Told of every change to `turns`, with the turn that is now over. */
  listeners: Set<(over: OrderTurn | null) => void>;
}

const queues = new WeakMap<DataService, OrderQueue>();

function queueOf(dataService: DataService): OrderQueue {
  let queue = queues.get(dataService);
  if (!queue) {
    queue = {
      turns: [],
      saved: 0,
      moves: [],
      tail: Promise.resolve(),
      listeners: new Set(),
    };
    queues.set(dataService, queue);
  }
  return queue;
}

let lastArrangement = 0;
function newArrangement(): number {
  lastArrangement += 1;
  return lastArrangement;
}

/** The arrangement once every turn is over: the one that is drawn. */
function drawnArrangement({ turns, saved }: OrderQueue): number {
  return turns[turns.length - 1]?.to ?? saved;
}

function setTurns(
  queue: OrderQueue,
  turns: readonly OrderTurn[],
  over: OrderTurn | null = null,
): void {
  queue.turns = turns;
  for (const listener of [...queue.listeners]) listener(over);
}

function reversed({ group, writes, from, to }: OrderTurn): OrderTurn {
  return {
    group,
    writes: writes.map(({ id, before, after }) => ({
      id,
      before: after,
      after: before,
    })),
    from: to,
    to: from,
  };
}

async function writeOrder(
  dataService: DataService,
  group: TimechartRowGroup,
  id: string,
  chartOrder: number | null,
): Promise<void> {
  if (group.kind === "goals") {
    await dataService.updateGoal(id, { chartOrder });
  } else if (group.kind === "goalTodos") {
    await dataService.setGoalTodoLinkOrder(group.goalId, id, chartOrder);
  } else {
    await dataService.updateTodo(id, { chartOrder });
  }
}

/**
 * Write a turn after the ones before it. Resolves to whether the rows are in
 * its arrangement then. A turn counted from another arrangement than the rows
 * are in, because one before it was refused, writes nothing; the rows are
 * still where it leads when it was the refused one's undo. Rejects when a
 * write of its own is refused.
 */
function takeTurn(dataService: DataService, turn: OrderTurn): Promise<boolean> {
  const queue = queueOf(dataService);
  if (turn.from !== drawnArrangement(queue)) return Promise.resolve(false);
  setTurns(queue, [...queue.turns, turn]);

  const landed: OrderWrite[] = [];
  const saving = queue.tail.then(async () => {
    if (!queue.turns.includes(turn)) return queue.saved === turn.to;
    for (const write of turn.writes) {
      await writeOrder(dataService, turn.group, write.id, write.after);
      landed.push(write);
    }
    queue.saved = turn.to;
    setTurns(
      queue,
      queue.turns.filter((other) => other !== turn),
      turn,
    );
    return true;
  });
  queue.tail = saving.then(
    () => undefined,
    () => putBack(dataService, turn, landed),
  );
  return saving;
}

/** Take a refused turn back out: off the screen now, then off the service. */
async function putBack(
  dataService: DataService,
  refused: OrderTurn,
  landed: readonly OrderWrite[],
): Promise<void> {
  const queue = queueOf(dataService);
  const back: OrderTurn = { ...reversed(refused), from: refused.from };
  // What still follows from the arrangement before the refused turn. An undo
  // of an earlier move does; a move counted on top of the refused one does not.
  let at = refused.from;
  const kept = queue.turns.filter((turn) => {
    if (turn === refused || turn.from !== at) return false;
    at = turn.to;
    return true;
  });
  setTurns(queue, [back, ...kept]);
  for (const { id, before } of [...landed].reverse()) {
    // Refused as well, the re-read below shows what the service holds.
    await writeOrder(dataService, refused.group, id, before).catch(
      () => undefined,
    );
  }
  setTurns(
    queue,
    queue.turns.filter((turn) => turn !== back),
    back,
  );
}

/** Write a new move. One that is not written is not there to take back. */
async function makeMove(
  dataService: DataService,
  move: OrderTurn,
): Promise<boolean> {
  const queue = queueOf(dataService);
  queue.moves = [...queue.moves, move];
  let written = false;
  try {
    written = await takeTurn(dataService, move);
  } finally {
    if (!written) queue.moves = queue.moves.filter((made) => made !== move);
  }
  return written;
}

/** An undo or a redo that did not happen stays on the history (#1668). */
async function mustTakeTurn(
  dataService: DataService,
  turn: OrderTurn | undefined,
): Promise<void> {
  if (turn && !(await takeTurn(dataService, turn))) {
    throw new Error("the change of order before this one was refused");
  }
}

function undoLastMove(dataService: DataService): Promise<void> {
  const queue = queueOf(dataService);
  const at = drawnArrangement(queue);
  const last = queue.moves.find((move) => move.to === at);
  return mustTakeTurn(dataService, last && reversed(last));
}

function redoNextMove(dataService: DataService): Promise<void> {
  const queue = queueOf(dataService);
  const at = drawnArrangement(queue);
  // The latest: a move made after an undo replaces the one taken back.
  const next = queue.moves.findLast((move) => move.from === at);
  return mustTakeTurn(dataService, next);
}

/**
 * Resolves once no turn is left and the history has heard of it. The history
 * holds a command between its two stacks while it runs, and puts it down in the
 * promise callbacks after the turn; those are over by the next task.
 */
async function idle(queue: OrderQueue): Promise<void> {
  do {
    await queue.tail;
    await new Promise((resolve) => setTimeout(resolve));
  } while (queue.turns.length > 0);
}

/** `sources` with the numbers of one turn in them. */
function withOrders(
  sources: TimechartSources,
  { group, writes }: OrderTurn,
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
  const undoRedo = useUndoRedoOptional();
  const queue = queueOf(dataService);
  // Copied into state, not read from the queue: the end of a turn takes it out
  // of here and puts its numbers into `sources`, and one render has to show
  // both, or the row would jump back for a frame.
  const [shown, setShown] = useState(() => ({
    turns: queue.turns,
    arrangement: drawnArrangement(queue),
  }));
  useLayoutEffect(() => {
    const listener = (over: OrderTurn | null): void => {
      if (over) {
        setSources((prev) => withOrders(prev, over));
        moveReadFence();
        reload();
      }
      setShown({ turns: queue.turns, arrangement: drawnArrangement(queue) });
    };
    queue.listeners.add(listener);
    // What changed between the render and this subscription.
    listener(null);
    return () => {
      queue.listeners.delete(listener);
    };
  }, [queue, setSources, moveReadFence, reload]);

  const drawn = useMemo(
    () => shown.turns.reduce(withOrders, sources),
    [shown.turns, sources],
  );
  // What is on screen when a row is moved: the numbers the move is counted
  // from, and the ones its undo goes back to.
  const drawnRef = useRef({ sources: drawn, arrangement: shown.arrangement });
  const undoRedoRef = useRef(undoRedo);
  useLayoutEffect(() => {
    drawnRef.current = { sources: drawn, arrangement: shown.arrangement };
    undoRedoRef.current = undoRedo;
  });

  const moveRow = useCallback(
    (move: TimechartRowMove): void => {
      const from = drawnRef.current;
      const writes = planTimechartOrder(move, from.sources);
      if (writes.length === 0) return;
      const turn: OrderTurn = {
        group: move.group,
        writes,
        from: from.arrangement,
        to: newArrangement(),
      };
      // A domain of its own, and `expiresWithProvider`, are what let
      // `expireDomain` take this one command off the history. Nothing else
      // names the domain, so the command outlives the tab as the others do.
      const domain = `timechartOrder:${turn.to}`;
      const label: GoalsUndoLabel = "reorderTimechart";
      undoRedoRef.current?.push(domain, {
        label,
        undo: () => undoLastMove(dataService),
        redo: () => redoNextMove(dataService),
        expiresWithProvider: true,
      });
      const forget = async (): Promise<void> => {
        await idle(queueOf(dataService));
        undoRedoRef.current?.expireDomain(domain);
      };
      makeMove(dataService, turn).then(
        (written) => {
          if (!written) void forget();
        },
        (err: unknown) => {
          console.error("[TimechartTab] arranging the rows failed", err);
          toast?.showToast("danger", t("timechart.reorderFailed"));
          void forget();
        },
      );
    },
    [dataService, toast, t],
  );

  return { sources: drawn, moveRow };
}
