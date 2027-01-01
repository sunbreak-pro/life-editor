import { useState, type KeyboardEvent } from "react";
import { cn } from "../cn";
import { FIELD, FIELD_LABEL } from "../styleTokens";
import { daysBetweenKeys } from "../../utils/scheduleGridLayout";
import { laterEndDate } from "../../utils/scheduleSpan";

/*
 * The day an item is on, and for an event the day it ends on beside it (#3181).
 *
 * One part for the three places that ask: the phone's short add sheet, the
 * full add panel and the event editor. What may be entered is decided here, so
 * the three cannot come to differ: the end never comes before the start, and
 * with no end date of its own it follows the start around.
 *
 * Pure presentation (§3.1/§6.4): headings arrive translated, lumen-* tokens
 * only.
 */

/** One day with its heading over it. A flex item: the host owns the row. */
export function DateField({
  label,
  value,
  onChange,
  onBlur,
  onKeyDown,
  min,
  readOnly,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  onBlur: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  min?: string;
  readOnly?: boolean;
}) {
  return (
    /* `min-w-0` for the same reason the time pair carries it (#1036): a flex
       item is floored at its content's min-content width, and a native date
       input reports a box wide enough for "YYYY/MM/DD" plus its picker glyph.

       #1403: releasing the COLUMN was not enough on iOS. WebKit keeps a date
       input at its intrinsic width unless `appearance: none` is set — `w-full`
       is simply ignored — so the field kept painting past its shrunken column
       and under the control beside it. */
    <label className="flex min-w-0 flex-1 basis-32 flex-col gap-1.5">
      <span className={cn(FIELD_LABEL, "truncate")}>{label}</span>
      <input
        type="date"
        value={value}
        min={min}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        className={cn(FIELD, "min-w-0 appearance-none tabular-nums")}
      />
    </label>
  );
}

export interface DateSpanLabels {
  /** Heading of the first day, once there is a last one beside it. */
  startDate: string;
  /** Heading of the last day, given how many days there are (1 = one day). */
  endDate: (days: number) => string;
}

export interface DateSpanFieldsProps {
  date: string;
  /** Undefined for a one-day event: the field then shows `date`. */
  endDate: string | undefined;
  /**
   * Only the keys that moved. `endDate` is a day after `date`, or undefined
   * for "one day"; `date` is "" while it is being typed.
   */
  onChange: (next: { date?: string; endDate?: string }) => void;
  /** The first day was left blank; the host puts a day back. */
  onDateCleared: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  labels: DateSpanLabels;
  readOnly?: boolean;
}

export function DateSpanFields({
  date,
  endDate,
  onChange,
  onDateCleared,
  onKeyDown,
  labels,
  readOnly,
}: DateSpanFieldsProps) {
  // What stands in the end field while it has the focus. A year typed digit by
  // digit passes through 0002, 0020 and 0202, all before the start; correcting
  // each on the spot would make the field impossible to type in. The host
  // hears "one day" meanwhile, and the field shows that once it is left.
  const [typedEnd, setTypedEnd] = useState<string | null>(null);
  const last = laterEndDate(date, endDate) ?? date;
  const days = last === date ? 1 : daysBetweenKeys(date, last) + 1;

  return (
    /* Two equal columns while both hold a whole date, one under the other when
       they do not: at the large text size (22px) on a 360px phone half a row
       is narrower than its ten digits. The basis is the two columns and the
       gap, so a host's own row breaks around the pair and not through it. */
    <div className="flex min-w-0 grow basis-68 flex-wrap gap-2">
      <DateField
        label={labels.startDate}
        value={date}
        onChange={(next) => onChange({ date: next })}
        onBlur={() => {
          if (!date) onDateCleared();
          // Overtaken by the start, the old end is gone for good. Not before
          // the field is left: a day on the way to another one can overtake it.
          else if (endDate !== undefined && last === date)
            onChange({ endDate: undefined });
        }}
        onKeyDown={onKeyDown}
        readOnly={readOnly}
      />
      <DateField
        label={labels.endDate(days)}
        value={typedEnd ?? last}
        min={date}
        onChange={(next) => {
          setTypedEnd(next);
          onChange({ endDate: laterEndDate(date, next) });
        }}
        onBlur={() => setTypedEnd(null)}
        onKeyDown={onKeyDown}
        readOnly={readOnly}
      />
    </div>
  );
}
