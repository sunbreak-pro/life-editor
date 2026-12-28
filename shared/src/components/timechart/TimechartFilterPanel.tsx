import { cn } from "../cn";
import { SegmentedControl } from "../SegmentedControl";
import { CARD_BTN_TAP, FOCUS_RING, WRAP_BTN_TAP } from "../styleTokens";
import {
  TIMECHART_GOAL_SORTS,
  type TimechartBarState,
  type TimechartGoalSort,
} from "./buildTimechartRows";
import {
  DEFAULT_TIMECHART_FILTER,
  TIMECHART_KINDS,
  timechartFilterCount,
  type TimechartFilter,
  type TimechartKind,
} from "./timechartFilter";
import {
  TIMECHART_BAR_LOOK,
  TIMECHART_BAR_STATES,
  TIMECHART_MARK_LOOK,
} from "./timechartLook";

/*
 * The timechart's side panel while nothing is picked (#3068): how to read the
 * bars, how the goals are ordered (#3005), then what is drawn — the kinds,
 * the achieved and done ones, the tags. The order is not a filter: it hides
 * nothing, so the reset and the button's count leave it alone.
 * Desktop puts it in the shell's right panel, a phone in the drawer the
 * filter button opens; the same body in both, as the prototype draws it.
 *
 * Pure presentation (§6.4): the host holds the filter and hands every string.
 */

export interface TimechartFilterPanelLabels {
  legendHeading: string;
  legend: Readonly<Record<TimechartBarState, string>> & { mark: string };
  /** "並べ替え" — the goal order's heading and its control's name. */
  sortHeading: string;
  sorts: Readonly<Record<TimechartGoalSort, string>>;
  filterHeading: string;
  kinds: Readonly<Record<TimechartKind, string>>;
  showDone: string;
  tagsHeading: string;
  /** Tags go on todos; a goal stays when one of its todos carries one. */
  tagsHint: string;
  tagsLoading: string;
  noTags: string;
  clearTags: string;
  /** Turns every filter off. */
  reset: string;
  /** The chart could not be read, so there is nothing to filter yet. */
  unavailable: string;
}

export interface TimechartFilterTag {
  id: string;
  name: string;
  /** The tag's own colour, drawn as a dot beside its name. */
  color?: string | null;
}

export interface TimechartFilterPanelProps {
  filter: TimechartFilter;
  onChange: (filter: TimechartFilter) => void;
  sort: TimechartGoalSort;
  onSortChange: (sort: TimechartGoalSort) => void;
  tags: readonly TimechartFilterTag[];
  /** No tag list has arrived yet. */
  tagsLoading?: boolean;
  /** The chart's read failed and nothing was ever drawn. */
  unavailable?: boolean;
  labels: TimechartFilterPanelLabels;
}

const HEADING = "text-xs font-semibold text-lumen-text-secondary";

/** The word beside a heading that takes its section's filters off. */
const CLEAR_BTN = `rounded-lumen-sm px-1.5 py-0.5 text-xs font-medium text-lumen-accent hover:bg-lumen-hover ${FOCUS_RING} ${CARD_BTN_TAP}`;

