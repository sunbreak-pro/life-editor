import { useId } from "react";
import { CalendarSearch, Repeat, Trash2 } from "lucide-react";
import { Button } from "./Button";
import { LoadErrorCard } from "./LoadErrorCard";
import { SkeletonList } from "./SkeletonList";

/*
 * The Settings "繰り返し" card (#3040) — every repeat definition, with its two
 * series-level actions on the row itself.
 *
 * This card is the one place the definitions are listed and managed since
 * #2990 (2026-12-13 decision). Nothing else competes for the row here, so the
 * actions sit in plain sight rather than behind a press that opens the
 * series.
 *
 * `onDelete` is optional and the host leaves it out on narrow: deleting a
 * whole series is not put under a fingertip-sized target there (#2569).
 *
 * Pure presentation (§3.1 / §6.4): rows arrive formatted and translated,
 * every action is a callback, lumen-* tokens only (§5).
 */

export type SettingsRepeatListStatus = "loading" | "error" | "ready";

/**
 * One repeat as the host builds it (web's buildRepeatRows). It lives beside
 * the card because the card is the only list that draws it (#3054).
 */
export interface RepeatListRow {
  id: string;
  title: string;
  /** Already-formatted start time (e.g. "7:00"); "" when the routine has none. */
  timeLabel: string;
  /** The end of that span; "" when the routine has none. */
  endTimeLabel: string;
  /** Already-translated frequency summary (e.g. "毎日" / "月・水・金"). */
  frequencyLabel: string;
  /**
   * The same frequency as a phrase of its own (e.g. "毎週日曜"): off a list,
   * a bare "日" does not say it is a weekday.
   */
  cycleLabel: string;
  /**
   * Already-formatted date of the next occurrence, or null when the routine
   * fires on no day.
   */
  nextLabel: string | null;
}

export type SettingsRepeatListRow = Pick<
  RepeatListRow,
  "id" | "title" | "frequencyLabel" | "nextLabel"
>;

export interface SettingsRepeatListLabels {
  heading: string;
  description: string;
  /** Accessible name of the loading skeleton. */
  loading: string;
  /** Shown when there are no repeats at all. */
  empty: string;
  /** Shown when the list could not be read. */
  loadFailed: string;
  retry: string;
  /** Stands in for the date when the repeat fires on no day. */
  never: string;
  /** The next occurrence's line, e.g.「次 10月11日（日）」. */
  next: (date: string) => string;
  showNext: string;
  delete: string;
  /** The delete button's label while its delete is running. */
  deleting: string;
}

export interface SettingsRepeatListProps {
  status: SettingsRepeatListStatus;
  rows: readonly SettingsRepeatListRow[];
  /** Go to the Schedule and open this repeat's next occurrence. */
  onShowNext: (id: string) => void;
  /** Delete the whole series. Omitted, the row offers no delete (narrow). */
  onDelete?: (id: string) => void;
  /** The rows whose delete is running — two deletes can overlap. */
  deletingIds?: ReadonlySet<string>;
  /** Omitted when retrying cannot help (no data service at all). */
  onRetry?: () => void;
  labels: SettingsRepeatListLabels;
}

const NONE_DELETING: ReadonlySet<string> = new Set();

export function SettingsRepeatList({
  status,
  rows,
  onShowNext,
  onDelete,
  deletingIds = NONE_DELETING,
  onRetry,
  labels,
}: SettingsRepeatListProps) {
  const baseId = useId();

  return (
    <div className="flex flex-col gap-4" data-section-id="schedule-repeats">
      <div className="flex flex-col gap-1">
        <h3 className="flex items-center gap-2 text-base font-semibold text-lumen-text">
          <Repeat size={16} className="text-lumen-text-secondary" />
          <span>{labels.heading}</span>
        </h3>
        <p className="text-sm text-lumen-text-secondary">
          {labels.description}
        </p>
      </div>

      {status === "loading" && (
        <SkeletonList
          rows={3}
          rowHeight={40}
          widths={["82%", "64%", "74%"]}
          label={labels.loading}
        />
      )}

      {status === "error" &&
        (onRetry ? (
          <LoadErrorCard
            message={labels.loadFailed}
            retryLabel={labels.retry}
            onRetry={onRetry}
          />
        ) : (
          <p role="alert" className="text-sm text-lumen-danger">
            {labels.loadFailed}
          </p>
        ))}

      {status === "ready" && rows.length === 0 && (
        <p className="rounded-md border border-lumen-border bg-lumen-bg-secondary px-4 py-6 text-center text-sm text-lumen-text-secondary">
          {labels.empty}
        </p>
      )}

      {status === "ready" && rows.length > 0 && (
        <ul role="list" className="flex flex-col divide-y divide-lumen-border">
          {rows.map((r, i) => {
            const titleId = `${baseId}-${i}`;
            return (
              <li
                key={r.id}
                data-repeat-id={r.id}
                className="flex min-w-0 items-center gap-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span
                    id={titleId}
                    className="truncate text-sm font-medium text-lumen-text"
                  >
                    {r.title}
                  </span>
                  {/* Wide: one line, where the date never shrinks and a long
                      frequency truncates first. Narrow (#3048): at 390px the
                      buttons leave that line too little width, and sharing it
                      cut even a two-day frequency to "日…". So it takes a
                      line of its own above the date and wraps there. */}
                  <span className="flex min-w-0 flex-col gap-0.5 text-xs text-lumen-text-secondary md:flex-row md:items-baseline md:gap-2">
                    <span className="min-w-0 break-words md:flex-1 md:truncate">
                      {r.frequencyLabel}
                    </span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums">
                      {r.nextLabel == null
                        ? labels.never
                        : labels.next(r.nextLabel)}
                    </span>
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {/* Disabled rather than missing: the line beside it says
                      why. */}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="max-md:min-h-11"
                    leadingIcon={<CalendarSearch aria-hidden size={14} />}
                    disabled={r.nextLabel == null}
                    aria-describedby={titleId}
                    onClick={() => onShowNext(r.id)}
                  >
                    {labels.showNext}
                  </Button>
                  {onDelete && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="max-md:min-h-11"
                      leadingIcon={
                        <Trash2
                          aria-hidden
                          size={14}
                          className="text-lumen-danger"
                        />
                      }
                      busy={deletingIds.has(r.id)}
                      busyLabel={labels.deleting}
                      aria-describedby={titleId}
                      onClick={() => onDelete(r.id)}
                    >
                      {labels.delete}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
