import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useScheduleItemsContext,
  useRoutineContext,
  useSyncDomains,
  useTodoTreeContext,
  useTagGroupContext,
  useWikiTagsUnifiedContext,
  useTranslation,
  useMediaQuery,
  useRightSidebarOptional,
  useUndoRedoOptional,
  RightSidebarPortal,
  ScheduleRangeErrorBanner,
  useConfirmDialog,
  useScheduleItemsRoutineSync,
  useToast,
  useMinuteClock,
  useHolidayColorPref,
  useHolidayVisibilityPref,
  expandScheduleItems,
  isTodoChip,
  scheduleItemOverlaps,
  unwrapTodoChipId,
  type EventEditorItem,
  type DataService,
  type ScheduleFilterConditions,
  type ScheduleFilterKind,
  WIDE_QUERY,
} from "@life-editor/shared";
import { ScheduleSidebar } from "./ScheduleSidebar";
import { CalendarDesktopLayout } from "./CalendarDesktopLayout";
import { CalendarNarrowLayout } from "./CalendarNarrowLayout";
import { ScheduleOverlayHost } from "./ScheduleOverlayHost";
import { useCreatePanelNotes } from "./useCreatePanelNotes";
import { useCreatePanelMemoNote } from "./useCreatePanelMemoNote";
import { useCreatePanelTags } from "./useCreatePanelTags";
import { useCalendarNav, type CalendarNavMemory } from "./useCalendarNav";
import { useTagFilterPanel } from "./useTagFilterPanel";
import { useVisibleRangeItems } from "./useVisibleRangeItems";
import { useRoutineRangeFill } from "./useRoutineRangeFill";
import { useRepeatUndoGate } from "./useRepeatUndoGate";
import { useScheduleMutations } from "./useScheduleMutations";
import {
  useClosePopoverOnOtherSurface,
  useScheduleOverlays,
} from "./useScheduleOverlays";
import { useItemConversion } from "./useItemConversion";
import { useScheduleTodoChips } from "./useScheduleTodoChips";
import { useScheduleRepeats } from "./useScheduleRepeats";
import {
  useScheduleFilterStateOptional,
  useScheduleGridFilters,
} from "./useScheduleGridFilters";
import { useExistingEventPool } from "./useExistingEventPool";
import { useScheduleCreateFlow } from "./useScheduleCreateFlow";
import { useScheduleSelection } from "./useScheduleSelection";
import { useScheduleDayLabels } from "./useScheduleDayLabels";
import { emptiedByFilters } from "./agendaEmptyLabel";
import { useScheduleTodayAgenda } from "./useScheduleTodayAgenda";
import { bubbleTags, todoChipMemo } from "./todoChipPanel";
import { toEditorItem } from "./scheduleViewModels";
import { scheduleItemById } from "./scheduleSelectionSurface";
import { useScheduleCopy } from "./scheduleCopy";
import { useTodoLinking } from "./useTodoLinking";
import { selectNarrowDay } from "./narrowDayTap";
import { useScheduleWriteErrors } from "./useScheduleWriteErrors";
import { useDuplicateTagCopy } from "./useDuplicateTagCopy";
import {
  useRepeatRevealIntent,
  useScheduleShellIntents,
} from "./useScheduleShellIntents";
import { useScheduleLinkFocus } from "./useScheduleLinkFocus";
import type { ScheduleLinkTarget } from "../hooks/useShellNavigation";
import { useTodoAddDialog } from "./useTodoAddDialog";

/*
 * Calendar tab (target-IA host). Assembles the shared presentational parts
 * (ScheduleToolbar / WeekTimeGrid / MonthGrid / AgendaList / EventEditorPane)
 * into the day/week/month calendar, the "今日の流れ"
 * rightSidebar (RightSidebarPortal), and the Mobile month screen whose day
 * taps open that same sidebar (#1148 — narrow's own day list was retired
 * there, and the Quick-capture sheet is now reached from the sidebar's pill).
 *
 * Data flows ONLY through useScheduleItemsContext (§3.1). The provider is
 * anchored on today (MainScreen injects no `date`), so context.items backs the
 * "今日の流れ" panel + the routine-completion summary, while the calendar grid
 * reads its own visible range via loadDateRange and patches it optimistically
 * (mirrors the pre-target ScheduleCalendarView). i18n is resolved here and
 * injected into the pure parts (§6.4).
 *
 * #889 lifted the VIEW half and the loose hook groups out into sibling files
 * under `web/src/schedule/`. The import block above is that inventory and is
 * deliberately the only copy of it (§0) — the list this paragraph used to
 * carry named four files and went stale on the very next extraction.
 *
 * What stays here is the wiring: the Provider reads, the order the hooks feed
 * each other in, and the decisions the parts must not be free to answer for
 * themselves — which of the two failure surfaces is right (#296), where the
 * sidebar portal and the single shared overlay set are mounted, and which
 * layout renders at all. #1642 P2 took the last pieces of CONTENT out (the
 * failure toasts, the shell intents and the todo create dialog, each into a
 * hook of its own): a new feature should land in the hook that owns its part,
 * not here.
 */

