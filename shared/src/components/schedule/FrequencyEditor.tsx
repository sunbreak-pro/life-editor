import { cn } from "../cn";
import { SegmentedControl } from "../SegmentedControl";
import type { FrequencyType, RoutineNode } from "../../types/routine";
import {
  FIELD,
  FIELD_LABEL,
  FOCUS_RING_ON_ACCENT,
  FOCUS_RING_TIGHT as CHIP_FOCUS,
} from "../styleTokens";

/*
 * FrequencyEditor (#185 Step 2) — the repeat-settings editor inside the Event
 * editor's repeat section (it was shared with the Routines-tab form until #408
 * retired that tab).
 * Edits one routine's frequency: type (daily | weekdays | interval) plus the
 * type-specific controls (weekday chips / interval + start-date), and the
 * series' end date for every type (#2082). Pure
 * presentation (§3.1 / §6.4): every edit is an onChange patch; labels arrive
 * already translated. lumen-* tokens only (§5).
 *
 * The Event-side difference rides one prop: `onSelectNone` prepends a "no
 * repeat" choice (value null = none active).
 *
 * 2026-07-25 (#352): the "group" frequency type and its group-chip picker are
 * gone — group management UI never shipped, so the type could be selected but
 * never resolved to a firing day (§5 決定3).
 */

/** The RoutineNode frequency subset this editor owns. */
export type FrequencyEditorValue = Pick<
  RoutineNode,
  | "frequencyType"
  | "frequencyDays"
  | "frequencyInterval"
  | "frequencyStartDate"
  | "frequencyEndDate"
>;

export interface FrequencyEditorLabels {
  frequency: string;
  frequencyDaily: string;
  frequencyWeekdays: string;
  frequencyInterval: string;
  /** "No repeat" choice; required when the host passes onSelectNone. */
  frequencyNone?: string;
  /** "N 日ごと" leading word. */
  intervalEvery: string;
  /** "日ごと" trailing word. */
  intervalDays: string;
  startDate: string;
  /** #2082: the series' last day. Optional — no end-date field without it. */
  endDate?: string;
  /** #2082: what an empty end date means ("no end"). */
  endDateHint?: string;
  /** #2082: accessible name of the button that clears the end date. */
  endDateClear?: string;
  /** Shown beside the frequency label while `pending` (#434). */
  converting?: string;
}

export interface FrequencyEditorProps {
  /** Current frequency; null = no repeat (only when onSelectNone is given). */
  value: FrequencyEditorValue | null;
  onChange: (patch: Partial<FrequencyEditorValue>) => void;
  /** When provided, a "no repeat" choice is offered first; selecting it calls
   *  this instead of onChange. Pair with labels.frequencyNone. */
  onSelectNone?: () => void;
  /** Already-translated weekday labels indexed 0 (Sun) – 6 (Sat) (§6.4). */
  weekdayLabels: string[];
  labels: FrequencyEditorLabels;
  /**
   * The host is still applying the last choice — an Event→Repeats conversion
   * in flight (#407's in-flight guard). Every control locks and the section
   * reads as busy, so the guard's "ignore this click" has a visible cause
   * instead of looking like a dead button (#434). Pair with labels.converting.
   */
  pending?: boolean;
  className?: string;
}

/** Sentinel id for the "no repeat" segment (not a FrequencyType). */
const NONE_ID = "none";

/*
 * #2427: the weekday chips' 44px on a phone. Seven real 44px boxes would break
 * the row at the default root (size-11 is rem: 7 x 49.5px + gaps > 343px), so
 * the chip keeps its 34px and a transparent ::after reaches 5px past each side.
 * The inset says -6px because ::after measures from the padding box, which the
 * 1px border leaves at 32px: 32 + 12 = 44. The 10px gap makes the pitch exactly
 * 44px, so neighbours' areas meet without overlapping. All px on purpose: rem
 * would drift with the font-size setting.
 */
const WEEKDAY_ROW_GAP = "gap-1.5 max-md:gap-[10px]";
const WEEKDAY_TAP_AREA =
  "max-md:relative max-md:after:absolute max-md:after:inset-[-6px] max-md:after:content-['']";

