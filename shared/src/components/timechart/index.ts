/*
 * Timechart sub-barrel (#3003) — the Schedule section's second tab: goals as
 * bars and todos as marks on a time axis, with its side panel, filter, sort
 * (#3005) and add box (#3068), opened from a list of charts (#3004), and its
 * rows put in an order by hand (#3213). Pure and injection-only; the host is
 * web/src/schedule/TimechartTab.tsx.
 */
export {
  buildTimechartRows,
  TIMECHART_GOAL_SORTS,
  timechartBarState,
  timechartGoalSpan,
  timechartGoalSubtree,
  timechartMarkState,
  type BuildTimechartRowsInput,
  type TimechartBarState,
  type TimechartGoalRow,
  type TimechartGoalSort,
  type TimechartLink,
  type TimechartLooseHeadRow,
  type TimechartMarkState,
  type TimechartRow,
  type TimechartTodoRow,
} from "./buildTimechartRows";
export {
  dragDayDelta,
  moveDaySpan,
  passedDragThreshold,
  sameDaySpan,
  TIMECHART_DRAG_THRESHOLD_PX,
  type TimechartDayBounds,
  type TimechartDaySpan,
  type TimechartDragMode,
} from "./timechartDrag";
export {
  moveTimechartRow,
  planTimechartOrder,
  timechartDropIndex,
  timechartDropLine,
  timechartRowMove,
  timechartSiblings,
  type TimechartDropLine,
  type TimechartOrderSources,
  type TimechartOrderWrite,
  type TimechartRowGroup,
  type TimechartRowMove,
} from "./timechartReorder";
export {
  TIMECHART_KEY_COMMIT_DELAY_MS,
  type TimechartGoalMove,
} from "./useGoalBarMove";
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
  type TimechartSelection,
  type TimechartViewProps,
} from "./TimechartView";
export {
  DEFAULT_TIMECHART_FILTER,
  filterTimechartRows,
  foldTimechartRows,
  TIMECHART_KINDS,
  timechartFilterCount,
  type TimechartFilter,
  type TimechartKind,
} from "./timechartFilter";
export {
  newGoalParentOptions,
  newGoalPeriodKey,
  newGoalSortOrder,
  timechartGoalNode,
  type TimechartGoalNodeInput,
} from "./timechartGoals";
export {
  TimechartFilterPanel,
  TimechartLegendList,
  type TimechartFilterPanelLabels,
  type TimechartFilterPanelProps,
  type TimechartFilterTag,
} from "./TimechartFilterPanel";
export {
  buildTimechartCards,
  TIMECHART_OPEN_MONTH_AFTER_DAYS,
  TIMECHART_OPEN_YEAR_AFTER_DAYS,
  timechartOpening,
  type BuildTimechartCardsInput,
  type TimechartCard,
  type TimechartCards,
  type TimechartChart,
  type TimechartOpening,
} from "./timechartCharts";
export {
  TimechartChartList,
  type TimechartChartListLabels,
  type TimechartChartListProps,
} from "./TimechartChartList";
export {
  TimechartChartHeading,
  type TimechartChartHeadingLabels,
  type TimechartChartHeadingProps,
} from "./TimechartChartHeading";
export {
  TimechartCreateDialog,
  type TimechartChartDraft,
  type TimechartCreateDialogLabels,
  type TimechartCreateDialogProps,
  type TimechartCreateGoalOption,
} from "./TimechartCreateDialog";
export {
  TIMECHART_FREE_PERIOD_DAYS,
  TimechartAddBox,
  TimechartAddMenu,
  type TimechartAddBoxProps,
  type TimechartAddKind,
  type TimechartAddLabels,
  type TimechartAddMenuProps,
  type TimechartAddParentOption,
  type TimechartNewGoal,
  type TimechartNewTodo,
} from "./TimechartAddMenu";
