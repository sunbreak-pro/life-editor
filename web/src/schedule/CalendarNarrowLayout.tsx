import { useCallback, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ListFilter } from "lucide-react";
import {
  COUNT_BADGE,
  HORIZONTAL_SWIPE_TOUCH_CLASS,
  MonthGrid,
  TOOLBAR_TOGGLE_OFF,
  TOOLBAR_TOGGLE_ON,
  ScheduleBodyFold,
  cn,
  useMonthSlide,
  useTranslation,
  type MonthGridItem,
  type ScheduleLoadState,
} from "@life-editor/shared";
import type { ScheduleCopy } from "./scheduleCopy";

/*
 * The Calendar's narrow (Mobile) main area, extracted from CalendarTab by
 * #889: the month heading + steppers row, the retry banner slot, the
 * loading / error fold, and the compact month grid.
 *
 * WHY narrow looks like this — and what it looked like BEFORE, because #1148
 * reversed a ruling and a reader who finds only the new answer will not know
 * what was already tried:
 *
 * #878 (2026-08-15) put the month grid and the picked day's LIST on one
 * screen, on the reading that the dots say WHERE something is and the list
 * says WHAT. That reading still holds. What did not hold is the arithmetic:
 * the drawer beside it shows a day list too, so the phone carried two lists of
 * the same shape, and the month — the one thing only this view can show — got
 * whatever was left of the screen.
 *
 * #1148 (2026-08-27, ユーザー確定) settles it the other way. The main area is
 * the MONTH and nothing else; tapping a day opens the drawer on that day. The
 * pair survives — dots for where, a list for what — but the list is the
 * drawer's, which means one list in the app instead of two and a full-height
 * grid instead of a third of one.
 *
 * What that costs, said plainly: reading a day is a tap and a drawer rather
 * than a glance. That is the trade the ruling accepts.
 *
 * The Timeline option does NOT come back with it: a 24-hour time grid on a
 * phone puts the whole day behind a scroll and turns every block into a drag
 * target too small to hit. And the month is `compact` here (day badge + dot
 * row), which is what makes 42 cells legible.
 *
 * The steppers page by MONTHS (`effView` is "month" on narrow), so a far-off
 * day is two taps rather than the day-at-a-time walk #467 accepted.
 *
 * #2034: the month also pages by SWIPE — left for the next month, right for
 * the previous one — through the very same `onNext` / `onPrev` the steppers
 * call, so a swipe lands exactly where a press does. Only the grid's scroller
 * listens (the heading row keeps the browser's defaults), a vertical drag
 * stays a scroll, a tap stays a day tap, and a press that starts at the left
 * screen edge is left to the drawer's edge swipe (#1050) — the rule and its
 * reasons are in useHorizontalSwipe.
 *
 * #3002: and the page SLIDES. The day cells follow the finger with the months
 * either side showing, and the steppers slide them too; the weekday row stays
 * put. The rules (when a release pages, "reduce motion", why the month
 * changes before the strip arrives) are in useMonthSlide. 今日 and a tap on
 * another month's grey day still cut straight to it.
 *
 * CREATION left with the list. #1034 had put the "+" pill in the day list's
 * header (retiring #632's floating FAB) on the argument that a create button
 * belongs in a heading outside the scroller rather than floating over content.
 * That header is gone, so the pill moved to the drawer's heading row — same
 * argument, new host (#1148 option A), and still not a FAB.
 *
 * `sidebarPortal` and `overlaysEl` stay at the CALL SITE rather than moving in
 * here — placement is the host's concern, the same line ScheduleSidebar.tsx
 * draws around <RightSidebarPortal>, and the overlay set is mounted ONCE for
 * both layouts on purpose (the two returns used to hand-list their own and the
 * lists drifted apart; see the ScheduleOverlays header).
 *
 * A HOST component, not a shared one: it composes parts that already live in
 * `shared/src/components/schedule/` (MonthGrid + the two load-state cards) and
 * resolves its own copy with `useTranslation()`. Pushing it into `shared/`
 * would mean drilling the handful of labels below through a layer that adds
 * nothing but the composition — the shape #893 took out of the parts
 * underneath it. `web/src/schedule/` is also where #675 / #889 put every other
 * piece pulled out of CalendarTab.
 */

/*
 * The month steppers. The `min-*` pair is the icon-only touch floor (#1558, the
 * schedule half of #1512; the shared token since #2673): a `min-*` rather than
 * a second `size-*`, because `cn` is a plain string join and two utilities for
 * one property are settled by Tailwind's emit order, not by call order
 * (rules/frontend.md §Gotchas, #830).
 *
 * Unprefixed rather than `max-md:`, because this whole component renders only
 * under `!isWide` (CalendarTab's fold, WIDE_BREAKPOINT_PX = 768). Desktop's own
 * steppers are CalendarDesktopLayout's toolbar and are not this string.
 */
