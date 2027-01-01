import { useCallback } from "react";
import {
  addDaysKey,
  daysBetweenKeys,
  isTodoChip,
  makeOptimisticScheduleItem,
  resolveCreateReminderOffset,
  scheduleItemLastDate,
  scheduleItemOverlaps,
  shiftScheduleItem,
  touchesSeries,
  type ItemCreateSlot,
  type ScheduleItem,
} from "@life-editor/shared";
import {
  useRepeatMutations,
  type UseRepeatMutationsArgs,
} from "./useRepeatMutations";
import { scheduleItemById } from "./scheduleSelectionSurface";

/*
 * Schedule mutation layer (#280, extracted from CalendarTab): every write path
 * of the Calendar host — create (panel submit — #299), field edits,
 * drag/resize, toggle, dismiss/delete, duplicate.
 *
 * Everything is injected (§3.1 / §6.4): provider callbacks, the visible-range
 * optimistic store, selection callbacks and already-resolved copy strings.
 *
 * #675 moved the repeat / scope machinery out to useRepeatMutations. What is
 * left here never reasons about routines — it only recognises that a row HAS
 * one and hands the decision over through `requestScope`. This hook stays the
 * single entry point the host calls, and re-exports the repeat surface
 * unchanged.
 */

/**
 * A write that rides along with a create and shares its one undo command
 * (#1642 P6, N-08) — see `alongside` on the provider's createScheduleItem.
 */
export type CreateCompanion = (saved: ScheduleItem) => Promise<{
  undo: () => Promise<void>;
  redo: () => Promise<void>;
} | null>;

/**
 * What the user chose when duplicating (#2005, D-20260923-sched-4). Left out,
 * the copy carries no tags — what duplicating did before the choice existed.
 */
export interface DuplicateOptions {
  withTags: boolean;
}

export interface UseScheduleMutationsArgs
  // The repeat layer's inputs ride along and are forwarded whole. Its own two
  // injected writes are not the host's to supply — they are this hook's, and
  // are handed over below.
  extends Omit<
    UseRepeatMutationsArgs,
    "applyOccurrencePatch" | "dismissOccurrence"
  > {
  // Visible-range optimistic store (useVisibleRangeItems)
  rangeItems: ScheduleItem[];
  // Today-anchored provider items (find-by-id + duplicate lookup)
  contextItems: ScheduleItem[];
  // Highlight the given item after a duplicate (host owns selectedId).
  onSelectItem: (id: string) => void;
  // ScheduleItems provider
  createScheduleItem: (
    date: string,
    title: string,
    startTime: string,
    endTime: string,
    opts?: {
      isAllDay?: boolean;
      /** The last day, for an event that runs over several (#3181). */
      endDate?: string;
      content?: string;
      noteId?: string;
      memo?: string;
      /**
       * Minutes before the start to notify, or null for none. LEFT OUT means
       * "use the Settings default" — the provider resolves it, so a caller
       * that has no opinion must not spell one (#1642 W16 / K-07).
       */
      reminderOffset?: number | null;
      onSaved?: (saved: ScheduleItem | null) => void;
      /** The creation panel's note, folded into the create's undo (N-08). */
      alongside?: CreateCompanion;
    },
  ) => string;
  updateScheduleItem: (
    id: string,
    updates: Partial<ScheduleItem>,
    // #1638: a series edit pushes ONE command from the repeat layer, so the
    // single-row write it performs on the way stays out of the history.
    opts?: { skipUndo?: boolean; onFailed?: () => void },
  ) => void;
  dismiss: (id: string) => void;
  deleteScheduleItem: (id: string) => void;
  // Todo-chip drag-to-write (#297 A-2). Todo chips are derived from the
  // TodoTree, not `rangeItems`, so the write lives in the host (which holds
  // todoNodes + updateNode); this layer only routes a todo-chip id to it.
  // Both receive the SYNTHETIC chip id (the host unwraps it). Required — the
  // sole consumer (CalendarTab) always wires them; a read-only host passes
  // no-op handlers rather than omitting them.
  onMoveTodoChip: (
    chipId: string,
    dateISO: string,
    startISO: string,
    endISO: string,
  ) => void;
  onResizeTodoChip: (chipId: string, endISO: string) => void;
  // #562: a timed todo chip dropped back onto the all-day lane — the host
  // rewrites the TodoNode to an all-day candidate (isAllDay:true) on dateISO.
  onDropTodoChipAllDay: (chipId: string, dateISO: string) => void;
  /**
   * A duplicate did not land (#1642 W16 / K-10). Every other write on this
   * hook either reports its failure or is a plain patch the reload snaps back;
   * duplicate did neither, so a refused INSERT left a row on the grid that
   * exists nowhere else and said nothing about it. The host says it out loud,
   * same contract as `onRepeatConvertFailed`.
   */
  onDuplicateFailed: () => void;
  /**
   * A create did not land (#1642 P6, N-07). The same contract as
   * `onDuplicateFailed`: the row is already off the grid by the time this
   * runs, so the words are about what did not happen.
   */
  onCreateFailed: () => void;
  /**
   * An edit, move or resize of one event did not all land (#3181). By the time
   * this runs the range is being read again, so what the grid shows is what
   * was saved and the words only have to say that it is not what was asked for.
   */
  onUpdateFailed: () => void;
  /**
   * The companion that puts a source row's tags on its duplicate (#2005 —
   * see useDuplicateTagCopy). Only asked for when the user chose to carry
   * them; it rides on the create so one Ctrl+Z takes the copy and its tags
   * off together.
   */
  copyTagsFrom: (source: ScheduleItem) => CreateCompanion;
  // Copy, resolved by the host (§6.4)
  copySuffix: string;
}

