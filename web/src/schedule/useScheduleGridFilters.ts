import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  addDaysKey,
  applyCalendarLens,
  applyKindFilter,
  applyRepeatFilter,
  buildItemTagColors,
  buildTagMemberIds,
  expandScheduleItems,
  pickGroupTagIds,
  type MonthGridItem,
  type ScheduleItem,
  type ScheduleKindFilter,
  type StatusFilterChip,
  type TagGroupNode,
  type TodoCalendarChip,
  type WeekTimeGridItem,
  type WikiTagUnified,
  type WikiTagAssignmentUnified,
} from "@life-editor/shared";
import {
  toHolidayGridItems,
  toMonthGridItems,
  toWeekGridItems,
} from "./scheduleViewModels";

/*
 * What the calendar actually DRAWS (#889, extracted from CalendarTab).
 *
 * Two filters hide rows — #466 folds away everything a repeat generated, #468
 * keeps only what carries the lens's tags — and everything downstream (the
 * week grid, the month grid, the Mobile day list, the chip counts) is derived
 * from their result. State, controls and derivation come out together because
 * each of the five rules below spans all three, and each is invisible in the
 * markup:
 *
 *   1. The lens runs AFTER the repeat filter, and the order matters for the
 *      COUNTS, not the contents: a row the repeat filter already took away
 *      must not be counted a second time, or "N hidden" overshoots the rows
 *      actually missing.
 *   2. The MEMBERSHIP SET is the one application point, not each consumer,
 *      so every layer below — grid rows, todo chips, counts — narrows and
 *      un-narrows together. It used to be gated on `isWide`, because the
 *      controls that turn the lens off rendered on Desktop only and a window
 *      narrowed with tags picked would have been left filtered with nothing
 *      on screen able to clear it. #2079 gave narrow its own filter button
 *      (lit, with the count, while a filter is on), so both widths can clear
 *      it and the gate went. Since #3214 that button, Desktop's, and the side
 *      column's row all open the one filter screen.
 *   3. Flipping the repeat filter ON drops a repeat-generated selection
 *      (#466). The popover and the editor both read the selection, so leaving
 *      it would point them at a row that is no longer drawn.
 *   4. Narrowing the tag set drops a selection that falls outside it (#468) —
 *      but WIDENING it, and clearing it entirely, never hide anything, so
 *      those keep the selection.
 *   5. The lit chip is DERIVED from the tag set, never stored beside it
 *      (#1173). A group is applied by copying its tags into the tick list, so
 *      "which group is on" is a question about the ticks; storing the answer
 *      separately would let the two disagree the moment the user unticks one
 *      tag of an applied group — the chip would stay lit over a set that is no
 *      longer that group.
 *
 * Rule 1 was a comment. Rules 3 and 4 were two nearly-identical callbacks 200
 * lines from the filters they guard, which is how one of them ends up updated
 * without the other. None of it was reachable from a test: CalendarTab needs
 * the whole Provider stack plus real layout, and jsdom has neither.
 *
 * #2990 / #3007 added a third: the KIND (すべて / 予定 / Todo), which drops a
 * whole layer. It runs after the other two, so its count is only what they
 * left. The same three run over the side column's day list (`filterDayRows`),
 * so the list and the calendar never disagree about what is shown.
 *
 * The three last as long as the app stays open, and no longer (#3210). Leaving
 * the section or its Calendar tab unmounts this hook, so the values are held
 * above the section switch by ScheduleFilterStateProvider and arrive as
 * `filterState`. A reload puts every row back, and that is deliberate: a filter
 * restored at startup shows a calendar that is missing most of the day, and the
 * next event gets booked into a slot that only looks free. They compose as an
 * AND and none resets another.
 *
 * The holiday filter IS persisted, and the sentence above is exactly why it is
 * the exception (#1802, decision D-20260919-sched-5 = B). What it hides are
 * rows the user did not create and cannot book over, so hiding them leaves no
 * slot looking free that is not. Nothing is lost by restoring it, and
 * re-hiding the same days every session is what treating it as a session
 * filter costs. It arrives here as a value + setter from
 * `useHolidayVisibilityPref`, like `holidayColor` next to it — this hook owns
 * the rule, not where the answer is kept.
 */

