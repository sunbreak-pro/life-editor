export interface ScheduleItem {
  id: string;
  date: string;
  title: string;
  startTime: string; // "HH:MM"
  endTime: string; // "HH:MM"
  /**
   * Last day of an event that runs over several days, inclusive (#3181).
   * `endTime` is then the time on THIS day. Absent for a one-day event — the
   * mapper never hands out a value on or before `date`.
   */
  endDate?: string;
  /**
   * Never set on an event. Declared so that a ScheduleDayRow, which does carry
   * it, is not assignable to ScheduleItem: a row cut for display must not
   * reach a store or a write that expects the event itself.
   */
  daySpan?: undefined;
  completed: boolean;
  completedAt: string | null;
  routineId: string | null;
  /** Generator origin day (events_payload.source_date). Differs from `date`
   *  when the user hand-moved a routine occurrence to another day — the
   *  generator's cleanup must treat such rows as user edits, never
   *  auto-delete them (#296). null / absent for manual events. */
  sourceDate?: string | null;
  templateId: string | null;
  memo: string | null;
  noteId: string | null;
  content: string | null;
  isDeleted?: boolean;
  deletedAt?: string | null;
  isDismissed?: boolean;
  isAllDay?: boolean;
  reminderEnabled?: boolean;
  /**
   * Minutes before `startTime` to notify (#1374). null / absent = no
   * reminder. Stored as an offset rather than an instant so it survives
   * the event being moved — see the scheduleItemMapper header.
   */
  reminderOffset?: number | null;
  createdAt: string;
  updatedAt: string;
}

/** Which part of a several-day event one ScheduleDayRow is. */
export interface ScheduleDaySpan {
  /** The event's own first day. */
  startDate: string;
  /** How many days the event is shown on. */
  days: number;
  /** Which of those days this row is, from 1 to `days`. */
  day: number;
}

/**
 * One day of a several-day event, for display only (#3181). `date`, the times
 * and `isAllDay` are this day's, not the event's. Several rows share one `id`,
 * so a write looks the event up by id and a list keys its rows by id and date.
 */
export interface ScheduleDayRow extends Omit<
  ScheduleItem,
  "endDate" | "daySpan"
> {
  endDate?: undefined;
  daySpan: ScheduleDaySpan;
}

/** What a calendar draws: a one-day event as it is, or one day of a longer one. */
export type ScheduleDisplayItem = ScheduleItem | ScheduleDayRow;
