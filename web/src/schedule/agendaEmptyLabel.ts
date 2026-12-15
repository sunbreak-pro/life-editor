import type { TranslationKey } from "@life-editor/shared";

/*
 * Which "nothing here" sentence a day list should show (#774).
 *
 * The Mobile day view can be pointed at ANY day — the month sheet hands back a
 * date, and the arrows step one day at a time — but its empty state always read
 * "今日の予定はありません". Scrolling back to June and being told nothing is
 * scheduled *today* is a sentence about a day the user is not looking at.
 *
 * Desktop's list never takes the "this day" branch: that list IS today's, so
 * for it the two branches would say the same thing.
 *
 * Pure data, for the same reason as todoChipPanel.ts and unsavedCloseGuard.ts:
 * CalendarTab needs the whole Provider stack plus real layout to render, so a
 * decision made inside it is invisible to every test we can afford to run.
 * Pinned in web/tests/agendaEmptyLabel.test.ts.
 *
 * #3053: when the day HAS rows and the side column's filters hid all of them,
 * "nothing scheduled" is false — it sends the user looking for rows they
 * deleted. That case gets its own sentence, on either day; a day that was
 * empty before any filter keeps the plain one, filters on or not.
 */
export function agendaEmptyKey(
  anchorDate: string,
  today: string,
  filteredOut = false,
): TranslationKey {
  if (filteredOut) return "scheduleScreen.emptyFiltered";
  return anchorDate === today
    ? "scheduleScreen.emptyToday"
    : "scheduleScreen.emptyDay";
}

/**
 * #3053: whether the filters, rather than the day itself, emptied a list.
 * `before` is the row count handed to the filters, `after` what they left.
 */
export function emptiedByFilters(before: number, after: number): boolean {
  return before > 0 && after === 0;
}
