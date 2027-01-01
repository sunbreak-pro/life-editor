import { useCallback, useMemo } from "react";
import type { TFunction } from "i18next";
import {
  buildWeekdayLabels,
  dateFromKey,
  frequencyLabel,
  useTranslation,
  type FrequencyEditorLabels,
  type FrequencyLabelCopy,
  type ItemCreatePanelLabels,
  type ItemCreateRepeatField,
  type RoutineNode,
  type ScheduleKindFilter,
  type SegmentedOption,
  type TodoScheduleSlot,
} from "@life-editor/shared";

/*
 * Schedule copy (#673 / C6) — the i18n label bundles and date formatting the
 * Schedule host feeds into the pure shared parts.
 *
 * Two kinds of thing live here, and the split is the point:
 *
 *   - the DATE formatters are pure `(language, dateKey) -> string`. They were
 *     five `new Intl.DateTimeFormat(...)` sites scattered through a 2,900-line
 *     component, each spelling out its own field set, and the only way to check
 *     one was to look at the screen. Out here a test can state the January /
 *     December edges and the ja↔en difference as facts;
 *   - `useScheduleCopy` collects the `t(...)` bundles. It stays a hook because
 *     the memoization has to sit next to the language that invalidates it, but
 *     it holds no component state, so renderHook can read the whole bundle.
 *
 * Field sets are preserved exactly as CalendarTab spelled them — the labels on
 * screen must not shift (#673 is a behavior-zero refactor). §6.4: the shared
 * parts never build copy; the host hands them finished strings.
 */

/** Numeric month/day — the week-range ends ("8/10 – 8/16"). */
export function formatShortDate(language: string, dateKey: string): string {
  return new Intl.DateTimeFormat(language, {
    month: "numeric",
    day: "numeric",
  }).format(dateFromKey(dateKey));
}

/**
 * #2573: the numeric month/day of an ISO instant ("10/10"), on the user's
 * local calendar — the note picker's 「10/10 更新」. Empty for a value that
 * does not parse, so the row draws no line rather than "Invalid Date".
 */
export function formatInstantShortDate(language: string, iso: string): string {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return "";
  return new Intl.DateTimeFormat(language, {
    month: "numeric",
    day: "numeric",
  }).format(instant);
}

/**
 * Numeric month/day and the short weekday, as two strings, for a heading that
 * names a day (#2281 drew the first one). Split rather than formatted in
 * one go because the catalog owns the punctuation around them: ja wants
 * full-width brackets (「10/21（火）」) where Intl prints half-width ones.
 */
export function formatDayHeadingParts(
  language: string,
  dateKey: string,
): { date: string; weekday: string } {
  const date = dateFromKey(dateKey);
  return {
    date: formatShortDate(language, dateKey),
    weekday: new Intl.DateTimeFormat(language, { weekday: "short" }).format(
      date,
    ),
  };
}

/**
 * The day an event bubble names (#2397), as parts for the catalog to arrange:
 * ja reads 「10月10日（土）」, which needs the month and day as bare numbers
 * and full-width brackets that Intl does not print (see above). en takes the
 * short month name instead ("Sat, Oct 10").
 */
export function formatDayParts(
  language: string,
  dateKey: string,
): { month: string; day: string; monthName: string; weekday: string } {
  const date = dateFromKey(dateKey);
  return {
    month: String(date.getMonth() + 1),
    day: String(date.getDate()),
    monthName: new Intl.DateTimeFormat(language, { month: "short" }).format(
      date,
    ),
    weekday: formatDayHeadingParts(language, dateKey).weekday,
  };
}

/**
 * How often a series repeats, as a phrase that stands alone (#2574). Only the
 * weekday kind differs from `frequencyLabel`: the bare day names it prints
 * read as days in a list of repeats, and as nothing in particular at the head
 * of「毎週日曜 · 21:00–21:30」. A weekday repeat with no day picked has no
 * names to wrap, so it keeps the fallback word.
 */
