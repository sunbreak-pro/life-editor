import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { Goal, GoalPeriodKind, GoalTodoLink } from "../../types/goal";
import type { TodoNode } from "../../types/todoTree";
import { cn } from "../cn";
import { EmptyState } from "../EmptyState";
import { LoadErrorCard } from "../LoadErrorCard";
import { SegmentedControl } from "../SegmentedControl";
import {
  buildTimechartRows,
  type TimechartBarState,
  type TimechartGoalRow,
  type TimechartMarkState,
  type TimechartRow,
  type TimechartTodoRow,
} from "./buildTimechartRows";
import {
  barSpan,
  dayCenterPct,
  TIMECHART_PX_PER_DAY,
  TIMECHART_SCALES,
  timechartAxis,
  timechartRange,
  type TimechartRange,
  type TimechartScale,
  type TimechartTick,
} from "./timechartScale";
import { useGoalBarMove, type TimechartGoalMove } from "./useGoalBarMove";

/*
 * The Schedule timechart (#3003): goals as bars over their period and todos as
 * ◆ on their day, on a week / month / year axis. A goal's bar moves (#3067):
 * dragged whole or by an end, or with ← / → while it has focus, and the host
 * saves the new first and last day. A ◆ does not move, and pressing either
 * picks nothing yet (the side panel is #3068).
 *
 * No frame around the chart (the 2026-12-09 comment on the prototype): the
 * axis row's line and each row's line carry the structure. Wide, the label
 * column on the left stays put while the chart scrolls sideways; narrow, the
 * column goes and each row's title sits on a line of its own above its bar,
 * still pinned to the left edge.
 *
 * Pure presentation (§3.1 / §6.4): the host reads the data and hands over
 * every string; positions come from `timechartScale` as percents of the track.
 */

/** Everything the chart says, already translated (§6.4). */
export interface TimechartLabels {
  today: string;
  prev: string;
  next: string;
  /** Names the scale switch. */
  scaleGroup: string;
  scales: Readonly<Record<TimechartScale, string>>;
  /** The shown range for the toolbar ("2026年11月～2027年2月"). */
  formatRange: (range: TimechartRange, scale: TimechartScale) => string;
  formatTick: (tick: TimechartTick) => string;
  /** A todo's day in the label column ("12/13"). */
  formatDay: (dateKey: string) => string;
  legend: Readonly<Record<TimechartBarState, string>> & { mark: string };
  /** Names the list of rows. */
  chartLabel: string;
  /** The label column's heading. */
  columnHeading: string;
  rowCount: (count: number) => string;
  loading: string;
  loadFailed: string;
  retry: string;
  empty: string;
  /** Goals and todos exist, but none falls in the shown range. */
  noRows: string;
  looseHeading: string;
  undated: string;
  /** A goal or todo with no title. */
  untitled: string;
  kinds: Readonly<Record<GoalPeriodKind, string>>;
  expand: (title: string) => string;
  collapse: (title: string) => string;
  /** A bar's accessible name: title, period and state. */
  barName: (row: TimechartGoalRow) => string;
  /** How a bar is moved, read out after its name. */
  barHint: string;
  /** A moving bar's days, written beside it ("12/1 – 12/31"). */
  barRange: (start: string, end: string) => string;
  /** A ◆'s accessible name: title, day and state. */
  markName: (row: TimechartTodoRow) => string;
}

export interface TimechartViewProps {
  goals: readonly Goal[];
  links: readonly Pick<GoalTodoLink, "goalId" | "todoId" | "isDeleted">[];
  todos: readonly TodoNode[];
  /** `YYYY-MM-DD`. */
  todayKey: string;
  /** Below the one breakpoint (768px): no label column. */
  narrow: boolean;
  isLoading: boolean;
  /** Nothing ever arrived; the error card replaces the chart. */
  loadFailed: boolean;
  onRetry: () => void;
  retrying?: boolean;
  labels: TimechartLabels;
  /**
   * Save a goal's moved bar. The host shows the move at once and puts the bar
   * back (and says so) when the write fails; the bar waits for it to settle
   * before it takes another move.
   */
  onMoveGoal: (move: TimechartGoalMove) => Promise<void>;
}

