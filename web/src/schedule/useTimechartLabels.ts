import { useMemo } from "react";
import {
  dateFromKey,
  goalKindOf,
  useTranslation,
  type GoalDetailPanelProps,
  type TimechartAddLabels,
  type TimechartChartHeadingLabels,
  type TimechartChartListLabels,
  type TimechartCreateDialogLabels,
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
 * its side panel, its add box and the goal panel's date fields (§6.4); and,
 * since #3004, for the list of charts, a chart's title row and the dialog
 * that makes a chart.
 */

type GoalRangeLabels = NonNullable<GoalDetailPanelProps["range"]>["labels"];

export interface TimechartCopy {
  chart: TimechartLabels;
  filter: TimechartFilterPanelLabels;
  add: TimechartAddLabels;
  range: GoalRangeLabels;
  list: TimechartChartListLabels;
  heading: TimechartChartHeadingLabels;
  /** The dialog's words but its kinds, which the goal panel's choice names. */
  create: Omit<TimechartCreateDialogLabels, "kinds">;
  /** The "all" chart's name. */
  allTitle: string;
  /** A goal in the dialog's list: "Year: Pass the exam". */
  formatGoalOption: (kind: string, title: string) => string;
  /** A picked goal's period under the dialog's list. */
  formatGoalPeriod: (period: string) => string;
  /** A goal row's button that opens its chart. */
  openGoalChart: (title: string) => string;
  /** The goal panel's button that opens its chart. */
  openChart: string;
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
    const fullDate = new Intl.DateTimeFormat(language, {
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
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
    const gripName = (row: TimechartGoalRow | TimechartTodoRow): string =>
      row.kind === "goal"
        ? t("timechart.gripGoal", {
            kind: kindNames[goalKindOf(row.goal.periodKind)],
            title: row.title,
          })
        : t("timechart.gripTodo", { title: row.title });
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
      gripName,
      rowPlaced: (title, place, total) =>
        t("timechart.rowPlaced", { title, place, total }),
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

    const list: TimechartChartListLabels = {
      heading: t("timechart.charts.heading"),
      description: t("timechart.charts.description"),
      create: t("timechart.charts.create"),
      allGroup: t("timechart.charts.allGroup"),
      goalsGroup: t("timechart.charts.goalsGroup"),
      goalsEmpty: t("timechart.charts.goalsEmpty"),
      allKind: t("timechart.charts.allKind"),
      kinds: kindNames,
      formatOpen: (title) => t("timechart.charts.open", { title }),
      // With the year: a card's days can run over several.
      formatRange: (start, end) =>
        t("timechart.charts.range", {
          start: fullDate.format(dateFromKey(start)),
          end: fullDate.format(dateFromKey(end)),
        }),
      noRange: t("timechart.charts.noRange"),
      formatCount: (goals, todos) =>
        t("timechart.charts.count", { goals, todos }),
      formatProgress: (done, total) =>
        t("timechart.charts.progress", { done, total }),
      noTodos: t("timechart.charts.noTodos"),
      loading: t("timechart.charts.loading"),
      loadFailed: t("timechart.loadFailed"),
      retry: t("common.retry"),
    };

    const heading: TimechartChartHeadingLabels = {
      back: t("timechart.charts.back"),
      backName: t("timechart.charts.backName"),
      listAdd: t("timechart.charts.listAdd"),
      listRemove: t("timechart.charts.listRemove"),
      listSaving: t("timechart.charts.listSaving"),
    };

    const create: Omit<TimechartCreateDialogLabels, "kinds"> = {
      title: t("timechart.charts.dialog.title"),
      close: t("common.close"),
      goalLabel: t("timechart.charts.dialog.goalLabel"),
      goalNone: t("timechart.charts.dialog.goalNone"),
      goalHint: t("timechart.charts.dialog.goalHint"),
      nameLabel: t("timechart.charts.dialog.nameLabel"),
      namePlaceholder: t("timechart.charts.dialog.namePlaceholder"),
      kindLabel: t("timechart.charts.dialog.kindLabel"),
      freeNote: t("timechart.charts.dialog.freeNote"),
      formatPeriodNote: (period) =>
        t("timechart.charts.dialog.periodNote", { period }),
      periods: {
        year: add.periods.year,
        month: add.periods.month,
        week: add.periods.week,
      },
      rangeLabel: t("timechart.charts.dialog.rangeLabel"),
      startLabel: add.startLabel,
      endLabel: add.endLabel,
      reversed: t("timechart.charts.dialog.reversed"),
      cancel: add.cancel,
      submit: t("timechart.charts.dialog.submit"),
      submitting: t("timechart.charts.dialog.submitting"),
    };

    return {
      chart,
      filter,
      add,
      range,
      list,
      heading,
      create,
      allTitle: t("timechart.charts.allTitle"),
      formatGoalOption: (kind, title) =>
        t("timechart.charts.dialog.goalOption", { kind, title }),
      formatGoalPeriod: (period) =>
        t("timechart.charts.dialog.goalPeriod", { period }),
      openGoalChart: (title) => t("timechart.charts.openGoalChart", { title }),
      openChart: t("timechart.charts.openChart"),
    };
  }, [t, language]);
}