export function formatRepeatCycle(
  routine: Pick<
    RoutineNode,
    "frequencyType" | "frequencyDays" | "frequencyInterval"
  >,
  copy: FrequencyLabelCopy,
  weekdayLabels: string[],
  weekly: (days: string) => string,
): string {
  const label = frequencyLabel(routine, copy, weekdayLabels);
  return routine.frequencyType === "weekdays" &&
    routine.frequencyDays.length > 0
    ? weekly(label)
    : label;
}

/**
 * Month, day and weekday — "today" in the flow panel, and the month cells'
 * accessible names (MonthGrid otherwise falls back to the raw ISO key, which a
 * screen reader announces as "2026-07-09").
 */
export function formatFullDay(language: string, dateKey: string): string {
  return new Intl.DateTimeFormat(language, {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(dateFromKey(dateKey));
}

/**
 * The same, plus the year (#353). The creation panel can be open on a day the
 * user navigated months — or years — away to, so the year has to be visible.
 */
export function formatLongDate(language: string, dateKey: string): string {
  return new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(dateFromKey(dateKey));
}

/** Year + month, for the month view's title. */
export function formatMonthTitle(language: string, dateKey: string): string {
  return new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "long",
  }).format(dateFromKey(dateKey));
}

/** Copy the todo schedule line needs, already translated (§6.4). */
export interface TodoScheduleCopy {
  /** "終日" — the day is claimed whole. */
  allDay: string;
  /** "未設定" — the todo carries no schedule at all. */
  unscheduled: string;
}

/**
 * "When is this todo", for the todo detail panel's read-only row (#877).
 *
 * The YEAR is included for the same reason the creation panel spells it out
 * (#353): the sheet opens from a chip on whatever day the calendar is parked
 * on, and a todo set for next January would otherwise read as this one.
 *
 * A null slot is a todo with no schedule — which is a real answer, not a gap.
 * Saying nothing at all is how the panel got here.
 */
export function formatTodoSchedule(
  language: string,
  slot: TodoScheduleSlot | null,
  copy: TodoScheduleCopy,
): string {
  if (slot == null) return copy.unscheduled;
  const day = formatLongDate(language, slot.date);
  // Same en dash the week range uses, so the two time spans on this screen are
  // punctuated alike.
  return slot.isAllDay
    ? `${day} ${copy.allDay}`
    : `${day} ${slot.startTime} – ${slot.endTime}`;
}

/** What the filter row's summary is made from (#3214). */
export interface FilterSummaryInput {
  kind: ScheduleKindFilter;
  holidaysShown: boolean;
  repeatsShown: boolean;
  /** The saved group whose tags are the ones picked, or null. */
  groupName: string | null;
  /** Tags narrowing the calendar, a group's included. */
  tagCount: number;
}

/**
 * The filters that are on, in words, for the side column's one row (#3214):
 * `text` as it is printed, `spoken` for the row's accessible name, where a
 * middle dot would be read out or skipped depending on the screen reader.
 *
 * A group stands for its tags, so the two are never both named: the group is
 * only a name for the same ticks (rule 5 in useScheduleGridFilters).
 */
export function formatFilterSummary(
  t: TFunction,
  { kind, holidaysShown, repeatsShown, groupName, tagCount }: FilterSummaryInput,
): { text: string; spoken: string } {
  const parts: string[] = [];
  if (kind === "events") parts.push(t("scheduleScreen.filterSummaryEvents"));
  if (kind === "todos") parts.push(t("scheduleScreen.filterSummaryTodos"));
  if (!holidaysShown) parts.push(t("scheduleScreen.filterSummaryHolidays"));
  if (!repeatsShown) parts.push(t("scheduleScreen.filterSummaryRepeats"));
  if (groupName !== null) {
    parts.push(t("scheduleScreen.filterSummaryGroup", { name: groupName }));
  } else if (tagCount > 0) {
    parts.push(t("scheduleScreen.filterSummaryTags", { count: tagCount }));
  }
  if (parts.length === 0) {
    const all = t("scheduleScreen.filterSummaryAll");
    return { text: all, spoken: all };
  }
  return {
    text: parts.join(t("scheduleScreen.filterSummarySeparator")),
    spoken: parts.join(t("scheduleScreen.filterSummarySpokenSeparator")),
  };
}