/** The label column's width, wide only. */
const LABEL_WIDTH_PX = 300;

/*
 * One whole class string per state rather than a base plus an override: `cn`
 * is a plain join, so two border or background classes on one element would
 * be settled by Tailwind's emit order (rules/frontend.md §Gotchas).
 */
const BAR_LOOK: Readonly<
  Record<TimechartBarState, { box: string; fill: string | null }>
> = {
  now: {
    box: "border border-solid border-lumen-accent bg-lumen-accent-subtle",
    fill: "bg-lumen-accent",
  },
  future: {
    box: "border border-dashed border-lumen-border-strong bg-lumen-bg-secondary",
    fill: null,
  },
  late: {
    box: "border border-solid border-lumen-warning bg-lumen-warning-subtle",
    fill: "bg-lumen-warning",
  },
  done: {
    box: "border border-solid border-lumen-border-strong bg-lumen-border-strong",
    fill: null,
  },
};

const MARK_LOOK: Readonly<Record<TimechartMarkState, string>> = {
  scheduled: "bg-lumen-chip-task-dot",
  late: "bg-lumen-warning",
  done: "bg-lumen-border-strong",
  undated: "bg-lumen-chip-task-dot",
};

const BAR_STATES: readonly TimechartBarState[] = [
  "now",
  "future",
  "late",
  "done",
];

// No text colour here: the 今日 button and the arrows each pick their own,
// since `cn` cannot override one (rules/frontend.md §Gotchas).
const TOOL_BTN =
  "flex items-center justify-center rounded-lumen-md border border-lumen-border-strong transition-colors hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent";

function pct(value: number): string {
  return `${value}%`;
}

/** Where the 「日付なし」 tag goes: just after today, held on the track. */
function undatedPct(todayKey: string, range: TimechartRange): number {
  const center = dayCenterPct(todayKey, range);
  if (center !== null) return center;
  return todayKey < range.start ? 0 : 100;
}

