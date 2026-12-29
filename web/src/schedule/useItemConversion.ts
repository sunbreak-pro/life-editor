import { useCallback, useLayoutEffect, useRef } from "react";
import {
  useInFlightGuard,
  eventToTodoBlock,
  todoToEventBlock,
  todoToEventPlacement,
  eventRestore,
  todoRestorePatch,
  ItemConversionError,
  logServiceError,
  useTranslation,
  type DataService,
  type EventPlacement,
  type RepeatScope,
  type ScheduleItem,
  type TodoGoalLink,
  type TodoNode,
  type UndoRedoLike,
} from "@life-editor/shared";
import { scheduleItemById } from "./scheduleSelectionSurface";
import type { SeriesReversal } from "./repeatSeriesWrites";
import type { SeriesConversion } from "./useRepeatMutations";
import { sourcesOnceSaved } from "./useTimechartReorder";

/*
 * #625: Event <-> Todo conversion, lifted out of CalendarTab (#889).
 *
 * The write keeps the item's id, so both surfaces stay pointed at the same
 * row and its tags/links survive — but the row changes ROLE, which means the
 * list it was in stops holding it and another list starts. Neither store
 * finds that out on its own here: the schedule range reloads and the todo
 * tree refetches, and the item is simply gone from one surface and present
 * on the other. No navigation (per the Issue) — jumping the user to the
 * other section after a one-line action reads as losing their place.
 *
 * The guard is per-id and claimed synchronously (#434): the confirm dialog
 * plus an async write is exactly the window in which a second click lands,
 * and a second conversion of the same id would hit a row whose role has
 * already moved — recoverable, but it would report a failure for something
 * that actually worked.
 *
 * #739 (D-20260811-sched-1): Event→Todo now KEEPS the day and the time span
 * — they land in the Todo's own chip slot — so the row does not leave the
 * calendar, it changes what it IS. The repeat is the one thing a Todo cannot
 * hold, and a row that has one never reaches the plain confirm — it is asked
 * the series question below instead — so the confirm has no loss left to
 * name (#2952).
 *
 * #2934 (superseding D-20260810-sched-5): an occurrence of a series converts
 * too. The repeat layer asks this / following / all once and takes the row
 * out of its series as "none" would; the row then goes through the same
 * conversion as a one-off, which still refuses a row linked to a routine.
 *
 * #3256: a Todo linked to a goal cannot become an event, since the links hold
 * its role (0034). The confirm then names the goals and offers to unlink and
 * convert in one press. One undo gives back the Todo and its links. The links
 * are read at the press: the todo tree does not know them.
 *
 * The copy is resolved here rather than injected: the two paths pick between
 * several sentences by inspecting what the write would cost (a blocked
 * parent, a child losing its parent, goals losing a Todo, the item's own
 * title), so pre-resolving them would mean handing the whole branch over as
 * data. This is a web host hook, which is allowed to translate — §6.4 bars
 * `useTranslation` inside shared components, and `scheduleCopy.ts` next door
 * does the same.
 */

/*
 * #997: the two undo labels. Not in TODO_HISTORY_LABELS — that closed union is
 * for tree writes routed through `updateNode({ undoLabel })`; a conversion
 * pushes directly, the way the schedule / routine / note commands do.
 */
const UNDO_LABEL_TO_TODO = "convertEventToTodo";
const UNDO_LABEL_TO_EVENT = "convertTodoToEvent";

/**
 * What an undo / redo throws when the same row is still converting (#1642 P4,
 * N-13). A quick second Ctrl+Z after Event→Todo→Event reaches the older
 * command while the newer one is in flight on the same id. Returning there
 * told the manager it worked, so the command moved to redo without running.
 */
function stillInFlight(id: string): Error {
  return new Error(`conversion of ${id} is still in flight`);
}

/** Todo → Event, taking the Todo off the goals the user agreed to (#3256). */
function writeToEvent(
  dataService: DataService,
  id: string,
  placement: EventPlacement,
  links: readonly TodoGoalLink[],
): Promise<unknown> {
  if (links.length === 0) return dataService.convertTodoToEvent(id, placement);
  return dataService.convertTodoToEvent(id, placement, {
    unlinkGoalIds: links.map((l) => l.goalId),
  });
}