const ICON_BTN_SHAPE =
  "flex size-8 min-h-lumen-tap-touch min-w-lumen-tap-touch items-center justify-center rounded-lumen-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent";

/*
 * The shape carries no colour so the filter button can take the ON or OFF
 * colours whole: stacking the ON pair over a grey one leaves the winner to
 * Tailwind's emit order, and the grey one won (#3065, #3054).
 */
const ICON_BTN = `${ICON_BTN_SHAPE} ${TOOLBAR_TOGGLE_OFF}`;

/**
 * The filters' entry on narrow. #2079 put a tag-filter button here, because
 * narrow had no way to apply or clear the lens. #3041 pointed it at the
 * drawer, where the filters were; #3214 gave them a screen of their own, which
 * this opens without going through the drawer.
 */
export interface CalendarNarrowFilter {
  /** Opens the filter screen. */
  onOpen: () => void;
  /** Whether any filter is narrowing the month (lights the button). */
  active: boolean;
  /** Filters on — kind, holidays, repeats, tags — as the badge. 0 draws none. */
  count: number;
  /** Accessible name: "filters", or "filtering (N)" while active. */
  label: string;
}

/** The month heading and the controls beside it. */
export interface CalendarNarrowHeader {
  /** Already-formatted month label (the host owns the locale). */
  periodLabel: string;
  /** Page back / forward — by MONTHS on narrow, see the note above. */
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  /** Omitted = no filter button (standalone renders / tests). */
  filter?: CalendarNarrowFilter;
}

/** The compact month grid — narrow's main view since #878. */
export interface CalendarNarrowMonth {
  /** The month rendered, and the cell marked as picked (they are one day). */
  anchorDate: string;
  today: string;
  weekdayLabels: ScheduleCopy["weekdayLabels"];
  items: MonthGridItem[];
  /**
   * A cell was tapped. Narrow moves the anchor AND opens the drawer on that
   * day (#1148) — deliberately NOT the Desktop `handleMonthCreate` that opens
   * the creation panel (#224), which is why the two layouts take different
   * callbacks for what looks like one gesture. Both halves live at the call
   * site: this component knows nothing about the sidebar.
   */
  onSelectDay: (dateKey: string) => void;
  formatDayLabel: (dateKey: string) => string;
}

export interface CalendarNarrowLayoutProps {
  header: CalendarNarrowHeader;
  /**
   * The #296 retry banner, or null. A node rather than a flag because the
   * condition behind it — a range fetch failed but there are still rows on
   * screen — is the host's reading of its own data (the reasoning is on
   * <ScheduleRangeErrorBanner>, shared/src/components/schedule).
   */
  banner: ReactNode;
  state: ScheduleLoadState;
  month: CalendarNarrowMonth;
}