export function TimechartView({
  goals,
  links,
  todos,
  todayKey,
  narrow,
  isLoading,
  loadFailed,
  onRetry,
  retrying = false,
  labels,
  onMoveGoal,
}: TimechartViewProps): React.JSX.Element {
  // Month first, as the prototype opens: a quarter around today.
  const [scale, setScale] = useState<TimechartScale>("month");
  const [shift, setShift] = useState(0);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Bumped by 「今日」 and a scale change: both bring today back into view.
  const [scrollRequest, setScrollRequest] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const barHintId = useId();

  const range = useMemo(
    () => timechartRange(scale, todayKey, shift),
    [scale, todayKey, shift],
  );
  const pxPerDay = TIMECHART_PX_PER_DAY[scale][narrow ? "narrow" : "wide"];
  const trackWidth = Math.round(range.days * pxPerDay);
  const labelWidth = narrow ? 0 : LABEL_WIDTH_PX;
  const axis = useMemo(
    () =>
      timechartAxis(scale, range, {
        // The prototype keeps week labels 40px apart wide and 80px on a phone.
        minLabelGapDays: Math.ceil((narrow ? 80 : 40) / pxPerDay),
      }),
    [scale, range, narrow, pxPerDay],
  );
  const rows = useMemo(
    () =>
      buildTimechartRows({
        goals,
        links,
        todos,
        todayKey,
        range,
        collapsed,
        untitled: labels.untitled,
      }),
    [goals, links, todos, todayKey, range, collapsed, labels.untitled],
  );
  const todayPct = dayCenterPct(todayKey, range);
  const hasAnything =
    goals.some((g) => !g.isDeleted) || todos.some((t) => !t.isDeleted);
  const showChart = !loadFailed && (isLoading || hasAnything);

  /*
   * Today a quarter of the way into the visible track, as the prototype
   * scrolls on open. Layout-only (jsdom has no layout, so a test sees 0).
   */
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || todayPct === null) return;
    const todayX = (todayPct / 100) * trackWidth;
    el.scrollLeft = Math.max(0, todayX - (el.clientWidth - labelWidth) * 0.25);
    // Only on the moves that ask for it — paging with the arrows keeps the
    // scroll where the user put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest, showChart, isLoading]);

  const pickScale = (next: string): void => {
    setScale(next as TimechartScale);
    setShift(0);
    setScrollRequest((n) => n + 1);
  };
  const toggle = (goalId: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(goalId)) next.delete(goalId);
      else next.add(goalId);
      return next;
    });
  };

  const tapHeight = narrow ? "h-11" : "h-[2.0833rem]";

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 pb-4",
        narrow ? "px-lumen-gutter pt-2" : "px-lumen-gutter-wide pt-3",
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center justify-between gap-2",
          narrow && "flex-wrap",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShift(0);
              setScrollRequest((n) => n + 1);
            }}
            className={cn(
              TOOL_BTN,
              tapHeight,
              "px-3 text-sm font-medium text-lumen-text",
            )}
          >
            {labels.today}
          </button>
          <div className="flex gap-1">
            <button
              type="button"
              aria-label={labels.prev}
              onClick={() => setShift((n) => n - 1)}
              className={cn(
                TOOL_BTN,
                tapHeight,
                "text-lumen-text-secondary",
                narrow ? "w-10" : "w-[2.0833rem]",
              )}
            >
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <button
              type="button"
              aria-label={labels.next}
              onClick={() => setShift((n) => n + 1)}
              className={cn(
                TOOL_BTN,
                tapHeight,
                "text-lumen-text-secondary",
                narrow ? "w-10" : "w-[2.0833rem]",
              )}
            >
              <ChevronRight aria-hidden className="size-5" />
            </button>
          </div>
          <span
            data-timechart-range
            className="min-w-0 truncate text-sm font-semibold text-lumen-text"
          >
            {labels.formatRange(range, scale)}
          </span>
        </div>
        <SegmentedControl
          options={TIMECHART_SCALES.map((id) => ({
            id,
            label: labels.scales[id],
          }))}
          value={scale}
          onChange={pickScale}
          label={labels.scaleGroup}
          className={narrow ? "w-full" : undefined}
        />
      </div>

      <TimechartLegend labels={labels} />
      <span id={barHintId} hidden>
        {labels.barHint}
      </span>

      {loadFailed ? (
        <LoadErrorCard
          message={labels.loadFailed}
          retryLabel={labels.retry}
          onRetry={onRetry}
          retrying={retrying}
        />
      ) : !showChart ? (
        <EmptyState
          icon={<CalendarRange />}
          message={labels.empty}
          className="flex-1"
        />
      ) : (
        <div
          ref={scroller}
          data-timechart-scroll
          className="min-h-0 min-w-0 flex-1 overflow-auto bg-lumen-bg"
        >
          <div
            className="relative min-h-full"
            style={{ width: labelWidth + trackWidth }}
          >
            <TimechartGrid
              axis={axis}
              todayPct={todayPct}
              left={labelWidth}
              width={trackWidth}
            />
            <div className="sticky top-0 z-[3] flex h-11 border-b border-lumen-border-strong bg-lumen-bg">
              {!narrow && (
                <div
                  data-timechart-column-head
                  className="sticky left-0 z-[4] flex shrink-0 items-center justify-between gap-2 border-r border-lumen-border bg-lumen-bg px-3"
                  style={{ width: labelWidth }}
                >
                  <span className="text-xs font-semibold text-lumen-text-secondary">
                    {labels.columnHeading}
                  </span>
                  {!isLoading && (
                    <span className="text-xs tabular-nums text-lumen-text-tertiary">
                      {labels.rowCount(rows.length)}
                    </span>
                  )}
                </div>
              )}
              <div
                className="relative shrink-0 overflow-hidden"
                style={{ width: trackWidth }}
              >
                {axis.ticks.map((tick) => (
                  <TickLabel
                    key={`${tick.row}:${tick.key}`}
                    tick={tick}
                    text={labels.formatTick(tick)}
                  />
                ))}
                {todayPct !== null && (
                  <span
                    data-timechart-today-tag
                    className="absolute top-1 z-[2] rounded-[4px] bg-lumen-accent px-1 text-[0.6875rem] font-semibold leading-[1.4] text-lumen-on-accent"
                    style={{ left: pct(todayPct) }}
                  >
                    {labels.today}
                  </span>
                )}
              </div>
            </div>

            {isLoading ? (
              <TimechartSkeleton
                label={labels.loading}
                narrow={narrow}
                labelWidth={labelWidth}
                trackWidth={trackWidth}
              />
            ) : rows.length === 0 ? (
              <p
                className="sticky left-0 px-3 py-8 text-xs text-lumen-text-secondary"
                style={{ width: narrow ? undefined : labelWidth + 240 }}
              >
                {labels.noRows}
              </p>
            ) : (
              <ul aria-label={labels.chartLabel} className="relative">
                {rows.map((row) => (
                  <TimechartRowItem
                    key={row.key}
                    row={row}
                    range={range}
                    todayKey={todayKey}
                    narrow={narrow}
                    labelWidth={labelWidth}
                    trackWidth={trackWidth}
                    onToggle={toggle}
                    onMoveGoal={onMoveGoal}
                    barHintId={barHintId}
                    labels={labels}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function TimechartLegend({
  labels,
}: {
  labels: TimechartLabels;
}): React.JSX.Element {
  return (
    <ul
      data-timechart-legend
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-lumen-text-secondary"
    >
      {BAR_STATES.map((state) => (
        <li key={state} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={cn(
              "relative inline-block h-2.5 w-6 overflow-hidden rounded-[3px]",
              BAR_LOOK[state].box,
            )}
          >
            {BAR_LOOK[state].fill && (
              <span
                className={cn("absolute inset-y-0 left-0 w-1/2", BAR_LOOK[state].fill)}
              />
            )}
          </span>
          {labels.legend[state]}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span
          aria-hidden
          className={cn("inline-block size-2.5 rotate-45 rounded-[2px]", MARK_LOOK.scheduled)}
        />
        {labels.legend.mark}
      </li>
    </ul>
  );
}

/** Weekend shading, grid lines and today's line, under the rows. */
function TimechartGrid({
  axis,
  todayPct,
  left,
  width,
}: {
  axis: ReturnType<typeof timechartAxis>;
  todayPct: number | null;
  left: number;
  width: number;
}): React.JSX.Element {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0"
      style={{ left, width }}
    >
      {axis.shades.map((shade) => (
        <span
          key={`s${shade.leftPct}`}
          className="absolute inset-y-0 bg-lumen-bg-secondary"
          style={{ left: pct(shade.leftPct), width: pct(shade.widthPct) }}
        />
      ))}
      {axis.lines.map((line) => (
        <span
          key={`l${line.leftPct}`}
          data-grid-line={line.major ? "major" : "minor"}
          className={cn(
            "absolute inset-y-0 w-0 border-l border-lumen-border",
            line.major ? "border-solid" : "border-dotted",
          )}
          style={{ left: pct(line.leftPct) }}
        />
      ))}
      {todayPct !== null && (
        <span
          data-timechart-today
          className="absolute inset-y-0 z-[1] w-0 border-l-2 border-dashed border-lumen-accent"
          style={{ left: pct(todayPct) }}
        />
      )}
    </div>
  );
}

function TickLabel({
  tick,
  text,
}: {
  tick: TimechartTick;
  text: string;
}): React.JSX.Element {
  const top = tick.row === 1 ? "top-1" : "top-[1.375rem]";
  if (tick.widthPct !== undefined) {
    return (
      <span
        className={cn(
          "absolute text-center text-xs leading-[1.2] tabular-nums",
          top,
          tick.weekend ? "text-lumen-text-tertiary" : "text-lumen-text-secondary",
        )}
        style={{ left: pct(tick.leftPct), width: pct(tick.widthPct) }}
      >
        {text}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "absolute whitespace-nowrap pl-1 text-xs leading-[1.2] tabular-nums",
        top,
        tick.strong
          ? "font-semibold text-lumen-text-secondary"
          : "text-lumen-text-tertiary",
      )}
      style={{ left: pct(tick.leftPct) }}
    >
      {text}
    </span>
  );
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6];

function TimechartSkeleton({
  label,
  narrow,
  labelWidth,
  trackWidth,
}: {
  label: string;
  narrow: boolean;
  labelWidth: number;
  trackWidth: number;
}): React.JSX.Element {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      {SKELETON_ROWS.map((i) => (
        <div
          key={i}
          aria-hidden
          className={cn(
            "flex border-b border-lumen-border",
            narrow ? "h-[4.5rem] flex-col" : "h-9",
          )}
        >
          <div
            className={cn(
              "sticky left-0 z-[2] flex shrink-0 items-center bg-lumen-bg pr-3",
              narrow ? "h-11 w-[calc(100vw-2.5rem)]" : "border-r border-lumen-border",
            )}
            style={{
              width: narrow ? undefined : labelWidth,
              paddingLeft: `${0.5 + (i % 3)}rem`,
            }}
          >
            <span
              className="block h-3 animate-pulse rounded bg-lumen-bg-secondary"
              style={{ width: pct(60 + ((i * 13) % 30)) }}
            />
          </div>
          <div className="relative flex-1" style={{ width: trackWidth }}>
            <span
              className="absolute top-1/2 h-4 -translate-y-1/2 animate-pulse rounded bg-lumen-bg-secondary"
              style={{
                left: pct(20 + ((i * 17) % 40)),
                width: pct(8 + ((i * 11) % 20)),
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function TimechartRowItem({
  row,
  range,
  todayKey,
  narrow,
  labelWidth,
  trackWidth,
  onToggle,
  onMoveGoal,
  barHintId,
  labels,
}: {
  row: TimechartRow;
  range: TimechartRange;
  todayKey: string;
  narrow: boolean;
  labelWidth: number;
  trackWidth: number;
  onToggle: (goalId: string) => void;
  onMoveGoal: (move: TimechartGoalMove) => Promise<void>;
  barHintId: string;
  labels: TimechartLabels;
}): React.JSX.Element {
  const depth = row.kind === "looseHead" ? 0 : row.depth;
  const head = row.kind === "looseHead";
  return (
    <li
      data-row-kind={row.kind}
      className={cn(
        "relative flex border-b border-lumen-border",
        narrow && !head ? "flex-col" : "min-h-9",
      )}
    >
      <div
        data-timechart-row-label
        className={cn(
          "sticky left-0 z-[2] flex min-w-0 shrink-0 items-center gap-1 pr-2",
          head ? "bg-lumen-bg-secondary" : "bg-lumen-bg",
          narrow
            ? "min-h-11 w-[calc(100vw-2.5rem)]"
            : "border-r border-lumen-border",
        )}
        style={{
          width: narrow ? undefined : labelWidth,
          paddingLeft: `${0.5 + depth * (narrow ? 0.625 : 1)}rem`,
        }}
      >
        {row.kind === "looseHead" && (
          <span className="text-xs font-medium text-lumen-text-tertiary">
            {labels.looseHeading}
          </span>
        )}
        {row.kind === "goal" && (
          <GoalLabel row={row} narrow={narrow} onToggle={onToggle} labels={labels} />
        )}
        {row.kind === "todo" && (
          <TodoLabel row={row} narrow={narrow} labels={labels} />
        )}
      </div>
      {!(head && narrow) && (
        <div
          data-timechart-track
          className={cn(
            "relative shrink-0 overflow-hidden",
            head && "bg-lumen-bg-secondary",
            narrow && "h-7",
          )}
          style={{ width: trackWidth }}
        >
          {row.kind === "goal" && (
            <GoalBar
              row={row}
              range={range}
              narrow={narrow}
              trackWidth={trackWidth}
              onMove={onMoveGoal}
              hintId={barHintId}
              labels={labels}
            />
          )}
          {row.kind === "todo" && (
            <TodoMark row={row} range={range} todayKey={todayKey} labels={labels} />
          )}
        </div>
      )}
    </li>
  );
}

function GoalLabel({
  row,
  narrow,
  onToggle,
  labels,
}: {
  row: TimechartGoalRow;
  narrow: boolean;
  onToggle: (goalId: string) => void;
  labels: TimechartLabels;
}): React.JSX.Element {
  const achieved = row.state === "done";
  const chevronBox = narrow ? "h-11 w-7" : "size-6";
  return (
    <>
      {row.hasChildren ? (
        <button
          type="button"
          aria-expanded={!row.collapsed}
          aria-label={
            row.collapsed ? labels.expand(row.title) : labels.collapse(row.title)
          }
          onClick={() => onToggle(row.goal.id)}
          className={cn(
            "grid shrink-0 place-items-center rounded-lumen-sm text-lumen-text-tertiary hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
            chevronBox,
          )}
        >
          {row.collapsed ? (
            <ChevronRight aria-hidden className="size-4" />
          ) : (
            <ChevronDown aria-hidden className="size-4" />
          )}
        </button>
      ) : (
        <span aria-hidden className={cn("block shrink-0", narrow ? "w-7" : "w-6")} />
      )}
      <span className="shrink-0 whitespace-nowrap rounded-lumen-sm bg-lumen-bg-secondary px-1.5 text-xs text-lumen-text-secondary">
        {labels.kinds[row.goal.periodKind]}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm",
          row.depth === 0 ? "font-semibold" : "font-medium",
          achieved ? "text-lumen-text-tertiary line-through" : "text-lumen-text",
        )}
      >
        {row.title}
      </span>
      {row.progress.total > 0 && (
        <span className="shrink-0 text-xs tabular-nums text-lumen-text-tertiary">
          {row.progress.done}/{row.progress.total}
        </span>
      )}
    </>
  );
}

function TodoLabel({
  row,
  narrow,
  labels,
}: {
  row: TimechartTodoRow;
  narrow: boolean;
  labels: TimechartLabels;
}): React.JSX.Element {
  const done = row.status === "DONE";
  return (
    <>
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-[0.8125rem]",
          done ? "text-lumen-text-tertiary line-through" : "text-lumen-text",
        )}
      >
        {row.title}
      </span>
      {!narrow && row.date !== null && (
        <span className="shrink-0 text-xs tabular-nums text-lumen-text-tertiary">
          {labels.formatDay(row.date)}
        </span>
      )}
    </>
  );
}

/**
 * How far an end's grip reaches out past the bar, and at most how far into it
 * (never more than a quarter of the bar, so a short bar keeps a middle to
 * drag whole). Wider on a phone, where a finger has to find it.
 */
const EDGE_GRIP_PX: Readonly<Record<"wide" | "narrow", number>> = {
  wide: 6,
  narrow: 10,
};

function GoalBar({
  row,
  range,
  narrow,
  trackWidth,
  onMove,
  hintId,
  labels,
}: {
  row: TimechartGoalRow;
  range: TimechartRange;
  narrow: boolean;
  trackWidth: number;
  onMove: (move: TimechartGoalMove) => Promise<void>;
  hintId: string;
  labels: TimechartLabels;
}): ReactNode {
  const saved = useMemo(
    () => ({ start: row.start, end: row.end }),
    [row.start, row.end],
  );
  const bounds = useMemo(
    () => ({ first: range.start, last: range.last }),
    [range.start, range.last],
  );
  const { draft, dragging, busy, handlers } = useGoalBarMove({
    goal: row.goal,
    span: saved,
    // The track's own px per day: its width was rounded from the scale's.
    pxPerDay: trackWidth / range.days,
    bounds,
    onMove,
  });
  const shown = draft ?? saved;
  const span = barSpan(shown.start, shown.end, range);
  if (!span) return null;
  // Where the bar was before this move, left faint under the moving one.
  const ghost = draft ? barSpan(saved.start, saved.end, range) : null;
  const look = BAR_LOOK[row.state];
  const ratio =
    row.progress.total > 0 ? row.progress.done / row.progress.total : 0;
  const reach = EDGE_GRIP_PX[narrow ? "narrow" : "wide"];
  const gripWidth =
    reach + Math.min(reach, ((span.widthPct / 100) * trackWidth) / 4);
  return (
    <>
      {ghost && (
        <span
          aria-hidden
          data-bar-ghost
          className="pointer-events-none absolute top-1/2 h-[1.125rem] -translate-y-1/2 rounded border border-dashed border-lumen-border-strong"
          style={{ left: pct(ghost.leftPct), width: pct(ghost.widthPct) }}
        />
      )}
      {/*
       * A button so it takes focus and the arrow keys. Pressing it picks
       * nothing yet (#3068); a drag past the threshold is never a press.
       * `touch-pan-y`: on a phone a sideways swipe on the bar moves the bar,
       * while an up-and-down one still scrolls the chart.
       */}
      <button
        type="button"
        aria-label={labels.barName(
          draft ? { ...row, start: shown.start, end: shown.end } : row,
        )}
        aria-describedby={hintId}
        aria-busy={busy || undefined}
        data-bar-state={row.state}
        data-bar-moving={draft ? true : undefined}
        data-clipped-start={span.clippedStart || undefined}
        data-clipped-end={span.clippedEnd || undefined}
        {...handlers}
        className={cn(
          "absolute top-1/2 block h-[1.125rem] -translate-y-1/2 touch-pan-y select-none p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
          span.clippedStart ? "rounded-l-none" : "rounded-l",
          span.clippedEnd ? "rounded-r-none" : "rounded-r",
          dragging
            ? "z-[2] cursor-grabbing shadow-lumen-md"
            : busy
              ? "z-[1] cursor-progress"
              : "z-[1] cursor-grab",
          look.box,
        )}
        style={{ left: pct(span.leftPct), width: pct(span.widthPct) }}
      >
        {look.fill && ratio > 0 && (
          <span
            aria-hidden
            className="absolute inset-0 overflow-hidden rounded-[inherit]"
          >
            <span
              data-bar-fill
              className={cn("absolute inset-y-0 left-0", look.fill)}
              style={{ width: pct(Math.round(ratio * 100)) }}
            />
          </span>
        )}
        {/*
         * No grip on an end cut by the track: its day is off screen, and
         * dragging the visible edge would move a date the user cannot see.
         * The whole bar still moves.
         */}
        {!span.clippedStart && (
          <span
            aria-hidden
            data-edge="start"
            className="absolute inset-y-0 cursor-ew-resize"
            style={{ left: -reach, width: gripWidth }}
          />
        )}
        {!span.clippedEnd && (
          <span
            aria-hidden
            data-edge="end"
            className="absolute inset-y-0 cursor-ew-resize"
            style={{ right: -reach, width: gripWidth }}
          />
        )}
      </button>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-1.5 text-xs",
          draft
            ? "font-semibold tabular-nums text-lumen-accent"
            : "text-lumen-text-secondary",
        )}
        style={{ left: pct(span.leftPct + span.widthPct) }}
      >
        {draft ? labels.barRange(shown.start, shown.end) : row.title}
      </span>
    </>
  );
}

function TodoMark({
  row,
  range,
  todayKey,
  labels,
}: {
  row: TimechartTodoRow;
  range: TimechartRange;
  todayKey: string;
  labels: TimechartLabels;
}): ReactNode {
  if (row.date === null) {
    const at = undatedPct(todayKey, range);
    return (
      <span
        data-timechart-undated
        className="absolute top-1/2 h-[1.375rem] -translate-y-1/2 whitespace-nowrap rounded-full border border-dashed border-lumen-border-strong bg-lumen-bg px-2 text-xs leading-[1.25rem] text-lumen-text-tertiary"
        style={
          at >= 100
            ? { right: "0.25rem" }
            : { left: `calc(${pct(at)} + 0.625rem)` }
        }
      >
        {labels.undated}
      </span>
    );
  }
  const center = dayCenterPct(row.date, range);
  if (center === null) return null;
  return (
    <span
      role="img"
      aria-label={labels.markName(row)}
      data-mark-state={row.state}
      className="absolute top-1/2 z-[1] grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center"
      style={{ left: pct(center) }}
    >
      <span
        aria-hidden
        className={cn("block size-3 rotate-45 rounded-[2px]", MARK_LOOK[row.state])}
      />
    </span>
  );
}