/** The three filters' values and their writes (#3210). */
export interface ScheduleFilterState {
  repeatsHidden: boolean;
  setRepeatsHidden: (next: boolean) => void;
  /** The ticks as picked; the hook drops the ids of deleted tags itself. */
  pickedTagIds: string[];
  setPickedTagIds: (next: string[]) => void;
  kind: ScheduleKindFilter;
  setKind: (next: ScheduleKindFilter) => void;
}

/*
 * The Context and its reader sit here rather than beside their Provider
 * (ScheduleFilterStateContext.tsx): react-refresh/only-export-components
 * refuses a component file that also exports either.
 */
export const ScheduleFilterStateContext =
  createContext<ScheduleFilterState | null>(null);

/**
 * Null outside the Provider, never a throw: CalendarTab is also rendered on its
 * own, without AppProviders, and then keeps the filters to itself.
 */
export function useScheduleFilterStateOptional(): ScheduleFilterState | null {
  return useContext(ScheduleFilterStateContext);
}

export interface UseScheduleGridFiltersArgs {
  /** The visible window's schedule rows, unfiltered. */
  rangeItems: ScheduleItem[];
  /** The same window's todo chips (#280), unfiltered. */
  rangeTodoChips: TodoCalendarChip[];
  /** Saved tag groups, offered as the chip row (#1173). */
  tagGroups: TagGroupNode[];
  allTags: WikiTagUnified[];
  allAssignments: WikiTagAssignmentUnified[];
  /** Inclusive bounds of the drawn window, for the holiday rows (#1626). */
  rangeStart: string;
  rangeEnd: string;
  /** The single colour every holiday wears (useHolidayColorPref). */
  holidayColor: string;
  /**
   * Whether holidays are hidden, and the write that changes it
   * (useHolidayVisibilityPref). A pref rather than local state — see the
   * header for why this filter is the one that survives a reload (#1802).
   */
  holidaysHidden: boolean;
  setHolidaysHidden: (value: boolean | ((prev: boolean) => boolean)) => void;
  /** The selected row, for the two selection-drop guards. */
  selected: ScheduleItem | null;
  setSelectedId: (id: string | null) => void;
  /** Closing the bubble is half of dropping a selection it is anchored to. */
  setPopover: (popover: null) => void;
  /**
   * Where the three filters are kept across an unmount (#3210). Omit it, or
   * pass null, and they live and die with this hook.
   */
  filterState?: ScheduleFilterState | null;
}

/** Six weeks: the most a month grid draws on either side of the window. */
const MONTH_GRID_DAYS = 42;

/** Stable empty list, so hiding holidays does not remount the two grids. */
const NO_HOLIDAYS: ReturnType<typeof toHolidayGridItems> = [];

/** Same members, order-independent — the test behind rule 5. */
function sameTagSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const seen = new Set(a);
  return b.every((id) => seen.has(id));
}

/** What a kind leaves of a lens result — the number a chip or a tag shows. */
function visibleAfterKind(
  lens: { events: unknown[]; todoChips: unknown[] },
  kind: ScheduleKindFilter,
): number {
  return (
    (kind === "todos" ? 0 : lens.events.length) +
    (kind === "events" ? 0 : lens.todoChips.length)
  );
}

