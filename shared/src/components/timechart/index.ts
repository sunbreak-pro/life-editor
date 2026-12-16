/*
 * Timechart sub-barrel (#3003) — the Schedule section's second tab: goals as
 * bars and todos as marks on a time axis, with its side panel, filter, sort
 * (#3005) and add box (#3068). Pure and injection-only; the host is
 * web/src/schedule/TimechartTab.tsx.
 */
export {
  buildTimechartRows,
  TIMECHART_GOAL_SORTS,
  timechartBarState,
  timechartGoalSpan,
  timechartMarkState,
  type BuildTimechartRowsInput,
  type TimechartBarState,
  type TimechartGoalRow,
  type TimechartGoalSort,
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
