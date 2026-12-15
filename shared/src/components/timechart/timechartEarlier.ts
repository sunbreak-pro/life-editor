/*
 * The scroll arithmetic of the timechart's 「もっと見る」 band (#3118): the
 * days it adds go in before the track's first day, so the scroll has to move
 * by as much to keep the dates the user was looking at where they were, and
 * then slide left to bring some of the new days into view.
 *
 * Pure: no React, no layout, so a test pins it without jsdom's missing
 * layout.
 */

/** The band's width in px, between the label column and the first day. */
export const TIMECHART_EARLIER_BAND_PX = 28;

/** How much of the visible dates one slide may cross. */
const SLIDE_SHARE = 0.8;

export interface TimechartEarlierScrollInput {
  /** The scroller's `scrollLeft` when the band was pressed. */
  scrollLeft: number;
  /** The px between the column's right edge and the track's first day. */
  band: number;
  /** Days added before the old first day. */
  addedDays: number;
  /** The track's px per day before and after: a stretched track changes it. */
  pxPerDayBefore: number;
  pxPerDayAfter: number;
  /** The width of the dates side the user can see (scroller minus column). */
  visibleDates: number;
}

export interface TimechartEarlierScroll {
  /** The `scrollLeft` that keeps the left-most visible day where it was. */
  keep: number;
  /** Where the slide ends, never left of 0. */
  slideTo: number;
}

/**
 * The left-most visible day is the anchor, not a px difference: a track
 * stretched to fill a wide frame changes its px per day when it grows, so
 * adding the new days' width alone would drift the dates on screen.
 */
export function timechartEarlierScroll({
  scrollLeft,
  band,
  addedDays,
  pxPerDayBefore,
  pxPerDayAfter,
  visibleDates,
}: TimechartEarlierScrollInput): TimechartEarlierScroll {
  // The track x at the column's right edge; while the band itself is in
  // view, the anchor is the old first day.
  const anchorX = Math.max(0, scrollLeft - band);
  const anchorDays = pxPerDayBefore > 0 ? anchorX / pxPerDayBefore : 0;
  const keep = scrollLeft + (anchorDays + addedDays) * pxPerDayAfter - anchorX;
  const added = addedDays * pxPerDayAfter;
  const slide = Math.min(added, Math.max(0, visibleDates) * SLIDE_SHARE);
  return { keep, slideTo: Math.max(0, keep - slide) };
}
