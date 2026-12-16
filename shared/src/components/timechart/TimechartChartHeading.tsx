import { CalendarRange, ChevronLeft, ListMinus, ListPlus, Target } from "lucide-react";
import { Button } from "../Button";
import { cn } from "../cn";

/*
 * The title row over an open timechart (#3004): 「← 一覧」, the chart's name
 * and its kind. On a goal's chart, the row also takes the goal off the list
 * of charts, or puts it there when it was opened from its row or details
 * without being listed. The "all" chart is always listed and has neither.
 *
 * 「← 一覧」 is drawn larger and stronger than the toolbar's buttons (the
 * 2026-12-09 comment on the prototype): 36px high with 15px bold words on
 * Desktop, an accent outline on the accent's light ground, filled with the
 * accent on hover. On a phone it is 2.75rem high, the tap floor.
 *
 * On a phone, a goal's chart puts its name on a second line: beside the two
 * buttons, which do not shrink, the name was squeezed to no width at all.
 *
 * Pure presentation (§6.4).
 */

export interface TimechartChartHeadingLabels {
  /** The visible words of 「← 一覧」. */
  back: string;
  /** Its accessible name, which starts with the visible words. */
  backName: string;
  listAdd: string;
  listRemove: string;
  /** The list button's words while its write is on its way. */
  listSaving: string;
}

export interface TimechartChartHeadingProps {
  title: string;
  /** "All", or the goal's kind. */
  kind: string;
  onBack: () => void;
  /**
   * A goal's chart: whether the goal is listed, and the press that flips it.
   * Absent on the "all" chart.
   */
  listing?: {
    listed: boolean;
    onToggle: () => void;
    busy: boolean;
  };
  narrow: boolean;
  labels: TimechartChartHeadingLabels;
}

export function TimechartChartHeading({
  title,
  kind,
  onBack,
  listing,
  narrow,
  labels,
}: TimechartChartHeadingProps): React.JSX.Element {
  const Icon = listing ? Target : CalendarRange;
  const twoLines = narrow && listing !== undefined;
  return (
    <div
      data-timechart-heading
      data-two-lines={twoLines || undefined}
      className={cn(
        "flex min-w-0 shrink-0 items-center gap-2.5",
        twoLines && "flex-wrap",
      )}
    >
      <button
        type="button"
        data-timechart-back
        aria-label={labels.backName}
        onClick={onBack}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border border-lumen-accent bg-lumen-accent-subtle pl-2 pr-3.5 font-semibold text-lumen-accent transition-colors hover:bg-lumen-accent hover:text-lumen-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent focus-visible:ring-offset-2 focus-visible:ring-offset-lumen-bg",
          narrow ? "h-11 text-[0.9375rem]" : "h-[36px] text-[15px]",
        )}
      >
        <ChevronLeft aria-hidden className="size-5" />
        <span>{labels.back}</span>
      </button>
      <div
        className={cn(
          "flex min-w-0 items-center gap-2.5",
          twoLines && "order-last basis-full",
        )}
      >
        <Icon
          aria-hidden
          className="size-4 shrink-0 text-lumen-briefing-kohaku"
        />
        <h2 className="min-w-0 truncate text-[0.9375rem] font-semibold text-lumen-text">
          {title}
        </h2>
        <span className="shrink-0 rounded-lumen-sm bg-lumen-bg-secondary px-1.5 text-xs text-lumen-text-secondary">
          {kind}
        </span>
      </div>
      {listing && (
        <Button
          size="sm"
          variant="ghost"
          onClick={listing.onToggle}
          busy={listing.busy}
          busyLabel={labels.listSaving}
          leadingIcon={
            listing.listed ? (
              <ListMinus size={14} aria-hidden />
            ) : (
              <ListPlus size={14} aria-hidden />
            )
          }
          className={cn("ml-auto shrink-0", narrow && "min-h-11")}
        >
          {listing.listed ? labels.listRemove : labels.listAdd}
        </Button>
      )}
    </div>
  );
}
