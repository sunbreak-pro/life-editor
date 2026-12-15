import { useMemo } from "react";
import {
  dateFromKey,
  goalKindOf,
  useTranslation,
  type GoalDetailPanelProps,
  type TimechartAddLabels,
  type TimechartFilterPanelLabels,
  type TimechartGoalRow,
  type TimechartLabels,
  type TimechartRange,
  type TimechartScale,
  type TimechartTick,
  type TimechartTodoRow,
} from "@life-editor/shared";
import { formatShortDate } from "./scheduleCopy";

/*
 * The Schedule timechart's copy (#3003, #3068), resolved once for the chart,
 * its side panel, its add box and the goal panel's date fields (§6.4).
 */

type GoalRangeLabels = NonNullable<GoalDetailPanelProps["range"]>["labels"];

export interface TimechartCopy {
  chart: TimechartLabels;
  filter: TimechartFilterPanelLabels;
  add: TimechartAddLabels;
  range: GoalRangeLabels;
}

export function useTimechartLabels(): TimechartCopy {
  const { t, i18n } = useTranslation();
  const language = i18n.language;

  return useMemo<TimechartCopy>(() => {
    const monthYear = new Intl.DateTimeFormat(language, {
      year: "numeric",
      month: "short",
    });
    const monthOnly = new Intl.DateTimeFormat(language, { month: "short" });
    const yearOnly = new Intl.DateTimeFormat(language, { year: "numeric" });
    const formatTick = (tick: TimechartTick): string => {
      const date = dateFromKey(tick.key);
      switch (tick.format) {
        case "yearMonth":
          return monthYear.format(date);
        case "month":
          return monthOnly.format(date);
        case "monthDay":
          return formatShortDate(language, tick.key);
        case "day":
          return String(date.getDate());
        case "year":
          return yearOnly.format(date);
      }
    };
    const formatRange = (
      range: TimechartRange,
      scale: TimechartScale,
    ): string => {
      const format = new Intl.DateTimeFormat(
        language,
        scale === "week"
          ? { year: "numeric", month: "short", day: "numeric" }
          : { year: "numeric", month: "short" },
      );
      return format.formatRange(
        dateFromKey(range.start),
        dateFromKey(range.last),
      );
    };
    const kindNames = {
      year: t("timechart.kindNames.year"),
      month: t("timechart.kindNames.month"),
      week: t("timechart.kindNames.week"),
      free: t("timechart.kindNames.free"),
    };
    const barStates = {
      now: t("timechart.states.now"),
      future: t("timechart.states.future"),
      late: t("timechart.states.late"),
      done: t("timechart.states.done"),
    };
    const markStates = {
      scheduled: t("timechart.markStates.scheduled"),
      late: t("timechart.markStates.late"),
      done: t("timechart.markStates.done"),
      undated: t("timechart.markStates.undated"),
    };
    const barName = (row: TimechartGoalRow): string => {
      const base = t("timechart.barName", {
        kind: kindNames[goalKindOf(row.goal.periodKind)],
        title: row.title,
        start: formatShortDate(language, row.start),
        end: formatShortDate(language, row.end),
        state: barStates[row.state],
      });
      return row.progress.total > 0
        ? t("timechart.barNameWithProgress", {
            name: base,
            done: row.progress.done,
            total: row.progress.total,
          })
        : base;
    };
    const markName = (row: TimechartTodoRow): string =>
      t("timechart.markName", {
        title: row.title,
        date: row.date ? formatShortDate(language, row.date) : "",
        state: markStates[row.state],
      });
    const legend = {
      now: t("timechart.legend.now"),
      future: t("timechart.legend.future"),
      late: t("timechart.legend.late"),
      done: t("timechart.legend.done"),
      mark: t("timechart.legend.mark"),
    };
    const goalKinds = {
      year: t("connect.goals.kinds.year"),
      month: t("connect.goals.kinds.month"),
      week: t("connect.goals.kinds.week"),
      free: t("connect.goals.kinds.free"),
    };

    const chart: TimechartLabels = {
      today: t("scheduleScreen.today"),
      prev: t("scheduleScreen.prev"),
      next: t("scheduleScreen.next"),
      scaleGroup: t("timechart.scaleLabel"),
      scales: {
        week: t("timechart.scales.week"),
        month: t("timechart.scales.month"),
        year: t("timechart.scales.year"),
      },
      formatRange,
      formatTick,
      formatDay: (key) => formatShortDate(language, key),
      legend,
      chartLabel: t("timechart.chartLabel"),
      columnHeading: t("timechart.columnHeading"),
      columnResize: t("timechart.columnResize"),
      columnResizeTitle: t("timechart.columnResizeTitle"),
      showEarlier: t("timechart.showEarlier"),
      showEarlierName: t("timechart.showEarlierName"),
      rowCount: (count) => t("timechart.rowCount", { count }),
      loading: t("timechart.loading"),
      loadFailed: t("timechart.loadFailed"),
      retry: t("common.retry"),
      empty: t("timechart.empty"),
      noRows: t("timechart.noRows"),
      looseHeading: t("timechart.looseHeading"),
      undated: t("timechart.undated"),
      untitled: t("common.untitled"),
      kinds: goalKinds,
      scrollLabel: t("timechart.scrollLabel"),
      barName,
      barHint: t("timechart.barHint"),
      barRange: (start, end) =>
        t("timechart.barRange", {
          start: formatShortDate(language, start),
          end: formatShortDate(language, end),
        }),
      markName,
    };

    const filter: TimechartFilterPanelLabels = {
      legendHeading: t("timechart.filter.legendHeading"),
      legend,
      sortHeading: t("timechart.sort.heading"),
      sorts: {
        standard: t("timechart.sort.standard"),
        progress: t("timechart.sort.progress"),
        name: t("timechart.sort.name"),
      },
      filterHeading: t("timechart.filter.heading"),
      kinds: {
        free: t("timechart.filter.kinds.free"),
        year: t("timechart.filter.kinds.year"),
        month: t("timechart.filter.kinds.month"),
        week: t("timechart.filter.kinds.week"),
        todo: t("timechart.filter.kinds.todo"),
      },
      showDone: t("timechart.filter.showDone"),
      tagsHeading: t("timechart.filter.tagsHeading"),
      tagsHint: t("timechart.filter.tagsHint"),
      tagsLoading: t("timechart.filter.tagsLoading"),
      noTags: t("timechart.filter.noTags"),
      clearTags: t("timechart.filter.clearTags"),
      reset: t("timechart.filter.reset"),
      unavailable: t("timechart.filter.unavailable"),
    };

    const add: TimechartAddLabels = {
      add: t("timechart.add.button"),
      menuLabel: t("timechart.add.menuLabel"),
      addGoal: t("timechart.add.goal"),
      addTodo: t("timechart.add.todo"),
      goalBadge: t("timechart.add.goalBadge"),
      todoBadge: t("timechart.add.todoBadge"),
      formatTodoUnder: (title) => t("timechart.add.todoUnder", { title }),
      goalPlaceholder: t("timechart.add.goalPlaceholder"),
      todoPlaceholder: t("timechart.add.todoPlaceholder"),
      periodLabel: t("timechart.add.periodLabel"),
      periods: {
        year: t("timechart.add.periods.year"),
        month: t("timechart.add.periods.month"),
        week: t("timechart.add.periods.week"),
        free: t("timechart.add.periods.free"),
      },
      startLabel: t("timechart.add.startLabel"),
      endLabel: t("timechart.add.endLabel"),
      reversed: t("timechart.add.reversed"),
      parentLabel: t("timechart.add.parentLabel"),
      parentNone: t("timechart.add.parentNone"),
      kinds: goalKinds,
      dateLabel: t("timechart.add.dateLabel"),
      submit: t("timechart.add.submit"),
      submitting: t("timechart.add.submitting"),
      cancel: t("timechart.add.cancel"),
    };

    const range: GoalRangeLabels = {
      heading: t("timechart.range.heading"),
      start: t("connect.goals.startDate"),
      end: t("connect.goals.endDate"),
      ownNote: t("timechart.range.ownNote"),
      periodNote: t("timechart.range.periodNote"),
      incomplete: t("timechart.range.incomplete"),
      reversed: t("timechart.range.reversed"),
      freeNote: t("timechart.range.freeNote"),
      freeCleared: t("timechart.range.freeCleared"),
    };

    return { chart, filter, add, range };
  }, [t, language]);
}
