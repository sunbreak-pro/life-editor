/*
 * Timechart sub-barrel (#3003) — the Schedule section's second tab: goals as
 * bars and todos as marks on a time axis. Pure and injection-only; the host is
 * web/src/schedule/TimechartTab.tsx.
 */
export {
  buildTimechartRows,
  timechartBarState,
  timechartGoalSpan,
  timechartMarkState,
  type BuildTimechartRowsInput,
  type TimechartBarState,
  type TimechartGoalRow,
  type TimechartLooseHeadRow,
  type TimechartMarkState,
  type TimechartRow,
  type TimechartTodoRow,
} from "./buildTimechartRows";
export {
  barSpan,
  dayCenterPct,
  overlapsRange,
  TIMECHART_PX_PER_DAY,
  TIMECHART_SCALES,
  timechartAxis,
  timechartRange,
  type TimechartAxis,
  type TimechartAxisOptions,
  type TimechartGridLine,
  type TimechartRange,
  type TimechartScale,
  type TimechartShade,
  type TimechartSpan,
  type TimechartTick,
  type TimechartTickFormat,
} from "./timechartScale";
export {
  TimechartView,
  type TimechartLabels,
  type TimechartViewProps,
} from "./TimechartView";
