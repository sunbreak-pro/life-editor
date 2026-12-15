import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";
import { motionAllowed } from "../../utils/motion";
import { timechartEarlierScroll } from "./timechartEarlier";
import { dayNumber } from "./timechartScale";

export interface TimechartEarlierScrollState {
  /** Presses of 「もっと見る」 so far; a change after `remember` scrolls. */
  earlier: number;
  /** The range's first day as drawn now. */
  start: string;
  /** The track's px per day as drawn now. */
  pxPerDay: number;
  /** The px between the column and the first day. */
  band: number;
  labelWidth: number;
}

/*
 * The scroll of a 「もっと見る」 press (#3118): `remember` takes the scroll
 * as it is at the press, and once the wider track is in the DOM the scroll
 * keeps the visible dates where they were, then slides left. A layout effect,
 * so the dates never show for a frame at the shifted position.
 *
 * The slide is smooth unless motion is off (the app's setting, or the OS
 * one), or where there is no `scrollTo` (jsdom): then it jumps.
 */
export function useTimechartEarlierScroll(
  scrollerRef: RefObject<HTMLDivElement | null>,
  { earlier, start, pxPerDay, band, labelWidth }: TimechartEarlierScrollState,
): () => void {
  const press = useRef<{
    scrollLeft: number;
    start: string;
    pxPerDay: number;
  } | null>(null);

  useLayoutEffect(() => {
    const before = press.current;
    press.current = null;
    const el = scrollerRef.current;
    if (!before || !el) return;
    const { keep, slideTo } = timechartEarlierScroll({
      scrollLeft: before.scrollLeft,
      band,
      addedDays: dayNumber(before.start) - dayNumber(start),
      pxPerDayBefore: before.pxPerDay,
      pxPerDayAfter: pxPerDay,
      visibleDates: el.clientWidth - labelWidth,
    });
    el.scrollLeft = keep;
    if (motionAllowed() && typeof el.scrollTo === "function") {
      el.scrollTo({ left: slideTo, behavior: "smooth" });
    } else {
      el.scrollLeft = slideTo;
    }
    // Only after a press: every other change leaves the scroll alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earlier]);

  return (): void => {
    press.current = {
      scrollLeft: scrollerRef.current?.scrollLeft ?? 0,
      start,
      pxPerDay,
    };
  };
}
