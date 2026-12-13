import { useCallback, useMemo, useState } from "react";
import {
  dateFromKey,
  TimechartView,
  todayDateKey,
  useDomainLoad,
  useMediaQuery,
  useSyncDomains,
  useTranslation,
  WIDE_QUERY,
  type DataService,
  type Goal,
  type GoalTodoLink,
  type TimechartGoalRow,
  type TimechartLabels,
  type TimechartRange,
  type TimechartScale,
  type TimechartTick,
  type TimechartTodoRow,
  type TodoNode,
} from "@life-editor/shared";
import { formatShortDate } from "./scheduleCopy";
import {
  useTimechartGoalMoves,
  type GoalRangeFields,
} from "./useTimechartGoalMoves";

/*
 * Schedule's Timechart tab host (#3003). Reads what Connect's "Goals & Todos"
 * tab reads — every live goal, the todo list and the links between them — and
 * hands it to the pure shared `TimechartView`, with the copy resolved here
 * (§6.4). The one write is a goal's range, when its bar is moved (#3067,
 * `useTimechartGoalMoves`).
 *
 * Re-read on the `goals` / `todos` sync domains, so a goal set on the Connect
 * tree or through MCP shows up without a reload. A re-read keeps the chart on
 * screen; only the first read shows the skeleton.
 *
 * "Today" is the Briefing's and Connect's `todayDateKey()` (day-start aware),
 * so a bar's state agrees with the tree's.
 */

interface TimechartSources {
  goals: Goal[];
  links: GoalTodoLink[];
  todos: TodoNode[];
}

const EMPTY_SOURCES: TimechartSources = { goals: [], links: [], todos: [] };

export function TimechartTab({
  dataService,
}: {
  dataService: DataService;
}): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const narrow = !useMediaQuery(WIDE_QUERY, true);
  const syncVersion = useSyncDomains("goals", "todos");
  const [reloadTick, setReloadTick] = useState(0);
  const [sources, setSources] = useState<TimechartSources>(EMPTY_SOURCES);
  const [hasLoaded, setHasLoaded] = useState(false);

  const { isLoading, error } = useDomainLoad<TimechartSources>({
    domain: "Schedule timechart",
    dataService,
    version: syncVersion,
    anchor: reloadTick,
    // Until one read has landed there is no chart to keep, so a retry reports
    // its wait and the error card's button can say it is working (#2871).
    refetchReportsLoading: !hasLoaded,
    load: async (service) => {
      const [goals, todos] = await Promise.all([
        service.fetchGoals(),
        service.fetchTodoTree(),
      ]);
      const links =
        goals.length > 0
          ? await service.fetchGoalTodoLinks(goals.map((g) => g.id))
          : [];
      return { goals, links, todos };
    },
    apply: (next) => {
      setSources(next);
      setHasLoaded(true);
    },
    fallbackMessage: "Failed to load the timechart",
  });
  // Only when nothing ever arrived: after one good read, a failed re-read
  // keeps the last chart on screen.
  const loadFailed = error !== null && !hasLoaded;

  const reload = useCallback(() => setReloadTick((n) => n + 1), []);
  const patchGoal = useCallback(
    (goalId: string, fields: GoalRangeFields) =>
      setSources((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === goalId ? { ...g, ...fields } : g,
        ),
      })),
    [],
  );
  const { goals, moveGoal } = useTimechartGoalMoves({
    dataService,
    goals: sources.goals,
    patchGoal,
    reload,
  });

  const todayKey = todayDateKey();
  const language = i18n.language;
  const labels = useMemo<TimechartLabels>(() => {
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
        kind: kindNames[row.goal.periodKind],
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
    return {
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
      legend: {
        now: t("timechart.legend.now"),
        future: t("timechart.legend.future"),
        late: t("timechart.legend.late"),
        done: t("timechart.legend.done"),
        mark: t("timechart.legend.mark"),
      },
      chartLabel: t("timechart.chartLabel"),
      columnHeading: t("timechart.columnHeading"),
      rowCount: (count) => t("timechart.rowCount", { count }),
      loading: t("timechart.loading"),
      loadFailed: t("timechart.loadFailed"),
      retry: t("common.retry"),
      empty: t("timechart.empty"),
      noRows: t("timechart.noRows"),
      looseHeading: t("timechart.looseHeading"),
      undated: t("timechart.undated"),
      untitled: t("common.untitled"),
      kinds: {
        year: t("connect.goals.kinds.year"),
        month: t("connect.goals.kinds.month"),
        week: t("connect.goals.kinds.week"),
      },
      expand: (title) => t("timechart.expand", { title }),
      collapse: (title) => t("timechart.collapse", { title }),
      barName,
      barHint: t("timechart.barHint"),
      barRange: (start, end) =>
        t("timechart.barRange", {
          start: formatShortDate(language, start),
          end: formatShortDate(language, end),
        }),
      markName,
    };
  }, [t, language]);

  return (
    <TimechartView
      goals={goals}
      links={sources.links}
      todos={sources.todos}
      todayKey={todayKey}
      narrow={narrow}
      isLoading={isLoading}
      loadFailed={loadFailed}
      onRetry={reload}
      retrying={isLoading}
      labels={labels}
      onMoveGoal={moveGoal}
    />
  );
}