export function CalendarNarrowLayout({
  header,
  banner,
  state,
  month,
}: CalendarNarrowLayoutProps) {
  const { t } = useTranslation();

  // #1582: same stable identity the Desktop layout passes — <MonthGrid> is
  // memoised, and an inline arrow here would defeat it on this width too.
  const formatMoreCount = useCallback(
    (n: number) => t("scheduleScreen.moreCount", { count: n }),
    [t],
  );

  // #2034: finger left = the next month, finger right = the previous one —
  // the page follows the finger, as it does in every phone calendar.
  // #3002: the steppers go through the same hook, so they slide as well.
  const slide = useMonthSlide({
    monthKey: month.anchorDate,
    onNext: header.onNext,
    onPrev: header.onPrev,
  });

  return (
    /*
     * The narrow column. It used to be the FAB's anchor (#632) and carried
     * `relative` for that; creation left this file entirely with #1148, so
     * nothing is absolutely positioned in here any more.
     *
     * #1401: the gutter now belongs to the heading row alone. The month grid
     * below runs edge to edge — its side borders and radius go with the
     * gutter (MonthGrid's `compact`) — so the seven columns get the whole
     * width of the phone.
     */
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-3 px-lumen-gutter pt-3">
        {/* #1033: no hamburger here any more — the shell draws the one
            hamburger at the left edge of the tab band, where every other
            narrow section has always had it. */}
        <div className="flex shrink-0 items-center gap-2">
          {/* #878: the month the grid below is showing. It is a heading
              again, not a control — #692's chevron opened the month on a
              sheet, and with the month AS the main view there is nothing
              left for a tap to reveal. */}
          {/* px-1 went with the hamburger (#1033): the heading is the
              row's first item now, so it lines up with px-lumen-gutter and
              the month grid below it. */}
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-lumen-text">
            {header.periodLabel}
          </h2>
          {/* #3211: the three icon buttons share one box and one gap. #2673
              had closed the steppers up and #3041 had set the filter 0.5rem
              apart; on a phone the touching pair was hard to press one at a
              time. The gap has to stay wider than the filter badge's 0.25rem
              overhang, or the badge reaches the ‹. */}
          <div className="flex shrink-0 gap-1.5">
            {header.filter && (
              <button
                type="button"
                // The count rides the NAME, as on Desktop's toolbar: the badge
                // is aria-hidden, so a screen reader hears the sentence once.
                // No aria-pressed: the button only opens a screen, and a
                // pressed state on top of "filtering (N)" said the state twice
                // (#3054).
                aria-label={header.filter.label}
                aria-haspopup="dialog"
                onClick={header.filter.onOpen}
                className={cn(
                  ICON_BTN_SHAPE,
                  // `relative` so the badge hangs off this button's corner.
                  "relative",
                  header.filter.active ? TOOLBAR_TOGGLE_ON : TOOLBAR_TOGGLE_OFF,
                )}
              >
                <ListFilter aria-hidden className="size-4" />
                {header.filter.count > 0 && (
                  <span
                    aria-hidden
                    data-filter-count={header.filter.count}
                    // The toolbar's badge, top-right like it (#2980). It hangs
                    // past the button's edge into the gap, so it takes no press.
                    className={COUNT_BADGE}
                  >
                    {header.filter.count}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              aria-label={t("scheduleScreen.prev")}
              onClick={slide.prev}
              className={ICON_BTN}
            >
              <ChevronLeft aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={t("scheduleScreen.next")}
              onClick={slide.next}
              className={ICON_BTN}
            >
              <ChevronRight aria-hidden className="size-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={header.onToday}
            // #3211: the height is the icon buttons' own pair (ICON_BTN_SHAPE),
            // not the 2.75rem floor a text button usually takes, so the row
            // lines up and stays so when the token moves. The accent tint
            // tells it from the grey steppers.
            className="h-8 min-h-lumen-tap-touch rounded-lumen-md border border-lumen-accent bg-lumen-accent-subtle px-3 text-sm font-semibold text-lumen-accent transition-colors hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
          >
            {t("scheduleScreen.today")}
          </button>
        </div>
        {banner}
      </div>
      <ScheduleBodyFold
        state={state}
        labels={{
          loading: t("scheduleScreen.loading"),
          message: t("scheduleScreen.loadError"),
          retry: t("scheduleScreen.retry"),
        }}
        /* The phone grid runs edge to edge (#1401), so the gutter the cards
           need belongs to them rather than to the column around them. */
        cardClassName="min-h-0 flex-1 overflow-y-auto px-lumen-gutter pb-3 pt-3"
      >
        <>
          {/*
           * #878: the month grid IS narrow's main view, and since #1148 the
           * ONLY thing in the main area. #1401 stopped it stretching into
           * that space: `auto-rows-fr` over a `flex-1` grid turned every
           * spare pixel of a tall phone into taller cells, which is how the
           * rows came to tower. The cells are a fixed height now
           * (MonthGrid's `compact`), so the grid is as tall as six such rows
           * and the wrapper scrolls if a short landscape window cannot show
           * them all — a clipped final week would hide the end of the month
           * without saying so.
           *
           * Consumption only, as it was on the sheet (#692): a cell hands
           * back its day and nothing else, so `onSelectDay` is the host's
           * "move the anchor, open the drawer" and NOT the Desktop
           * `handleMonthCreate` that opens the creation panel (#224).
           *
           * `compact` is what makes 42 cells legible on a phone (day badge
           * over a short list of titles), and no item handlers are passed:
           * the titles say what a day holds and the day underneath stays the
           * tap target. Opening one is the drawer's job.
           */}
          <div
            {...slide.swipe}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto pb-3 pt-3",
              HORIZONTAL_SWIPE_TOUCH_CLASS,
            )}
          >
            <MonthGrid
              compact
              monthKey={month.anchorDate}
              items={month.items}
              todayKey={month.today}
              selectedKey={month.anchorDate}
              weekdayLabels={month.weekdayLabels}
              onSelectDay={month.onSelectDay}
              formatMoreCount={formatMoreCount}
              formatDayLabel={month.formatDayLabel}
              ariaLabel={t("scheduleScreen.calendar")}
              slide={slide.grid}
            />
          </div>
        </>
      </ScheduleBodyFold>
    </div>
  );
}
