import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
  CalendarLensRow,
  MonthGrid,
  MonthMorePanel,
  ScheduleBodyFold,
  ScheduleToolbar,
  WeekTimeGrid,
  monthCellFold,
  useTranslation,
  type CalendarLensRowProps,
  type DesktopCalendarView,
  type MonthGridItem,
  type ScheduleLoadState,
  type TodoCalendarDrop,
  type WeekTimeGridHandlers,
  type WeekTimeGridItem,
} from "@life-editor/shared";
import type { ScheduleCopy } from "./scheduleCopy";

/*
 * The Calendar's Desktop main area (#889) — toolbar, calendar lens, the retry
 * banner slot, and the body that folds between loading / error / month grid /
 * week grid. Extracted from CalendarTab, where it was the whole `if (isWide)`
 * return plus the `desktopBody` const hoisted just above it.
 *
 * `sidebarPortal` and `overlaysEl` stay at the CALL SITE rather than moving in
 * here. Placement is the host's concern — the same line ScheduleSidebar.tsx
 * draws around <RightSidebarPortal> — and the overlays in particular are
 * mounted ONCE for both layouts on purpose: the two returns used to hand-list
 * their own and the lists drifted apart (see the ScheduleOverlays header for
 * what that cost). A layout that mounted its own set would hand that failure
 * mode straight back.
 *
 * A HOST component, not a shared one: it composes parts that already live in
 * `shared/src/components/schedule/` (ScheduleToolbar / CalendarLensRow /
 * MonthGrid / WeekTimeGrid / the two load-state cards) and resolves its own
 * copy with `useTranslation()`.
 * Pushing it into `shared/` would mean drilling the labels below through a
 * layer that adds nothing but the composition — the very shape #893 took out
 * of the parts underneath it. `web/src/schedule/` is also where #675 / #889
 * put every other piece pulled out of CalendarTab.
 *
 * Zero behaviour change (#889): every element, class string and conditional
 * below is the code that stood inline in CalendarTab.
 */

/**
 * The toolbar row: period label, stepping, the view switcher and the filters.
 *
 * #2990: the filters and the add button are optional. While the side column is
 * open it carries them, and the host leaves them off here so the row is only
 * 今日・‹ ›・期間・週 / 月; closing the column hands them back.
 */
export interface CalendarDesktopToolbar {
  /** Already-formatted period label (the host owns the locale). */
  periodLabel: string;
  viewOptions: ScheduleCopy["desktopViewOptions"];
  /**
   * The static half of the toolbar's copy. The two repeat-filter strings are
   * interpolated below instead, next to the count they have to carry.
   */
  labels: ScheduleCopy["toolbarLabels"];
  /** Repeat-generated rows are currently folded out of the grid (#466). */
  repeatsHidden: boolean;
  /** How many rows that filter dropped — the button's badge and name (#2980). */
  hiddenRepeats: number;
  onToday: () => void;
  onPrev: () => void;
  onNext: () => void;
  onChangeView: (id: string) => void;
  onToggleRepeats?: () => void;
  /** Holidays are currently folded out of the grid (#1626). */
  holidaysHidden: boolean;
  /** How many the holiday filter dropped — the button's badge and name (#2980). */
  hiddenHolidays: number;
  onToggleHolidays?: () => void;
  /** Open the tag-filter panel. */
  onOpenFilter?: () => void;
  /** Whether a tag filter is narrowing the grid (lights the button). */
  filterActive: boolean;
  /** How many tags it is narrowing by — the badge on the icon (#1639). */
  filterCount: number;
  onAddEvent?: () => void;
}

/** #468 calendar lens — the single-select chip row under the toolbar. */
export interface CalendarDesktopLens {
  chips: CalendarLensRowProps["chips"];
  /** The saved group in effect, or null (unsaved tick list, or no filter). */
  activeId: string | null;
  /** Rows this lens takes off the grid — its own count, not a running total. */
  hiddenCount: number;
  onChange: CalendarLensRowProps["onChange"];
  /** Whether the grid is narrowed at all — wider than `activeId != null`. */
  filtered: boolean;
  /** Clears the lens whatever set it (a chip, or an ad-hoc tick list). */
  onClear: () => void;
}

/** Everything the two grids draw from. */
export interface CalendarDesktopData {
  /** The month the grid renders. */
  anchorDate: string;
  /** First column of the "week" view. */
  weekStart: string;
  today: string;
  monthItems: MonthGridItem[];
  gridItems: WeekTimeGridItem[];
  selectedId: string | null;
  /** The block a link is pointing at, for its few seconds (#2393). */
  markedId?: string | null;
  nowMinutes: number;
}

