import {
  frequencyLabel,
  nextRoutineOccurrence,
  type FrequencyLabelCopy,
  type RepeatListRow,
  type RoutineNode,
} from "@life-editor/shared";
import { formatRepeatCycle } from "./scheduleCopy";

/*
 * The repeat list's rows, as one pure function (#3040). Two hosts draw them:
 * the Schedule's sidebar tab (useScheduleRepeats) and the Settings "繰り返し"
 * card (useSettingsRepeats), which sits outside RoutineProvider and reads the
 * routines itself. One builder keeps the two lists from spelling a frequency
 * or a next date differently.
 *
 * Not filtered on purpose: the list exists to reach routines the calendar
 * cannot show — an interval starting next month, archived / hidden ones, and
 * the malformed ones that fire on no day at all (#407). Sorted by `order`,
 * the ordering the retired Routines tab used.
 */

export interface RepeatRowCopy {
  freq: FrequencyLabelCopy;
  weekdayLabels: string[];
  /** Formats the next occurrence's date key for the row. */
  formatFullDay: (key: string) => string;
  /** Stands in for a blank title. */
  untitled: string;
  /** Wraps a weekday list into the panel's phrase (「毎週{{days}}曜」). */
  weekly: (days: string) => string;
}

export function buildRepeatRows(
  routines: readonly RoutineNode[],
  listDate: string,
  copy: RepeatRowCopy,
): RepeatListRow[] {
  return routines
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((r) => {
      const next = nextRoutineOccurrence(r, listDate);
      return {
        id: r.id,
        title: r.title || copy.untitled,
        timeLabel: r.startTime ?? "",
        endTimeLabel: r.endTime ?? "",
        frequencyLabel: frequencyLabel(r, copy.freq, copy.weekdayLabels),
        cycleLabel: formatRepeatCycle(
          r,
          copy.freq,
          copy.weekdayLabels,
          copy.weekly,
        ),
        nextLabel: next ? copy.formatFullDay(next) : null,
      };
    });
}