export function useScheduleMutations(args: UseScheduleMutationsArgs) {
  const {
    rangeItems,
    setRangeItems,
    patchRange,
    reload,
    contextItems,
    rangeStart,
    rangeEnd,
    today,
    selected,
    setSelectedId,
    onSelectItem,
    createScheduleItem,
    updateScheduleItem,
    dismiss,
    deleteScheduleItem,
    routines,
    convertEventToRoutine,
    updateRoutine,
    deleteRoutine,
    detachRoutine,
    endRoutineSeries,
    releaseRoutineOccurrence,
    updateFutureOccurrences,
    ensureRoutineItemsForDateRange,
    reconcileRoutineScheduleItems,
    onMoveTodoChip,
    onResizeTodoChip,
    onDropTodoChipAllDay,
    onRepeatConvertFailed,
    onDuplicateFailed,
    onCreateFailed,
    onUpdateFailed,
    copyTagsFrom,
    push,
    copySuffix,
  } = args;

  // #299: creation is now panel-driven (input → submit → create), so the
  // #278 eager-create + pending-draft guard is gone (there is no default
  // "New event" row to re-focus / de-duplicate anymore). Panelled create runs
  // through `handleCreate` below.

  const findScheduleItem = useCallback(
    (id: string): ScheduleItem | undefined =>
      scheduleItemById(id, rangeItems, contextItems),
    [rangeItems, contextItems],
  );

  // #568 order invariant: provider FIRST, local patch second. The provider's
  // undo command snapshots the row's pre-edit values through the registered
  // view mirror (its own list only covers today), and the mirror makes NO
  // promise about when its `find` catches up with a patch — today's
  // implementation reads a ref updated in an effect, so a same-tick patch is
  // invisible to it, but a mirror answering from live state would hand the
  // provider the post-edit values as the "previous" ones and Ctrl+Z would
  // re-apply the edit instead of reversing it. Calling the provider first is
  // what makes the snapshot correct for EITHER kind of mirror, so every write
  // pair below keeps this order rather than relying on the current lag.
  const applyOccurrencePatch = useCallback(
    (
      id: string,
      patch: Partial<ScheduleItem>,
      opts?: { skipUndo?: boolean },
    ) => {
      updateScheduleItem(id, patch, {
        ...opts,
        // #3181: a refused date used to stay on the grid as if it were saved.
        onFailed: () => {
          reload();
          onUpdateFailed();
        },
      });
      patchRange(id, patch);
    },
    [patchRange, updateScheduleItem, reload, onUpdateFailed],
  );

  const handleDismiss = useCallback(
    (id: string) => {
      dismiss(id);
      setRangeItems((prev) => prev.filter((i) => i.id !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [dismiss, setRangeItems, setSelectedId],
  );

  /*
   * #675: the repeat / scope layer. Declared HERE, between the two
   * single-occurrence writes it needs and the CRUD handlers that need its
   * `requestScope`, because the dependency runs both ways: a chosen scope of
   * "this" performs exactly the write the CRUD path would have made unasked,
   * and a CRUD handler that meets a routine-derived row hands the decision
   * over instead of writing.
   */
  const {
    scopeRequest,
    requestScope,
    closeScopeRequest,
    handleScopeChoose,
    handleChangeRepeat,
    handleDetachRepeat,
    handleSeriesSave,
    seriesConversion,
    convertSavedToRepeat,
    repeatConverting,
  } = useRepeatMutations({
    setRangeItems,
    patchRange,
    reload,
    rangeStart,
    rangeEnd,
    today,
    selected,
    setSelectedId,
    routines,
    convertEventToRoutine,
    updateRoutine,
    deleteRoutine,
    detachRoutine,
    endRoutineSeries,
    releaseRoutineOccurrence,
    updateFutureOccurrences,
    ensureRoutineItemsForDateRange,
    reconcileRoutineScheduleItems,
    onRepeatConvertFailed,
    applyOccurrencePatch,
    dismissOccurrence: handleDismiss,
    push,
  });

  /*
   * Field edits route through here. A routine-derived occurrence whose patch
   * touches anything the template also holds (title / times) parks the WHOLE
   * patch in the scope dialog (#279); everything else applies to the single
   * row. Which fields count — and why an all-day flip disqualifies the times
   * it drags along (#469) — lives in `seriesPropagatableFields`.
   *
   * #628: the patch may now be a batched save carrying both halves at once
   * (retitle + move the day in one press). It goes into the dialog WHOLE, not
   * split into "apply the day now, ask about the title after":
   *
   *   - a cancelled dialog would otherwise leave half the save committed, with
   *     the undo history split across two entries, and
   *   - the day is what the "this and later" scope anchors on, so the anchor
   *     has to be the day the user is moving the row TO.
   *
   * Hence the snapshot below carries the patched date. Everything else on it
   * is read as-is (`id`, `routineId`), and the occurrence write in
   * handleScopeChoose applies the full patch in every scope.
   */
  const handleUpdate = useCallback(
    (id: string, patch: Partial<ScheduleItem>) => {
      const item = findScheduleItem(id);
      if (item?.routineId && touchesSeries(patch)) {
        requestScope({
          mode: "edit",
          item: { ...item, date: patch.date ?? item.date },
          patch,
        });
        return;
      }
      applyOccurrencePatch(id, patch);
    },
    [findScheduleItem, applyOccurrencePatch, requestScope],
  );

  /*
   * #1373 removed `handleToggle`, the event-completion write behind the
   * status pill and the editor's 完了にする button. Both are gone, so nothing
   * in the UI can flip an event any more. The provider-side
   * `toggleComplete` (useScheduleItemsCRUD, with its undo command) STAYS —
   * the `completed` column and the MCP `set_schedule_complete` tool both
   * remain, and that hook is their write path.
   */

  // #299: the single create path. Panelled create (Desktop overlay + Mobile
  // QuickCaptureSheet) hands over the target day + title + times already
  // resolved (the empty-slot click prefills the times from the slot; the
  // toolbar / FAB seed defaults). Optimistically mirrors the INSERT into the
  // visible range and returns the new id. No eager draft, no selection: the
  // panel closes and the row simply appears (the #278 pending-draft guard is
  // retired with the eager-create flow it protected).
  //
  // `onSaved` fires when the row actually reached the DB (null = it did not).
  // The returned id names the optimistic row, so anything that writes with an
  // FK to it — the #376 note link — has to wait for this instead.
  //
  // The slot arrives whole (#940): the panel now owns the day and the all-day
  // switch as well as the times, so the four travel together instead of the
  // caller reading the date off its own state — which is how a panel that
  // lets you change the day ends up creating on the day you left.
  //
  // #1642 P6: a create that did not land is handled the way the duplicate's
  // is (K-10) — the optimistic row comes off the grid, the selection lets go
  // of it and the host says so (N-07). It used to do none of the three. The
  // reminder is resolved here and handed down, so the optimistic row carries
  // the same one the provider writes (N-12), and `alongside` is the panel's
  // note riding on the create's undo (N-08).
  const handleCreate = useCallback(
    (
      slot: ItemCreateSlot,
      title: string,
      onSaved?: (saved: ScheduleItem | null) => void,
      alongside?: CreateCompanion,
    ): string => {
      const { date, start, end, isAllDay, endDate } = slot;
      const reminderOffset = resolveCreateReminderOffset(isAllDay);
      const id = createScheduleItem(date, title, start, end, {
        isAllDay,
        endDate,
        reminderOffset,
        alongside,
        onSaved: (saved) => {
          if (!saved) {
            setRangeItems((prev) => prev.filter((i) => i.id !== id));
            setSelectedId((current) => (current === id ? null : current));
            onCreateFailed();
          }
          onSaved?.(saved);
        },
      });
      setRangeItems((prev) => [
        ...prev,
        {
          ...makeOptimisticScheduleItem(
            id,
            date,
            title,
            start,
            end,
            reminderOffset,
          ),
          isAllDay,
          endDate,
        },
      ]);
      return id;
    },
    [createScheduleItem, setRangeItems, setSelectedId, onCreateFailed],
  );

  const handleMoveItem = useCallback(
    (id: string, dateISO: string, startISO: string, endISO: string) => {
      // A-2 (#297): a todo chip drag writes scheduledAt/scheduledEndAt on the
      // underlying TodoNode. The host owns that write (it holds todoNodes +
      // updateNode); this layer only routes.
      if (isTodoChip(id)) {
        onMoveTodoChip(id, dateISO, startISO, endISO);
        return;
      }
      const item = findScheduleItem(id);
      // Same-day drag of a routine occurrence is a time edit → scope dialog
      // (#279). A cross-day drag stays occurrence-level without asking: the
      // routine template has no concrete date to propagate a day move to.
      if (item?.routineId && dateISO === item.date) {
        requestScope({
          mode: "edit",
          item,
          patch: { startTime: startISO, endTime: endISO },
        });
        return;
      }
      applyOccurrencePatch(id, {
        date: dateISO,
        startTime: startISO,
        endTime: endISO,
      });
    },
    [findScheduleItem, applyOccurrencePatch, onMoveTodoChip, requestScope],
  );

  /*
   * #3181: a drag of any one day of an event that runs over several. `by` is
   * how far the grabbed row went, and the event goes that far as a whole. The
   * event is looked up by id because the grabbed row is only a drawn part of
   * it. `endDate` is always in the patch, so an undo puts the last day back
   * with the first. No repeat question: an occurrence has one day.
   */
  const handleShiftItem = useCallback(
    (id: string, by: { days: number; minutes: number }) => {
      const item = findScheduleItem(id);
      if (!item) return;
      const { date, startTime, endTime, endDate } = shiftScheduleItem(item, by);
      // Times only when they moved: an all-day event keeps the ones an "all
      // day" switched off would bring back.
      const moved = by.minutes === 0 ? {} : { startTime, endTime };
      applyOccurrencePatch(id, { date, endDate, ...moved });
    },
    [findScheduleItem, applyOccurrencePatch],
  );

  // #562: drop on the all-day lane → back to all-day. A todo chip routes to
  // the host's TodoNode write; a ScheduleItem flips isAllDay on the single
  // occurrence — same reasoning as #469: the routine template has no isAllDay
  // to propagate one to, so no scope dialog even for a routine occurrence.
  // The times are left as they are so an all-day OFF flip later restores them.
  //
  // #3181: `fromDateISO` comes with one day of an event of several, and the
  // event moves by the distance between the two days, over as many days as it
  // was drawn on. An end at 0:00 draws no last day, so that day goes too:
  // kept, turning the event all-day would add a day nobody saw.
  const handleDropAllDay = useCallback(
    (id: string, dateISO: string, fromDateISO?: string) => {
      if (isTodoChip(id)) {
        onDropTodoChipAllDay(id, dateISO);
        return;
      }
      const item =
        fromDateISO === undefined ? undefined : findScheduleItem(id);
      if (!item || fromDateISO === undefined) {
        applyOccurrencePatch(id, { date: dateISO, isAllDay: true });
        return;
      }
      const last = scheduleItemLastDate(item);
      const { date, endDate } = shiftScheduleItem(
        {
          ...item,
          endDate: scheduleItemOverlaps(item, last, last)
            ? last
            : addDaysKey(last, -1),
        },
        { days: daysBetweenKeys(fromDateISO, dateISO) },
      );
      applyOccurrencePatch(id, { date, endDate, isAllDay: true });
    },
    [findScheduleItem, applyOccurrencePatch, onDropTodoChipAllDay],
  );

  const handleResizeItem = useCallback(
    (id: string, endISO: string, rowDateISO?: string) => {
      // A-2 (#297): a todo chip resize writes scheduledEndAt (see handleMoveItem).
      if (isTodoChip(id)) {
        onResizeTodoChip(id, endISO);
        return;
      }
      const item = findScheduleItem(id);
      if (item?.routineId) {
        requestScope({ mode: "edit", item, patch: { endTime: endISO } });
        return;
      }
      // #3181: the day the handle was on comes along for an event of several
      // days, because the new end is a time of THAT day. On the event's own
      // first day (an end at 0:00 draws no second one) it ends there.
      if (item && rowDateISO !== undefined) {
        if (rowDateISO <= item.date) {
          applyOccurrencePatch(id, { endTime: endISO, endDate: undefined });
          return;
        }
        // Pulled to the bottom edge, it ends as the day after begins, which is
        // how an end at midnight is stored once there is an end date.
        const midnight = endISO === "24:00";
        applyOccurrencePatch(id, {
          endTime: midnight ? "00:00" : endISO,
          endDate: midnight ? addDaysKey(rowDateISO, 1) : rowDateISO,
        });
        return;
      }
      applyOccurrencePatch(id, { endTime: endISO });
    },
    [findScheduleItem, applyOccurrencePatch, onResizeTodoChip, requestScope],
  );

  // Delete routes every entry point (editor pane, context menu) through one
  // gate: a routine-derived occurrence opens the scope dialog (#279) — a
  // plain single-row delete would let the generator revive it (Issue 017) —
  // while a manual item soft-deletes directly.
  const handleDelete = useCallback(
    (id: string) => {
      const item = findScheduleItem(id);
      if (item?.routineId) {
        requestScope({ mode: "delete", item });
        return;
      }
      deleteScheduleItem(id);
      setRangeItems((prev) => prev.filter((i) => i.id !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [
      findScheduleItem,
      deleteScheduleItem,
      setRangeItems,
      setSelectedId,
      requestScope,
    ],
  );

  const handleRename = useCallback(
    (id: string, title: string) => {
      handleUpdate(id, { title });
    },
    [handleUpdate],
  );

  // Deliberately NOT routed through the #278 draft guard: Duplicate is an
  // explicit context-menu action (not an accidental empty-slot click), and
  // the copy carries a real title, so it neither scatters default drafts nor
  // becomes one itself.
  //
  // #2005: `withTags` hands the source's tags to the create as its companion,
  // on the same one undo entry as the copy (see `copyTagsFrom`).
  //
  // #2406: the write itself is shared with `handleDuplicateOnto` below, so a
  // copy made from the creation panel undoes and fails as this one does.
  const writeDuplicate = useCallback(
    (
      src: ScheduleItem,
      date: string,
      title: string,
      alongside?: CreateCompanion,
    ): string => {
      // createScheduleItem folds date/title/times + isAllDay/content/noteId/
      // memo into a single INSERT (#223 → QA fix): memo used to be patched with
      // a follow-up updateScheduleItem, but that UPDATE could race ahead of the
      // create's INSERT (unordered Promises) and miss the row. Carrying memo in
      // the create arg makes the memo write atomic AND keeps duplicate on one
      // undo entry (the create's own undo), so Ctrl+Z removes the copy once.
      // #3181: as many days as the source, from the copy's own first one.
      const { endDate } = shiftScheduleItem(src, {
        days: daysBetweenKeys(src.date, date),
      });
      const newId = createScheduleItem(
        date,
        title,
        src.startTime,
        src.endTime,
        {
          isAllDay: src.isAllDay,
          endDate,
          content: src.content ?? undefined,
          noteId: src.noteId ?? undefined,
          memo: src.memo ?? undefined,
          /*
           * #1642 W16 / K-07: the reminder travels with the copy. Left out,
           * the provider filled in the Settings default, so duplicating an
           * event whose reminder the user had changed handed back a copy set
           * to something else — silently, since a reminder has no face on the
           * grid. `undefined` still means "no opinion", which is what a source
           * row that never carried one should say.
           */
          reminderOffset: src.reminderOffset,
          /*
           * K-10: the row below is optimistic, and until now nothing took it
           * back. A refused INSERT left a copy on the grid that exists in no
           * store but this one — clicking it opens an editor writing to an id
           * the server never saw, and only a reload made it go away.
           */
          onSaved: (saved) => {
            if (saved) return;
            setRangeItems((prev) => prev.filter((i) => i.id !== newId));
            // The copy was selected on creation; leaving the selection on a
            // row that is gone points the editor and the bubble at nothing.
            setSelectedId((current) => (current === newId ? null : current));
            onDuplicateFailed();
          },
          ...(alongside ? { alongside } : {}),
        },
      );
      setRangeItems((prev) => [
        ...prev,
        {
          ...makeOptimisticScheduleItem(
            newId,
            date,
            title,
            src.startTime,
            src.endTime,
          ),
          isAllDay: src.isAllDay ?? false,
          endDate,
          content: src.content ?? null,
          noteId: src.noteId ?? null,
          memo: src.memo ?? null,
          reminderOffset: src.reminderOffset,
        },
      ]);
      return newId;
    },
    [createScheduleItem, setRangeItems, setSelectedId, onDuplicateFailed],
  );

  const handleDuplicate = useCallback(
    (id: string, options?: DuplicateOptions) => {
      const src = scheduleItemById(id, rangeItems, contextItems);
      if (!src) return;
      const newId = writeDuplicate(
        src,
        src.date,
        `${src.title}${copySuffix}`,
        options?.withTags ? copyTagsFrom(src) : undefined,
      );
      onSelectItem(newId);
    },
    [
      rangeItems,
      contextItems,
      writeDuplicate,
      onSelectItem,
      copyTagsFrom,
      copySuffix,
    ],
  );

  /*
   * #2406: the creation panel's 「既存から選ぶ」 — a copy of `src` on `date`,
   * at the same time of day. The original is only read. The title stays as it
   * is: the suffix tells a copy from its source side by side on one day, and
   * this one is what the user asked to have on another. The caller chooses
   * what the selection does, and `src` arrives whole because the panel's list
   * reaches beyond the visible range the lookup above reads.
   */
  const handleDuplicateOnto = useCallback(
    (src: ScheduleItem, date: string, alongside?: CreateCompanion): string =>
      writeDuplicate(src, date, src.title, alongside),
    [writeDuplicate],
  );

  // Unchanged shape (#675): the repeat half is re-exported straight through,
  // so the host sees one surface and cannot tell the split happened.
  return {
    // #279 scope dialog state (→ useRepeatMutations)
    scopeRequest,
    closeScopeRequest,
    handleScopeChoose,
    // CRUD + create entry points
    handleUpdate,
    handleCreate,
    handleMoveItem,
    handleShiftItem,
    handleResizeItem,
    handleDropAllDay,
    handleDismiss,
    handleDelete,
    handleRename,
    handleDuplicate,
    handleDuplicateOnto,
    // Repeat section (#185 Step 3 / #279 → useRepeatMutations)
    handleChangeRepeat,
    handleDetachRepeat,
    // #2924: a series' repeat change, parked for the scope dialog
    handleSeriesSave,
    // #2934 / #2959: an occurrence's Event → Todo, for useItemConversion
    seriesConversion,
    // #2406: the creation panel's repeat (→ useRepeatEditorMutations)
    convertSavedToRepeat,
    repeatConverting,
  };
}
