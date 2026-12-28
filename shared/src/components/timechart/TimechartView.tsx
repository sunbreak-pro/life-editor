import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
} from "lucide-react";
import type { Goal, GoalKind } from "../../types/goal";
import { goalKindOf } from "../../utils/goalAchievement";
import type { TodoNode } from "../../types/todoTree";
import { cn } from "../cn";
import { EmptyState } from "../EmptyState";
import { LoadErrorCard } from "../LoadErrorCard";
import { SegmentedControl } from "../SegmentedControl";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "../styleTokens";
import {
  buildTimechartRows,
  type TimechartBarState,
  type TimechartGoalRow,
  type TimechartGoalSort,
  type TimechartLink,
  type TimechartLooseHeadRow,
  type TimechartRow,
  type TimechartTodoRow,
} from "./buildTimechartRows";
import {
  DEFAULT_TIMECHART_FILTER,
  filterTimechartRows,
  foldTimechartRows,
  type TimechartFilter,
} from "./timechartFilter";
import { TimechartLegendList } from "./TimechartFilterPanel";
import { TIMECHART_BAR_LOOK, TIMECHART_MARK_LOOK } from "./timechartLook";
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
import { sameDaySpan, type TimechartDaySpan } from "./timechartDrag";
import { useGoalBarMove, type TimechartGoalMove } from "./useGoalBarMove";
import { TimechartLabelWidthHandle } from "./TimechartLabelWidthHandle";
import { useTimechartLabelWidth } from "./useTimechartLabelWidth";
import { TimechartEarlierBand } from "./TimechartEarlierBand";
import { TIMECHART_EARLIER_BAND_PX } from "./timechartEarlier";
import { useTimechartEarlierScroll } from "./useTimechartEarlierScroll";
import type { TimechartDropLine, TimechartRowMove } from "./timechartReorder";
import {
  useTimechartRowDrag,
  type TimechartGripHandlers,
  type TimechartRowLabelHandlers,
} from "./useTimechartRowDrag";

/*
 * The Schedule timechart (#3003): goals as bars over their period and todos as
 * ◆ on their day, on a week / month / year axis. A goal's bar moves (#3067):
 * dragged whole or by an end, or with ← / → while it has focus, and the host
 * saves the new first and last day. A ◆ does not move.
 *
 * Pressing a bar, a ◆, the 「日付なし」 tag or a row's title picks that row
 * (#3068), and pressing it again lets it go; the host shows the pick's details
 * beside the chart. The pick is the row's key, so the same todo under two
 * goals is two picks. A picked row that a re-read or the filter takes away is
 * let go; one that has not been drawn yet (a goal just added) is kept.
 *
 * The rows go through the host's filter, then the folds (`timechartFilter`).
 * The heading over the todos linked to no goal folds as a goal does.
 *
 * In the standard order a row can be put elsewhere among its siblings (#3213,
 * `useTimechartRowDrag`): a goal by its kind badge, which turns into a grip
 * under the mouse, a todo by the grip at its left. The other two orders are
 * worked out, so nothing is arranged in them and no grip is drawn.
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
  /** Names the label column's width handle (#3117). */
  columnResize: string;
  /** The width handle's tooltip: drag it, double-click to put it back. */
  columnResizeTitle: string;
  /** The 「もっと見る」 band's words, drawn one letter per line (#3118). */
  showEarlier: string;
  /** The band's accessible name, starting with its drawn words. */
  showEarlierName: string;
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
  /** A goal's kind on its row, "free" for a goal with no period (#3123). */
  kinds: Readonly<Record<GoalKind, string>>;
  /** Names the chart's scroll box, which the arrow keys move. */
  scrollLabel: string;
  /** A bar's accessible name: title, period and state. */
  barName: (row: TimechartGoalRow) => string;
  /** How a bar is moved, read out after its name. */
  barHint: string;
  /** A moving bar's days, written beside it ("12/1 – 12/31"). */
  barRange: (start: string, end: string) => string;
  /** A ◆'s (or a 「日付なし」 tag's) accessible name: title, day and state. */
  markName: (row: TimechartTodoRow) => string;
  /** A row's grip (#3213): what it moves, and that ↑ / ↓ move it. */
  gripName: (row: TimechartGoalRow | TimechartTodoRow) => string;
  /** Where the arrow keys left a row, read out ("2 of 5"). */
  rowPlaced: (title: string, place: number, total: number) => string;
}

/** A picked row: a goal, or a todo under a goal or under none. */
export type TimechartSelection =
  | { key: string; kind: "goal"; goalId: string }
  | { key: string; kind: "todo"; todoId: string; goalId: string | null };

