import { useCallback, useState, type ReactElement } from "react";
import {
  TodoAddDialog,
  useTranslation,
  type TodayTodoAddableRow,
} from "@life-editor/shared";

/*
 * The Schedule's todo create dialog (#1153 → #1640), extracted from
 * CalendarTab by #1642 P2 — its state, its one write and the element itself.
 *
 * Todos have no day when they are made — that is what 「その他の Todo」 IS — so
 * this deliberately does NOT go through the calendar's creation panel, which
 * exists to place something on a slot. The panel's own todo tab
 * (useScheduleCreateFlow's `handleCreateTodoSubmit`) is the other todo create
 * on this screen and stays separate for that reason: it schedules the new
 * node into the slot it was opened on, and it attaches a note.
 *
 * #2990 took away the Todo tab's 「＋ 本日分に追加」 with the tab, so every
 * opener left makes a todo with no day: the button over 「その他の Todo」 and
 * the shell's global:new-task intent. A todo for today is made from the
 * column's 「予定を追加」 instead.
 *
 * The element is returned rather than rendered by a component of its own
 * because the openers live elsewhere and both have to reach the same state.
 * It is mounted for BOTH layouts, like the overlay set beside it: the two
 * returns used to hand-list their own overlays and drifted (see the
 * ScheduleOverlays header), and a create dialog that existed on one width only
 * would be the same mistake with a new name.
 *
 * #3254: a todo made here has no tags, so under a tag filter it is missing from
 * the very list it was made for. The hook watches the one it made last and
 * hands back its title while that is so; the column says it, with a way to drop
 * the filter. Neither the picked tags nor the todo is changed for the user.
 */

export interface UseTodoAddDialogArgs {
  /** global:new-task from the shell — opens the dialog. */
  pendingNewTodo: boolean;
  addNode: (type: "task", parentId: null, title: string) => { id: string };
  /** Opens the new todo's detail straight after it is made. */
  setTodoDetailId: (id: string | null) => void;
  /** Tags are picked in the Schedule's filters. */
  tagFiltered: boolean;
  /** 「その他の Todo」 before the tag filter, and what the filter leaves of it. */
  otherTodos: TodayTodoAddableRow[];
  shownOtherTodos: TodayTodoAddableRow[];
}

export interface TodoAddDialogApi {
  openTodoAdd: () => void;
  todoAddDialog: ReactElement;
  /** Title of the todo just made that the tag filter hides, or null (#3254). */
  hiddenNewTodoTitle: string | null;
}

export function useTodoAddDialog({
  pendingNewTodo,
  addNode,
  setTodoDetailId,
  tagFiltered,
  otherTodos,
  shownOtherTodos,
}: UseTodoAddDialogArgs): TodoAddDialogApi {
  const { t } = useTranslation();

  /*
   * Starts open when the section MOUNTS with the shell intent already raised
   * — global:new-task from another section switches to Schedule and raises
   * the flag in the same update, so there is no later change for the
   * comparison below to see, and useScheduleShellIntents consumes the flag
   * straight after (#1642 F3).
   */
  const [open, setOpen] = useState(pendingNewTodo);

  /*
   * The dialog opens from the shell intent by ADJUSTING STATE WHILE RENDERING
   * rather than from an effect — React's own pattern for a prop that has to
   * move local state. A synchronous setState inside an effect cascades an
   * extra render pass, which is what react-hooks/set-state-in-effect objects
   * to. The parts that are not local state (the kind, the drawer, the consume)
   * stay in useScheduleShellIntents' effect. This covers the intent arriving
   * while the section is already on screen; the initial state above covers
   * the one it mounts with.
   */
  const [prevPendingNewTodo, setPrevPendingNewTodo] = useState(pendingNewTodo);
  if (pendingNewTodo !== prevPendingNewTodo) {
    setPrevPendingNewTodo(pendingNewTodo);
    if (pendingNewTodo) setOpen(true);
  }

  /*
   * The todo made last (#3254), adjusted while rendering like the dialog above.
   * It is forgotten once no tags are picked (straight away, if none were), once
   * its row is in the list, and once it has left 「その他の Todo」. Forgotten
   * rather than left undrawn, so that undoing a delete or picking tags later
   * does not bring the notice up.
   *
   * `arrived` is there because the row can reach the list a render after
   * `addNode` returns, and a row that has never been there has not left.
   */
  const [made, setMade] = useState<{ id: string; arrived: boolean } | null>(
    null,
  );
  const madeRow = made && otherTodos.find((row) => row.id === made.id);
  if (made) {
    const shown = shownOtherTodos.some((row) => row.id === made.id);
    if (!tagFiltered || shown || (made.arrived && !madeRow)) setMade(null);
    else if (madeRow && !made.arrived) setMade({ id: made.id, arrived: true });
  }

  const handleCreateTodo = useCallback(
    (input: { title: string }) => {
      const node = addNode("task", null, input.title);
      setOpen(false);
      setMade({ id: node.id, arrived: false });
      // Straight into the detail: a title alone is rarely the whole thought,
      // and this is the surface that can take the rest of it.
      setTodoDetailId(node.id);
    },
    [addNode, setTodoDetailId],
  );

  const openTodoAdd = useCallback(() => setOpen(true), []);

  const todoAddDialog = (
    <TodoAddDialog
      open={open}
      onClose={() => setOpen(false)}
      onSubmit={handleCreateTodo}
      labels={{
        title: t("scheduleScreen.todoAddDialogHeading"),
        titleLabel: t("scheduleScreen.todoAddTitleLabel"),
        submit: t("scheduleScreen.todoAddSubmit"),
        cancel: t("scheduleScreen.todoAddCancel"),
        close: t("common.close"),
      }}
    />
  );

  return {
    openTodoAdd,
    todoAddDialog,
    hiddenNewTodoTitle: madeRow?.title ?? null,
  };
}
