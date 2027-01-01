import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RoutineProvider,
  ScheduleItemsProvider,
  TagGroupProvider,
  WikiTagsUnifiedProvider,
  WIDE_QUERY,
  frequencyLabel,
  todoScheduleSlot,
  useConfirmDialog,
  useItemPanelOptional,
  useMediaQuery,
  useRoutineContext,
  useScheduleItemsContext,
  useScheduleItemsRoutineSync,
  useSyncDomains,
  useToast,
  useTodoTreeContext,
  useTranslation,
  useUndoRedoOptional,
  type DataService,
  type EventEditorItem,
  type FrequencyEditorValue,
  type ItemPanelRequest,
} from "@life-editor/shared";
import { ScheduleOverlayHost } from "./ScheduleOverlayHost";
import { TodoTreeHost } from "./TodoTreeHost";
import { useCreatePanelNotes } from "./useCreatePanelNotes";
import { useCreatePanelMemoNote } from "./useCreatePanelMemoNote";
import { useCreatePanelTags } from "./useCreatePanelTags";
import { useVisibleRangeItems } from "./useVisibleRangeItems";
import { useRepeatUndoGate } from "./useRepeatUndoGate";
import { useScheduleMutations } from "./useScheduleMutations";
import { useItemConversion } from "./useItemConversion";
import { useScheduleTodoChips } from "./useScheduleTodoChips";
import { useScheduleCreateFlow } from "./useScheduleCreateFlow";
import { useTagFilterPanel } from "./useTagFilterPanel";
import { toEditorItem } from "./scheduleViewModels";
import { scheduleItemById, selectionSurface } from "./scheduleSelectionSurface";
import { useScheduleCopy } from "./scheduleCopy";
import { useTodoLinking } from "./useTodoLinking";
import { useScheduleWriteErrors } from "./useScheduleWriteErrors";
import { useDuplicateTagCopy } from "./useDuplicateTagCopy";
import type { ScheduleCreatePanel } from "./useScheduleOverlays";

/*
 * The Schedule's editor and creation panel, opened from another screen
 * (#2218). Whoever calls `useItemPanelContext().openEdit / openCreate` gets
 * the same panel the Schedule draws, on top of the screen they are on.
 *
 * WHY a second mount of the Schedule's Provider stack rather than lifting it
 * to the global layer (the issue's other option): the five Providers are
 * section-layer on purpose — each fetches its whole domain and subscribes to
 * Realtime, and lifting them would make every screen pay for the calendar.
 * Here they mount only while a panel is up. The cost is a second fetch while
 * it is open, on a screen that already has a copy (Connect's tag screen mounts
 * WikiTagsUnified).
 *
 * WHY the Schedule's own hooks rather than a slimmer write path: "the same
 * panel" includes what its buttons do — the this/future/all question on a
 * repeating row, the undo entry, the Event ⇄ Todo conversion. Those live in
 * useScheduleMutations / useItemConversion / useScheduleTodoChips, so this
 * host calls them as CalendarTab does and renders the same
 * <ScheduleOverlayHost>. What it leaves out is everything that draws the
 * calendar: the grid, its filters, the sidebar and the bubble.
 *
 * Undo: the Providers below expire their undo entries when they unmount, so an
 * edit made here can be undone while the panel is open and not after it — the
 * same rule as leaving the Schedule section.
 *
 * Not for the Schedule's calendar, which has its own overlay set: calling
 * this there would mount the stack twice.
 *
 * Inside the Schedule section the stack is already mounted, and a second copy
 * must not be: the undo history is app-wide, so its unmount would expire the
 * entries the section's own Providers hold too (#3079). A caller there — the
 * timechart tab (#3068); the calendar's todo detail is wired into the
 * calendar's own overlays and could not be lifted out — puts its own
 * ItemPanelProvider below the section's Providers and draws
 * `SectionItemPanel`: the same surface, written through the Providers already
 * above it, so its edits stay undoable after it shuts.
 */