export function CalendarTab({
  dataService,
  pendingSelectEvent,
  onConsumePendingEvent,
  pendingNewTodo = false,
  onConsumeNewTodo,
  pendingSelectTodoId = null,
  onConsumePendingSelect,
  pendingTodoTray = false,
  onConsumeTodoTray,
  pendingLinkFocus = null,
  onConsumeLinkFocus,
  pendingRepeatReveal = null,
  onConsumeRepeatReveal,
  onNavigateToItem,
  onTodoDetailClose,
  onOpenTag,
  navMemory,
}: {
  dataService: DataService;
  /**
   * "Open this event" intent from the command palette (#503) — the same
   * pending-select idiom Notes / Daily / Kanban consume, plus the date: the
   * grid shows one window at a time, so an id alone would select a row that is
   * not on screen.
   */
  pendingSelectEvent?: { id: string; date: string } | null;
  /** Called once the intent has been acted on, so re-entry does not re-select. */
  onConsumePendingEvent?: () => void;
  /*
   * The shell's three TODO intents (#1153). They used to be consumed by the
   * Kanban tab; with that tab retired this host is where they land, and each
   * one is the same pending-flag idiom the event intent above uses — consumed
   * once, so re-entering the section never re-fires it.
   */
  /** global:new-task — show the todos and open the create dialog. */
  pendingNewTodo?: boolean;
  onConsumeNewTodo?: () => void;
  /** A todo to open, from a "[[" link click or the palette (#370 / #507). */
  pendingSelectTodoId?: string | null;
  onConsumePendingSelect?: () => void;
  /** nav:tasks — just show the todos (the side column's Todo kind). */
  pendingTodoTray?: boolean;
  onConsumeTodoTray?: () => void;
  /** A todo or event a link asks to show (#2393 → useScheduleLinkFocus). */
  pendingLinkFocus?: ScheduleLinkTarget | null;
  onConsumeLinkFocus?: () => void;
  /** A repeat whose next occurrence Settings asked to show (#3040). */
  pendingRepeatReveal?: string | null;
  onConsumeRepeatReveal?: () => void;
  /** Where a "[[" link inside a todo body goes (#507). */
  onNavigateToItem?: (target: { id: string; role: string }) => void;
  /** The user closed the todo detail (#2143) — see ScheduleScreen. */
  onTodoDetailClose?: (todoId: string) => void;
  /** 「タグの色を変える →」 in the event editor (#2407) — see ScheduleScreen. */
  onOpenTag?: (tagId: string) => void;
  /**
   * Where the calendar was when it was last unmounted (#3081). The host keeps
   * it across the tab switch; omit and every mount opens on today.
   */
  navMemory?: CalendarNavMemory;
}) {
  const { t } = useTranslation();
  const isWide = useMediaQuery(WIDE_QUERY, true);
  const {
    date: providerToday,
    items: contextItems,
    isLoading,
    error,
    loadDateRange,
    createScheduleItem,
    updateScheduleItem,
    dismiss,
    undismiss,
    deleteScheduleItem,
    registerViewMirror,
  } = useScheduleItemsContext();
  const {
    routines,
    routinesConfirmed,
    error: routinesError,
    convertEventToRoutine,
    updateRoutine,
    deleteRoutine,
    detachRoutine,
    endRoutineSeries,
    releaseRoutineOccurrence,
    updateFutureOccurrences,
  } = useRoutineContext();
  // Realtime change cursor: rows written outside the visible-range store
  // (the always-on generator, undo, another device) refetch the range when
  // this bumps (#296 — pre-fix they stayed invisible until navigation).
  const syncVersion = useSyncDomains("schedule");
  // Range materialiser (#279): after an Event→Repeats conversion, the new
  // routine's occurrences are generated for the visible range right away —
  // the always-on RoutineScheduleSync only covers today.
  // reconcile (#352): a frequency edit re-shapes the already-materialised
  // future of ONE routine (drop days that stopped firing, add days that
  // started), honouring the tier-1 §Schedule conflict rules.
  const {
    ensureRoutineItemsForDateRange,
    fillRoutineItemsForDateRange,
    reconcileRoutineScheduleItems,
  } = useScheduleItemsRoutineSync({
    dataService,
  });
  // Scheduled TodoNodes → todo=blue chips (schedule redesign A-1). `nodes`
  // already excludes soft-deleted todos (useTodoTreeAPI). A-2 (#297) writes
  // scheduledAt back via updateNode on grid drag/resize.
  // addNode (#376): the creation panel's todo tab writes a NEW TodoNode that is
  // already scheduled into the target slot — the same provider the side
  // column's todo rows and the chip drags write through, so there is no
  // second source of todo truth.
  // refetch (#625): the Event <-> Todo conversion writes through the
  // DataService, not through this provider's own persist path, so the tree
  // in memory would keep showing the pre-conversion shape until Realtime got
  // around to it. The conversion asks for the truth directly.
  const {
    nodes: todoNodes,
    isLoading: todosLoading,
    addNode,
    updateNode,
    setTodoStatus,
    toggleTodoStatus,
    softDelete: softDeleteTodo,
    refetch: refetchTodos,
  } = useTodoTreeContext();

  // #468 / #1173: saved tag groups as a filter lens. A group is a named set
  // of life tags, so the grid needs both halves — the groups (which exist, and
  // which tags each collects) and the assignments (which items carry those
  // tags). Both are already bulk-loaded on this branch (sectionDescriptors
  // mounts TagGroupProvider + WikiTagsUnifiedProvider around the Schedule
  // tree), so this adds no fetch.
  const { tagGroups } = useTagGroupContext();
  const { allTags, allAssignments, getTagsForItem } =
    useWikiTagsUnifiedContext();

  // Navigation + visible fetch window (#280 → useCalendarNav).
  const {
    today,
    anchorDate,
    setAnchorDate,
    setView,
    desktopView,
    effView,
    weekStart,
    weekEnd,
    rangeStart,
    rangeEnd,
    step,
    goToday,
    // #878: Mobile's main view IS the month, so `effView` is "month" there and
    // the fetch window, the step size and the period label follow without a
    // second switch here. A cell tap moves the anchor — which is the day the
    // list under the grid shows.
    pickMonthDay,
  } = useCalendarNav(isWide, providerToday, navMemory);

  // #467: jumping to a repeat's next occurrence has to put the calendar on
  // screen, and on Mobile the list that was tapped is a drawer sitting over it.
  // The OPTIONAL hook, for the same reason RightSidebarPortal uses it: a
  // section body has to survive being rendered without the shell's Provider
  // (standalone renders / tests). Outside it there is no drawer to close.
  const rightSidebar = useRightSidebarOptional();
  const closeSidebar = rightSidebar?.close;
  // #1148: narrow's day list is gone, so a month-cell tap is what puts a day's
  // plans on screen — it opens the same drawer.
  //
  // #1153: the todos live in the side column, so the intents that used to
  // switch to a whole section have to be able to OPEN it too. Desktop's panel
  // opens if the user had closed it.
  const openSidebar = rightSidebar?.open;
  // #889: everything that can be covering the grid — the single-click bubble
  // (#299), the detail overlay, the creation panel (target day + prefilled
  // window; Desktop shows it in an overlay, Mobile in the QuickCaptureSheet)
  // and the tag-filter panel. One group, because they answer one question.
  const {
    popover,
    setPopover,
    overlayOpen,
    setOverlayOpen,
    createPanel,
    setCreatePanel,
    tagFilterOpen,
    setTagFilterOpen,
  } = useScheduleOverlays();
  // #889: one clock, two shapes. `now` is the repeat engine's day key
  // (useScheduleRepeats); `nowMinutes` places the now-line and the
  // agenda divider inside the day. They used to be two states read from the
  // wall clock separately in one interval, which let them straddle a minute
  // boundary and disagree.
  const { now, nowMinutes } = useMinuteClock();

  /*
   * #1608: closing the bubble, as a stable callback for the "another surface
   * opened" effect below. It is the only thing the calendar's timing story
   * still needs a name for — the OPENING is now a plain synchronous
   * `setPopover` inside useScheduleSelection (#355's 350ms wait is gone).
   */
  const closePopover = useCallback(() => setPopover(null), [setPopover]);

  // #376 note tab: the picker's pool + the "create the note, then link it"
  // write. Loaded only while the creation panel is open (see the hook).
  const { showToast } = useToast();
  // #997: optional, like every other Schedule consumer — a standalone render
  // with no UndoRedoProvider simply records no history.
  const undoRedo = useUndoRedoOptional();
  /*
   * #707: every "are you sure?" on this screen goes through ONE in-app dialog.
   * Stated as the invariant rather than as a roster — the roster stood here
   * for a while and was already one short (the todo detail's own delete, #775)
   * by the time #1279 routed the repeat-series delete through here too. A list
   * that has to be hand-updated goes stale without anything noticing.
   *
   * They used to be the browser's own alert / confirm, which draw outside the
   * theme and freeze the page hard enough to stall Playwright.
   *
   * The answer arrives in a promise now, so each call site continues in a
   * `.then` instead of straight-line code. Everything the guards decide is
   * unchanged — only the way the question is put.
   */
  const {
    request: confirmRequest,
    ask: askConfirm,
    resolve: resolveConfirm,
  } = useConfirmDialog();
  // #1638: Undo / Redo of a write that landed on a repeating item asks first,
  // through the same dialog the scope chooser uses.
  useRepeatUndoGate(askConfirm);
  // The failure toasts the writes below report through (#1642 P2).
  const {
    handleAttachError,
    handleRepeatConvertError,
    handleDuplicateError,
    handleDuplicateTagsError,
    handleCreateError,
    handleUpdateError,
  } = useScheduleWriteErrors(showToast);
  // #2005: the tags a duplicate can carry, on the create's one undo entry.
  const { tagCountOf, tagsOf, liveTagIdsOf, copyTagsFrom } =
    useDuplicateTagCopy(handleDuplicateTagsError);
  // #2406: what the create panel's event 「既存から選ぶ」 lists.
  const { eventPool, findEvent } = useExistingEventPool({
    dataService,
    panelOpen: !!createPanel,
    tagIdsOf: liveTagIdsOf,
  });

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
    // #1638 (A-08): the note + link the panel attaches is its own history
    // entry, so the item's create undo stops leaving an orphan note behind.
    push: undoRedo?.push,
  });
  // #2402: 新規作成 in the creation panel. A note lands the same through
  // whichever jump the shell handed this host.
  const memoNote = useCreatePanelMemoNote({
    dataService,
    attachMemoNote,
    refetchTodos,
    push: undoRedo?.push,
    onOpenNote: onNavigateToItem,
    showToast,
  });
  // #2220: the create panel's tag field — staged there, written here once
  // the new row exists.
  const { tagPool, takeStagedTags, applyTags } = useCreatePanelTags();
  const createTags = useMemo(
    () => ({ take: takeStagedTags, apply: applyTags }),
    [takeStagedTags, applyTags],
  );

  /*
   * The TODO half of this host (#675 → useScheduleTodoChips): the chips derived
   * from scheduled TodoNodes, the "その他の Todo" list, and every
   * gesture that writes a TodoNode. None of it reads `rangeItems`, the repeat
   * machinery or the mutation layer, which is what let it come out whole.
   *
   * `todoDetailId` moved in with it — it is the id of a TODO, which
   * `selectedId` cannot hold (#626).
   */
  const {
    rangeTodoChips,
    todayTodoChips,
    todoAddable,
    findTodoChip,
    todoDetailId,
    setTodoDetailId,
    handleTodoChipMove,
    handleTodoChipResize,
    handleTodoChipDropAllDay,
    handleTodoCalendarDrop,
    handleTodoToggleComplete,
    handleTodoAddCandidate,
    handleTodoRename,
    handleTodoDelete,
    handleTodoDetailDelete,
  } = useScheduleTodoChips({
    todoNodes,
    updateNode,
    setTodoStatus,
    softDeleteTodo,
    today,
    rangeStart,
    rangeEnd,
    askConfirm,
  });

  /*
   * #889: what is selected, and the four gestures that pick it — the tap, the
   * activate, the open-detail and the long press / right-click. They read as
   * four handlers and are one rule (see useScheduleSelection for the three
   * questions all of them answer, and for what happened the last two times
   * only one of the pair was updated).
   *
   * It sits HERE rather than beside the other state because it needs
   * `setTodoDetailId` from the todo half above, and everything below —
   * the grid filters, the mutation layer, the creation flow — takes
   * `setSelectedId` from it.
   */
  const {
    selectedId,
    setSelectedId,
    handleSelectItem,
    handleItemActivate,
    handleItemOpenDetail,
    handleItemContextMenu,
    handleAgendaRowContextMenu,
  } = useScheduleSelection({
    isWide,
    setPopover,
    setOverlayOpen,
    setTodoDetailId,
  });

  // Visible-range optimistic store (#280 → useVisibleRangeItems): edits patch
  // rangeItems optimistically; navigation, reload(), retry and Realtime
  // (syncVersion) refetch.
  const {
    rangeItems,
    setRangeItems,
    patchRange,
    viewMirror,
    reload,
    rangeError,
  } = useVisibleRangeItems({
    loadDateRange,
    rangeStart,
    rangeEnd,
    refreshKey: syncVersion,
  });

  // #2081: navigating materialises the visible window's repeat occurrences.
  useRoutineRangeFill({
    routines,
    confirmed: routinesConfirmed,
    rangeStart,
    rangeEnd,
    today,
    fill: fillRoutineItemsForDateRange,
    reload,
  });

  // #568: hand the provider a handle on this store. Undo/redo commands are
  // pushed inside the provider, which is anchored on today alone — so before
  // this, an edit on any other day pushed nothing at all, and the commands
  // that did get pushed rolled back a list the grid never reads (the "元に
  // 戻しました" toast with the event still sitting where it was). Both stable
  // identities, so this registers once per mount.
  useEffect(
    () => registerViewMirror(viewMirror),
    [registerViewMirror, viewMirror],
  );

  // The selected ScheduleItem — resolved before the mutation layer, which
  // acts on the selection (repeat conversion / detach / scope dialog).
  const selected = useMemo(() => {
    if (!selectedId) return null;
    return scheduleItemById(selectedId, rangeItems, contextItems) ?? null;
  }, [selectedId, rangeItems, contextItems]);

  // ── The grid's two filters, and everything drawn from them (#889) ─────────
  // #466: the grid's view of the range. The filter is applied HERE and nowhere
  // upstream — `rangeItems` stays the whole truth for `selected`, the mutation
  // layer and the context menu, so hiding a row never changes what an edit
  // writes and a hidden item stays editable once revealed. `hiddenRepeats`
  // rides along from the same call, so the toolbar's count cannot disagree
  // with what the grid actually dropped.
  // #1626: the one colour every holiday wears. Read here rather than inside
  // the filters hook so it arrives as data, like every other display input
  // the grid takes.
  const { holidayColor } = useHolidayColorPref();
  // #1802: whether they are drawn at all is a setting too, so it is read the
  // same way and from the same place Settings writes it. The filters hook
  // keeps the rule; the answer lives in localStorage.
  const { holidaysHidden, setHolidaysHidden } = useHolidayVisibilityPref();
  // #3210: the other three are held above the section switch, so they outlive
  // this tab.
  const filterState = useScheduleFilterStateOptional();

  const {
    repeatsHidden,
    hiddenRepeats,
    // `holidaysHidden` is NOT re-read here: it came from the pref above and
    // the hook only passes it through (#1802).
    hiddenHolidays,
    holidayCount,
    repeatCount,
    handleToggleHolidays,
    kind,
    setKind,
    hiddenByKind,
    selectedTagIds,
    activeGroupId,
    groupChips,
    tagCounts,
    hiddenByTags,
    hiddenTotal,
    anyHidden,
    activeFilterCount,
    gridItems,
    monthItems,
    tagColors,
    filterDayRows,
    filterOtherTodos,
    handleToggleRepeats,
    handleSelectGroup,
    handleToggleTag,
    revealOnGrid,
    clearTagLens,
    clearForCreate,
    clearLensAndKind,
    showAll,
  } = useScheduleGridFilters({
    rangeItems,
    rangeTodoChips,
    tagGroups,
    allTags,
    allAssignments,
    rangeStart,
    rangeEnd,
    holidayColor,
    holidaysHidden,
    setHolidaysHidden,
    selected,
    setSelectedId,
    setPopover,
    filterState,
  });

  // #1173: everything the filter panel draws, assembled from the two Contexts
  // and the filter state above. It lives in a hook rather than inside the
  // panel because the panel is pure presentation (§3.1 / §6.4) — that is what
  // makes it testable in jsdom, which this host is not.
  const tagFilterPanel = useTagFilterPanel({
    selectedTagIds,
    tagCounts,
    onToggleTag: handleToggleTag,
    onClear: clearTagLens,
    onApplyGroup: handleSelectGroup,
  });

  // The shell's four intents, each consumed once (#503 / #1153 →
  // useScheduleShellIntents). The todo create dialog is the one piece of
  // local state an intent moves; useTodoAddDialog below owns that half.
  useScheduleShellIntents(
    {
      pendingSelectEvent,
      onConsumePendingEvent,
      pendingNewTodo,
      onConsumeNewTodo,
      pendingSelectTodoId,
      onConsumePendingSelect,
      pendingTodoTray,
      onConsumeTodoTray,
    },
    {
      revealOnGrid,
      setAnchorDate,
      setSelectedId,
      setKind,
      openSidebar,
      closeSidebar,
      isWide,
      setTodoDetailId,
    },
  );

  // A link's destination (#2393): the week, the mark, the panel, the toast.
  const { markedId, todoFocus } = useScheduleLinkFocus({
    target: pendingLinkFocus,
    onConsume: onConsumeLinkFocus,
    isWide,
    todoNodes,
    todosLoading,
    rangeItems,
    dataService,
    showToast,
    revealOnGrid,
    setAnchorDate,
    setView,
    setSelectedId,
    setKind,
    openSidebar,
    setPopover,
    setOverlayOpen,
    setTodoDetailId,
  });

  // Mutation layer (#280 → useScheduleMutations): every write path plus the
  // #279 repeat/scope machinery (#299 retired the #278 pending-draft guard).
  const {
    scopeRequest,
    closeScopeRequest,
    handleScopeChoose,
    handleUpdate,
    handleCreate,
    handleMoveItem,
    handleShiftItem,
    handleResizeItem,
    handleDropAllDay,
    handleDelete,
    handleDuplicate,
    handleDuplicateOnto,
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
    rangeStart,
    rangeEnd,
    today,
    selected,
    setSelectedId,
    onSelectItem: handleSelectItem,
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
    // #1638: the repeat layer records its own history — turning a repeat on or
    // off, the rhythm change and the series-wide edits, one command per act.
    push: undoRedo?.push,
    copySuffix: t("scheduleScreen.copySuffix"),
  });

  // #2406: the three halves of copying an existing event from the create panel.
  const createCopyEvent = useMemo(
    () => ({
      find: findEvent,
      write: handleDuplicateOnto,
      copyTags: copyTagsFrom,
    }),
    [findEvent, handleDuplicateOnto, copyTagsFrom],
  );

  // #889: the creation panel's four openers and five committers, as one hook.
  // It has to sit here rather than beside the other handlers — `handleCreate`
  // comes out of the call above, and its own outputs are only read from the
  // JSX far below.
  const {
    handleToolbarAdd,
    handleGridCreateAt,
    handleMonthCreate,
    handleCreateSubmit,
    handleCreateSubmitAndOpen,
    handleCreateTodoSubmit,
    handlePlaceTodoSubmit,
    handleCreateTodoSubmitAndOpen,
    handlePlaceTodoSubmitAndOpen,
    handleCopyEventSubmit,
    handleCopyEventSubmitAndOpen,
    handleCreateMemoNote,
  } = useScheduleCreateFlow({
    createPanel,
    setCreatePanel,
    setPopover,
    anchorDate,
    isWide,
    setSelectedId,
    setOverlayOpen,
    handleCreate,
    addNode,
    updateNode,
    attachNote,
    attachNoteAlongside,
    onAttachError: handleAttachError,
    // #506 / #2990: a create clears the lens and the kind, either of which
    // would hide the new row the moment it lands.
    clearTagLens: clearForCreate,
    tags: createTags,
    // #2406: the creation panel's todo tab's "and open" lands in the
    // in-Schedule todo detail.
    openTodoDetail: setTodoDetailId,
    convertToRepeat: convertSavedToRepeat,
    copyEvent: createCopyEvent,
    memoNote,
  });

  // #355 → #1608: drop the bubble the moment anything else opens (the hook
  // holds the why, and the list of what counts as anything).
  useClosePopoverOnOtherSurface({
    overlayOpen,
    createPanel,
    tagFilterOpen,
    scopeRequest,
    todoDetailId,
    closePopover,
  });

  // ── Derived data ─────────────────────────────────────────────────────────

  // Every `t(...)` bundle this host injects into the shared parts (#673 / C6 —
  // pinned in web/tests/scheduleCopy.test.ts). No component state goes in, so
  // the whole bundle is readable from a test without the Provider chain.
  const {
    weekdayLabels,
    freqCopy,
    desktopViewOptions,
    toolbarLabels,
    kindTabs,
    repeatLabels,
    createPanelLabels,
    createRepeatField,
    formatDuration,
    formatGapLabel,
  } = useScheduleCopy({
    isWide,
    notesError,
    selectedTagCount: selectedTagIds.length,
  });

  /*
   * #1148: a narrow month-cell tap moves the anchor AND opens the drawer on
   * that day. `pickMonthDay` is unchanged and still the only thing that moves
   * the anchor; the rest lives in `narrowDayTap.ts`, where it is reachable by
   * a test — this host is not (rules/frontend.md §テスト環境の制約).
   *
   * Desktop does not get this: its sidebar is a push-in panel that is already
   * visible, so there is nothing for `open()` to do, and its cells run
   * `handleMonthCreate` (#224) instead.
   */
  const handleNarrowSelectDay = useCallback(
    (dateKey: string) =>
      selectNarrowDay(
        { pickDay: pickMonthDay, openSidebar },
        dateKey,
      ),
    [openSidebar, pickMonthDay],
  );

  // A Desktop month cell's "他 N 件" (#1829) is answered inside
  // CalendarDesktopLayout since #2049: a panel beside the cell, whose rows
  // reach this host only as `handleItemActivate`. #1973's answer — pointing
  // the day's list at that day — went with it, so Desktop's list is today.

  // #889: TODAY, as the rightSidebar shows it — the merged agenda, its two
  // counters, the skipped list and its restore, and the editor's "generated
  // from" caption. Every one of them derives from `contextItems` (the
  // today-anchored provider list), never from the grid's visible range.
  const {
    toAgenda,
    handleAgendaToggle,
    todayItems,
    skippedToday,
    handleRestoreSkipped,
    todayAgenda,
    originDetail,
  } = useScheduleTodayAgenda({
    today,
    contextItems,
    todayTodoChips,
    undismiss,
    reload,
    selected,
    routines,
    freqCopy,
    weekdayLabels,
    handleTodoToggleComplete,
    tagColors,
    // #2990: the column's filters reach today's list too.
    filterRows: filterDayRows,
  });

  // 「その他の Todo」 under the column's tag filter (#2990). The create panel's
  // todo pool below keeps the whole list: it is a picker, not a view.
  const otherTodos = useMemo(
    () => filterOtherTodos(todoAddable),
    [filterOtherTodos, todoAddable],
  );

  /*
   * #1153: the two things the retired Todos board owned, now owned here.
   *
   * `useTodoLinking` is the "[[" plumbing for the todo BODY — the detail
   * overlay gained a body editor when the board that had one went away, and an
   * editor without this opens no autocomplete and leaves a resolved link inert
   * (#507). It is called at this level rather than inside the overlay because
   * `dataService` lives here, exactly as Notes and Daily do it.
   *
   * The create dialog is useTodoAddDialog's (#1642 P2) — its state, its write
   * and the element mounted below.
   */
  const todoLinking = useTodoLinking({ dataService });
  const { openTodoAdd, todoAddDialog, hiddenNewTodoTitle } = useTodoAddDialog({
    pendingNewTodo,
    addNode,
    setTodoDetailId,
    tagFiltered: selectedTagIds.length > 0,
    otherTodos: todoAddable,
    shownOtherTodos: otherTodos,
  });

  const editorItem: EventEditorItem | null = toEditorItem(selected);

  // ── Repeat section (#185 Step 3 / #408 / #889) ─────────────────────────────
  const { repeatValue, listDate, requestReveal } = useScheduleRepeats({
    routines,
    selected,
    now,
    nav: { setAnchorDate, revealOnGrid, isWide, closeSidebar },
    writes: {
      ensureRoutineItemsForDateRange,
      reload,
      showToast,
    },
    landing: {
      rangeItems,
      anchorDate,
      select: setSelectedId,
    },
  });

  // Settings' 「次の回を表示」 (#3040), the jump's one caller since #2990.
  useRepeatRevealIntent({
    pendingRepeatReveal,
    onConsumeRepeatReveal,
    routines,
    routinesSettled: routinesConfirmed || routinesError != null,
    requestReveal,
  });

  /*
   * #3053: a conversion keeps the row on its day and slot, so under 予定 or
   * Todo it would vanish the way a new row would (clearForCreate). Only the
   * kind goes back: the id is kept, so the row still carries the tags the lens
   * matched it on. Skipped on すべて because `setKind` also closes the bubble,
   * which an undo may find open on another row.
   */
  const showEveryKind = useCallback(() => {
    if (kind !== "all") setKind("all");
  }, [kind, setKind]);

  // #625 Event <-> Todo conversion. The whole path — the two blocking
  // checks, the five sentences the dialogs pick between, the per-id in-flight
  // guard and the two store re-reads — lives in useItemConversion (#889).
  const { handleConvertToTodo, handleConvertToEvent } = useItemConversion({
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
    closeTodoDetail: () => setTodoDetailId(null),
    // #998: the row is about to stop being an event, so the surface that edits
    // events cannot stay open on it. Both, because "closed" differs by layout —
    // the overlay flag on Desktop, the selection on narrow (see detailFrameEl).
    closeEditor: () => {
      setOverlayOpen(false);
      setSelectedId(null);
    },
    push: undoRedo?.push,
    onConverted: showEveryKind,
  });

  const showLoading = isLoading && rangeItems.length === 0;
  // Full-screen error only when there is nothing to show; a range-fetch
  // failure with stale items on screen degrades to the retry banner below
  // (#296 — blanking a populated calendar over a transient error reads as
  // "my items vanished").
  const showError = !!error || (rangeError && rangeItems.length === 0);
  // The other half of that rule, and why the condition stayed behind when the
  // three surfaces moved into shared/ (<ScheduleStateCards>): WHICH of them is
  // right is a fact about this host's data, not something a card can look up.
  const rangeErrorBanner =
    rangeError && rangeItems.length > 0 ? (
      <ScheduleRangeErrorBanner
        labels={{
          message: t("scheduleScreen.loadError"),
          retry: t("scheduleScreen.retry"),
        }}
        onRetry={reload}
      />
    ) : null;

  /*
   * #1148: what the day's list shows on NARROW — the anchor day rather than
   * today, because narrow no longer has a second list to read a picked day
   * from. Desktop is untouched: it keeps today, its own labels and its
   * now-line, which is why every field below is a fold rather than a
   * replacement.
   *
   * Computed behind `isWide` on purpose. The merge used to sit in the narrow
   * JSX branch, where an untaken ternary is simply never evaluated; hoisting
   * it up here without the guard would make Desktop pay for a list it does not
   * draw. #2990 put it through the column's filters, as today's list is.
   */
  const narrowDay = useMemo(() => {
    if (isWide) return null;
    const items = rangeItems.filter((i) =>
      scheduleItemOverlaps(i, anchorDate, anchorDate),
    );
    const chips = rangeTodoChips.filter((c) => c.date === anchorDate);
    const shown = filterDayRows(items, chips);
    const agenda = toAgenda(
      expandScheduleItems(shown.items, anchorDate, anchorDate),
      shown.todoChips,
    );
    return {
      agenda,
      filteredOut: emptiedByFilters(items.length + chips.length, agenda.length),
    };
  }, [isWide, filterDayRows, rangeItems, rangeTodoChips, anchorDate, toAgenda]);

  /*
   * #889: the date/label derivations, in one hook. Everything in it is bound
   * to a value that moves — the anchor day, today, the effective view, the
   * minute clock — which is why these are memos here rather than pure helpers
   * beside `formatShortDate` in scheduleCopy.ts.
   *
   * The dependency lists came out unchanged, deliberately: they are what keeps
   * the calendar from re-formatting itself on every keystroke elsewhere in
   * this file (`formatFullDay` alone feeds both grids' day names).
   *
   * Called below the two day lists because their empty sentence depends on
   * whether the filters emptied them (#3053).
   */
  const {
    formatDayDate,
    periodLabel,
    todayLabel,
    anchorDayLabel,
    formatFullDay,
    agendaLabels,
    anchorAgendaLabels,
  } = useScheduleDayLabels({
    anchorDate,
    today,
    view: effView,
    isWide,
    weekStart,
    weekEnd,
    nowMinutes,
    filteredOut: {
      // `todayItems` and today's chips are exactly what the filters received.
      today: emptiedByFilters(
        todayItems.length + todayTodoChips.length,
        todayAgenda.length,
      ),
      anchor: narrowDay?.filteredOut ?? false,
    },
  });

  /*
   * #2990: Desktop's side column carries the filters and the add button while
   * it is open; the toolbar and the lens row carry them while it is closed, so
   * closing the column takes nothing away. Narrow is a drawer over the month,
   * and its header keeps a filter button at all times (#3041).
   */
  const sideColumnOpen = isWide && (rightSidebar?.isOpen ?? false);

  /*
   * #3214: the side column's row and the button above the calendar open the
   * one filter screen. Its open flag belongs to this tab rather than to the
   * column, so the button reaches it with the column closed, and leaving the
   * tab closes it while the filters themselves stay (#3210).
   */
  const openFilterScreen = useCallback(
    () => setTagFilterOpen(true),
    [setTagFilterOpen],
  );

  /*
   * #3041: narrow's header button. The badge and the name count every filter
   * that is on, not the tags alone: a shortcut or a link can leave the kind on
   * Todo (#2990), and with the drawer closed the month would be missing its
   * events with nothing lit to say so.
   */
  const narrowFilter = {
    onOpen: openFilterScreen,
    active: activeFilterCount > 0,
    count: activeFilterCount,
    label:
      activeFilterCount > 0
        ? t("scheduleScreen.narrowFilterActive", { count: activeFilterCount })
        : t("scheduleScreen.narrowFilter"),
  };

  // One object each for the column and the filter screen, which both draw the
  // same state (#3214).
  const kindFilter: ScheduleFilterKind = {
    value: kind,
    tabs: kindTabs,
    onChange: setKind,
  };
  const shownFilters: Omit<ScheduleFilterConditions, "kind"> = {
    holidaysShown: !holidaysHidden,
    holidayCount,
    onToggleHolidays: handleToggleHolidays,
    repeatsShown: !repeatsHidden,
    repeatCount,
    onToggleRepeats: handleToggleRepeats,
    hiddenCount: hiddenTotal,
    anyHidden,
    onShowAll: showAll,
  };

  // Shared rightSidebar (AppShell owns the frame -- a push-in panel on
  // Desktop, a drawer on Mobile). One portal either way so contentCount stays
  // 1 (#299 removed the old detail tab -- item detail now lives in a
  // body-level overlay). #889 moved what it draws into <ScheduleSidebar>, and
  // #2990 made that one run: the filter row, kind tabs, the day's list.
  const sidebarPortal = (
    <RightSidebarPortal>
      <ScheduleSidebar
        isWide={isWide}
        filters={{
          ...shownFilters,
          onAdd: handleToolbarAdd,
          onOpen: openFilterScreen,
          activeCount: activeFilterCount,
          groupName:
            groupChips.find((chip) => chip.id === activeGroupId)?.label ?? null,
          tagCount: selectedTagIds.length,
        }}
        kind={kindFilter}
        flow={{
          // #1148: narrow follows the picked day; Desktop stays on today
          // (#2049 took back #1973's "他 N 件" route into this list).
          todayLabel: isWide ? todayLabel : anchorDayLabel,
          agenda: narrowDay?.agenda ?? todayAgenda,
          // The anchor variant's empty state names the day it is showing
          // (#774) — "今日は予定がありません" on some other day is a lie.
          agendaLabels: isWide ? agendaLabels : anchorAgendaLabels,
          // No now-line on a day that is not today: the hour it marks means
          // nothing there.
          nowMinutes: isWide || anchorDate === today ? nowMinutes : null,
          selectedId,
          // #691, arriving with the day list: narrow stands in for the week
          // grid, so its rows carry their duration and the gaps between them.
          dayflow: !isWide,
          formatGapLabel: isWide ? undefined : formatGapLabel,
          skipped: skippedToday,
          // #3006: a todo row's press completes it, an event row's click
          // only selects it on Desktop, and the edit is the right-click (a
          // long press on narrow). No double-click any more.
          onToggleComplete: handleAgendaToggle,
          onSelectItem: handleSelectItem,
          onItemActivate: handleItemActivate,
          onItemContextMenu: handleAgendaRowContextMenu,
          onRestoreSkipped: handleRestoreSkipped,
        }}
        todo={{
          addable: otherTodos,
          onToggleComplete: handleTodoToggleComplete,
          onAddCandidate: handleTodoAddCandidate,
          // #1153: every route into a todo opens the same overlay.
          onOpenAddable: setTodoDetailId,
          onDelete: handleTodoDelete,
          onAdd: openTodoAdd,
          // #2393: the todo a link pointed at, above the list.
          focus: todoFocus,
          // #3254: only the tags are dropped; the kind, the repeats and the
          // holidays are not what hides the new todo.
          hiddenNew:
            hiddenNewTodoTitle === null
              ? null
              : { title: hiddenNewTodoTitle, onClearFilter: clearTagLens },
        }}
      />
    </RightSidebarPortal>
  );

  /*
   * #889: the whole overlay layer, in one element. The two detail frames and
   * the chip lookup behind the bubble moved into <ScheduleOverlayHost> with the
   * set they feed — WHERE it mounts is still this host's call (both returns
   * below place it), but WHAT it contains no longer is.
   */
  const overlaysEl = (
    <ScheduleOverlayHost
      isWide={isWide}
      editor={{
        item: editorItem,
        overlayOpen,
        onCloseOverlay: () => setOverlayOpen(false),
        onClearSelection: () => setSelectedId(null),
        askConfirm,
        // The SERIES id, when this occurrence came from one — the tag slot
        // writes against it rather than against the regenerated row (#468).
        routineId: selected?.routineId,
        // #628: one commit per press, carrying everything that changed. It goes
        // to handleUpdate whole — that is what keeps a routine occurrence's
        // scope dialog (#279) to one appearance and makes cancelling it discard
        // the entire save rather than half of it. Nothing is written on blur any
        // more, so the day move and the all-day flip are plain capabilities
        // rather than callbacks: the pane holds them in its draft until the
        // button.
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
        // #2031: the narrow sheet's Duplicate — the bubble's handler, and
        // the same tag choice (#2005).
        onDuplicate: handleDuplicate,
        duplicateTagCount: selected ? tagCountOf(selected) : 0,
        // #2407: the colour row's link to the tag on Connect.
        onOpenTag,
      }}
      todoDetail={{
        todoId: todoDetailId,
        todoNodes,
        onClose: () => {
          setTodoDetailId(null);
          // #2143: a todo opened from Connect goes back there on close.
          if (todoDetailId) onTodoDetailClose?.(todoDetailId);
        },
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
      }}
      popover={{
        state: popover,
        selected,
        selectedTagCount: selected ? tagCountOf(selected) : 0,
        // #2397: the same tags as chips, for the bubble's summary.
        selectedTags: selected ? tagsOf(selected) : undefined,
        // #2574: the same two for a todo chip, out of the tag cache and the
        // tree this host already holds — no fetch of its own.
        todoTags:
          popover && isTodoChip(popover.id)
            ? bubbleTags(getTagsForItem(unwrapTodoChipId(popover.id)), allTags)
            : undefined,
        todoMemo:
          popover && isTodoChip(popover.id)
            ? todoChipMemo(popover.id, todoNodes)
            : undefined,
        findTodoChip,
        onClose: closePopover,
        onOpenDetail: handleItemOpenDetail,
        // #2565: written here because this is the pref's one owner;
        // useLocalStorage does not sync a second instance in the overlay.
        onHideHolidays: () => setHolidaysHidden(true),
        itemActions: {
          // #1664 / #2222: the bubble's in-place edit goes through the same
          // handler the detail panel's save uses — scope dialog on a repeat,
          // undo entry, optimistic patch, all of it.
          onQuickEdit: handleUpdate,
          onDuplicate: handleDuplicate,
          onConvertToTodo: handleConvertToTodo,
          onDelete: handleDelete,
        },
        todoActions: {
          onRename: handleTodoRename,
          // #2222: the grid's own move write, so the undo label matches a drag.
          onRetime: (id, slot) =>
            handleTodoChipMove(id, slot.date, slot.start, slot.end),
          onDelete: handleTodoDelete,
          onConvertToEvent: handleConvertToEvent,
        },
      }}
      create={{
        panel: createPanel,
        anchorDate,
        onClose: () => setCreatePanel(null),
        pools: {
          todos: todoAddable,
          notes: noteOptions,
          tags: tagPool,
          events: eventPool,
        },
        handlers: {
          onSubmitEvent: handleCreateSubmit,
          onSubmitEventAndOpen: handleCreateSubmitAndOpen,
          onCreateTodo: handleCreateTodoSubmit,
          onPlaceTodo: handlePlaceTodoSubmit,
          onCreateTodoAndOpen: handleCreateTodoSubmitAndOpen,
          onPlaceTodoAndOpen: handlePlaceTodoSubmitAndOpen,
          onCopyEvent: handleCopyEventSubmit,
          onCopyEventAndOpen: handleCopyEventSubmitAndOpen,
          onCreateMemoNote: handleCreateMemoNote,
        },
        formatDuration,
        labels: createPanelLabels,
        repeat: createRepeatField,
      }}
      tagFilter={{
        open: tagFilterOpen,
        onClose: () => setTagFilterOpen(false),
        panel: tagFilterPanel,
        conditions: { kind: kindFilter, ...shownFilters },
      }}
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

  // ── Both layouts ──────────────────────────────────────────────────────────
  //
  // ONE return, with a ternary between the two bodies, so the portal and the
  // overlay set are placed once instead of at the tail of two separate ones.
  // That is #889's drift argument again: the two hand-listed overlay sets had
  // parted far enough that Desktop lost its <ConfirmDialog> and every confirm
  // asked there hung forever. What each body draws, and why, lives in its own
  // header comment.
  //
  // The narrow day's rows are still merged behind an `isWide` fold, just no
  // longer in this JSX: #1148 moved the list itself into the drawer, so the
  // merge moved up to where the sidebar's props are built. The guard came with
  // it for the same reason it existed — Desktop must not pay to merge a list
  // it does not draw.
  return (
    <>
      {sidebarPortal}
      {isWide ? (
        <CalendarDesktopLayout
          view={desktopView}
          toolbar={{
            periodLabel,
            viewOptions: desktopViewOptions,
            labels: toolbarLabels,
            repeatsHidden,
            hiddenRepeats,
            holidaysHidden,
            hiddenHolidays,
            onToday: goToday,
            onPrev: () => step(-1),
            onNext: () => step(1),
            onChangeView: setView,
            // #2990: these four live in the side column while it is open.
            onToggleRepeats: sideColumnOpen ? undefined : handleToggleRepeats,
            onToggleHolidays: sideColumnOpen ? undefined : handleToggleHolidays,
            onOpenFilter: sideColumnOpen ? undefined : openFilterScreen,
            filterActive: selectedTagIds.length > 0,
            // #1639: the number on the icon. `selectedTagIds` is the resolved
            // tick list — a saved group is counted as the tags it expands to,
            // and a tag deleted mid-session has already dropped out of it, so
            // the badge can never name a filter the grid is not applying.
            filterCount: selectedTagIds.length,
            onAddEvent: sideColumnOpen ? undefined : handleToolbarAdd,
          }}
          lens={
            sideColumnOpen
              ? null
              : {
                  chips: groupChips,
                  activeId: activeGroupId,
                  // The kind has no button on the toolbar, so the lens row's
                  // "N hidden" and its 「すべて表示」 cover it too (#2990).
                  hiddenCount: hiddenByTags + hiddenByKind,
                  onChange: handleSelectGroup,
                  filtered: selectedTagIds.length > 0 || kind !== "all",
                  onClear: clearLensAndKind,
                }
          }
          banner={rangeErrorBanner}
          state={{ loading: showLoading, error: showError, onRetry: reload }}
          data={{
            anchorDate,
            weekStart,
            today,
            monthItems,
            gridItems,
            selectedId,
            markedId,
            nowMinutes,
          }}
          labels={{ weekdays: weekdayLabels }}
          handlers={{
            onItemActivate: handleItemActivate,
            onItemDoubleClick: handleItemOpenDetail,
            onItemContextMenu: handleItemContextMenu,
            onMonthCreate: handleMonthCreate,
            onCreateAt: handleGridCreateAt,
            onMoveItem: handleMoveItem,
            onShiftItem: handleShiftItem,
            onResizeItem: handleResizeItem,
            onDropAllDay: handleDropAllDay,
            onDropTodo: handleTodoCalendarDrop,
          }}
          format={{ fullDay: formatFullDay, dayDate: formatDayDate }}
        />
      ) : (
        <CalendarNarrowLayout
          header={{
            periodLabel,
            onPrev: () => step(-1),
            onNext: () => step(1),
            onToday: goToday,
            filter: narrowFilter,
          }}
          banner={rangeErrorBanner}
          state={{ loading: showLoading, error: showError, onRetry: reload }}
          month={{
            anchorDate,
            today,
            weekdayLabels,
            items: monthItems,
            onSelectDay: handleNarrowSelectDay,
            formatDayLabel: formatFullDay,
          }}
        />
      )}
      {overlaysEl}
      {/* #1153: mounted for BOTH layouts, like the overlay set beside it
          (useTodoAddDialog's header has the why). */}
      {todoAddDialog}
    </>
  );
}