/** The copy both grids need already translated (§6.4). */
export interface CalendarDesktopLabels {
  /** Weekday names indexed 0 (Sun) - 6 (Sat) — both grids draw the same row. */
  weekdays: ScheduleCopy["weekdayLabels"];
}

/** Every gesture the two grids can raise. */
export interface CalendarDesktopHandlers {
  /**
   * A chip, a block or a row of the month "他 N 件" panel was pressed. `opts`
   * comes only from that panel (#2049): `focus` asks the bubble to take focus
   * after a keyboard press.
   */
  onItemActivate: (
    id: string,
    pos: { x: number; y: number },
    opts?: { focus?: boolean },
  ) => void;
  onItemDoubleClick: (id: string) => void;
  onItemContextMenu: (id: string, pos: { x: number; y: number }) => void;
  /**
   * A day's + was pressed. Desktop opens the creation panel on it (#224) —
   * deliberately NOT the narrow layout's "show me this day", which is why the
   * two layouts take different callbacks for what looks like one gesture.
   *
   * #1584 moved the gesture off the cell face and onto an explicit button in
   * the cell's corner: the face target was invisible, so nothing said a cell
   * could be pressed, and a press aimed at a chip opened the panel instead.
   */
  onMonthCreate: (dateKey: string) => void;
  onCreateAt: NonNullable<WeekTimeGridHandlers["onCreateAt"]>;
  onMoveItem: NonNullable<WeekTimeGridHandlers["onMoveItem"]>;
  /** A day of an event that runs over several was dragged (#3181). */
  onShiftItem: NonNullable<WeekTimeGridHandlers["onShiftItem"]>;
  onResizeItem: NonNullable<WeekTimeGridHandlers["onResizeItem"]>;
  onDropAllDay: NonNullable<WeekTimeGridHandlers["onDropAllDay"]>;
  /**
   * A todo from the sidebar's "その他" list dropped on either grid (#1627).
   * Optional: without it neither grid takes a drop.
   */
  onDropTodo?: (drop: TodoCalendarDrop) => void;
}

/** Locale-dependent copy the host has to compute rather than hand over. */
export interface CalendarDesktopFormat {
  /** Month-cell accessible names — MonthGrid otherwise announces "2026-07-09". */
  fullDay: (dateKey: string) => string;
  /** The week grid's per-column date caption. */
  dayDate: (dateKey: string) => string;
}

export interface CalendarDesktopLayoutProps {
  /**
   * Which grid the body lands on. ONE prop rather than one per consumer: the
   * toolbar's switcher and the fold below have to agree, and two values free
   * to disagree is the bug a single source of the filter state avoids (#466).
   */
  view: DesktopCalendarView;
  toolbar: CalendarDesktopToolbar;
  /**
   * #468 calendar lens row, or null to leave it out — #2990 moved the group
   * chips into the side column, so the row shows only while that is closed.
   */
  lens: CalendarDesktopLens | null;
  /**
   * The #296 retry banner, or null. A node rather than a flag because the
   * condition behind it — a range fetch failed but there are still rows on
   * screen — is the host's reading of its own data (the reasoning is on
   * <ScheduleRangeErrorBanner>, shared/src/components/schedule).
   */
  banner: ReactNode;
  state: ScheduleLoadState;
  data: CalendarDesktopData;
  labels: CalendarDesktopLabels;
  handlers: CalendarDesktopHandlers;
  format: CalendarDesktopFormat;
}

