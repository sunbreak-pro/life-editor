import type { ReactNode } from "react";
import { ChevronRight, Flag, ListFilter, Plus, Repeat } from "lucide-react";
import { cn } from "../cn";
import { SelectCheckboxMark } from "../SelectCheckbox";
import { FOCUS_RING_ON_ACCENT } from "../styleTokens";
import {
  StatusFilterChips,
  type StatusFilterChip,
} from "../materials/StatusFilterChips";

/*
 * The top of the Schedule's side column (#2990): the add button, then what the
 * calendar shows. It took over the toolbar's holiday / repeat toggles, the
 * group chips and the tag-filter button, so the toolbar keeps only the period
 * controls while the column is open.
 *
 * The two toggles are checkboxes here, not the toolbar's "hide" buttons: in a
 * list of what is shown, a tick that means "shown" reads straight, where a
 * pressed "hide" button would read backwards.
 *
 * Pure presentation (§3.1 / §6.4): copy arrives translated, every change is a
 * callback, lumen-* tokens only.
 */

export interface ScheduleFilterStackLabels {
  /** 「予定を追加」 */
  add: string;
  /** Accessible name of the section around the filters. */
  section: string;
  /** 「表示するもの」 */
  heading: string;
  /** Puts every filter back (kind, holidays, repeats, tags). */
  showAll: string;
  holidays: string;
  repeats: string;
  /** Accessible name of the group chips. */
  groups: string;
  /** The tag button's visible words. */
  tagFilter: string;
  /** The tag button's accessible name — carries the count while it is on. */
  tagFilterName: string;
  /** Already-interpolated "N rows hidden in this period". */
  hidden: string;
}

export interface ScheduleFilterStackProps {
  onAdd: () => void;
  holidaysShown: boolean;
  /** Holidays in the drawn period — what the toggle shows or hides. */
  holidayCount: number;
  onToggleHolidays: () => void;
  repeatsShown: boolean;
  /** Repeat-generated rows in the drawn period. */
  repeatCount: number;
  onToggleRepeats: () => void;
  /** Saved tag groups; the row is left out when there are none. */
  groupChips: StatusFilterChip[];
  activeGroupId: string | null;
  onSelectGroup: (id: string | null) => void;
  /** Tags narrowing the calendar (a group counts as the tags it holds). */
  tagCount: number;
  onOpenTagFilter: () => void;
  /** Rows the filters take off the period, all of them together. */
  hiddenCount: number;
  /** Something is hidden, so 「すべて表示」 has something to undo. */
  anyHidden: boolean;
  onShowAll: () => void;
  labels: ScheduleFilterStackLabels;
}

/*
 * #1832 / rules/frontend.md §Gotchas: a phone gets the 2.75rem floor on every
 * labelled control here, behind `max-md:` so the Desktop column keeps the
 * prototype's sizes.
 */
const ROW =
  "flex w-full min-h-8 items-center gap-2 rounded-lumen-sm px-0.5 py-1 text-left text-sm text-lumen-text transition-colors hover:bg-lumen-hover max-md:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent";

function CheckRow({
  checked,
  onToggle,
  icon,
  label,
  count,
}: {
  checked: boolean;
  onToggle: () => void;
  icon: ReactNode;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className={ROW}
    >
      <SelectCheckboxMark checked={checked} />
      <span aria-hidden className="flex text-lumen-text-secondary">
        {icon}
      </span>
      <span className="min-w-0 flex-1">{label}</span>
      <span className="text-xs tabular-nums text-lumen-text-tertiary">
        {count}
      </span>
    </button>
  );
}

export function ScheduleFilterStack({
  onAdd,
  holidaysShown,
  holidayCount,
  onToggleHolidays,
  repeatsShown,
  repeatCount,
  onToggleRepeats,
  groupChips,
  activeGroupId,
  onSelectGroup,
  tagCount,
  onOpenTagFilter,
  hiddenCount,
  anyHidden,
  onShowAll,
  labels,
}: ScheduleFilterStackProps) {
  const tagsOn = tagCount > 0;
  return (
    <div
      data-schedule-filter-stack=""
      className="flex flex-col gap-3 border-b border-lumen-border pb-3.5"
    >
      <button
        type="button"
        onClick={onAdd}
        className={cn(
          "flex h-9 w-full items-center justify-center gap-1.5 rounded-lumen-md bg-lumen-accent text-sm font-medium text-lumen-on-accent transition-colors hover:bg-lumen-accent-hover max-md:min-h-11",
          FOCUS_RING_ON_ACCENT,
        )}
      >
        <Plus aria-hidden className="size-4" />
        <span>{labels.add}</span>
      </button>
      <section aria-label={labels.section} className="flex flex-col gap-2">
        <div className="flex min-h-6 items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-lumen-text-secondary">
            {labels.heading}
          </h3>
          {anyHidden && (
            // A text link beside the heading, as the lens row draws it. On a
            // phone it grows the heading row to the floor rather than reaching
            // out with an ::after, because the holiday tick sits right below.
            <button
              type="button"
              onClick={onShowAll}
              className="rounded-lumen-sm text-xs font-medium text-lumen-accent underline-offset-2 hover:underline max-md:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
            >
              {labels.showAll}
            </button>
          )}
        </div>
        <CheckRow
          checked={holidaysShown}
          onToggle={onToggleHolidays}
          icon={<Flag className="size-[0.9375rem]" />}
          label={labels.holidays}
          count={holidayCount}
        />
        <CheckRow
          checked={repeatsShown}
          onToggle={onToggleRepeats}
          icon={<Repeat className="size-[0.9375rem]" />}
          label={labels.repeats}
          count={repeatCount}
        />
        {groupChips.length > 0 && (
          <StatusFilterChips
            chips={groupChips}
            value={activeGroupId}
            onChange={onSelectGroup}
            label={labels.groups}
            size="sm"
          />
        )}
        <button
          type="button"
          aria-label={labels.tagFilterName}
          aria-haspopup="dialog"
          onClick={onOpenTagFilter}
          className={cn(
            "flex w-full min-h-8 items-center gap-2 rounded-lumen-md border px-2.5 py-1 text-sm transition-colors max-md:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
            tagsOn
              ? "border-lumen-accent bg-lumen-accent-subtle text-lumen-accent"
              : "border-lumen-border-strong text-lumen-text hover:bg-lumen-hover",
          )}
        >
          <ListFilter aria-hidden className="size-[0.9375rem] shrink-0" />
          <span className="min-w-0 flex-1 text-left">{labels.tagFilter}</span>
          {tagsOn && (
            <span
              aria-hidden
              data-tag-filter-count={tagCount}
              className="flex h-4 min-w-4 items-center justify-center rounded-full bg-lumen-accent px-1 text-[0.625rem] font-semibold leading-none text-lumen-on-accent tabular-nums"
            >
              {tagCount}
            </span>
          )}
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 text-lumen-text-tertiary"
          />
        </button>
        {/* Kept mounted so the live region exists before it first speaks; a
            region inserted together with its text is not announced. */}
        <p
          aria-live="polite"
          data-filter-hidden-line=""
          className={
            hiddenCount > 0 ? "text-xs text-lumen-text-secondary" : "sr-only"
          }
        >
          {hiddenCount > 0 ? labels.hidden : ""}
        </p>
      </section>
    </div>
  );
}