/** The slot a converted Todo lands in: the top of the root group. */
const CONVERT_TODO_ORDER = 0;

export interface UseItemConversionArgs {
  dataService: DataService;
  /** Both stores the lookup walks — visible range first, then today's. */
  rangeItems: ScheduleItem[];
  contextItems: ScheduleItem[];
  todoNodes: TodoNode[];
  /** The day a converted todo lands on when it has no slot of its own. */
  listDate: string;
  /** Re-read the schedule range after the role moved. */
  reload: () => void;
  /** Re-read the todo tree after the role moved. */
  refetchTodos: () => Promise<unknown> | void;
  showToast: (variant: "success" | "danger", message: string) => void;
  askConfirm: (request: {
    message: string;
    confirmLabel: string;
    cancelLabel?: string;
  }) => Promise<boolean>;
  /**
   * #2934: the host's repeat layer (useScheduleMutations), which asks the
   * series question and takes an occurrence out of its series. Required
   * (#2959): a host that leaves it out fails to build, where a lookup it
   * missed would only fail the conversion of a repeating event at a press.
   */
  seriesConversion: SeriesConversion;
  /** Close the surfaces the action was invoked from. */
  closePopover: () => void;
  closeTodoDetail: () => void;
  /**
   * #997: the global undo stack's push. Optional so a host with no
   * UndoRedoProvider (a standalone render, a test) simply records no history —
   * the same shape every other Schedule consumer uses via
   * `useUndoRedoOptional`. The `domain` argument exists for UndoRedoLike
   * compatibility and is IGNORED by the provider: one stack, app-wide.
   */
  push?: UndoRedoLike["push"];
  /**
   * #998: the event-edit surface, which is about to be showing a row that has
   * stopped being an event. Called only on a confirmed Event → Todo — a
   * declined confirm or a cancelled scope question leaves the sheet exactly
   * as it was.
   */
  closeEditor: () => void;
  /**
   * #3053: the row's role has moved — a conversion, or its undo / redo, has
   * landed. Called once the role write succeeds and never for a declined
   * confirm or a failed write. CalendarTab puts its kind filter back on すべて
   * here, since under 予定 or Todo the converted row would vanish from the
   * day it is still on. Optional: ItemPanelHost has no such filter.
   */
  onConverted?: () => void;
}

