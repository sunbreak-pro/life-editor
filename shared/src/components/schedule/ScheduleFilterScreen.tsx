import { useId, type ReactNode } from "react";
import { Flag, Repeat } from "lucide-react";
import { BottomSheet } from "../BottomSheet";
import { Button } from "../Button";
import { cn } from "../cn";
import { Modal } from "../Modal";
import { SegmentedControl } from "../SegmentedControl";
import { SelectCheckboxMark } from "../SelectCheckbox";
import { CARD_BTN_TAP, FOCUS_RING } from "../styleTokens";
import type { ScheduleKindFilter } from "../../utils/scheduleGridFilter";
import { TagFilterPanel, type TagFilterPanelProps } from "./TagFilterPanel";

/*
 * Every filter of the Calendar on one screen (#3214): the kind, holidays,
 * repeats, tags and saved groups. The side column's row and the filter button
 * above the calendar both open it, a centred panel on Desktop and the whole
 * screen on a phone.
 *
 * It is not a draft: each press narrows the calendar and the day's list behind
 * it at once, as the controls did while they sat in the column. So there is
 * nothing to apply, and every way out is a plain close.
 *
 * Tags and groups are <TagFilterPanel> as it was, group saving included. Only
 * its own Clear and Close are off, because the foot here does both for every
 * filter.
 *
 * The two ticks mean "shown", not the toolbar's "hide": in a list of what is
 * shown, a pressed "hide" button would read backwards.
 *
 * Pure presentation (§3.1 / §6.4): copy arrives translated, every change is a
 * callback, lumen-* tokens only.
 */

/** The kind control: which layer the calendar and the list show (#3007). */
export interface ScheduleFilterKind {
  value: ScheduleKindFilter;
  tabs: { id: ScheduleKindFilter; label: string }[];
  onChange: (kind: ScheduleKindFilter) => void;
}

/** The filters beside the tags: their values, their counts and their writes. */
export interface ScheduleFilterConditions {
  kind: ScheduleFilterKind;
  holidaysShown: boolean;
  /** Holidays in the drawn period — what the tick shows or hides. */
  holidayCount: number;
  onToggleHolidays: () => void;
  repeatsShown: boolean;
  /** Repeat-generated rows in the drawn period. */
  repeatCount: number;
  onToggleRepeats: () => void;
  /** Rows the filters take off the period, all of them together. */
  hiddenCount: number;
  /** Something is filtered, so 「すべて表示」 has something to undo. */
  anyHidden: boolean;
  /** Puts every filter back, the tags included. */
  onShowAll: () => void;
}

export interface ScheduleFilterScreenLabels {
  /** The screen's heading and accessible name. */
  title: string;
  /** Desktop: the corner × and the foot's button. */
  close: string;
  /** Phone: the back arrow. */
  back: string;
  kindHeading: string;
  /** Accessible name of the kind control. */
  kindLabel: string;
  shownHeading: string;
  holidays: string;
  repeats: string;
  tagsHeading: string;
  /** Already-interpolated "N rows hidden in this period". */
  hidden: string;
  showAll: string;
}

export interface ScheduleFilterScreenProps {
  open: boolean;
  onClose: () => void;
  /** Centred panel when true, full screen when false. */
  wide: boolean;
  conditions: ScheduleFilterConditions;
  tagPanel: TagFilterPanelProps;
  labels: ScheduleFilterScreenLabels;
}

/* TagFilterPanel's own row, so the ticks of both sections line up. */
const CHECK_ROW = cn(
  "flex w-full items-center gap-2.5 rounded-lumen-md px-2 py-1.5 text-left text-sm text-lumen-text transition-colors hover:bg-lumen-hover max-md:min-h-11",
  FOCUS_RING,
);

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
      className={CHECK_ROW}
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

function Section({
  heading,
  children,
}: {
  heading: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <h3 id={id} className="text-xs font-semibold text-lumen-text-secondary">
        {heading}
      </h3>
      {children}
    </section>
  );
}

export function ScheduleFilterScreen({
  open,
  onClose,
  wide,
  conditions,
  tagPanel,
  labels,
}: ScheduleFilterScreenProps) {
  const { kind, hiddenCount, anyHidden } = conditions;

  const body = (
    // On a phone the frame's body is a flex column as tall as the screen;
    // filling it is what lets the foot sit at the bottom under a short list.
    <div className={cn("flex flex-col gap-5", !wide && "flex-1")}>
      {/* The foot is stuck over the end of this box, and the browser counts a
          row under it as already in view. The margin is the foot's height, so
          Tab never leaves the focus behind it (#3176). */}
      <div className="flex flex-col gap-5 [&_*]:scroll-mb-16">
        <Section heading={labels.kindHeading}>
          <SegmentedControl
            options={kind.tabs}
            value={kind.value}
            onChange={(id) => kind.onChange(id as ScheduleKindFilter)}
            label={labels.kindLabel}
            truncateLabels
          />
        </Section>
        <Section heading={labels.shownHeading}>
          <div className="flex flex-col gap-0.5">
            <CheckRow
              checked={conditions.holidaysShown}
              onToggle={conditions.onToggleHolidays}
              icon={<Flag className="size-[0.9375rem]" />}
              label={labels.holidays}
              count={conditions.holidayCount}
            />
            <CheckRow
              checked={conditions.repeatsShown}
              onToggle={conditions.onToggleRepeats}
              icon={<Repeat className="size-[0.9375rem]" />}
              label={labels.repeats}
              count={conditions.repeatCount}
            />
          </div>
        </Section>
        <Section heading={labels.tagsHeading}>
          <TagFilterPanel {...tagPanel} hideActions />
        </Section>
        {/* Kept mounted so the live region exists before it first speaks. */}
        <p
          aria-live="polite"
          data-filter-hidden-line=""
          className={
            hiddenCount > 0 ? "text-xs text-lumen-text-secondary" : "sr-only"
          }
        >
          {hiddenCount > 0 ? labels.hidden : ""}
        </p>
      </div>
      <div
        data-filter-screen-foot=""
        className="sticky bottom-0 mt-auto flex items-center justify-between gap-2 border-t border-lumen-border bg-lumen-bg pt-3"
      >
        <button
          type="button"
          // Not `disabled`: the press that empties the filters turns this
          // button off, and the browser would drop the focus to <body>.
          aria-disabled={!anyHidden || undefined}
          onClick={anyHidden ? conditions.onShowAll : undefined}
          className={cn(
            "min-h-9 rounded-lumen-sm px-2 text-sm font-medium transition-colors",
            CARD_BTN_TAP,
            anyHidden
              ? "text-lumen-accent hover:bg-lumen-hover"
              : "cursor-not-allowed text-lumen-text-tertiary",
            FOCUS_RING,
          )}
        >
          {labels.showAll}
        </button>
        {wide && <Button onClick={onClose}>{labels.close}</Button>}
      </div>
    </div>
  );

  return wide ? (
    <Modal
      open={open}
      onClose={onClose}
      title={labels.title}
      closeLabel={labels.close}
      maxWidth="30rem"
      fitViewport
    >
      {body}
    </Modal>
  ) : (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={labels.title}
      closeLabel={labels.back}
      fullScreen
    >
      {body}
    </BottomSheet>
  );
}