export interface TimechartViewProps {
  goals: readonly Goal[];
  links: readonly TimechartLink[];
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
  /**
   * Save a row's new place among its siblings (#3213). The host draws it at
   * once and puts it back (and says so) when the write fails. Absent, the rows
   * cannot be arranged.
   */
  onMoveRow?: (move: TimechartRowMove) => void;
  /** What is drawn of the rows. Absent, everything. */
  filter?: TimechartFilter;
  /** How goals under one parent are ordered (#3005). Absent, the standard. */
  sort?: TimechartGoalSort;
  /** The ids carrying one of the filter's tags (`buildTagMemberIds`). */
  tagMembers?: ReadonlySet<string> | null;
  /** The picked row's key, or null. */
  selectedKey?: string | null;
  /** A row was picked, or the pick let go (null). */
  onSelect?: (selection: TimechartSelection | null) => void;
  /**
   * Draw the legend above the chart. Off where the side panel is open and
   * shows it there.
   */
  legendShown?: boolean;
  /** At the end of the toolbar: the add menu and the filter button. */
  toolbarEnd?: ReactNode;
  /** Under the toolbar: the add box while it is open. */
  belowToolbar?: ReactNode;
  /** Above the toolbar: the chart's title row (#3004). */
  heading?: ReactNode;
  /**
   * Draw only this goal and what is under it (#3004), whatever the range.
   * Absent, every goal and todo, as the "all" chart.
   */
  rootGoalId?: string | null;
  /**
   * The scale the chart opens on (#3004). Read once: the host mounts the
   * chart afresh, keyed by the chart, when another one is opened.
   */
  initialScale?: TimechartScale;
  /**
   * The day the range opens around, when not today (#3004: a goal whose days
   * do not hold today opens on its first day). Read once, as `initialScale`;
   * 「今日」 goes back to following today.
   */
  initialAnchorKey?: string | null;
  /**
   * Each goal row's button that opens the goal's own chart (#3004). Absent,
   * no button is drawn; the `rootGoalId` row never gets one.
   */
  openGoalChart?: {
    onOpen: (goalId: string) => void;
    /** The button's name, naming the goal. */
    label: (goalTitle: string) => string;
  };
}

const BAR_LOOK = TIMECHART_BAR_LOOK;
const MARK_LOOK = TIMECHART_MARK_LOOK;