export interface PeriodLabelInput {
  language: string;
  /** The day the calendar is anchored on (YYYY-MM-DD). */
  anchorDate: string;
  /** Effective view. Loosely typed on purpose — the host's `effView` also
   *  carries "list" (narrow), which falls through to the day branch. */
  view: string;
  /** Wide layout — narrow never shows the week range. */
  isWide: boolean;
  weekStart: string;
  weekEnd: string;
}

/**
 * The toolbar's period title. Month names its month, a wide week names its two
 * end days, and everything else (day view, and any week on narrow) names the
 * anchor day in full.
 */
export function formatPeriodLabel({
  language,
  anchorDate,
  view,
  isWide,
  weekStart,
  weekEnd,
}: PeriodLabelInput): string {
  if (view === "month") return formatMonthTitle(language, anchorDate);
  if (isWide && view === "week") {
    return `${formatShortDate(language, weekStart)} – ${formatShortDate(language, weekEnd)}`;
  }
  return formatLongDate(language, anchorDate);
}

export interface ScheduleCopyOptions {
  /** Wide layout. */
  isWide: boolean;
  /** The note list failed to load; the picker must not claim "no notes yet". */
  notesError: boolean;
  /**
   * How many tags are narrowing the grid right now (#1173). The toolbar's
   * filter button says the NUMBER while it is on, for the same reason the
   * repeat toggle does (#466): an empty slot on a filtered grid otherwise
   * reads as free time.
   */
  selectedTagCount: number;
}

export interface ScheduleCopy {
  /** Weekday names indexed 0 (Sun) – 6 (Sat). */
  weekdayLabels: string[];
  freqCopy: FrequencyLabelCopy;
  desktopViewOptions: SegmentedOption[];
  toolbarLabels: {
    today: string;
    prev: string;
    next: string;
    openFilter: string;
    filterActive: string;
    view: string;
  };
  /** The side column's kind tabs (#3007), ids as ScheduleKindFilter. */
  kindTabs: { id: ScheduleKindFilter; label: string }[];
  repeatLabels: FrequencyEditorLabels;
  createPanelLabels: ItemCreatePanelLabels;
  /** #2406: the creation panel's repeat field — the editor's own copy. */
  createRepeatField: ItemCreateRepeatField;
  /** "1時間30分" for a minute count (#553 — the end-time duration suffix). */
  formatDuration: (minutes: number) => string;
  /** "空き 1時間30分" for a gap in the Mobile Dayflow (#691). */
  formatGapLabel: (minutes: number) => string;
}

/**
 * #553: duration suffix on the TimeRangeField's end options ("10:30
 * (1時間30分)"). Hour/minute composition happens here so the words stay in the
 * catalogs — the shared field never builds copy.
 */
export function useFormatDuration(): (minutes: number) => string {
  const { t } = useTranslation();
  return useCallback(
    (minutes: number) => {
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      if (h === 0) return t("scheduleScreen.durationMin", { m });
      if (m === 0) return t("scheduleScreen.durationHour", { h });
      return t("scheduleScreen.durationHourMin", { h, m });
    },
    [t],
  );
}

