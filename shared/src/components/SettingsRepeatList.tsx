import { useId } from "react";
import { CalendarSearch, Repeat, Trash2 } from "lucide-react";
import { Button } from "./Button";
import { LoadErrorCard } from "./LoadErrorCard";
import { SkeletonList } from "./SkeletonList";
import type { RepeatListRow } from "./schedule/RepeatListPanel";

/*
 * The Settings "繰り返し" card (#3040) — every repeat definition, with its two
 * series-level actions on the row itself.
 *
 * The Schedule's sidebar tab (RepeatListPanel) keeps those actions in the
 * row's panel, because there the row press is already taken by "open the
 * series". Here nothing else competes for the row, and the card is where the
 * definitions are managed once the sidebar tab goes (2026-12-13 decision), so
 * the actions sit in plain sight.
 *
 * `onDelete` is optional and the host leaves it out on narrow: deleting a
 * whole series is not put under a fingertip-sized target there (#2569).
 *
 * Pure presentation (§3.1 / §6.4): rows arrive formatted and translated,
 * every action is a callback, lumen-* tokens only (§5).
 */

export type SettingsRepeatListStatus = "loading" | "error" | "ready";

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
  /** The row whose delete is running. */
  deletingId?: string | null;
  /** Omitted when retrying cannot help (no data service at all). */
  onRetry?: () => void;
  labels: SettingsRepeatListLabels;
}

export function SettingsRepeatList({
  status,
  rows,
  onShowNext,
  onDelete,
  deletingId = null,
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
                  {/* The date never shrinks: a long frequency truncates
                      first, so the next date stays readable at 390px. */}
                  <span className="flex min-w-0 items-baseline gap-2 text-xs text-lumen-text-secondary">
                    <span className="min-w-0 flex-1 truncate">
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
                  {/* Disabled rather than missing, as in the Schedule's
                      repeat panel: the line beside it says why. */}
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
                      busy={deletingId === r.id}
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
