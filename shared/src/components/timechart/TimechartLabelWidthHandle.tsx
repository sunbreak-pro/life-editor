import { cn } from "../cn";
import { TIMECHART_LABEL_WIDTH } from "./timechartLabelWidth";
import type { TimechartLabelWidth } from "./useTimechartLabelWidth";

export interface TimechartLabelWidthHandleProps {
  resize: TimechartLabelWidth;
  /** Names the handle ("目標と Todo の列の幅"). */
  label: string;
  /** The tooltip: how to drag it and how to put it back. */
  title: string;
}

/*
 * The label column's width handle (#3117), on the right edge of the column's
 * heading only: on the rows it would sit over every title's last letters.
 *
 * It straddles the column's edge, half over the dates' heading. The heading
 * cell is above that layer (z-[4] over the today tag's z-[2]), so the handle
 * is never hidden under a date or the 今日 tag.
 */
export function TimechartLabelWidthHandle({
  resize,
  label,
  title,
}: TimechartLabelWidthHandleProps): React.JSX.Element {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuemin={TIMECHART_LABEL_WIDTH.min}
      aria-valuemax={TIMECHART_LABEL_WIDTH.max}
      aria-valuenow={resize.width}
      aria-label={label}
      title={title}
      tabIndex={0}
      data-timechart-label-resize
      data-dragging={resize.dragging || undefined}
      {...resize.handlers}
      // touch-none: a finger on the handle resizes the column instead of
      // scrolling the chart.
      className="group absolute inset-y-0 right-[-4px] z-[1] w-[8px] cursor-col-resize touch-none focus-visible:outline-none"
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-[3px] w-[2px]",
          // Two background classes cannot override each other through `cn`
          // (rules/frontend.md §Gotchas), so dragging picks one outright.
          resize.dragging
            ? "bg-lumen-accent"
            : "bg-lumen-border-strong group-focus-visible:bg-lumen-accent",
        )}
      />
    </div>
  );
}