export function TimechartFilterPanel({
  filter,
  onChange,
  sort,
  onSortChange,
  tags,
  tagsLoading = false,
  unavailable = false,
  labels,
}: TimechartFilterPanelProps): React.JSX.Element {
  const toggleKind = (kind: TimechartKind): void => {
    const on = filter.kinds.includes(kind);
    onChange({
      ...filter,
      // Kept in the fixed order, so two filters with the same kinds compare.
      kinds: TIMECHART_KINDS.filter((k) =>
        k === kind ? !on : filter.kinds.includes(k),
      ),
    });
  };
  const toggleTag = (tagId: string): void => {
    const on = filter.tagIds.includes(tagId);
    onChange({
      ...filter,
      tagIds: on
        ? filter.tagIds.filter((id) => id !== tagId)
        : [...filter.tagIds, tagId],
    });
  };
  const active = timechartFilterCount(filter) > 0;

  return (
    <div data-timechart-filter-panel className="flex flex-col gap-5">
      <section
        aria-label={labels.legendHeading}
        className="flex flex-col gap-2"
      >
        <h3 className={HEADING}>{labels.legendHeading}</h3>
        <TimechartLegendList labels={labels.legend} />
      </section>

      <section aria-label={labels.sortHeading} className="flex flex-col gap-2">
        <h3 className={HEADING}>{labels.sortHeading}</h3>
        <SegmentedControl
          options={TIMECHART_GOAL_SORTS.map((id) => ({
            id,
            label: labels.sorts[id],
          }))}
          value={sort}
          onChange={(id) => onSortChange(id as TimechartGoalSort)}
          label={labels.sortHeading}
          singleLineLabels
        />
      </section>

      <section
        aria-label={labels.filterHeading}
        className="flex flex-col gap-1"
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className={HEADING}>{labels.filterHeading}</h3>
          {active && (
            <button
              type="button"
              onClick={() => onChange(DEFAULT_TIMECHART_FILTER)}
              className={CLEAR_BTN}
            >
              {labels.reset}
            </button>
          )}
        </div>
        {unavailable && (
          <p className="text-xs text-lumen-text-secondary">
            {labels.unavailable}
          </p>
        )}
        {TIMECHART_KINDS.map((kind) => (
          <FilterCheck
            key={kind}
            checked={filter.kinds.includes(kind)}
            onChange={() => toggleKind(kind)}
            label={labels.kinds[kind]}
          />
        ))}
        <FilterCheck
          checked={filter.showDone}
          onChange={() => onChange({ ...filter, showDone: !filter.showDone })}
          label={labels.showDone}
        />
      </section>

      <section aria-label={labels.tagsHeading} className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className={HEADING}>{labels.tagsHeading}</h3>
          {filter.tagIds.length > 0 && (
            <button
              type="button"
              onClick={() => onChange({ ...filter, tagIds: [] })}
              className={CLEAR_BTN}
            >
              {labels.clearTags}
            </button>
          )}
        </div>
        {tagsLoading ? (
          <div role="status" aria-busy="true" aria-label={labels.tagsLoading}>
            <div aria-hidden className="flex flex-wrap gap-1.5">
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="block h-7 w-16 animate-pulse rounded-full bg-lumen-bg-secondary"
                />
              ))}
            </div>
          </div>
        ) : tags.length === 0 ? (
          <p className="text-xs text-lumen-text-secondary">{labels.noTags}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const on = filter.tagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleTag(tag.id)}
                  className={cn(
                    "inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs text-lumen-text transition-colors hover:bg-lumen-hover",
                    // A tag's name can be any length, so it may wrap.
                    WRAP_BTN_TAP,
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                    on
                      ? "border-lumen-accent bg-lumen-accent-subtle font-semibold"
                      : "border-lumen-border bg-lumen-bg",
                  )}
                >
                  {tag.color && (
                    <span
                      aria-hidden
                      className="block size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                  )}
                  {tag.name}
                </button>
              );
            })}
          </div>
        )}
        <p className="text-xs leading-relaxed text-lumen-text-tertiary">
          {labels.tagsHint}
        </p>
      </section>
    </div>
  );
}

function FilterCheck({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}): React.JSX.Element {
  return (
    <label className="flex min-h-7 cursor-pointer items-center gap-2 text-sm text-lumen-text max-md:min-h-11">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="size-4 shrink-0 accent-lumen-accent"
      />
      <span>{label}</span>
    </label>
  );
}

/** The four bars and the ◆, one per line. */
export function TimechartLegendList({
  labels,
  inline = false,
}: {
  labels: Readonly<Record<TimechartBarState, string>> & { mark: string };
  /** On one wrapping line, as above the chart. */
  inline?: boolean;
}): React.JSX.Element {
  return (
    <ul
      data-timechart-legend
      className={cn(
        "text-xs text-lumen-text-secondary",
        inline
          ? "flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1"
          : "flex flex-col gap-2",
      )}
    >
      {TIMECHART_BAR_STATES.map((state) => (
        <li key={state} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={cn(
              "relative inline-block h-2.5 w-6 shrink-0 overflow-hidden rounded-[3px]",
              TIMECHART_BAR_LOOK[state].box,
            )}
          >
            {TIMECHART_BAR_LOOK[state].fill && (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 w-1/2",
                  TIMECHART_BAR_LOOK[state].fill,
                )}
              />
            )}
          </span>
          {labels[state]}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span
          aria-hidden
          className={cn(
            "inline-block size-2.5 shrink-0 rotate-45 rounded-[2px]",
            // In the column, centred under the bars' 1.5rem swatches.
            !inline && "mx-[0.4375rem]",
            TIMECHART_MARK_LOOK.scheduled,
          )}
        />
        {labels.mark}
      </li>
    </ul>
  );
}