export function useItemConversion({
  dataService,
  rangeItems,
  contextItems,
  todoNodes,
  listDate,
  reload,
  refetchTodos,
  showToast,
  askConfirm,
  seriesConversion,
  closePopover,
  closeTodoDetail,
  push,
  closeEditor,
  onConverted,
}: UseItemConversionArgs) {
  const { t } = useTranslation();
  const { begin: beginConvert, end: endConvert } = useInFlightGuard();
  // The read before the Todo → Event question (#3256): a second press during
  // it would ask twice.
  const { begin: beginAsk, end: endAsk } = useInFlightGuard();

  /*
   * #3053: read through a ref because an undo / redo closure lives on the
   * stack long after the render that pushed it. The host's callback reads its
   * filter state, and the copy captured at push time would act on a kind the
   * user has since changed.
   */
  const onConvertedRef = useRef(onConverted);
  useLayoutEffect(() => {
    onConvertedRef.current = onConverted;
  }, [onConverted]);
  const notifyConverted = useCallback(() => onConvertedRef.current?.(), []);

  /*
   * #997: both directions push one command, and both commands are "run the
   * INVERSE conversion, then patch back what the inverse cannot carry".
   *
   * Why a patch is needed at all: each direction builds the new payload row
   * from the old one and UPSERTs a row that fully specifies itself, so every
   * column the builder does not mention comes back NULL or false. The inverse
   * alone would land the user on a row of the right KIND and the wrong SHAPE —
   * the parent link gone, the priority cleared, a dismissed occurrence
   * un-dismissed. `eventRestore` / `todoRestorePatch` are the field-level spec
   * of that difference (shared/src/utils/itemConversion.ts).
   *
   * Both closures re-claim the per-id in-flight guard (#434). Undo is a
   * keyboard gesture and repeats readily, and a second inverse against a row
   * whose role has already moved would report a failure for something that
   * worked. A press that finds the guard taken throws (`stillInFlight`), so
   * the command stays where it was for a later press (#1642 P4, N-13).
   *
   * The bodies are async and the manager awaits them, so the "Undid: ..." toast
   * lands after the writes settle rather than in front of them.
   *
   * #1772 / #1642 P4 (N-06): every catch here logs and re-throws, and says
   * nothing itself. `UndoRedoManager.apply` reads "did not throw" as
   * "worked", and a throwing undo stays on the undo stack (#1668), so the
   * re-throw is what keeps a second press reachable. The host's `undoFailed`
   * toast already names the action by its label; the `itemConvert.failed`
   * toast these catches used to add made it two danger toasts for one press.
   */
  const pushEventToTodoUndo = useCallback(
    (
      before: ScheduleItem,
      /*
       * #2934: the split that took an occurrence out of its series first. It
       * goes in the SAME command, so one Ctrl+Z gives back the occurrence of
       * the series: the event first — the series' relink writes the event's
       * own row, which is not there while the row is a Todo — then the
       * series. The redo runs the two the other way round.
       */
      series?: { reversal: SeriesReversal; scope: RepeatScope },
    ) => {
      if (!push) return;
      const id = before.id;
      const { placement, dismissed } = eventRestore(before);
      push("itemConversion", {
        label: UNDO_LABEL_TO_TODO,
        // The series part reaches days that are not on screen, so the undo
        // asks first, as every repeat command does (#1638).
        ...(series
          ? { confirm: { kind: "repeat" as const, scope: series.scope } }
          : {}),
        undo: async () => {
          if (!beginConvert(id)) throw stillInFlight(id);
          try {
            await dataService.convertTodoToEvent(id, placement);
            // The role is back even if a step below fails (#3053).
            notifyConverted();
            // convertTodoToEvent always writes is_dismissed = false, so a
            // dismissed occurrence would come back un-dismissed without this.
            if (dismissed) await dataService.dismissScheduleItem(id);
            if (series) await series.reversal.undo();
            reload();
            await refetchTodos();
          } catch (err) {
            logServiceError(
              "ItemConversion",
              `undo convertEventToTodo (${id})`,
              err,
            );
            // The event may be back while the series is not: show what is.
            if (series) reload();
            throw err;
          } finally {
            endConvert(id);
          }
        },
        redo: async () => {
          if (!beginConvert(id)) throw stillInFlight(id);
          try {
            if (series) await series.reversal.redo();
            await dataService.convertEventToTodo(id, {
              order: CONVERT_TODO_ORDER,
            });
            notifyConverted();
            reload();
            await refetchTodos();
          } catch (err) {
            logServiceError(
              "ItemConversion",
              `redo convertEventToTodo (${id})`,
              err,
            );
            if (series) reload();
            throw err;
          } finally {
            endConvert(id);
          }
        },
      });
    },
    [
      push,
      dataService,
      reload,
      refetchTodos,
      beginConvert,
      endConvert,
      notifyConverted,
    ],
  );

  /**
   * #3256: `asked` as they stand once the question is answered, for the undo.
   * A move on the timechart may have been saved while it was open, and a link
   * taken off elsewhere is not the undo's to make again. One the user was not
   * asked about stays out, so the service refuses the conversion.
   */
  const withSavedLinks = useCallback(
    async (
      id: string,
      asked: readonly TodoGoalLink[],
    ): Promise<readonly TodoGoalLink[]> => {
      if (asked.length === 0) return asked;
      const goalIds = new Set(asked.map((l) => l.goalId));
      try {
        const saved = await dataService.fetchGoalLinksOfTodo(id);
        return saved.filter((l) => goalIds.has(l.goalId));
      } catch (err) {
        logServiceError(
          "ItemConversion",
          `read the goal links of ${id} before convertTodoToEvent`,
          err,
        );
        return asked;
      }
    },
    [dataService],
  );

  const pushTodoToEventUndo = useCallback(
    (
      before: TodoNode,
      placement: EventPlacement,
      unlinked: readonly TodoGoalLink[],
    ) => {
      if (!push) return;
      const id = before.id;
      const patch = todoRestorePatch(before);
      // What the last conversion took off, for the next undo.
      let links = unlinked;
      // A redo that failed may have left the Todo without them. Read then,
      // they would be none, and this is the only record of what they were.
      let linksMayBeGone = false;
      // A failed undo is kept for another press. That press must not convert
      // a row that is a Todo already, or what is left would never be written.
      let todoIsBack = false;
      push("itemConversion", {
        label: UNDO_LABEL_TO_EVENT,
        undo: async () => {
          if (!beginConvert(id)) throw stillInFlight(id);
          try {
            // Role first: tasks_payload does not exist until this lands, so
            // the field patch would have nothing to write onto, and a link
            // can only point at a Todo.
            if (!todoIsBack) {
              await dataService.convertEventToTodo(id, { order: before.order });
              todoIsBack = true;
              // The role is back even if a write below fails (#3053).
              notifyConverted();
            }
            await dataService.updateTodo(id, patch);
            for (const { goalId, chartOrder } of links) {
              await dataService.linkGoalTodo(goalId, id);
              if (chartOrder !== null)
                await dataService.setGoalTodoLinkOrder(goalId, id, chartOrder);
            }
            reload();
            await refetchTodos();
          } catch (err) {
            logServiceError(
              "ItemConversion",
              `undo convertTodoToEvent (${id})`,
              err,
            );
            // The Todo is back without the rest: show what there is.
            if (todoIsBack) {
              reload();
              void refetchTodos();
            }
            throw err;
          } finally {
            endConvert(id);
          }
        },
        redo: async () => {
          if (!beginConvert(id)) throw stillInFlight(id);
          try {
            if (!linksMayBeGone) links = await withSavedLinks(id, unlinked);
            await writeToEvent(dataService, id, placement, links);
            linksMayBeGone = false;
            todoIsBack = false;
            notifyConverted();
            reload();
            await refetchTodos();
          } catch (err) {
            logServiceError(
              "ItemConversion",
              `redo convertTodoToEvent (${id})`,
              err,
            );
            // The host only says that the redo failed. That the links went
            // too is known here alone.
            if (
              err instanceof ItemConversionError &&
              err.reason === "goalsUnlinked"
            ) {
              linksMayBeGone = true;
              showToast("danger", t("itemConvert.failedGoalsUnlinked"));
            }
            throw err;
          } finally {
            endConvert(id);
          }
        },
      });
    },
    [
      push,
      dataService,
      reload,
      refetchTodos,
      beginConvert,
      endConvert,
      notifyConverted,
      withSavedLinks,
      showToast,
      t,
    ],
  );

  /**
   * #2934: the write half for an occurrence of a series, once the scope is
   * chosen: (1) the row leaves its series, (2) the plain conversion. When (2)
   * fails after (1) landed, (1) is undone so "conversion failed" still means
   * nothing changed — and when that does not land either, the toast says the
   * repeat is not as it was rather than claiming nothing happened.
   */
  const convertOutOfSeries = useCallback(
    async (
      series: SeriesConversion,
      item: ScheduleItem,
      scope: RepeatScope,
    ): Promise<void> => {
      const id = item.id;
      const reversal = await series.release(item, scope);
      if (!reversal) {
        // Nothing was split; the repeat layer has said so. The re-read takes
        // back the bubble and the editor this press closed over a live row.
        reload();
        return;
      }
      try {
        await dataService.convertEventToTodo(id, { order: CONVERT_TODO_ORDER });
      } catch (err) {
        logServiceError("ItemConversion", `convertEventToTodo (${id})`, err);
        try {
          await reversal.undo();
          showToast("danger", t("itemConvert.failed"));
        } catch (undoErr) {
          logServiceError(
            "ItemConversion",
            `put the series back after a failed conversion (${id})`,
            undoErr,
          );
          showToast("danger", t("itemConvert.failedSeriesChanged"));
        }
        reload();
        return;
      }
      // First in the success branch, for the #1637 reason given below.
      pushEventToTodoUndo(item, { reversal, scope });
      notifyConverted();
      reload();
      void refetchTodos();
      showToast("success", t("itemConvert.toTodoDone"));
    },
    [
      dataService,
      reload,
      refetchTodos,
      showToast,
      pushEventToTodoUndo,
      notifyConverted,
      t,
    ],
  );

  const handleConvertToTodo = useCallback(
    (id: string) => {
      const item = scheduleItemById(id, rangeItems, contextItems);
      if (!item) return;
      // #2934: an occurrence of a series asks which of the series' days go
      // with it, once, and writes nothing until it is answered. The Todo is
      // always the one open row — a Todo has no repeat (#2674).
      if (eventToTodoBlock(item)) {
        void seriesConversion.askScope(item).then((scope) => {
          if (!scope) return;
          // Claimed on the way out of the dialog, as the plain path does.
          if (!beginConvert(id)) return;
          closePopover();
          closeEditor();
          void convertOutOfSeries(seriesConversion, item, scope).finally(() =>
            endConvert(id),
          );
        });
        return;
      }
      void askConfirm({
        message: t("itemConvert.toTodoConfirm", {
          title: item.title || t("scheduleCalendar.newEvent"),
        }),
        confirmLabel: t("itemConvert.toTodo"),
        cancelLabel: t("common.cancel"),
      }).then((ok) => {
        if (!ok) return;
        // Still claimed synchronously on the way out of the dialog (#434): the
        // answer arrives in an event handler, so nothing runs between this and
        // the write that could let a second click through.
        if (!beginConvert(id)) return;
        closePopover();
        closeEditor();
        // order 0 = the top of the root group, the slot addNode aims a new
        // todo at. It does NOT shift the existing siblings down the way
        // addNode does: that would be a second, unrelated write over every
        // root row, and a tie in sort_order only costs an arbitrary order
        // between two rows.
        void dataService
          .convertEventToTodo(id, { order: CONVERT_TODO_ORDER })
          .then(() => {
            // Pushed inside the success branch: a failed write or a declined
            // confirm must leave nothing on the stack to "undo". And FIRST in
            // it (#1637): the write has landed, so the command is owed no
            // matter what the two re-reads below do — a re-read that throws
            // used to skip the push and leave a converted row with a disabled
            // Undo.
            pushEventToTodoUndo(item);
            notifyConverted();
            reload();
            void refetchTodos();
          })
          .then(() => showToast("success", t("itemConvert.toTodoDone")))
          .catch((err) => {
            logServiceError(
              "ItemConversion",
              `convertEventToTodo (${id})`,
              err,
            );
            showToast("danger", t("itemConvert.failed"));
          })
          .finally(() => endConvert(id));
      });
    },
    [
      rangeItems,
      contextItems,
      dataService,
      reload,
      refetchTodos,
      showToast,
      askConfirm,
      seriesConversion,
      closePopover,
      pushEventToTodoUndo,
      notifyConverted,
      closeEditor,
      beginConvert,
      endConvert,
      convertOutOfSeries,
      t,
    ],
  );

  /**
   * #3251: `todo` with the place it was given by hand on the timechart, for
   * the undo to put back. The tree may still hold the place from before: a
   * move is written past it, and reaches it with its next read. A move still
   * being written goes first, for its write would find no todo row to put the
   * number on, and be refused with the rest of its rows.
   *
   * A failure here does not stop the conversion the user asked for. The place
   * then comes from what is known, and is at worst the one the tree holds.
   */
  const withSavedPlace = useCallback(
    async (todo: TodoNode): Promise<TodoNode> => {
      let known = todo;
      try {
        const { todos } = await sourcesOnceSaved(dataService, {
          goals: [],
          links: [],
          todos: [todo],
        });
        known = todos[0] ?? todo;
        const saved = await dataService.getTodoById(todo.id);
        return saved ? { ...known, chartOrder: saved.chartOrder } : known;
      } catch (err) {
        logServiceError(
          "ItemConversion",
          `read the place of ${todo.id} before convertTodoToEvent`,
          err,
        );
        return known;
      }
    },
    [dataService],
  );

  /** The question before Todo → Event: what it costs this Todo (#3256). */
  const toEventQuestion = useCallback(
    (todo: TodoNode, links: readonly TodoGoalLink[]) => {
      const title = todo.title || t("common.untitled");
      // A child Todo loses its parent link (events have no hierarchy), and
      // the dialog is the only place that can say so before it happens.
      const isChild = todo.parentId != null;
      const cancelLabel = t("common.cancel");
      if (links.length === 0) {
        return {
          message: t(
            isChild
              ? "itemConvert.toEventConfirmChild"
              : "itemConvert.toEventConfirm",
            { title },
          ),
          confirmLabel: t("itemConvert.toEvent"),
          cancelLabel,
        };
      }
      const [first, second] = links.map((l) => {
        const goalTitle = l.goalTitle || t("common.untitled");
        // Not on any screen, so the name alone would look like a mistake.
        return l.goalInTrash
          ? t("itemConvert.goalInTrash", { title: goalTitle })
          : goalTitle;
      });
      const goals =
        links.length === 1
          ? t("itemConvert.goalsOne", { first })
          : links.length === 2
            ? t("itemConvert.goalsTwo", { first, second })
            : t("itemConvert.goalsMore", { first, rest: links.length - 1 });
      return {
        message: t(
          isChild
            ? "itemConvert.toEventGoalConfirmChild"
            : "itemConvert.toEventGoalConfirm",
          { title, goals },
        ),
        confirmLabel: t("itemConvert.unlinkAndConvert"),
        cancelLabel,
      };
    },
    [t],
  );

  /** What to say when Todo → Event did not happen. */
  const toEventFailure = useCallback(
    (err: unknown): string => {
      const reason = err instanceof ItemConversionError ? err.reason : null;
      switch (reason) {
        // The DB sees children the live tree cannot (trashed ones still hold
        // the 0009 FK), so that refusal gets its own sentence — "conversion
        // failed" would send the user looking for a network problem.
        case "children":
          return t("itemConvert.childrenBlockedServer");
        case "goals":
          return t("itemConvert.goalsChanged");
        case "goalsUnlinked":
          return t("itemConvert.failedGoalsUnlinked");
        default:
          return t("itemConvert.failed");
      }
    },
    [t],
  );

  const handleConvertToEvent = useCallback(
    (id: string) => {
      const todo = todoNodes.find((n) => n.id === id);
      if (!todo) return;
      // D-20260810-sched-4. The service repeats this check against the DB
      // (soft-deleted children are invisible here but still hold the FK); this
      // one exists so the common case gets a sentence instead of a red toast.
      const blocked = todoToEventBlock(todoNodes, id);
      if (blocked) {
        void askConfirm({
          message: t("itemConvert.childrenBlocked", {
            title: blocked.title,
            count: blocked.childCount,
          }),
          confirmLabel: t("common.ok"),
        });
        return;
      }
      const convert = async (asked: readonly TodoGoalLink[]): Promise<void> => {
        // Computed once and reused by the redo, so the two can never disagree
        // about where the event landed.
        const placement = todoToEventPlacement(todo, listDate);
        try {
          const before = await withSavedPlace(todo);
          const links = await withSavedLinks(id, asked);
          await writeToEvent(dataService, id, placement, links);
          // Before the re-reads, for the #1637 reason spelled out on the
          // Event → Todo branch above.
          pushTodoToEventUndo(before, placement, links);
          notifyConverted();
          reload();
          void refetchTodos();
          // #1642 P8 (K-11): the same word the Event → Todo branch above
          // says. This direction said nothing, so the only sign it worked
          // was the todo leaving the list the user was looking at.
          showToast(
            "success",
            t(
              links.length > 0
                ? "itemConvert.toEventUnlinkedDone"
                : "itemConvert.toEventDone",
            ),
          );
        } catch (err) {
          logServiceError("ItemConversion", `convertTodoToEvent (${id})`, err);
          showToast("danger", toEventFailure(err));
        }
      };
      if (!beginAsk(id)) return;
      void dataService
        .fetchGoalLinksOfTodo(id)
        .finally(() => endAsk(id))
        .then(
          async (links) => {
            if (!(await askConfirm(toEventQuestion(todo, links)))) return;
            if (!beginConvert(id)) return;
            closePopover();
            closeTodoDetail();
            await convert(links).finally(() => endConvert(id));
          },
          (err) => {
            logServiceError(
              "ItemConversion",
              `read the goal links of ${id}`,
              err,
            );
            showToast("danger", t("itemConvert.failed"));
          },
        );
    },
    [
      todoNodes,
      dataService,
      listDate,
      reload,
      refetchTodos,
      showToast,
      askConfirm,
      closePopover,
      closeTodoDetail,
      withSavedPlace,
      withSavedLinks,
      toEventQuestion,
      toEventFailure,
      pushTodoToEventUndo,
      notifyConverted,
      beginAsk,
      endAsk,
      beginConvert,
      endConvert,
      t,
    ],
  );

  return { handleConvertToTodo, handleConvertToEvent };
}