export function CalendarDesktopLayout({
  view,
  toolbar,
  lens,
  banner,
  state,
  data,
  labels,
  handlers,
  format,
}: CalendarDesktopLayoutProps) {
  const { t } = useTranslation();

  // #1582: stable identity, so the memoised <MonthGrid> can skip a render it
  // does not need. An inline arrow here made every cell redraw whenever the
  // host changed state for something mounted ABOVE the grid — opening the
  // creation panel spent 7-8ms redoing 42 cells that had not changed.
  const formatMoreCount = useCallback(
    (n: number) => t("scheduleScreen.moreCount", { count: n }),
    [t],
  );

  // #2551: the names of the chip kind marks — memoised for the same #1582
  // reason as the formatters above.
  const chipKindLabels = useMemo(
    () => ({
      event: t("scheduleScreen.chipKindEvent"),
      task: t("scheduleScreen.chipKindTask"),
      routine: t("scheduleScreen.chipKindRoutine"),
    }),
    [t],
  );

  /*
   * #1584: the + button's accessible name. It carries the DAY, because the +
   * is now the cell's only keyboard stop on this width and 42 buttons all
   * reading "Add" would be 42 indistinguishable ones.
   *
   * The dependency is `format.fullDay` and NOT `format`: the host rebuilds
   * that bundle object on every render, while the formatter inside it is a
   * useCallback (useScheduleDayLabels). Naming the bundle would hand
   * <MonthGrid> a new function once a render.
   */
  const fullDay = format.fullDay;
  const formatCreateLabel = useCallback(
    (dateKey: string) =>
      t("scheduleScreen.monthCreateOn", { date: fullDay(dateKey) }),
    [t, fullDay],
  );

  // #1829, and a useCallback for the #1582 reason above: the grid is memoised
  // and an inline arrow here puts all 42 cells back into every render.
  const formatShowMoreLabel = useCallback(
    (dateKey: string) =>
      t("scheduleScreen.monthShowAllOn", { date: fullDay(dateKey) }),
    [t, fullDay],
  );
  const formatMoreTitle = useCallback(
    (dateKey: string) =>
      t("scheduleScreen.monthMoreTitle", { date: fullDay(dateKey) }),
    [t, fullDay],
  );

  /*
   * #2049: "他 N 件" opens a panel beside its cell listing what the cell
   * folded away. It replaced #1973's answer (point the side column's day list
   * at the day), whose list appeared somewhere else on the screen and left
   * focus on the cell — the press read as doing nothing.
   *
   * The panel is this layout's own UI, so its state lives here rather than in
   * CalendarTab: the host only learns of a press through `onItemActivate`,
   * when a row of the panel is pressed.
   *
   * `monthKey` pins the open panel to the month it was opened in. Paging to
   * another month, switching to the week, or the folded rows disappearing
   * (the last hidden item deleted) all let go of it, adjusted while rendering
   * so no frame shows a panel for a cell that is gone.
   */
  const [more, setMore] = useState<{
    dateKey: string;
    monthKey: string;
    anchor: HTMLElement;
  } | null>(null);
  const anchorDate = data.anchorDate;

  // #2563: each「今日」press bumps this, and the week grid scrolls its
  // now-line back to the opening position. The grid's own opening scroll runs
  // once at mount, and a press on the week already shown remounts nothing.
  const [scrollToNowSignal, setScrollToNowSignal] = useState(0);
  const handleToday = useCallback(() => {
    toolbar.onToday();
    setScrollToNowSignal((n) => n + 1);
  }, [toolbar]);
  const handleShowMore = useCallback(
    (dateKey: string, anchor: HTMLElement) =>
      // A second press on the same "他 N 件" closes it again.
      setMore((cur) =>
        cur?.dateKey === dateKey
          ? null
          : { dateKey, monthKey: anchorDate, anchor },
      ),
    [anchorDate],
  );
  const closeMore = useCallback(() => setMore(null), []);
  const moreItems = useMemo(() => {
    if (!more) return [];
    const day = data.monthItems.filter((it) => it.date === more.dateKey);
    // The same fold the cell drew, so the panel starts exactly where the
    // chips stopped.
    return day.slice(monthCellFold(day.length, false).shown);
  }, [more, data.monthItems]);
  if (
    more &&
    (view !== "month" || more.monthKey !== anchorDate || moreItems.length === 0)
  ) {
    setMore(null);
  }

  /*
   * #889: the Desktop main area, hoisted out of the return so the layout
   * below reads as what it is — toolbar, lens, body. Same three states the
   * narrow branch shows, in the wrappers Desktop needs.
   *
   * The overlays that used to close that list stayed behind at the call site:
   * what is mounted ON TOP of the grid belongs to whoever places both layouts.
   */
  const desktopBody = (
    <ScheduleBodyFold
      state={state}
      labels={{
        loading: t("scheduleScreen.loading"),
        message: t("scheduleScreen.loadError"),
        retry: t("scheduleScreen.retry"),
      }}
    >
      {view === "month" ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <MonthGrid
            monthKey={data.anchorDate}
            items={data.monthItems}
            todayKey={data.today}
            weekdayLabels={labels.weekdays}
            onCreateDay={handlers.onMonthCreate}
            onShowMore={handleShowMore}
            onItemActivate={handlers.onItemActivate}
            onItemDoubleClick={handlers.onItemDoubleClick}
            onItemContextMenu={handlers.onItemContextMenu}
            onDropTodo={handlers.onDropTodo}
            formatMoreCount={formatMoreCount}
            formatDayLabel={format.fullDay}
            formatCreateLabel={formatCreateLabel}
            formatShowMoreLabel={formatShowMoreLabel}
            chipKindLabels={chipKindLabels}
            ariaLabel={t("scheduleScreen.calendar")}
            // #2049: a floor, not a height. Five chips per cell make six rows
            // taller than most windows; held to `h-full`, the grid's own
            // `overflow-hidden` cut the last week off. The wrapper above
            // scrolls instead.
            className="min-h-full"
          />
          {more && moreItems.length > 0 && (
            <MonthMorePanel
              anchor={more.anchor}
              items={moreItems}
              title={formatMoreTitle(more.dateKey)}
              closeLabel={t("common.close")}
              kindLabels={chipKindLabels}
              onItemActivate={handlers.onItemActivate}
              onClose={closeMore}
            />
          )}
        </div>
      ) : (
        // Item detail moved into a body-level overlay (#299), so the grid
        // takes the full width the editor <aside> used to share.
        // #2991: with its frame gone the grid also reaches past the page's
        // gutter — 12px into each side and through the 1rem bottom padding to
        // the screen's edge. The month view keeps its frame and the padding.
        <div className="-mx-3 -mb-4 min-h-0 flex-1">
          <WeekTimeGrid
            data={{
              weekStart: data.weekStart,
              days: 7,
              items: data.gridItems,
              selectedId: data.selectedId,
              markedId: data.markedId,
              todayKey: data.today,
              nowMinutes: data.nowMinutes,
            }}
            labels={{
              weekdays: labels.weekdays,
              allDay: t("scheduleScreen.allDay"),
              createSlot: t("scheduleCalendar.createSlot"),
              close: t("common.close"),
            }}
            handlers={{
              onItemActivate: handlers.onItemActivate,
              onItemDoubleClick: handlers.onItemDoubleClick,
              onItemContextMenu: handlers.onItemContextMenu,
              onCreateAt: handlers.onCreateAt,
              onMoveItem: handlers.onMoveItem,
              onShiftItem: handlers.onShiftItem,
              onResizeItem: handlers.onResizeItem,
              onDropAllDay: handlers.onDropAllDay,
              onDropTodo: handlers.onDropTodo,
            }}
            display={{
              todoInteractive: true,
              fillHeight: true,
              scrollToNowSignal,
            }}
            // #2988: the all-day chips moved under the date, so a busy day
            // folds into the month's "他 N 件" instead of stretching the band.
            format={{
              dayDate: format.dayDate,
              allDayMore: formatMoreCount,
              allDayMoreTitle: formatMoreTitle,
            }}
          />
        </div>
      )}
    </ScheduleBodyFold>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-lumen-gutter pb-4 pt-3 md:px-lumen-gutter-wide">
      <ScheduleToolbar
        className="shrink-0 flex-wrap gap-y-2"
        periodLabel={toolbar.periodLabel}
        onToday={handleToday}
        onPrev={toolbar.onPrev}
        onNext={toolbar.onNext}
        view={view}
        viewOptions={toolbar.viewOptions}
        onChangeView={toolbar.onChangeView}
        onToggleRepeats={toolbar.onToggleRepeats}
        repeatsHidden={toolbar.repeatsHidden}
        hiddenRepeatCount={toolbar.hiddenRepeats}
        onToggleHolidays={toolbar.onToggleHolidays}
        holidaysHidden={toolbar.holidaysHidden}
        hiddenHolidayCount={toolbar.hiddenHolidays}
        onOpenFilter={toolbar.onOpenFilter}
        filterActive={toolbar.filterActive}
        filterCount={toolbar.filterCount}
        onAddEvent={toolbar.onAddEvent}
        addEventLabel={t("scheduleScreen.addEvent")}
        labels={{
          ...toolbar.labels,
          hideRepeats: t("scheduleScreen.repeatFilterHide"),
          showRepeats: t("scheduleScreen.repeatFilterShow"),
          // The count comes from the same call that dropped the rows
          // (applyRepeatFilter), so the button can never claim a different
          // number than the grid is missing.
          repeatsHidden: t("scheduleScreen.repeatFilterHidden", {
            count: toolbar.hiddenRepeats,
          }),
          hideHolidays: t("scheduleScreen.holidayFilterHide"),
          showHolidays: t("scheduleScreen.holidayFilterShow"),
          // Same rule as the repeat pair above: the number comes from the
          // list the toggle dropped, so the name cannot claim a count the
          // grid does not match.
          holidaysHidden: t("scheduleScreen.holidayFilterHidden", {
            count: toolbar.hiddenHolidays,
          }),
        }}
      />
      {/* #468 calendar lens — Desktop only. Its "why is this empty" rules
          (no chips ⇒ no row; the hidden count is the lens's own, not a
          running total) live in the component now (#889). */}
      {lens && (
        <CalendarLensRow
          chips={lens.chips}
          activeId={lens.activeId}
          onChange={lens.onChange}
          filtered={lens.filtered}
          onClear={lens.onClear}
          labels={{
            filterLabel: t("scheduleScreen.groupFilterLabel"),
            hidden: t("scheduleScreen.groupFilterHidden", {
              count: lens.hiddenCount,
            }),
            showAll: t("scheduleScreen.groupFilterShow"),
          }}
        />
      )}
      {banner}
      {desktopBody}
    </div>
  );
}