export function FrequencyEditor({
  value,
  onChange,
  onSelectNone,
  weekdayLabels,
  labels,
  pending = false,
  className,
}: FrequencyEditorProps) {
  const freqOptions = [
    ...(onSelectNone
      ? [{ id: NONE_ID, label: labels.frequencyNone ?? "" }]
      : []),
    { id: "daily", label: labels.frequencyDaily },
    { id: "weekdays", label: labels.frequencyWeekdays },
    { id: "interval", label: labels.frequencyInterval },
  ];

  const handleSelect = (id: string) => {
    if (pending) return;
    if (id === NONE_ID) onSelectNone?.();
    else onChange({ frequencyType: id as FrequencyType });
  };

  const toggleDay = (d: number) => {
    if (pending || !value) return;
    const has = value.frequencyDays.includes(d);
    const next = has
      ? value.frequencyDays.filter((x) => x !== d)
      : [...value.frequencyDays, d].sort((a, b) => a - b);
    onChange({ frequencyDays: next });
  };

  return (
    <div
      className={cn("flex flex-col gap-3.5", className)}
      aria-busy={pending || undefined}
    >
      {/* Frequency type */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className={FIELD_LABEL}>{labels.frequency}</span>
          {pending && labels.converting && (
            // role=status so the reason the controls locked is announced,
            // not just rendered (the lock is the whole point of #434).
            <span role="status" className="text-xs text-lumen-text-secondary">
              {labels.converting}
            </span>
          )}
        </div>
        {/*
         * singleLineLabels (#1517). #1343 added the flag for the Schedule
         * sidebar's three tabs and deliberately left this track out, on the
         * reading that en "Every N days" is long enough to want a wrap. What
         * the phone showed is that the wrap is not free: a flex track stretches
         * every segment to the tallest one, so ja「N日ごと」breaking into
         *「N日ご」+「と」took all FOUR segments to two rows (70×59 each) and the
         * control stopped reading as one row of choices.
         *
         * The flag is the same trade the sidebar took: labels refuse to break
         * and the TRACK gives instead. At 390px all four fit on one row, and
         * where they do not — the font-size slider at its top, a narrower
         * host — they fall into 2×2 with every label intact, which is the
         * layout #1517's DoD names as the acceptable alternative.
         */}
        <SegmentedControl
          options={freqOptions}
          value={value?.frequencyType ?? NONE_ID}
          onChange={handleSelect}
          label={labels.frequency}
          disabled={pending}
          singleLineLabels
        />
      </div>

      {/* Weekday chips */}
      {value?.frequencyType === "weekdays" && (
        <div className={cn("flex flex-wrap", WEEKDAY_ROW_GAP)}>
          {Array.from({ length: 7 }, (_, d) => {
            const active = value.frequencyDays.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={active}
                aria-label={weekdayLabels[d] ?? String(d)}
                aria-disabled={pending || undefined}
                onClick={pending ? undefined : () => toggleDay(d)}
                className={cn(
                  "flex size-[34px] items-center justify-center rounded-full border text-xs font-medium transition-colors",
                  WEEKDAY_TAP_AREA,
                  active ? FOCUS_RING_ON_ACCENT : CHIP_FOCUS,
                  pending && "cursor-not-allowed opacity-60",
                  active
                    ? "border-lumen-accent bg-lumen-accent text-lumen-on-accent"
                    : "border-lumen-border-strong text-lumen-text-secondary hover:bg-lumen-hover",
                )}
              >
                {weekdayLabels[d] ?? ""}
              </button>
            );
          })}
        </div>
      )}

      {/* Interval */}
      {value?.frequencyType === "interval" && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm text-lumen-text">
            <span>{labels.intervalEvery}</span>
            <input
              type="number"
              min={1}
              value={value.frequencyInterval ?? 1}
              onChange={(e) => {
                if (pending) return;
                onChange({
                  frequencyInterval: Math.max(1, Number(e.target.value) || 1),
                });
              }}
              aria-label={labels.frequencyInterval}
              // readOnly, not disabled: a disabled input drops keyboard focus
              // to <body> the moment the lock engages (same reason as the
              // segments above), and the lock is short-lived.
              readOnly={pending}
              aria-disabled={pending || undefined}
              className={cn(
                FIELD,
                "w-20 tabular-nums",
                pending && "cursor-not-allowed opacity-60",
              )}
            />
            <span>{labels.intervalDays}</span>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>{labels.startDate}</span>
            <input
              type="date"
              value={value.frequencyStartDate ?? ""}
              onChange={(e) => {
                if (pending) return;
                // #407: a date input emits "" while cleared / mid-edit. That
                // must never reach the host — an empty start date persists as
                // a frequency the fail-closed guard reads as "fires never",
                // and the reconcile wired to frequency edits (#352) would
                // sweep the series' future on the spot. A start date can be
                // replaced but not meaningfully unset, so drop the emission.
                if (e.target.value)
                  onChange({ frequencyStartDate: e.target.value });
              }}
              aria-label={labels.startDate}
              readOnly={pending}
              aria-disabled={pending || undefined}
              className={cn(
                FIELD,
                "tabular-nums",
                pending && "cursor-not-allowed opacity-60",
              )}
            />
          </label>
        </div>
      )}

      {/*
       * #2082: the series' last day, for every type. Unlike the start date
       * above, "unset" is a real answer here — no end — so clearing it is a
       * patch (null) rather than a dropped emission. A cleared or half-typed
       * input reports "", which lands as null too: at worst a moment of "no
       * end", which only ever ADDS days the next save would trim again.
       *
       * Inclusive: the day picked still fires. `min` keeps an interval series
       * from ending before it starts (it would fire on no day at all).
       */}
      {value && labels.endDate && (
        <div className="flex flex-col gap-1.5">
          <span className={FIELD_LABEL}>{labels.endDate}</span>
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={value.frequencyEndDate ?? ""}
              min={
                value.frequencyType === "interval"
                  ? (value.frequencyStartDate ?? undefined)
                  : undefined
              }
              onChange={(e) => {
                if (pending) return;
                onChange({ frequencyEndDate: e.target.value || null });
              }}
              aria-label={labels.endDate}
              readOnly={pending}
              aria-disabled={pending || undefined}
              className={cn(
                FIELD,
                "min-w-0 flex-1 tabular-nums",
                pending && "cursor-not-allowed opacity-60",
              )}
            />
            {value.frequencyEndDate && labels.endDateClear && (
              <button
                type="button"
                onClick={
                  pending
                    ? undefined
                    : () => onChange({ frequencyEndDate: null })
                }
                aria-disabled={pending || undefined}
                className={cn(
                  "shrink-0 rounded-lumen-md px-2 py-1 text-xs font-medium text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text max-md:min-h-11",
                  CHIP_FOCUS,
                  pending && "cursor-not-allowed opacity-60",
                )}
              >
                {labels.endDateClear}
              </button>
            )}
          </div>
          {!value.frequencyEndDate && labels.endDateHint && (
            <span className="text-xs text-lumen-text-secondary">
              {labels.endDateHint}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