function toSelection(row: TimechartGoalRow | TimechartTodoRow): TimechartSelection {
  return row.kind === "goal"
    ? { key: row.key, kind: "goal", goalId: row.goal.id }
    : { key: row.key, kind: "todo", todoId: row.todoId, goalId: row.goalId };
}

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
  onMoveRow,
  filter = DEFAULT_TIMECHART_FILTER,
  sort = "standard",
  tagMembers = null,
  selectedKey = null,
  onSelect,
  legendShown = true,
  toolbarEnd,
  belowToolbar,
  heading,
  rootGoalId = null,
  initialScale = "month",
  initialAnchorKey = null,
  openGoalChart,
}: TimechartViewProps): React.JSX.Element {
  // Month first, as the prototype opens: a quarter around today. A goal's
  // chart (#3004) opens on the scale its length calls for.
  const [scale, setScale] = useState<TimechartScale>(initialScale);
  // The day the range is laid around; null follows today (and the clock).
  const [anchor, setAnchor] = useState<string | null>(initialAnchorKey);
  const anchorKey = anchor ?? todayKey;
  const [shift, setShift] = useState(0);
  // Presses of 「もっと見る」 since the last 今日 / arrow / scale move (#3118).
  const [earlier, setEarlier] = useState(0);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Bumped by 「今日」 and a scale change: both bring today back into view.
  const [scrollRequest, setScrollRequest] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const barHintId = useId();
  // The days the arrow keys last left a bar on (#3076), or the place they
  // left a row in: a focused button's change is not read out, so it is
  // announced here instead.
  const [keyAnnouncement, setKeyAnnouncement] = useState("");

  const range = useMemo(
    () => timechartRange(scale, anchorKey, shift, earlier),
    [scale, anchorKey, shift, earlier],
  );
  const hasAnything =
    goals.some((g) => !g.isDeleted) || todos.some((t) => !t.isDeleted);
  const showChart = !loadFailed && (isLoading || hasAnything);

  /*
   * The chart's own width, so the track can stretch to fill a wide screen
   * rather than leave a gap after it (the 1864px check of #3003), and follow
   * the right panel opening and closing. Layout-only: jsdom measures 0, which
   * leaves the scale's own px per day.
   */
  const [viewWidth, setViewWidth] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = (): void => setViewWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showChart]);

  // The one place where the dates start: the column, then the 「もっと見る」
  // band (#3118). Everything right of them (grid, today's line, axis, rows,
  // skeleton, the first scroll, the track's floor) starts from `datesLeft`.
  // The band keeps its room while loading, so the dates do not jump sideways
  // when it appears.
  const labelResize = useTimechartLabelWidth(viewWidth);
  const labelWidth = narrow ? 0 : labelResize.width;
  const bandWidth = narrow ? 0 : TIMECHART_EARLIER_BAND_PX;
  const datesLeft = labelWidth + bandWidth;
  const trackWidth = Math.max(
    Math.round(
      range.days * TIMECHART_PX_PER_DAY[scale][narrow ? "narrow" : "wide"],
    ),
    viewWidth - datesLeft,
  );
  const pxPerDay = trackWidth / range.days;
  const axis = useMemo(
    () =>
      timechartAxis(scale, range, {
        // The prototype keeps week labels 40px apart wide and 80px on a phone.
        minLabelGapDays: Math.ceil((narrow ? 80 : 40) / pxPerDay),
      }),
    [scale, range, narrow, pxPerDay],
  );
  // Built unfolded: the filter decides what is left, and only then do the
  // folds know which goal still has something under it.
  const built = useMemo(
    () =>
      buildTimechartRows({
        goals,
        links,
        todos,
        todayKey,
        range,
        sort,
        rootGoalId,
        untitled: labels.untitled,
      }),
    [goals, links, todos, todayKey, range, sort, rootGoalId, labels.untitled],
  );
  const filtered = useMemo(
    () => filterTimechartRows(built, filter, tagMembers),
    [built, filter, tagMembers],
  );
  const rows = useMemo(
    () => foldTimechartRows(filtered, collapsed),
    [filtered, collapsed],
  );
  const arranging = onMoveRow !== undefined && sort === "standard";
  const rowDrag = useTimechartRowDrag({
    rows,
    onMove: arranging ? onMoveRow : undefined,
    onKeyMove: (key, place, total) => {
      const row = rows.find((r) => r.key === key);
      if (!row || row.kind === "looseHead") return;
      setKeyAnnouncement(labels.rowPlaced(row.title, place, total));
    },
  });
  const todayPct = dayCenterPct(todayKey, range);
  // Where the first scroll puts the track: today, or the day the range was
  // opened around (#3004).
  const anchorPct = dayCenterPct(anchorKey, range);

  // Let a pick go once its row is gone — but not a row still to come: a goal
  // just added is picked before the re-read brings it. So the pick goes when
  // its row was drawn and no longer is, or when the read has it and the
  // filters hide it (something added while its kind is filtered out).
  const drawnKeys = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const keys = new Set(filtered.map((row) => row.key));
    const before = drawnKeys.current;
    drawnKeys.current = keys;
    if (!selectedKey || keys.has(selectedKey)) return;
    if (
      before.has(selectedKey) ||
      built.some((row) => row.key === selectedKey)
    ) {
      onSelect?.(null);
    }
  }, [built, filtered, selectedKey, onSelect]);

  const pick = (row: TimechartGoalRow | TimechartTodoRow): void => {
    onSelect?.(selectedKey === row.key ? null : toSelection(row));
  };

  /*
   * Today (or the day the range was opened around) a quarter of the way into
   * the visible track, as the prototype scrolls on open. Layout-only (jsdom
   * has no layout, so a test sees 0).
   */
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || anchorPct === null) return;
    const todayX = datesLeft + (anchorPct / 100) * trackWidth;
    el.scrollLeft = Math.max(
      0,
      todayX - labelWidth - (el.clientWidth - labelWidth) * 0.25,
    );
    // Only on the moves that ask for it — paging with the arrows keeps the
    // scroll where the user put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest, showChart, isLoading]);

  const rememberEarlierScroll = useTimechartEarlierScroll(scroller, {
    earlier,
    start: range.start,
    pxPerDay,
    band: bandWidth,
    labelWidth,
  });
  const showEarlier = (): void => {
    rememberEarlierScroll();
    const next = earlier + 1;
    setEarlier(next);
    // The toolbar's range changes silently; say the new one.
    setKeyAnnouncement(
      labels.formatRange(timechartRange(scale, anchorKey, shift, next), scale),
    );
  };

  const pickScale = (next: string): void => {
    setScale(next as TimechartScale);
    setShift(0);
    setEarlier(0);
    setScrollRequest((n) => n + 1);
  };
  /** Fold a goal (by its id) or the loose heading (by its key). */
  const toggle = (id: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 pb-4",
        narrow ? "px-lumen-gutter pt-2" : "px-lumen-gutter-wide pt-3",
      )}
    >
      {heading}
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
              setAnchor(null);
              setShift(0);
              setEarlier(0);
              setScrollRequest((n) => n + 1);
            }}
            className={cn(
              TOOL_BTN,
              CARD_BTN_TAP,
              // One line on a phone at any type size: the range beside it gives.
              "h-[2.0833rem] px-3 text-sm font-medium text-lumen-text max-md:shrink-0 max-md:whitespace-nowrap",
            )}
          >
            {labels.today}
          </button>
          <div className="flex gap-1 max-md:shrink-0">
            <button
              type="button"
              aria-label={labels.prev}
              onClick={() => {
                setShift((n) => n - 1);
                setEarlier(0);
              }}
              className={cn(
                TOOL_BTN,
                ICON_TAP_NARROW,
                "size-[2.0833rem] text-lumen-text-secondary",
              )}
            >
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <button
              type="button"
              aria-label={labels.next}
              onClick={() => {
                setShift((n) => n + 1);
                setEarlier(0);
              }}
              className={cn(
                TOOL_BTN,
                ICON_TAP_NARROW,
                "size-[2.0833rem] text-lumen-text-secondary",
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
        <div
          className={cn(
            "flex shrink-0 items-center gap-2",
            narrow && "w-full",
          )}
        >
          <SegmentedControl
            options={TIMECHART_SCALES.map((id) => ({
              id,
              label: labels.scales[id],
            }))}
            value={scale}
            onChange={pickScale}
            label={labels.scaleGroup}
            className={narrow ? "min-w-0 flex-1" : undefined}
          />
          {toolbarEnd}
        </div>
      </div>

      {belowToolbar}
      {legendShown && <TimechartLegendList labels={labels.legend} inline />}
      <span id={barHintId} hidden>
        {labels.barHint}
      </span>
      <span
        data-timechart-announce
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {keyAnnouncement}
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
          // Focusable and named, so the keyboard can scroll it sideways even
          // when no fold button or bar takes the focus first (#3068).
          role="region"
          aria-label={labels.scrollLabel}
          tabIndex={0}
          // Outside: the sticky header and column would cover an inset ring.
          className="focus-ring-outside min-h-0 min-w-0 flex-1 overflow-auto bg-lumen-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
        >
          {/*
           * A column flex box, so the column's filler under the last row can
           * take whatever height is left (#3118).
           */}
          <div
            className="relative flex min-h-full flex-col"
            style={{ width: datesLeft + trackWidth }}
          >
            <TimechartGrid
              axis={axis}
              todayPct={todayPct}
              left={datesLeft}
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
                  <TimechartLabelWidthHandle
                    resize={labelResize}
                    label={labels.columnResize}
                    title={labels.columnResizeTitle}
                  />
                </div>
              )}
              {bandWidth > 0 && (
                <div
                  aria-hidden
                  className="shrink-0"
                  style={{ width: bandWidth }}
                />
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

            {!narrow && !isLoading && (
              // Before the rows, so Tab reaches it ahead of every bar, as it
              // is drawn left of them.
              <TimechartEarlierBand
                left={labelWidth}
                text={labels.showEarlier}
                name={labels.showEarlierName}
                onPress={showEarlier}
                onKeyboardFocus={() => {
                  if (scroller.current) scroller.current.scrollLeft = 0;
                }}
              />
            )}

            {isLoading ? (
              <TimechartSkeleton
                label={labels.loading}
                narrow={narrow}
                labelWidth={labelWidth}
                datesLeft={datesLeft}
                trackWidth={trackWidth}
              />
            ) : rows.length === 0 ? (
              narrow ? (
                <p className="sticky left-0 px-3 py-8 text-xs text-lumen-text-secondary">
                  {labels.noRows}
                </p>
              ) : (
                // Wide, the words sit right of the band, pinned there, and an
                // empty column cell covers the band as it slides under.
                <div className="flex">
                  <div
                    aria-hidden
                    className="sticky left-0 z-[2] shrink-0 border-r border-lumen-border bg-lumen-bg"
                    style={{ width: labelWidth }}
                  />
                  <p
                    data-timechart-no-rows
                    className="sticky w-72 shrink-0 px-3 py-8 text-xs text-lumen-text-secondary"
                    style={{ left: datesLeft, marginLeft: bandWidth }}
                  >
                    {labels.noRows}
                  </p>
                </div>
              )
            ) : (
              <ul aria-label={labels.chartLabel} className="relative">
                {rowDrag.rows.map((row) => (
                  <TimechartRowItem
                    key={row.key}
                    row={row}
                    range={range}
                    todayKey={todayKey}
                    narrow={narrow}
                    labelWidth={labelWidth}
                    datesLeft={datesLeft}
                    trackWidth={trackWidth}
                    onToggle={toggle}
                    onMoveGoal={onMoveGoal}
                    selected={row.key === selectedKey}
                    onPick={pick}
                    barHintId={barHintId}
                    onAnnounce={setKeyAnnouncement}
                    arrange={
                      arranging
                        ? {
                            grip: rowDrag.isMovable(row.key)
                              ? rowDrag.gripHandlers(row.key)
                              : null,
                            label: rowDrag.labelHandlers(row.key),
                          }
                        : null
                    }
                    held={row.key === rowDrag.heldKey}
                    dropEdge={
                      row.key === rowDrag.dropLine?.rowKey
                        ? rowDrag.dropLine.edge
                        : null
                    }
                    openGoalChart={
                      row.kind === "goal" && row.goal.id === rootGoalId
                        ? undefined
                        : openGoalChart
                    }
                    labels={labels}
                  />
                ))}
              </ul>
            )}
            {!narrow && (
              // The column's background down to the grid's bottom, so the
              // band and the grid do not show through it under the last row.
              <div
                aria-hidden
                data-timechart-column-fill
                className="sticky left-0 z-[2] flex-1 border-r border-lumen-border bg-lumen-bg"
                style={{ width: labelWidth }}
              />
            )}
          </div>
        </div>
      )}
    </div>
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
  datesLeft,
  trackWidth,
}: {
  label: string;
  narrow: boolean;
  labelWidth: number;
  datesLeft: number;
  trackWidth: number;
}): React.JSX.Element {
  const gap = datesLeft - labelWidth;
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      {SKELETON_ROWS.map((i) => (
        <div
          key={i}
          aria-hidden
          className={cn(
            "flex border-b border-lumen-border",
            narrow
              ? "h-[calc(2.75rem+var(--spacing-lumen-control-narrow))] flex-col"
              : "h-9",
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
          <div
            data-timechart-skeleton-track
            className="relative flex-1"
            style={{
              width: trackWidth,
              marginLeft: gap > 0 ? gap : undefined,
            }}
          >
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

/** How one row is arranged by hand (#3213). */
interface RowArrange {
  /** The grip's handlers; null for a row with no sibling to trade with. */
  grip: TimechartGripHandlers | null;
  label: TimechartRowLabelHandlers;
}

function TimechartRowItem({
  row,
  range,
  todayKey,
  narrow,
  labelWidth,
  datesLeft,
  trackWidth,
  onToggle,
  onMoveGoal,
  selected,
  onPick,
  barHintId,
  onAnnounce,
  arrange,
  held,
  dropEdge,
  openGoalChart,
  labels,
}: {
  row: TimechartRow;
  range: TimechartRange;
  todayKey: string;
  narrow: boolean;
  labelWidth: number;
  datesLeft: number;
  trackWidth: number;
  onToggle: (id: string) => void;
  onMoveGoal: (move: TimechartGoalMove) => Promise<void>;
  selected: boolean;
  onPick: (row: TimechartGoalRow | TimechartTodoRow) => void;
  barHintId: string;
  onAnnounce: (text: string) => void;
  /** Null while the rows cannot be arranged. */
  arrange: RowArrange | null;
  /** The row is being dragged. */
  held: boolean;
  /** A drop would put the dragged row along this edge. */
  dropEdge: TimechartDropLine["edge"] | null;
  openGoalChart?: TimechartViewProps["openGoalChart"];
  labels: TimechartLabels;
}): React.JSX.Element {
  const depth = row.kind === "looseHead" ? 0 : row.depth;
  const head = row.kind === "looseHead";
  const gap = datesLeft - labelWidth;
  /*
   * Wide, the row's line is drawn by its two cells rather than by the row:
   * the 「もっと見る」 band slides under the column (#3118), and a line on the
   * row would leave a 1px gap under the column cell for the band to show
   * through. The band covers the gap between the cells while it is in view.
   *
   * A dragged row is dimmed cell by cell for the same reason (#3213). Opacity
   * on the row would make it one layer under the band, and the label cell
   * see-through, so the band would be drawn over the title. The label cell
   * stays opaque under a veil of its own colour, which looks the same.
   */
  return (
    <li
      data-row-kind={row.kind}
      data-row-key={row.key}
      data-selected={selected || undefined}
      data-row-held={held || undefined}
      className={cn(
        // `group/row`: the row's chart button shows on hover or focus (#3004).
        // `scroll-mt-11`: the arrow keys scroll a moved row into view (#3213),
        // clear of the axis row stuck over the top.
        "group/row relative flex scroll-mt-11",
        narrow && "border-b border-lumen-border",
        narrow && !head ? "flex-col" : "min-h-9",
      )}
    >
      {/*
       * A press on the title picks the row, for the pointer; the keyboard
       * picks it on its bar, ◆ or 「日付なし」 tag, which are the buttons.
       */}
      <div
        data-timechart-row-label
        onClick={row.kind === "looseHead" ? undefined : () => onPick(row)}
        {...(head ? undefined : arrange?.label)}
        className={cn(
          "sticky left-0 z-[2] flex min-w-0 shrink-0 items-center gap-1 pr-2",
          head
            ? "bg-lumen-bg-secondary"
            : selected
              ? "cursor-pointer bg-lumen-accent-subtle"
              : "cursor-pointer bg-lumen-bg hover:bg-lumen-hover",
          narrow
            ? "min-h-11 w-[calc(100vw-2.5rem)]"
            : "border-b border-r border-lumen-border",
          held &&
            "after:pointer-events-none after:absolute after:inset-0 after:bg-lumen-bg after:opacity-65",
          // A held finger lifts the row; it must not select its words or
          // raise the system's callout.
          arrange &&
            (narrow
              ? "select-none [-webkit-touch-callout:none]"
              : "[@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]"),
        )}
        style={{
          width: narrow ? undefined : labelWidth,
          paddingLeft: `${0.5 + depth * (narrow ? 0.625 : 1)}rem`,
        }}
      >
        {row.kind === "looseHead" && (
          <LooseHeading
            row={row}
            narrow={narrow}
            onToggle={onToggle}
            labels={labels}
          />
        )}
        {row.kind === "goal" && (
          <GoalLabel
            row={row}
            narrow={narrow}
            onToggle={onToggle}
            openGoalChart={openGoalChart}
            arrange={arrange}
            labels={labels}
          />
        )}
        {row.kind === "todo" && (
          <TodoLabel
            row={row}
            narrow={narrow}
            arrange={arrange}
            labels={labels}
          />
        )}
      </div>
      {!(head && narrow) && (
        <div
          data-timechart-track
          className={cn(
            "relative shrink-0 overflow-hidden",
            head && "bg-lumen-bg-secondary",
            // It clips, so on a phone it is as tall as the ◆'s square.
            narrow
              ? "h-lumen-control-narrow"
              : "border-b border-lumen-border",
            held && "opacity-35",
          )}
          style={{
            width: trackWidth,
            marginLeft: gap > 0 ? gap : undefined,
          }}
        >
          {row.kind === "goal" && (
            <GoalBar
              row={row}
              range={range}
              narrow={narrow}
              trackWidth={trackWidth}
              onMove={onMoveGoal}
              selected={selected}
              onPick={onPick}
              hintId={barHintId}
              onAnnounce={onAnnounce}
              labels={labels}
            />
          )}
          {row.kind === "todo" && (
            <TodoMark
              row={row}
              range={range}
              todayKey={todayKey}
              selected={selected}
              onPick={onPick}
              labels={labels}
            />
          )}
        </div>
      )}
      {dropEdge !== null && (
        // After the label cell and on its layer, so it is drawn over the
        // pinned column too, but still slides under the axis row.
        <span
          aria-hidden
          data-timechart-drop-line={dropEdge}
          className={cn(
            "pointer-events-none absolute inset-x-0 z-[2] h-[3px] rounded-[2px] bg-lumen-accent",
            dropEdge === "top" ? "top-0" : "bottom-0",
          )}
        />
      )}
    </li>
  );
}

/** The heading over the todos linked to no goal; it folds them (#3068). */
function LooseHeading({
  row,
  narrow,
  onToggle,
  labels,
}: {
  row: TimechartLooseHeadRow;
  narrow: boolean;
  onToggle: (id: string) => void;
  labels: TimechartLabels;
}): React.JSX.Element {
  const folded = row.collapsed === true;
  return (
    <button
      type="button"
      aria-expanded={!folded}
      onClick={() => onToggle(row.key)}
      className={cn(
        "-mx-1 flex min-w-0 flex-1 items-center gap-1 rounded-lumen-sm px-1 text-left text-xs font-medium text-lumen-text-tertiary hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
        narrow ? "min-h-11" : "min-h-7",
      )}
    >
      {folded ? (
        <ChevronRight aria-hidden className="size-4 shrink-0" />
      ) : (
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      )}
      <span className="min-w-0 truncate">{labels.looseHeading}</span>
      {row.count !== undefined && (
        <span className="shrink-0 tabular-nums text-lumen-text-tertiary">
          {row.count}
        </span>
      )}
    </button>
  );
}

const GRIP_FOCUS =
  "cursor-grab select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent";

/**
 * A goal's kind, and the goal's grip where it can be moved (#3213). Wide, the
 * mouse or the focus turns the word into the grip's dots; a phone has no
 * hover, so the word stays. Both sit in one grid cell, so the swap does not
 * change the badge's width.
 */
function KindBadge({
  row,
  narrow,
  grip,
  labels,
}: {
  row: TimechartGoalRow;
  narrow: boolean;
  grip: TimechartGripHandlers | null;
  labels: TimechartLabels;
}): React.JSX.Element {
  const kind = labels.kinds[goalKindOf(row.goal.periodKind)];
  const box = cn(
    "grid h-[1.375rem] min-w-6 shrink-0 place-items-center whitespace-nowrap rounded-lumen-sm bg-lumen-bg-secondary px-1.5 text-xs text-lumen-text-secondary",
    CARD_BTN_TAP,
  );
  if (!grip) return <span className={box}>{kind}</span>;
  return (
    <button
      type="button"
      data-timechart-grip
      aria-label={labels.gripName(row)}
      {...grip}
      className={cn("group/grip", box, GRIP_FOCUS)}
    >
      {narrow ? (
        kind
      ) : (
        <>
          <span className="col-start-1 row-start-1 group-hover/grip:opacity-0 group-focus-visible/grip:opacity-0">
            {kind}
          </span>
          <GripVertical
            aria-hidden
            className="col-start-1 row-start-1 size-[0.9rem] opacity-0 group-hover/grip:opacity-100 group-focus-visible/grip:opacity-100"
          />
        </>
      )}
    </button>
  );
}

function GoalLabel({
  row,
  narrow,
  onToggle,
  openGoalChart,
  arrange,
  labels,
}: {
  row: TimechartGoalRow;
  narrow: boolean;
  onToggle: (goalId: string) => void;
  openGoalChart?: TimechartViewProps["openGoalChart"];
  arrange: RowArrange | null;
  labels: TimechartLabels;
}): React.JSX.Element {
  const achieved = row.state === "done";
  return (
    <>
      {row.hasChildren ? (
        <button
          type="button"
          aria-expanded={!row.collapsed}
          // The title alone: `aria-expanded` already says open or closed
          // (#3068 — the name used to say it again).
          aria-label={row.title}
          onClick={(e) => {
            // A fold is not a pick.
            e.stopPropagation();
            onToggle(row.goal.id);
          }}
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-lumen-sm text-lumen-text-tertiary hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
            ICON_TAP_NARROW,
          )}
        >
          {row.collapsed ? (
            <ChevronRight aria-hidden className="size-4" />
          ) : (
            <ChevronDown aria-hidden className="size-4" />
          )}
        </button>
      ) : (
        <span
          aria-hidden
          className="block w-6 shrink-0 max-md:w-lumen-control-narrow"
        />
      )}
      <KindBadge
        row={row}
        narrow={narrow}
        grip={arrange?.grip ?? null}
        labels={labels}
      />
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
      {openGoalChart && (
        <button
          type="button"
          data-timechart-open-chart
          aria-label={openGoalChart.label(row.title)}
          title={openGoalChart.label(row.title)}
          onClick={(e) => {
            // Opening the goal's chart is not a pick.
            e.stopPropagation();
            openGoalChart.onOpen(row.goal.id);
          }}
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-lumen-sm text-lumen-text-tertiary transition-opacity hover:bg-lumen-hover hover:text-lumen-text focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
            ICON_TAP_NARROW,
            // Wide, on the row's hover or focus as the prototype draws it; a
            // phone has no hover, so it is always there.
            !narrow &&
              "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100",
          )}
        >
          <CalendarRange aria-hidden className="size-4" />
        </button>
      )}
    </>
  );
}

function TodoLabel({
  row,
  narrow,
  arrange,
  labels,
}: {
  row: TimechartTodoRow;
  narrow: boolean;
  arrange: RowArrange | null;
  labels: TimechartLabels;
}): React.JSX.Element {
  const done = row.status === "DONE";
  const gripBox = cn("h-6 w-[1.125rem] shrink-0", ICON_TAP_NARROW);
  return (
    <>
      {arrange?.grip ? (
        <button
          type="button"
          data-timechart-grip
          aria-label={labels.gripName(row)}
          {...arrange.grip}
          className={cn(
            "grid place-items-center rounded-lumen-sm text-lumen-text-tertiary",
            gripBox,
            GRIP_FOCUS,
            // Wide, faint until the row is pointed at; a phone has no hover.
            !narrow &&
              "opacity-40 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100",
          )}
        >
          <GripVertical aria-hidden className="size-[0.9rem]" />
        </button>
      ) : (
        // A todo alone in its list keeps the grip's room, so the titles of
        // every list start on one line.
        arrange && <span aria-hidden className={cn("block", gripBox)} />
      )}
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

/**
 * A bar's height, and its ghost's. Taller on a phone, where a finger has to
 * find it (#3076, the prototype's 1.25rem); the narrow track is taller, so the
 * bar still sits clear of the row's lines.
 */
const BAR_HEIGHT: Readonly<Record<"wide" | "narrow", string>> = {
  wide: "h-[1.125rem]",
  narrow: "h-5",
};

function GoalBar({
  row,
  range,
  narrow,
  trackWidth,
  onMove,
  selected,
  onPick,
  hintId,
  onAnnounce,
  labels,
}: {
  row: TimechartGoalRow;
  range: TimechartRange;
  narrow: boolean;
  trackWidth: number;
  onMove: (move: TimechartGoalMove) => Promise<void>;
  selected: boolean;
  onPick: (row: TimechartGoalRow) => void;
  hintId: string;
  onAnnounce: (text: string) => void;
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
    onPress: () => onPick(row),
    onKeyDraft: (days: TimechartDaySpan) =>
      onAnnounce(labels.barRange(days.start, days.end)),
  });
  const shown = draft ?? saved;
  const span = barSpan(shown.start, shown.end, range);
  if (!span) return null;
  // A draft back on the saved days moves nothing, so it looks like no move
  // (#3076).
  const moving = draft !== null && !sameDaySpan(draft, saved);
  // Where the bar was before this move, left faint under the moving one.
  const ghost = moving ? barSpan(saved.start, saved.end, range) : null;
  const height = BAR_HEIGHT[narrow ? "narrow" : "wide"];
  const look = BAR_LOOK[row.state];
  const ratio =
    row.progress.total > 0 ? row.progress.done / row.progress.total : 0;
  const reach = EDGE_GRIP_PX[narrow ? "narrow" : "wide"];
  const gripWidth =
    reach + Math.min(reach, ((span.widthPct / 100) * trackWidth) / 4);
  // Narrow, the title already sits on its own line above the bar; written
  // again after the bar it only crowds the track (#3068). The days of a move
  // in progress are still shown.
  const tail = moving
    ? labels.barRange(shown.start, shown.end)
    : narrow
      ? null
      : row.title;
  return (
    <>
      {ghost && (
        <span
          aria-hidden
          data-bar-ghost
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 rounded border border-dashed border-lumen-border-strong",
            height,
          )}
          style={{ left: pct(ghost.leftPct), width: pct(ghost.widthPct) }}
        />
      )}
      {/*
       * A button so it takes focus, the arrow keys, and Enter / Space to pick
       * it (#3068); a drag past the threshold is never a press.
       * `touch-pan-y`: on a phone a sideways swipe on the bar moves the bar,
       * while an up-and-down one still scrolls the chart.
       */}
      <button
        type="button"
        aria-label={labels.barName(
          moving ? { ...row, start: shown.start, end: shown.end } : row,
        )}
        aria-describedby={hintId}
        aria-pressed={selected}
        aria-busy={busy || undefined}
        data-bar-state={row.state}
        data-bar-moving={moving || undefined}
        data-clipped-start={span.clippedStart || undefined}
        data-clipped-end={span.clippedEnd || undefined}
        {...handlers}
        className={cn(
          // The progress fill reaches the bar's edge and would cover an inset ring.
          "focus-ring-outside absolute top-1/2 block -translate-y-1/2 touch-pan-y select-none p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
          span.clippedStart ? "rounded-l-none" : "rounded-l",
          span.clippedEnd ? "rounded-r-none" : "rounded-r",
          dragging
            ? "z-[2] cursor-grabbing shadow-lumen-md"
            : busy
              ? "z-[1] cursor-progress"
              : "z-[1] cursor-grab",
          // The picked bar is ringed, whatever its state's colours.
          selected && "ring-2 ring-lumen-accent ring-offset-1 ring-offset-lumen-bg",
          height,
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
      {tail !== null && (
        <span
          aria-hidden
          data-bar-tail
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap pl-1.5 text-xs",
            moving
              ? "font-semibold tabular-nums text-lumen-accent"
              : "text-lumen-text-secondary",
          )}
          style={{ left: pct(span.leftPct + span.widthPct) }}
        >
          {tail}
        </span>
      )}
    </>
  );
}

function TodoMark({
  row,
  range,
  todayKey,
  selected,
  onPick,
  labels,
}: {
  row: TimechartTodoRow;
  range: TimechartRange;
  todayKey: string;
  selected: boolean;
  onPick: (row: TimechartTodoRow) => void;
  labels: TimechartLabels;
}): ReactNode {
  if (row.date === null) {
    const at = undatedPct(todayKey, range);
    return (
      <button
        type="button"
        data-timechart-undated
        aria-label={labels.markName(row)}
        aria-pressed={selected}
        onClick={() => onPick(row)}
        className={cn(
          // A mark on the chart, like the bar, so it keeps its height on a
          // phone (#3215): at the control height it would fill the track and
          // outweigh the goals' bars. The title above it picks the row too.
          "absolute top-1/2 z-[1] h-[1.375rem] -translate-y-1/2 whitespace-nowrap rounded-full border border-dashed px-2 text-xs leading-[1.25rem] text-lumen-text-tertiary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
          selected
            ? "border-lumen-accent bg-lumen-accent-subtle"
            : "border-lumen-border-strong bg-lumen-bg",
        )}
        style={
          at >= 100
            ? { right: "0.25rem" }
            : { left: `calc(${pct(at)} + 0.625rem)` }
        }
      >
        {labels.undated}
      </button>
    );
  }
  const center = dayCenterPct(row.date, range);
  if (center === null) return null;
  return (
    <button
      type="button"
      aria-label={labels.markName(row)}
      aria-pressed={selected}
      data-mark-state={row.state}
      onClick={() => onPick(row)}
      className={cn(
        "absolute top-1/2 z-[1] grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
        ICON_TAP_NARROW,
        selected && "bg-lumen-accent-subtle",
      )}
      style={{ left: pct(center) }}
    >
      <span
        aria-hidden
        className={cn("block size-3 rotate-45 rounded-[2px]", MARK_LOOK[row.state])}
      />
    </button>
  );
}
