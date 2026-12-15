// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import { timechartEarlierScroll } from "../src/components/timechart/timechartEarlier";

/*
 * #3118 — where the timechart's scroll goes when 「もっと見る」 adds days
 * before the track. `keep` must leave the left-most visible day on the same
 * screen x; `slideTo` then moves left by the added width, at most 80% of the
 * visible dates, and never past 0.
 *
 * Screen x of a track x `t` is `datesLeft + t - scrollLeft`; with the column
 * `labelWidth` and the band 28px, the dates' left edge is at `labelWidth`.
 */

const BAND = 28;

/** The track x at the column's right edge, as the view would see it. */
const anchorDay = (scrollLeft: number, pxPerDay: number): number =>
  Math.max(0, scrollLeft - BAND) / pxPerDay;

describe("timechartEarlierScroll", () => {
  it("adds the new days' width when the px per day stays", () => {
    const out = timechartEarlierScroll({
      scrollLeft: 300,
      band: BAND,
      addedDays: 61,
      pxPerDayBefore: 7,
      pxPerDayAfter: 7,
      visibleDates: 600,
    });
    expect(out.keep).toBeCloseTo(300 + 61 * 7);
    // 427px added, under 80% of 600: the slide shows all of them.
    expect(out.slideTo).toBeCloseTo(300);
  });

  it("keeps the left-most visible day in place when the px per day changes", () => {
    const before = { scrollLeft: 128, pxPerDay: 10 };
    const out = timechartEarlierScroll({
      scrollLeft: before.scrollLeft,
      band: BAND,
      addedDays: 61,
      pxPerDayBefore: before.pxPerDay,
      pxPerDayAfter: 7,
      visibleDates: 900,
    });
    // Day 10 of the old track sat at the column's edge; it is day 71 now.
    const day = anchorDay(before.scrollLeft, before.pxPerDay);
    expect(day).toBeCloseTo(10);
    const screenBefore = BAND + day * 10 - before.scrollLeft;
    const screenAfter = BAND + (day + 61) * 7 - out.keep;
    expect(screenAfter).toBeCloseTo(screenBefore);
    expect(out.keep).toBeCloseTo(525);
    // A px-difference answer (scroll + added width) would have drifted.
    expect(out.keep).not.toBeCloseTo(128 + 61 * 7);
  });

  it("keeps the old first day in place while the band is in view", () => {
    const out = timechartEarlierScroll({
      scrollLeft: 12,
      band: BAND,
      addedDays: 28,
      pxPerDayBefore: 40,
      pxPerDayAfter: 34,
      visibleDates: 1200,
    });
    // The old day 0 was at screen BAND - 12; now it is day 28.
    expect(BAND + 28 * 34 - out.keep).toBeCloseTo(BAND - 12);
    expect(out.slideTo).toBeCloseTo(12);
  });

  it("slides at most 80% of the visible dates", () => {
    const out = timechartEarlierScroll({
      scrollLeft: 300,
      band: BAND,
      addedDays: 61,
      pxPerDayBefore: 7,
      pxPerDayAfter: 7,
      visibleDates: 300,
    });
    expect(out.keep - out.slideTo).toBeCloseTo(240);
  });

  it("never slides left of 0, and stays put with nothing visible", () => {
    const zero = timechartEarlierScroll({
      scrollLeft: 0,
      band: BAND,
      addedDays: 10,
      pxPerDayBefore: 5,
      pxPerDayAfter: 5,
      visibleDates: 1000,
    });
    expect(zero).toEqual({ keep: 50, slideTo: 0 });

    const unmeasured = timechartEarlierScroll({
      scrollLeft: 0,
      band: BAND,
      addedDays: 10,
      pxPerDayBefore: 5,
      pxPerDayAfter: 5,
      visibleDates: 0,
    });
    expect(unmeasured).toEqual({ keep: 50, slideTo: 50 });
  });
});