export function useScheduleCopy({
  notesError,
  selectedTagCount,
}: ScheduleCopyOptions): ScheduleCopy {
  const { t, i18n } = useTranslation();

  const weekdayLabels = useMemo(() => buildWeekdayLabels(t), [t]);
  const freqCopy = useMemo<FrequencyLabelCopy>(
    () => ({
      daily: t("scheduleScreen.frequencyDaily"),
      weekdaysFallback: t("scheduleScreen.frequencyWeekdays"),
      intervalEvery: t("scheduleScreen.intervalEvery"),
      intervalDays: t("scheduleScreen.intervalDays"),
    }),
    [t],
  );

  const desktopViewOptions = useMemo<SegmentedOption[]>(
    () => [
      { id: "week", label: t("scheduleScreen.viewWeek") },
      { id: "month", label: t("scheduleScreen.viewMonth") },
    ],
    [t],
  );

  const toolbarLabels = useMemo(
    () => ({
      today: t("scheduleScreen.today"),
      prev: t("scheduleScreen.prev"),
      next: t("scheduleScreen.next"),
      // #3214: narrow's word for its own filter button. Both open the one
      // screen with every filter on it, not the tags alone. The name while it
      // is on still counts tags: holidays and repeats have buttons of their
      // own beside it here, with their own counts.
      openFilter: t("scheduleScreen.narrowFilter"),
      filterActive: t("scheduleScreen.filterActive", {
        count: selectedTagCount,
      }),
      view: t("scheduleScreen.viewLabel"),
    }),
    [t, selectedTagCount],
  );

  /*
   * #3007: the same three kinds at both widths. #2990 replaced the column's
   * three page tabs (今日の流れ / Todo / 繰り返し) with these, which narrow the
   * day's list and the calendar together.
   */
  const kindTabs = useMemo<ScheduleCopy["kindTabs"]>(
    () => [
      { id: "all", label: t("scheduleScreen.kindAll") },
      { id: "events", label: t("scheduleScreen.kindEvents") },
      { id: "todos", label: t("scheduleScreen.kindTodos") },
    ],
    [t],
  );

  const repeatLabels = useMemo<FrequencyEditorLabels>(
    () => ({
      frequency: t("scheduleScreen.frequency"),
      frequencyNone: t("scheduleScreen.frequencyNone"),
      frequencyDaily: t("scheduleScreen.frequencyDaily"),
      frequencyWeekdays: t("scheduleScreen.frequencyWeekdays"),
      frequencyInterval: t("scheduleScreen.frequencyInterval"),
      intervalEvery: t("scheduleScreen.intervalEvery"),
      intervalDays: t("scheduleScreen.intervalDays"),
      startDate: t("scheduleScreen.startDate"),
      endDate: t("scheduleScreen.endDate"),
      endDateHint: t("scheduleScreen.endDateHint"),
      endDateClear: t("scheduleScreen.endDateClear"),
      converting: t("scheduleScreen.repeatConverting"),
    }),
    [t],
  );

  // #376: one label bundle for BOTH creation frames (Desktop overlay + Mobile
  // sheet) — they render the same panel, so keeping two literals here is how
  // the two would eventually drift apart.
  const createPanelLabels = useMemo<ItemCreatePanelLabels>(
    () => ({
      typeLabel: t("scheduleScreen.itemTypeLabel"),
      typeEvent: t("scheduleScreen.typeEvent"),
      typeTodo: t("scheduleScreen.typeTodo"),
      title: t("scheduleScreen.title"),
      eventPlaceholder: t("scheduleScreen.quickAddPlaceholder"),
      todoPlaceholder: t("scheduleScreen.todoPlaceholder"),
      date: t("scheduleScreen.date"),
      startDate: t("scheduleScreen.startDate"),
      endDate: (days) =>
        days > 1
          ? t("scheduleScreen.endDateDays", { count: days })
          : t("scheduleScreen.endDate"),
      // #940: the same key the detail editor's switch uses, because it is the
      // same switch — a second phrasing here would make "all day" read as two
      // different settings between creating and editing.
      allDay: t("scheduleScreen.allDay"),
      startTime: t("scheduleScreen.startTime"),
      endTime: t("scheduleScreen.endTime"),
      // #2406: the footer reads Cancel / Add and edit / Add on both tabs, as
      // in the Claude Design proposal — the tab above already says what is
      // being added, so the submit is the bare verb.
      addEvent: t("scheduleScreen.addCta"),
      addEventAndOpen: t("scheduleScreen.addEventAndOpen"),
      sourceLabel: t("scheduleScreen.sourceLabel"),
      sourceNew: t("scheduleScreen.sourceNew"),
      sourceExisting: t("scheduleScreen.sourceExisting"),
      addTodo: t("scheduleScreen.addCta"),
      placeTodo: t("scheduleScreen.placeTodo"),
      addTodoAndOpen: t("scheduleScreen.addEventAndOpen"),
      placeTodoAndOpen: t("scheduleScreen.placeTodoAndOpen"),
      cancel: t("common.cancel"),
      searchTodos: t("scheduleScreen.searchTodos"),
      // Same sentence as the tray's picker, and the same fact ("nothing left
      // to schedule") — one key rather than two that can disagree.
      todoPickerEmpty: t("scheduleScreen.todoEmptyAddable"),
      todoPickerNoMatch: t("scheduleScreen.todoPickerNoMatch"),
      attachNote: t("scheduleScreen.attachNote"),
      noteSourceLabel: t("scheduleScreen.noteSourceLabel"),
      // #2396: the note row's three buttons, worded as in the proposal.
      // Keys of their own: the edit panel's toggle still reads「新規ノート /
      // 既存のノート」from noteSourceNew / noteSourceExisting.
      noteSourceNew: t("scheduleScreen.noteCreateNew"),
      noteSourceExisting: t("scheduleScreen.notePickExisting"),
      noteDismiss: t("scheduleScreen.noteDismiss"),
      noteRowPrompt: t("scheduleScreen.noteRowPrompt"),
      noteTitleLabel: t("scheduleScreen.noteTitleLabel"),
      notePlaceholder: t("scheduleScreen.notePlaceholder"),
      noteNewConfirm: t("scheduleScreen.noteNewConfirm"),
      searchNotes: t("scheduleScreen.searchNotes"),
      notePickerTitle: t("scheduleScreen.notePickerTitle"),
      notePickerClose: t("common.close"),
      notePickerCount: (n: number) =>
        t("scheduleScreen.notePickerCount", { n }),
      // #2573: "0 selected" until something is picked says nothing about
      // what picking does, so the empty foot says that instead.
      notePickerNone: t("scheduleScreen.notePickerNone"),
      noteUpdated: (updatedAt: string) => {
        // Read at call time: only an open picker with a dated row asks, and
        // some test hosts stub useTranslation without an i18n instance.
        const date = formatInstantShortDate(i18n.language, updatedAt);
        return date ? t("scheduleScreen.notePickerUpdated", { date }) : "";
      },
      notePickerDone: t("scheduleScreen.notePickerDone"),
      noteLocked: t("scheduleScreen.noteLocked"),
      // "No notes yet" is a claim about the user's data, so it must not stand
      // in for a list we simply failed to read.
      notePickerEmpty: notesError
        ? t("scheduleScreen.notePickerError")
        : t("scheduleScreen.notePickerEmpty"),
      notePickerNoMatch: t("scheduleScreen.notePickerNoMatch"),
      noteLinkHint: t("scheduleScreen.noteLinkHint"),
      attachedNote: t("scheduleScreen.attachedNotes"),
      removeNote: (title: string) =>
        t("scheduleScreen.removeNote", { title }),
    }),
    [t, notesError, i18n],
  );

  const createRepeatField = useMemo<ItemCreateRepeatField>(
    () => ({ weekdayLabels, labels: repeatLabels }),
    [weekdayLabels, repeatLabels],
  );

  const formatDuration = useFormatDuration();

  // #691: the Mobile Dayflow calls out stretches with nothing in them. The
  // words stay in the catalogs; AgendaList only receives the finished string.
  const formatGapLabel = useCallback(
    (minutes: number) =>
      t("scheduleScreen.freeGap", { duration: formatDuration(minutes) }),
    [t, formatDuration],
  );

  return {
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
  };
}