const NOOP = (): void => {};
const NO_TAGS: string[] = [];

export function ItemPanelHost({
  dataService,
}: {
  dataService: DataService;
}): React.JSX.Element | null {
  const panel = useItemPanelOptional();
  if (!panel?.request) return null;
  return (
    <TodoTreeHost dataService={dataService}>
      <WikiTagsUnifiedProvider dataService={dataService}>
        <TagGroupProvider dataService={dataService}>
          <RoutineProvider dataService={dataService}>
            <ScheduleItemsProvider dataService={dataService}>
              <SectionItemPanel dataService={dataService} />
            </ScheduleItemsProvider>
          </RoutineProvider>
        </TagGroupProvider>
      </WikiTagsUnifiedProvider>
    </TodoTreeHost>
  );
}

/**
 * The panel for the nearest ItemPanelProvider's request, drawn against the
 * Schedule Providers already mounted above it (see the header, #3079).
 */
export function SectionItemPanel({
  dataService,
}: {
  dataService: DataService;
}): React.JSX.Element | null {
  const panel = useItemPanelOptional();
  if (!panel?.request) return null;
  return (
    <ItemPanelSurface
      // A new request starts from a clean slate: the selection, the draft and
      // the "has it been open yet" flag below.
      key={panel.request.seq}
      request={panel.request}
      onClose={panel.close}
      dataService={dataService}
    />
  );
}