export function useScheduleGridFilters({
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
}: UseScheduleGridFiltersArgs) {
  const [ownRepeatsHidden, setOwnRepeatsHidden] = useState(false);
  const [ownTagIds, setOwnTagIds] = useState<string[]>([]);
  const [ownKind, setOwnKind] = useState<ScheduleKindFilter>("all");
  const {
    repeatsHidden,
    setRepeatsHidden,
    pickedTagIds,
    setPickedTagIds,
    kind,
    setKind: setKindState,
  } = filterState ?? {
    repeatsHidden: ownRepeatsHidden,
    setRepeatsHidden: setOwnRepeatsHidden,
    pickedTagIds: ownTagIds,
    setPickedTagIds: setOwnTagIds,
    kind: ownKind,
    setKind: setOwnKind,
  };

  const { visible: repeatFilteredItems, hiddenCount: hiddenRepeats } = useMemo(
    () => applyRepeatFilter(rangeItems, repeatsHidden),
    [rangeItems, repeatsHidden],
  );
  /**
   * Repeat-generated rows in the window, hidden or not — the number beside
   * the filter screen's 「繰り返しを表示」, so it says what the tick governs.
   */
  const repeatCount = useMemo(
    () => applyRepeatFilter(rangeItems, true).hiddenCount,
    [rangeItems],
  );

  const activeTagIds = useMemo(
    () => new Set(allTags.map((tag) => tag.id)),
    [allTags],
  );
  // A tag soft-deleted mid-session leaves its id behind in the tick list and
  // in every group that held it. Resolving through the ACTIVE ids is what
  // makes that degrade to "one fewer tag in the filter" instead of a grid that
  // silently drops the rows it can no longer match.
  const selectedTagIds = useMemo(
    () => pickGroupTagIds(pickedTagIds, activeTagIds),
    [pickedTagIds, activeTagIds],
  );
  // Groups, with their dead tags dropped the same way. A group left with none
  // is kept OUT of the chip row: it can only ever empty the grid, and a chip
  // that always empties the grid reads as a bug (the rule the retired
  // `pickSelectableCalendars` enforced for a dangling one-tag calendar).
  const liveGroups = useMemo(
    () =>
      tagGroups
        .map((group) => ({
          ...group,
          tagIds: pickGroupTagIds(group.tagIds, activeTagIds),
        }))
        .filter((group) => group.tagIds.length > 0),
    [tagGroups, activeTagIds],
  );
  // Rule 5: derived, never stored.
  const activeGroupId = useMemo(
    () =>
      selectedTagIds.length === 0
        ? null
        : (liveGroups.find((g) => sameTagSet(g.tagIds, selectedTagIds))?.id ??
          null),
    [liveGroups, selectedTagIds],
  );
  // Rule 2 above: THE single application point of the lens.
  const tagMemberIds = useMemo(
    () =>
      selectedTagIds.length > 0
        ? buildTagMemberIds(allAssignments, selectedTagIds)
        : null,
    [selectedTagIds, allAssignments],
  );
  // Both grid layers go through the lens together. Narrowing only the schedule
  // rows would hide the other tags' events while every todo chip stayed put —
  // todos carry the same life-tags (KanbanView) and a chip's id IS the todo's
  // items_meta.id, so the same membership set applies unchanged.
  // `hiddenByTags` is the total across both, so the "N hidden" line counts
  // the todo chips it actually took away.
  const {
    events: lensItems,
    todoChips: lensTodoChips,
    hiddenCount: hiddenByTags,
  } = useMemo(
    () => applyCalendarLens(repeatFilteredItems, rangeTodoChips, tagMemberIds),
    [repeatFilteredItems, rangeTodoChips, tagMemberIds],
  );
  // The kind last, so its count is only what the two above left.
  const {
    events: gridRangeItems,
    todoChips: gridTodoChips,
    hiddenCount: hiddenByKind,
  } = useMemo(
    () => applyKindFilter(lensItems, lensTodoChips, kind),
    [lensItems, lensTodoChips, kind],
  );

  // Chip row data. The count comes out of the SAME call the grid uses, over the
  // same post-repeat lists and under the same kind, so the number on a chip is
  // exactly what clicking it leaves on screen — including the todo chips.
  const groupChips = useMemo<StatusFilterChip[]>(
    () =>
      liveGroups.map((group) => ({
        id: group.id,
        label: group.name,
        count: visibleAfterKind(
          applyCalendarLens(
            repeatFilteredItems,
            rangeTodoChips,
            buildTagMemberIds(allAssignments, group.tagIds),
          ),
          kind,
        ),
      })),
    [liveGroups, repeatFilteredItems, rangeTodoChips, allAssignments, kind],
  );

  // Per-tag counts for the filter panel's checkbox list. Same derivation as a
  // chip's, one tag wide: the number next to a tag is what ticking it ALONE
  // would leave, which is the only reading that survives the union semantics
  // (ticking a second tag can only ever add rows).
  const tagCounts = useMemo<Map<string, number>>(
    () =>
      new Map(
        allTags.map((tag) => [
          tag.id,
          visibleAfterKind(
            applyCalendarLens(
              repeatFilteredItems,
              rangeTodoChips,
              buildTagMemberIds(allAssignments, [tag.id]),
            ),
            kind,
          ),
        ]),
      ),
    [allTags, repeatFilteredItems, rangeTodoChips, allAssignments, kind],
  );

  /*
   * #1580 — itemId → the hex the item's tag paints it.
   *
   * Built ONCE per tag change rather than per surface: the two grids and the
   * agenda ask the same question about the same rows, and the assignment list
   * is the whole user's, so resolving it per chip would walk it 42 times on a
   * busy month. It depends only on the tag data — moving the calendar does not
   * change anyone's colour, so a month step reuses this whole map.
   */
  const tagColors = useMemo(
    () => buildItemTagColors(allAssignments, allTags),
    [allAssignments, allTags],
  );

  /*
   * #1626 — the holidays inside the drawn window.
   *
   * Computed from the window's bounds rather than filtered out of
   * `rangeItems`, because there is nothing in `rangeItems` to filter: a
   * holiday has no row anywhere (japaneseHolidays' header). That also keeps
   * it out of the filters above — the repeat filter folds away what a routine
   * generated, the lens keeps what carries a tag, and the kind (#2990) picks
   * events or todos; a holiday is none of those. Its own toggle is the only
   * thing that hides it, and the counts of the others never include it.
   */
  const windowHolidays = useMemo(
    () => toHolidayGridItems(rangeStart, rangeEnd, holidayColor),
    [rangeStart, rangeEnd, holidayColor],
  );
  const holidayItems = holidaysHidden ? NO_HOLIDAYS : windowHolidays;
  /** Holidays in the window, hidden or not — beside 「祝日を表示」. */
  const holidayCount = windowHolidays.length;
  /**
   * How many the toggle is currently folding away — the same "N hidden"
   * notice the repeat button carries, for the same #466 reason: an empty slot
   * on a filtered grid otherwise reads as free time.
   */
  const hiddenHolidays = holidaysHidden ? windowHolidays.length : 0;

  /**
   * Everything the filters take off the window, for the side column's 「この
   * 期間の N 件を隠しています」. Each filter counts only what the ones before
   * it left (and holidays are outside all three), so the sum counts no row
   * twice.
   */
  const hiddenTotal = hiddenRepeats + hiddenByTags + hiddenByKind + hiddenHolidays;
  /** Something is filtered — what 「すべて表示」 is offered for. */
  const anyHidden =
    repeatsHidden ||
    holidaysHidden ||
    selectedTagIds.length > 0 ||
    kind !== "all";
  /**
   * #3041: how many filters are on — narrow's header button carries it as its
   * badge and in its name, so a month missing rows says why from outside the
   * drawer. The side column's filter row wears the same number (#3214). A kind
   * other than すべて, hidden holidays and hidden repeats count
   * one each. The lens counts its resolved tags, which is how Desktop's toolbar
   * badge counts (#1639): a saved group adds no 1 of its own, because applying
   * it only copies its tags into the tick list (rule 5) and counting it again
   * would make one tap read as two filters.
   */
  const activeFilterCount =
    (kind !== "all" ? 1 : 0) +
    (holidaysHidden ? 1 : 0) +
    (repeatsHidden ? 1 : 0) +
    selectedTagIds.length;

  /*
   * #3181: an event of several days is cut into one row a day HERE, after the
   * filters, so the counts above keep counting events and not the days they
   * cover. `rangeItems` is what every write reads, and never holds a cut row.
   *
   * Cut wider than the window: paging moves the window first, and the month
   * being left is still on screen as it slides out (#3002), drawn from the
   * rows of its own days until the new month's arrive.
   */
  const displayRows = useMemo(
    () =>
      expandScheduleItems(
        gridRangeItems,
        addDaysKey(rangeStart, -MONTH_GRID_DAYS),
        addDaysKey(rangeEnd, MONTH_GRID_DAYS),
      ),
    [gridRangeItems, rangeStart, rangeEnd],
  );

  /*
   * Holidays go FIRST on both surfaces, and on the month grid that is not a
   * cosmetic choice: a Desktop cell draws two chips and folds the rest into
   * "他 N 件" (monthCellFold), in the order the host hands them over. Appended
   * last, a holiday would be the first thing hidden on exactly the days most
   * likely to be busy — and a holiday is context for the WHOLE day, not one
   * more thing on it. The week grid has no fold, but keeping the two in the
   * same order means the lane and the cell agree on what leads a day.
   */
  const gridItems = useMemo<WeekTimeGridItem[]>(
    () => [
      ...holidayItems,
      ...toWeekGridItems(displayRows, gridTodoChips, tagColors),
    ],
    [displayRows, gridTodoChips, tagColors, holidayItems],
  );
  const monthItems = useMemo<MonthGridItem[]>(
    () => [
      ...holidayItems,
      ...toMonthGridItems(displayRows, gridTodoChips, tagColors),
    ],
    [displayRows, gridTodoChips, tagColors, holidayItems],
  );

  /**
   * #2990: one day's rows through the same three filters, in the grid's order,
   * for the side column's list — today's on Desktop, the picked day's on
   * narrow. The calendar and the list then agree on what a filter hides; the
   * list used to sit outside every one of them, and narrow's todo rows outside
   * the lens as well. Holidays are not rows here: the list never drew them.
   *
   * With nothing filtering, the same arrays come back (each step keeps the
   * identity contract), so a memo downstream does not invalidate.
   */
  const filterDayRows = useCallback(
    (
      items: ScheduleItem[],
      chips: TodoCalendarChip[],
    ): { items: ScheduleItem[]; todoChips: TodoCalendarChip[] } => {
      const repeated = applyRepeatFilter(items, repeatsHidden).visible;
      const lensed = applyCalendarLens(repeated, chips, tagMemberIds);
      const kept = applyKindFilter(lensed.events, lensed.todoChips, kind);
      return { items: kept.events, todoChips: kept.todoChips };
    },
    [repeatsHidden, tagMemberIds, kind],
  );

  /**
   * #2990: "その他の Todo" under the Todo kind listens to the tag lens too, so
   * the picked tags narrow everything the column lists.
   */
  const filterOtherTodos = useCallback(
    <T extends { id: string }>(rows: T[]): T[] =>
      tagMemberIds ? rows.filter((r) => tagMemberIds.has(r.id)) : rows,
    [tagMemberIds],
  );

  // Rule 3 above (#466).
  const handleToggleRepeats = useCallback(() => {
    const next = !repeatsHidden;
    setRepeatsHidden(next);
    if (next && selected?.routineId != null) {
      setSelectedId(null);
      setPopover(null);
    }
  }, [repeatsHidden, setRepeatsHidden, selected, setSelectedId, setPopover]);

  /*
   * #1626. No selection guard beside it, unlike rule 3 above: a holiday can
   * never BE the selection (it is drawn as text, not as a control), so hiding
   * one cannot leave the popover or the editor pointed at a row that is no
   * longer drawn.
   */
  const handleToggleHolidays = useCallback(
    () => setHolidaysHidden((prev) => !prev),
    [setHolidaysHidden],
  );

  /*
   * #3007: the kind tabs, with rule 3's guard. "予定 only" leaves no todo chip
   * and "Todo only" no event, so a bubble anchored on the grid closes on any
   * change (the prototype does the same), and an event selection goes when
   * events stop being drawn.
   *
   * `selected` is read through a ref so setKind keeps one identity across
   * selections: useScheduleShellIntents and useScheduleLinkFocus list it in
   * their effects' dependencies, and a new identity per click would re-run
   * them (#3054).
   */
  const selectedRef = useRef(selected);
  useLayoutEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const setKind = useCallback(
    (next: ScheduleKindFilter) => {
      setKindState(next);
      setPopover(null);
      if (next === "todos" && selectedRef.current) setSelectedId(null);
    },
    [setKindState, setSelectedId, setPopover],
  );

  /*
   * Rule 4 above (#468), in one place for every route that changes the tag set
   * — a chip, a checkbox, "show all". `next` is the tag list the grid is about
   * to use; an EMPTY one is the identity case and can hide nothing, so the
   * selection survives it untouched.
   */
  const applyTagIds = useCallback(
    (next: string[]) => {
      setPickedTagIds(next);
      if (next.length === 0 || !selected) return;
      const members = buildTagMemberIds(allAssignments, next);
      // Same membership test as the grid, routine inheritance included — a
      // selected occurrence stays selected when its SERIES carries the tag.
      const stillVisible =
        members.has(selected.id) ||
        (selected.routineId != null && members.has(selected.routineId));
      if (!stillVisible) {
        setSelectedId(null);
        setPopover(null);
      }
    },
    [selected, allAssignments, setPickedTagIds, setSelectedId, setPopover],
  );

  /**
   * Chip row: apply a saved group, or clear (re-clicking the lit chip). The
   * filter panel's Release is the same null (#2142).
   *
   * `tagIds` is for a group whose tags were JUST edited (#2142): the edit is
   * optimistic, but `liveGroups` only catches up on the next render, so a
   * lookup here would re-apply the group's OLD tags. The caller hands over
   * the new ones instead.
   */
  const handleSelectGroup = useCallback(
    (id: string | null, tagIds?: string[]) => {
      if (id == null) {
        applyTagIds([]);
        return;
      }
      if (tagIds) {
        applyTagIds(tagIds);
        return;
      }
      const group = liveGroups.find((g) => g.id === id);
      if (!group) return;
      applyTagIds(group.tagIds);
    },
    [liveGroups, applyTagIds],
  );

  /** Filter panel: one checkbox. */
  const handleToggleTag = useCallback(
    (tagId: string) => {
      applyTagIds(
        selectedTagIds.includes(tagId)
          ? selectedTagIds.filter((id) => id !== tagId)
          : [...selectedTagIds, tagId],
      );
    },
    [selectedTagIds, applyTagIds],
  );

  /*
   * #520: the filters dropped together whenever the user is being TAKEN to a
   * specific row.
   *
   * Any one alone reproduces the whole bug: land on a row a filter excludes
   * and the day changes with nothing on it — the same "the button did
   * nothing" shape as #434 S-1. Cleared unconditionally rather than only when
   * the arriving row would be hidden, so the next route that reveals a row
   * joins this instead of re-opening the hole #506 closed for creation. The
   * kind joined in #2990: under "Todo only" an event jumped to is not drawn.
   * Holidays stay — they hide no row anyone can be taken to.
   */
  const revealOnGrid = useCallback(() => {
    setRepeatsHidden(false);
    setPickedTagIds([]);
    setKindState("all");
  }, [setRepeatsHidden, setPickedTagIds, setKindState]);

  /*
   * #506: creation clears the LENS only, never the repeat filter.
   *
   * A row created into a filtered grid is invisible the moment it lands, and
   * auto-tagging it into the active filter would be a write the user never
   * asked for. The repeat filter stays because a new manual event is not
   * repeat-generated, so it was never hiding it. Cancelling the panel does NOT
   * come through here — nothing new is on the grid to reveal, so the lens the
   * user set stays where they put it.
   */
  const clearTagLens = useCallback(
    () => setPickedTagIds([]),
    [setPickedTagIds],
  );

  /*
   * #2990: what a create clears — the lens as above, and the kind too, since
   * "予定 only" hides a new todo and "Todo only" a new event the same way.
   */
  const clearForCreate = useCallback(() => {
    setPickedTagIds([]);
    setKindState("all");
  }, [setPickedTagIds, setKindState]);

  /*
   * #2990: the closed column's 「すべて表示」 beside "N hidden": the two things
   * that line counts (the lens and the kind). The toolbar keeps its own
   * buttons for repeats and holidays then.
   */
  const clearLensAndKind = useCallback(() => {
    setPickedTagIds([]);
    setKindState("all");
  }, [setPickedTagIds, setKindState]);

  /*
   * #2990: the filter screen's 「すべて表示」 — every filter back at once.
   * Holidays included, which writes the Settings pref too: the screen's tick
   * and Settings' switch read the one stored value (#1802).
   */
  const showAll = useCallback(() => {
    setRepeatsHidden(false);
    setPickedTagIds([]);
    setKindState("all");
    setHolidaysHidden(false);
  }, [setRepeatsHidden, setPickedTagIds, setKindState, setHolidaysHidden]);

  return {
    repeatsHidden,
    hiddenRepeats,
    repeatCount,
    holidaysHidden,
    hiddenHolidays,
    holidayCount,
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
    gridRangeItems,
    gridTodoChips,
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
  };
}
