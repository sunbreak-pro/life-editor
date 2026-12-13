/*
 * What a narrow month-cell tap does (#1148).
 *
 * Two lines, in their own file, for the reason D-20260812-refactor-2 allows
 * one: CalendarTab needs the full Provider chain plus real layout to mount, so
 * no web test renders it (rules/frontend.md §テスト環境の制約). This is the
 * Issue's headline gesture — "tap a day, see that day" — and leaving it inside
 * the host would put the whole of it out of reach of every gate we can afford
 * to run. Everything it needs arrives as an argument, so it renders nowhere and
 * tests everywhere.
 *
 * Narrow only. Desktop's cells run `handleMonthCreate` (#224) instead, and its
 * sidebar is a push-in panel that is already on screen — there would be nothing
 * for `open` to do.
 */

export interface NarrowDayTap {
  /** Move the calendar's anchor. `pickMonthDay` from useCalendarNav. */
  pickDay: (dateKey: string) => void;
  /**
   * Open the drawer. OPTIONAL for the same reason the host reads
   * `useRightSidebarOptional`: a section body has to survive being rendered
   * without the shell's Provider (standalone renders / tests), and outside it
   * there is simply no drawer to open.
   */
  openSidebar?: () => void;
}

/**
 * Move the anchor to `dateKey` and put that day's plans on screen.
 *
 * #2990 took the drawer's tabs away, so the day's list is always what the
 * drawer shows and there is no tab left to force back to it. The kind the user
 * picked stays: it filters the month behind the drawer too, so resetting it
 * here would change the calendar under their finger.
 */
export function selectNarrowDay(deps: NarrowDayTap, dateKey: string): void {
  deps.pickDay(dateKey);
  deps.openSidebar?.();
}
