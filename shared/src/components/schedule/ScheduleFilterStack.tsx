import { ChevronRight, ListFilter, Plus } from "lucide-react";
import { cn } from "../cn";
import {
  CARD_BTN_TAP,
  FOCUS_RING,
  FOCUS_RING_ON_ACCENT,
} from "../styleTokens";

/*
 * The top of the Schedule's side column (#2990): the add button, then what the
 * calendar shows.
 *
 * #3214 folded the filters into one row. They were a run of ticks, chips and a
 * tag button, and pushed the day's list down the column. The row says what is
 * filtered and opens <ScheduleFilterScreen>, which carries every one of them.
 *
 * Pure presentation (§3.1 / §6.4): copy arrives translated, every change is a
 * callback, lumen-* tokens only.
 */

export interface ScheduleFilterStackLabels {
  /** The row's first line, and the start of its accessible name. */
  title: string;
  /** What is filtered right now, on the row's second line. */
  summary: string;
  /**
   * The row's accessible name: the title, then the same summary with its parts
   * joined for the ear. It has to start with `title` (label-in-name).
   */
  open: string;
  /** Already-interpolated "N rows hidden in this period". */
  hidden: string;
}

export interface ScheduleFilterStackProps {
  /**
   * The add button above the row. Left out where the host draws it somewhere
   * else: on a phone it is pinned to the drawer's bottom edge (#3214).
   */
  add?: { label: string; onAdd: () => void };
  onOpen: () => void;
  /** Filters that are on. 0 draws the row plain, with no badge. */
  activeCount: number;
  /** Rows the filters take off the period, all of them together. */
  hiddenCount: number;
  labels: ScheduleFilterStackLabels;
}

export function ScheduleFilterStack({
  add,
  onOpen,
  activeCount,
  hiddenCount,
  labels,
}: ScheduleFilterStackProps) {
  const on = activeCount > 0;
  return (
    <div
      data-schedule-filter-stack=""
      className="flex flex-col gap-3 border-b border-lumen-border pb-3.5"
    >
      {add && (
        <button
          type="button"
          onClick={add.onAdd}
          className={cn(
            "flex h-9 w-full items-center justify-center gap-1.5 rounded-lumen-md bg-lumen-accent text-sm font-medium text-lumen-on-accent transition-colors hover:bg-lumen-accent-hover",
            CARD_BTN_TAP,
            FOCUS_RING_ON_ACCENT,
          )}
        >
          <Plus aria-hidden className="size-4" />
          <span>{add.label}</span>
        </button>
      )}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={labels.open}
        onClick={onOpen}
        className={cn(
          "flex min-h-11 w-full items-center gap-2.5 rounded-lumen-md border px-2.5 py-1.5 text-left transition-colors hover:bg-lumen-hover max-md:min-h-12",
          on
            ? "border-lumen-accent bg-lumen-accent-subtle"
            : "border-lumen-border bg-lumen-bg",
          FOCUS_RING,
        )}
      >
        <ListFilter
          aria-hidden
          className="size-4 shrink-0 text-lumen-text-secondary"
        />
        {/* The title may wrap: at the column's 240px minimum it does not fit
            beside the badge. The summary is the part that can be any length,
            so it is the one that ends in "…". */}
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="text-sm font-medium text-lumen-text">
            {labels.title}
          </span>
          <span
            data-filter-summary=""
            className="truncate text-xs text-lumen-text-secondary"
          >
            {labels.summary}
          </span>
        </span>
        {on && (
          <span
            aria-hidden
            data-filter-row-count={activeCount}
            className="flex h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded-full bg-lumen-accent px-1 text-[0.6875rem] font-semibold leading-none text-lumen-on-accent tabular-nums"
          >
            {activeCount}
          </span>
        )}
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-lumen-text-tertiary"
        />
      </button>
      {/* Kept mounted so the live region exists before it first speaks; a
          region inserted together with its text is not announced. */}
      <p
        aria-live="polite"
        data-filter-hidden-line=""
        className={
          hiddenCount > 0
            ? "-mt-1 text-xs text-lumen-text-secondary"
            : "sr-only"
        }
      >
        {hiddenCount > 0 ? labels.hidden : ""}
      </p>
    </div>
  );
}
