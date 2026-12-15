import { ChevronLeft } from "lucide-react";
import { TIMECHART_EARLIER_BAND_PX } from "./timechartEarlier";

export interface TimechartEarlierBandProps {
  /** Where the band starts: the label column's right edge, in px. */
  left: number;
  /** The words drawn on the band ("もっと見る"), one letter per line. */
  text: string;
  /** The accessible name, starting with the drawn words. */
  name: string;
  onPress: () => void;
  /** The keyboard reached the band, which may be under the column. */
  onKeyboardFocus: () => void;
}

/*
 * The 「もっと見る」 band (#3118): a tall button between the label column
 * and the first day, from under the axis row to the bottom of the grid.
 *
 * It sits in the dates' layer, not pinned: scrolled right, it slides under
 * the column (z-[2]), which is why it is z-[1] and why the column's cells
 * draw their own row lines. Its words stick just under the axis row (top-11,
 * the row's h-11) as the chart scrolls down.
 *
 * The words are stacked one letter per block rather than with
 * `writing-mode`: some fonts set the kana of a vertical line on top of each
 * other.
 *
 * A browser's own scroll on focus counts the band as in view while the pinned
 * column covers it, so a keyboard focus asks the chart to bring it out. Not a
 * pointer's: that would move the band from under the press. `scroll-mt-11`
 * (the axis row) keeps the same focus from nudging the rows up.
 *
 * A flex column because a plain button centres its content: on a band as tall
 * as the grid, the words would sit far below the first screen.
 */
export function TimechartEarlierBand({
  left,
  text,
  name,
  onPress,
  onKeyboardFocus,
}: TimechartEarlierBandProps): React.JSX.Element {
  return (
    <button
      type="button"
      data-timechart-earlier
      aria-label={name}
      onClick={onPress}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) onKeyboardFocus();
      }}
      className="absolute bottom-0 top-11 z-[1] flex scroll-mt-11 flex-col items-center justify-start border-r border-lumen-border bg-lumen-bg-secondary p-0 text-xs font-semibold text-lumen-accent transition-colors hover:bg-lumen-accent-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumen-accent"
      style={{ left, width: TIMECHART_EARLIER_BAND_PX }}
    >
      <span
        aria-hidden
        className="sticky top-11 flex flex-col items-center gap-0.5 py-2 leading-[1.2]"
      >
        <ChevronLeft className="size-4 shrink-0" />
        {Array.from(text).map((letter, i) => (
          <span key={i} className="block">
            {letter}
          </span>
        ))}
      </span>
    </button>
  );
}