function ItemPanelSurface({
  request,
  onClose,
  dataService,
}: {
  request: ItemPanelRequest;
  onClose: () => void;
  dataService: DataService;
}) {
  const { t } = useTranslation();
  const isWide = useMediaQuery(WIDE_QUERY, true);
  const {
    date: today,
    items: contextItems,
    loadDateRange,
    createScheduleItem,
    updateScheduleItem,
    dismiss,
    deleteScheduleItem,
    registerViewMirror,
  } = useScheduleItemsContext();
  const {
    routines,
    convertEventToRoutine,
    updateRoutine,
    deleteRoutine,
    detachRoutine,
    endRoutineSeries,
    releaseRoutineOccurrence,
    updateFutureOccurrences,
  } = useRoutineContext();
  const syncVersion = useSyncDomains("schedule");
  const { ensureRoutineItemsForDateRange, reconcileRoutineScheduleItems } =
    useScheduleItemsRoutineSync({ dataService });
  const {
    nodes: todoNodes,
    addNode,
    updateNode,
    setTodoStatus,
    toggleTodoStatus,
    softDelete: softDeleteTodo,
    refetch: refetchTodos,
  } = useTodoTreeContext();
  const { showToast } = useToast();
  const undoRedo = useUndoRedoOptional();
  const {
    request: confirmRequest,
    ask: askConfirm,
    resolve: resolveConfirm,
  } = useConfirmDialog();
  useRepeatUndoGate(askConfirm);
  const {
    handleAttachError,
    handleRepeatConvertError,
    handleDuplicateError,
    handleDuplicateTagsError,
    handleCreateError,
    handleUpdateError,
  } = useScheduleWriteErrors(showToast);
  const { tagCountOf, copyTagsFrom } = useDuplicateTagCopy(
    handleDuplicateTagsError,
  );

  // The one day this host loads: the row's own day for an event, the seeded
  // day for a creation, today for a todo (its detail reads the tree, not the
  // range).
  const day =
    request.mode === "create"
      ? request.initial.date
      : request.target.role === "event"
        ? request.target.date
        : today;

  // What CalendarTab keeps in useScheduleSelection / useScheduleOverlays,
  // seeded from the request instead of from a click.
  const [selectedId, setSelectedId] = useState<string | null>(
    request.mode === "edit" && request.target.role === "event"
      ? request.target.id
      : null,
  );
  const [overlayOpen, setOverlayOpen] = useState(
    request.mode === "edit" && request.target.role === "event",
  );
  const [createPanel, setCreatePanel] = useState<ScheduleCreatePanel | null>(
    request.mode === "create"
      ? {
          date: request.initial.date,
          start: request.initial.start ?? "09:00",
          end: request.initial.end ?? "10:00",
        }
      : null,
  );

  const {
    todoAddable,
    findTodoChip,
    todoDetailId,
    setTodoDetailId,
    handleTodoChipMove,
    handleTodoChipResize,
    handleTodoChipDropAllDay,
    handleTodoRename,
    handleTodoDelete,
    handleTodoDetailDelete,
  } = useScheduleTodoChips({
    todoNodes,
    updateNode,
    setTodoStatus,
    softDeleteTodo,
    today,
    rangeStart: day,
    rangeEnd: day,
    askConfirm,
  });
  useEffect(() => {
    if (request.mode === "edit" && request.target.role === "task")
      setTodoDetailId(request.target.id);
    // Once, on mount: the key above remounts this for every new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { rangeItems, setRangeItems, patchRange, viewMirror, reload } =
    useVisibleRangeItems({
      loadDateRange,
      rangeStart: day,
      rangeEnd: day,
      refreshKey: syncVersion,
    });
  // #568: the provider's undo commands roll back THIS store, as they do the
  // grid's.
  useEffect(
    () => registerViewMirror(viewMirror),
    [registerViewMirror, viewMirror],
  );

  const selected = useMemo(
    () =>
      selectedId
        ? (scheduleItemById(selectedId, rangeItems, contextItems) ?? null)
        : null,
    [selectedId, rangeItems, contextItems],
  );

  // #2219: the edit panels' 「ノートを添付」 reads the same note list, but
  // only while its picker is open — the create panel's rule, extended.
  const [notePickerOpen, setNotePickerOpen] = useState(false);
  const {
    notes: noteOptions,
    notesError,
    attachNote,
    attachNoteAlongside,
    attachMemoNote,
  } = useCreatePanelNotes({
    dataService,
    active: !!createPanel || notePickerOpen,
    onAttachError: handleAttachError,
    push: undoRedo?.push,
  });
  // #2402: only for a caller that asks for it (see ItemPanelOptions).
  const memoNote = useCreatePanelMemoNote({
    dataService,
    attachMemoNote,
    refetchTodos,
    push: undoRedo?.push,
    onOpenNote: request.options.onOpenMemoNote,
    showToast,
  });
  // #2220: the create panel's tag field — staged there, written here once
  // the new row exists.
  const { tagPool, takeStagedTags, applyTags } = useCreatePanelTags();
  const createTags = useMemo(
    () => ({ take: takeStagedTags, apply: applyTags }),
    [takeStagedTags, applyTags],
  );

  const {
    scopeRequest,
    closeScopeRequest,
    handleScopeChoose,
    handleUpdate,
    handleCreate,
    handleDelete,
    handleDuplicate,
    handleChangeRepeat,
    handleDetachRepeat,
    handleSeriesSave,
    seriesConversion,
    convertSavedToRepeat,
    repeatConverting,
  } = useScheduleMutations({
    rangeItems,
    setRangeItems,
    patchRange,
    reload,
    contextItems,
    rangeStart: day,
    rangeEnd: day,
    today,
    selected,
    setSelectedId,
    onSelectItem: setSelectedId,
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
    onMoveTodoChip: handleTodoChipMove,
    onResizeTodoChip: handleTodoChipResize,
    onDropTodoChipAllDay: handleTodoChipDropAllDay,
    onRepeatConvertFailed: handleRepeatConvertError,
    onDuplicateFailed: handleDuplicateError,
    onCreateFailed: handleCreateError,
    onUpdateFailed: handleUpdateError,
    copyTagsFrom,
    push: undoRedo?.push,
    copySuffix: t("scheduleScreen.copySuffix"),
  });

  const {
    handleCreateSubmit,
    handleCreateSubmitAndOpen,
    handleCreateTodoSubmit,
    handlePlaceTodoSubmit,
    handleCreateTodoSubmitAndOpen,
    handlePlaceTodoSubmitAndOpen,
    handleCreateMemoNote,
  } = useScheduleCreateFlow({
    createPanel,
    setCreatePanel,
    setPopover: NOOP,
    anchorDate: day,
    isWide,
    setSelectedId,
    setOverlayOpen,
    handleCreate,
    addNode,
    updateNode,
    attachNote,
    attachNoteAlongside,
    onAttachError: handleAttachError,
    // There is no calendar lens here to clear.
    clearTagLens: NOOP,
    tags: createTags,
    // #2406: the same two as CalendarTab's — without them the paper's「＋」
    // would draw no todo "and open" and drop a picked repeat.
    openTodoDetail: setTodoDetailId,
    convertToRepeat: convertSavedToRepeat,
    memoNote,
  });

  const {
    weekdayLabels,
    freqCopy,
    repeatLabels,
    createPanelLabels,
    createRepeatField,
    formatDuration,
  } = useScheduleCopy({ isWide, notesError, selectedTagCount: 0 });

  const { handleConvertToTodo, handleConvertToEvent } = useItemConversion({
    dataService,
    rangeItems,
    contextItems,
    todoNodes,
    listDate: today,
    reload,
    refetchTodos,
    showToast,
    askConfirm,
    seriesConversion,
    closePopover: NOOP,
    closeTodoDetail: () => setTodoDetailId(null),
    closeEditor: () => {
      setOverlayOpen(false);
      setSelectedId(null);
    },
    push: undoRedo?.push,
  });
  const todoLinking = useTodoLinking({ dataService });

  // useScheduleRepeats / useScheduleTodayAgenda derive these two from the
  // selection, but those hooks also drive the calendar, which this host lacks.
  const selectedRoutine = useMemo(
    () =>
      selected?.routineId != null
        ? (routines.find((r) => r.id === selected.routineId) ?? null)
        : null,
    [selected, routines],
  );
  const repeatValue = useMemo<FrequencyEditorValue | null>(
    () =>
      selectedRoutine
        ? {
            frequencyType: selectedRoutine.frequencyType,
            frequencyDays: selectedRoutine.frequencyDays,
            frequencyInterval: selectedRoutine.frequencyInterval,
            frequencyStartDate: selectedRoutine.frequencyStartDate,
            frequencyEndDate: selectedRoutine.frequencyEndDate ?? null,
          }
        : null,
    [selectedRoutine],
  );
  const originDetail = selectedRoutine
    ? frequencyLabel(selectedRoutine, freqCopy, weekdayLabels)
    : undefined;

  // The overlay set takes a tag-filter panel; this host never opens it.
  const noCounts = useMemo(() => new Map<string, number>(), []);
  const tagFilterPanel = useTagFilterPanel({
    selectedTagIds: NO_TAGS,
    tagCounts: noCounts,
    onToggleTag: NOOP,
    onClear: NOOP,
    onApplyGroup: NOOP,
  });

  const editorItem: EventEditorItem | null = toEditorItem(selected);

  /*
   * The request ends when every surface it drew has shut. "Has been open" is
   * tracked because an event's row arrives with the range fetch — before
   * that nothing is open yet, and the request must not end on its first
   * render.
   */
  const anyOpen =
    selectionSurface(isWide).editorOpen(!!editorItem, overlayOpen) ||
    todoDetailId != null ||
    createPanel != null ||
    scopeRequest != null ||
    confirmRequest != null;
  const everOpen = useRef(false);
  useEffect(() => {
    if (anyOpen) everOpen.current = true;
    else if (everOpen.current) onClose();
  }, [anyOpen, onClose]);

  const { onOpenInSchedule, onNavigateToItem } = request.options;
  const openEventInSchedule = useCallback(() => {
    if (!onOpenInSchedule || !selected) return;
    onClose();
    onOpenInSchedule({ id: selected.id, role: "event", date: selected.date });
  }, [onOpenInSchedule, selected, onClose]);
  const openTodoInSchedule = useCallback(
    (id: string) => {
      if (!onOpenInSchedule) return;
      const node = todoNodes.find((n) => n.id === id);
      const slot = node ? todoScheduleSlot(node) : null;
      onClose();
      onOpenInSchedule({ id, role: "task", date: slot?.date ?? null });
    },
    [onOpenInSchedule, todoNodes, onClose],
  );

  return (
    <ScheduleOverlayHost
      isWide={isWide}
      editor={{
        item: editorItem,
        overlayOpen,
        onCloseOverlay: () => setOverlayOpen(false),
        onClearSelection: () => setSelectedId(null),
        askConfirm,
        routineId: selected?.routineId,
        handlers: {
          onSave: handleUpdate,
          onDelete: handleDelete,
        },
        options: {
          originDetail,
          canEditDate: true,
          canEditAllDay: true,
          formatDuration,
        },
        repeat: {
          value: repeatValue,
          weekdayLabels,
          labels: repeatLabels,
          pending: repeatConverting,
          onChange: handleChangeRepeat,
          onDetach: handleDetachRepeat,
          // #2924: a series' repeat change asks this / following / all.
          onSeriesSave: handleSeriesSave,
        },
        onConvertToTodo: handleConvertToTodo,
        onDuplicate: handleDuplicate,
        duplicateTagCount: selected ? tagCountOf(selected) : 0,
        onOpenInSchedule: onOpenInSchedule ? openEventInSchedule : undefined,
      }}
      todoDetail={{
        todoId: todoDetailId,
        todoNodes,
        onClose: () => setTodoDetailId(null),
        writes: {
          updateNode,
          toggleStatus: toggleTodoStatus,
          setStatus: setTodoStatus,
          onDelete: handleTodoDetailDelete,
        },
        onConvertToEvent: handleConvertToEvent,
        linking: todoLinking,
        onNavigateToItem,
        askConfirm,
        onOpenInSchedule: onOpenInSchedule ? openTodoInSchedule : undefined,
      }}
      popover={{
        state: null,
        selected,
        selectedTagCount: 0,
        findTodoChip,
        onClose: NOOP,
        onOpenDetail: NOOP,
        itemActions: {
          onQuickEdit: handleUpdate,
          onDuplicate: handleDuplicate,
          onConvertToTodo: handleConvertToTodo,
          onDelete: handleDelete,
        },
        todoActions: {
          onRename: handleTodoRename,
          onRetime: (id, slot) =>
            handleTodoChipMove(id, slot.date, slot.start, slot.end),
          onDelete: handleTodoDelete,
          onConvertToEvent: handleConvertToEvent,
        },
      }}
      create={{
        panel: createPanel,
        anchorDate: day,
        onClose: () => setCreatePanel(null),
        pools: { todos: todoAddable, notes: noteOptions, tags: tagPool },
        handlers: {
          onSubmitEvent: handleCreateSubmit,
          onSubmitEventAndOpen: handleCreateSubmitAndOpen,
          onCreateTodo: handleCreateTodoSubmit,
          onPlaceTodo: handlePlaceTodoSubmit,
          onCreateTodoAndOpen: handleCreateTodoSubmitAndOpen,
          onPlaceTodoAndOpen: handlePlaceTodoSubmitAndOpen,
          onCreateMemoNote: handleCreateMemoNote,
        },
        formatDuration,
        labels: createPanelLabels,
        repeat: createRepeatField,
      }}
      tagFilter={{ open: false, onClose: NOOP, panel: tagFilterPanel }}
      scope={{
        request: scopeRequest,
        onChoose: handleScopeChoose,
        onClose: closeScopeRequest,
      }}
      confirm={{ request: confirmRequest, onResolve: resolveConfirm }}
      noteAttach={{
        notes: noteOptions,
        notesError,
        // The edit panel still attaches one note at a time (#2219); the
        // create panel's attach takes a list since #2396.
        onAttach: (itemId, draft) => attachNote(itemId, [draft]),
        onOpenChange: setNotePickerOpen,
      }}
    />
  );
}
