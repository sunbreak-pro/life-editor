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
 * other. The scroll margin is the column's width, so a keyboard focus brings
 * the band out from under the column.
 */
export function TimechartEarlierBand({
  left,
  text,
  name,
  onPress,
}: TimechartEarlierBandProps): React.JSX.Element {
  return (
    <button
      type="button"
      data-timechart-earlier
      aria-label={name}
      onClick={onPress}
      className="absolute bottom-0 top-11 z-[1] block border-r border-lumen-border bg-lumen-bg-secondary p-0 text-xs font-semibold text-lumen-accent transition-colors hover:bg-lumen-accent-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumen-accent"
      style={{
        left,
        width: TIMECHART_EARLIER_BAND_PX,
        scrollMarginLeft: left,
      }}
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
