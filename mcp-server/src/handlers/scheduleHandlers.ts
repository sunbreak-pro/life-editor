import { randomUUID } from "node:crypto";
import { getSupabase } from "../supabase.js";
import {
  localToday,
  localDayUtcRange,
  assertDateKey,
  assertTimeOfDay,
} from "../utils/localDate.js";
import {
  allDayEndDate,
  eventEndDate,
  eventOverlaps,
  reachesDate,
  shiftEndDate,
  timedEndDate,
} from "../utils/eventSpan.js";
import {
  META_COLUMNS,
  bumpMeta,
  insertItem,
  softDeleteItem,
  updatePayload,
  type ItemsMetaRow,
} from "../utils/items.js";
import {
  deleteRoutine,
  detachRoutineFrom,
  isRoutineInTrash,
  trashLeftoverOccurrences,
} from "./routineHandlers.js";
import { CodedError, invalidArguments, notFoundError } from "../errorCodes.js";

/*
 * Schedule handlers — Supabase edition (briefing-loop Step 2 / Issue #256).
 *
 * Replaces the legacy single-table SQLite `schedule_items` access with the
 * unified 2-row model (0008): one `items_meta` row (role='event') + one
 * `events_payload` row per event. The conventions this file has to honour
 * (db-conventions §10) are the ones `utils/items.ts` already implements, so
 * the writes below go through those helpers rather than repeating them:
 *   - every write bumps `items_meta.updated_at` (the Cloud Sync LWW cursor;
 *     events_payload has no updated_at of its own) — §10.2
 *   - create = meta INSERT → payload INSERT with orphan recovery (meta
 *     hard-delete when the payload INSERT fails) — §10.5
 *   - delete = SOFT delete (items_meta.is_deleted; TrashView-restorable),
 *     mirroring SupabaseDataService.softDeleteScheduleItem — except for an
 *     occurrence of a repeating event, which needs a scope (#1669, see
 *     deleteScheduleItem)
 *   - `version` is a legacy column, intentionally NOT bumped (CLAUDE.md §3.3)
 *
 * Column-set deltas vs the legacy SQLite shape (0008 design decisions, see
 * shared/src/services/scheduleItemMapper.ts header): events have no
 * content / note_id / template_id / reminder_enabled / reminder_offset.
 */

interface EventsPayloadRow {
  item_id: string;
  start_at: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  is_all_day: boolean;
  done: boolean;
  completed_at: string | null;
  is_dismissed: boolean;
  memo: string | null;
  routine_item_id: string | null;
}

const PAYLOAD_COLUMNS =
  "item_id, start_at, end_date, start_time, end_time, is_all_day, done, " +
  "completed_at, is_dismissed, memo, routine_item_id";

function formatItem(meta: ItemsMetaRow, payload: EventsPayloadRow) {
  return {
    id: meta.id,
    date: payload.start_at,
    endDate: eventEndDate(payload),
    title: meta.title,
    startTime: payload.start_time,
    endTime: payload.end_time,
    completed: payload.done,
    completedAt: payload.completed_at,
    routineId: payload.routine_item_id,
    memo: payload.memo,
    isDismissed: payload.is_dismissed,
    isAllDay: payload.is_all_day,
    isDeleted: meta.is_deleted,
    deletedAt: meta.deleted_at,
    createdAt: meta.created_at,
    updatedAt: meta.updated_at,
  };
}

/**
 * In-app join of events_payload rows (already filtered) with their live
 * items_meta parents — same shape as SupabaseDataService.
 * fetchByPayloadFilter, without the pagination helpers (day/range MCP
 * queries stay far below the PostgREST page cap).
 */
async function fetchEvents(
  payloadFilter: (q: any) => any, // eslint-disable-line @typescript-eslint/no-explicit-any
  keep: (row: EventsPayloadRow) => boolean,
) {
  const { client } = await getSupabase();
  const { data: payloadRows, error: pErr } = await payloadFilter(
    client.from("events_payload").select(PAYLOAD_COLUMNS),
  ).order("start_time", { ascending: true, nullsFirst: false });
  if (pErr) throw new Error(`list events_payload: ${pErr.message}`);
  const payloads = ((payloadRows ?? []) as EventsPayloadRow[]).filter(keep);
  if (payloads.length === 0) return [];

  const { data: metaRows, error: mErr } = await client
    .from("items_meta")
    .select(META_COLUMNS)
    .eq("role", "event")
    .eq("is_deleted", false)
    .in(
      "id",
      payloads.map((p) => p.item_id),
    );
  if (mErr) throw new Error(`list items_meta: ${mErr.message}`);

  const metaById = new Map<string, ItemsMetaRow>();
  for (const m of (metaRows ?? []) as ItemsMetaRow[]) metaById.set(m.id, m);

  const out = [];
  for (const p of payloads) {
    const m = metaById.get(p.item_id);
    if (m) out.push(formatItem(m, p));
  }
  return out;
}

/**
 * Events the calendar shows on any day of [startDate, endDate] (#3181). One
 * that runs over several days comes back once, as it is stored.
 */
async function fetchEventsInPeriod(startDate: string, endDate: string) {
  return fetchEvents(
    (q) =>
      q
        .lte("start_at", endDate)
        .or(reachesDate(startDate))
        .eq("is_dismissed", false),
    (row) => eventOverlaps(row, startDate, endDate),
  );
}

interface ScheduledTodoRow {
  item_id: string;
  scheduled_at: string;
  scheduled_end_at: string | null;
  is_all_day: boolean;
  status: string | null;
}

/** Todos scheduled inside the given local-day window (timestamptz). */
async function fetchScheduledTodos(startDate: string, endDate: string) {
  const { client } = await getSupabase();
  const { startIso } = localDayUtcRange(startDate);
  const { endIso } = localDayUtcRange(endDate);
  const { data: todoRows, error: tErr } = await client
    .from("tasks_payload")
    .select("item_id, scheduled_at, scheduled_end_at, is_all_day, status")
    .not("scheduled_at", "is", null)
    .gte("scheduled_at", startIso)
    .lt("scheduled_at", endIso)
    .order("scheduled_at", { ascending: true });
  if (tErr) throw new Error(`list tasks_payload: ${tErr.message}`);
  const todos = (todoRows ?? []) as ScheduledTodoRow[];
  if (todos.length === 0) return [];

  const { data: metaRows, error: mErr } = await client
    .from("items_meta")
    .select("id, title")
    .eq("role", "task")
    .eq("is_deleted", false)
    .in(
      "id",
      todos.map((t) => t.item_id),
    );
  if (mErr) throw new Error(`list todo items_meta: ${mErr.message}`);
  const titleById = new Map<string, string>();
  for (const m of (metaRows ?? []) as { id: string; title: string }[])
    titleById.set(m.id, m.title);

  return todos
    .filter((t) => titleById.has(t.item_id))
    .map((t) => ({
      id: t.item_id,
      title: titleById.get(t.item_id) as string,
      scheduledAt: t.scheduled_at,
      scheduledEndAt: t.scheduled_end_at,
      isAllDay: t.is_all_day,
      status: t.status,
    }));
}

/** Fetch one live event (meta + payload) or throw a not-found error. */
async function getEvent(id: string) {
  const { client } = await getSupabase();
  const [{ data: meta, error: mErr }, { data: payload, error: pErr }] =
    await Promise.all([
      client
        .from("items_meta")
        .select(META_COLUMNS)
        .eq("id", id)
        .eq("role", "event")
        .maybeSingle(),
      client
        .from("events_payload")
        .select(PAYLOAD_COLUMNS)
        .eq("item_id", id)
        .maybeSingle(),
    ]);
  if (mErr) throw new Error(`get items_meta: ${mErr.message}`);
  if (pErr) throw new Error(`get events_payload: ${pErr.message}`);
  if (!meta || !payload) throw notFoundError(`Schedule item not found: ${id}`);
  return {
    meta: meta as unknown as ItemsMetaRow,
    payload: payload as unknown as EventsPayloadRow,
  };
}

/**
 * Reject the argument combinations that used to answer a different question
 * than the one asked (#702 ②).
 *
 * `start_date` alone fell through to the single-day branch and returned
 * TODAY: a caller who asked for "this week from Sunday" got one day back,
 * with nothing in the result saying so. `date` alongside a range was
 * likewise dropped without a word. Both look like success, which is the
 * worst way to be wrong.
 */
function assertScheduleWindow(args: {
  date?: string;
  start_date?: string;
  end_date?: string;
}): void {
  if (Boolean(args.start_date) !== Boolean(args.end_date)) {
    const given = args.start_date ? "start_date" : "end_date";
    const missing = args.start_date ? "end_date" : "start_date";
    throw invalidArguments(
      `${missing} is required when ${given} is given (use date on its own for a single day)`,
    );
  }
  if (args.date && args.start_date) {
    throw invalidArguments(
      "date and start_date/end_date are mutually exclusive (pass a single day or a range, not both)",
    );
  }
}

export async function listSchedule(args: {
  date?: string;
  start_date?: string;
  end_date?: string;
}) {
  assertScheduleWindow(args);

  if (args.start_date && args.end_date) {
    assertDateKey(args.start_date);
    assertDateKey(args.end_date);
    const [scheduleItems, scheduledTodos] = await Promise.all([
      fetchEventsInPeriod(args.start_date, args.end_date),
      fetchScheduledTodos(args.start_date, args.end_date),
    ]);
    return { scheduleItems, scheduledTodos };
  }

  const date = assertDateKey(args.date ?? localToday());
  const [scheduleItems, scheduledTodos] = await Promise.all([
    fetchEventsInPeriod(date, date),
    fetchScheduledTodos(date, date),
  ]);
  return { scheduleItems, scheduledTodos };
}

/**
 * The end date to store for an event that starts on `date`: null when it ends
 * on that same day, which is how a one-day event is written (#3181).
 */
function storedEndDate(date: string, endDate: string): string | null {
  if (endDate < date) {
    throw invalidArguments(
      `end_date ${endDate} is before the event's date ${date}`,
    );
  }
  return endDate === date ? null : endDate;
}

export async function createScheduleItem(args: {
  date: string;
  end_date?: string | null;
  title: string;
  start_time?: string;
  end_time?: string;
  is_all_day?: boolean;
  memo?: string;
}) {
  // #702 ②: the write path checked none of its own formats, so a typo in
  // `date` or a "9:00" instead of "09:00" surfaced as a raw Postgres parse
  // error naming a column the caller never mentioned.
  assertDateKey(args.date);
  const endDate =
    args.end_date == null
      ? null
      : storedEndDate(args.date, assertDateKey(args.end_date));

  // #702 ③: the times were `required` even for an all-day event, which then
  // threw them away — so a caller had to invent two values to be ignored.
  // They are required, and checked, exactly when they mean something.
  if (!args.is_all_day) {
    if (!args.start_time || !args.end_time) {
      throw invalidArguments(
        "start_time and end_time are required unless is_all_day is true",
      );
    }
    assertTimeOfDay(args.start_time, "start_time");
    assertTimeOfDay(args.end_time, "end_time");
  }

  const id = await insertScheduleItem(args, endDate);
  const { meta, payload } = await getEvent(id);
  return formatItem(meta, payload);
}

async function insertScheduleItem(
  args: Parameters<typeof createScheduleItem>[0],
  endDate: string | null,
): Promise<string> {
  const id = `si-${randomUUID()}`;

  await insertItem({
    id,
    role: "event",
    title: args.title,
    payloadTable: "events_payload",
    payload: {
      start_at: args.date,
      end_date: endDate,
      start_time: args.is_all_day ? null : args.start_time,
      end_time: args.is_all_day ? null : args.end_time,
      is_all_day: args.is_all_day ?? false,
      done: false,
      completed_at: null,
      is_dismissed: false,
      reminder_at: null,
      memo: args.memo ?? null,
      routine_item_id: null,
      source_date: null,
    },
  });
  return id;
}

/**
 * What an update does to `end_date`; undefined = leave the column alone.
 *
 * A move by `date` alone carries the last day along, as dragging the event
 * does in the app. Both columns go out in one UPDATE, so the table's CHECK
 * never sees a start past the end. Turned all-day, the event stays on the days
 * the calendar shows it on, which drops a last day hidden by an end at 0:00.
 * Given times again, one that ends at 0:00 gets that day back.
 *
 * An occurrence of a repeating event is refused before anything is written:
 * it stands for one day of its series, and the same CHECK would answer with a
 * raw constraint name.
 */
function endDateChange(
  args: UpdateScheduleArgs,
  current: EventsPayloadRow,
): string | null | undefined {
  if (args.end_date === undefined) {
    const currentEnd = eventEndDate(current);
    let end = currentEnd;
    if (args.is_all_day) {
      end = allDayEndDate(current);
    } else if (
      args.is_all_day === false &&
      current.is_all_day &&
      current.routine_item_id === null
    ) {
      end = timedEndDate({
        ...current,
        start_time: args.start_time ?? current.start_time,
        end_time: args.end_time ?? current.end_time,
      });
    }
    if (args.date !== undefined && current.start_at !== null && end !== null) {
      return shiftEndDate(end, current.start_at, args.date);
    }
    return end === currentEnd ? undefined : end;
  }
  if (args.end_date === null) return null;
  if (current.routine_item_id !== null) {
    throw invalidArguments(
      `${args.id} is one occurrence of a repeating event (routine ${current.routine_item_id}), which takes up one day and cannot have an end_date. Create a one-off event with create_schedule_item for a period instead.`,
    );
  }
  const date = args.date ?? current.start_at;
  if (date === null) {
    throw invalidArguments(
      `${args.id} has no date, so end_date needs date with it`,
    );
  }
  return storedEndDate(date, args.end_date);
}

interface UpdateScheduleArgs {
  id: string;
  title?: string;
  date?: string;
  end_date?: string | null;
  start_time?: string;
  end_time?: string;
  memo?: string;
  is_all_day?: boolean;
}

/** The `events_payload` columns an update writes, given the row as it is. */
function eventPayloadPatch(
  args: UpdateScheduleArgs,
  current: EventsPayloadRow,
): Record<string, unknown> {
  const payloadPatch: Record<string, unknown> = {};
  if (args.date !== undefined) payloadPatch.start_at = args.date;
  const endDate = endDateChange(args, current);
  if (endDate !== undefined) payloadPatch.end_date = endDate;
  if (args.start_time !== undefined) payloadPatch.start_time = args.start_time;
  if (args.end_time !== undefined) payloadPatch.end_time = args.end_time;
  if (args.memo !== undefined) payloadPatch.memo = args.memo;

  /*
   * #702 ③: is_all_day and the times used to move independently here, while
   * create_schedule_item nulled the times for an all-day event. Flipping an
   * event to all-day therefore left 09:00-09:15 sitting in the row, and
   * flipping one back left an event with no times at all — two shapes the
   * create path can never produce. Both directions now settle the times.
   */
  if (args.is_all_day !== undefined) {
    payloadPatch.is_all_day = args.is_all_day;
    if (args.is_all_day) {
      payloadPatch.start_time = null;
      payloadPatch.end_time = null;
    } else {
      const start = args.start_time ?? current.start_time;
      const end = args.end_time ?? current.end_time;
      if (!start || !end) {
        throw invalidArguments(
          "start_time and end_time are required when turning is_all_day off (this item has none stored)",
        );
      }
      payloadPatch.start_time = start;
      payloadPatch.end_time = end;
    }
  }
  return payloadPatch;
}

/** A second read and write settles one edit made in between; more is a fight. */
const UPDATE_ATTEMPTS = 2;

export async function updateScheduleItem(args: UpdateScheduleArgs) {
  // #702 ②: same formats as create_schedule_item, checked the same way —
  // and before the not-found round trip, since a malformed argument is
  // wrong whether or not the item exists.
  if (args.date !== undefined) assertDateKey(args.date);
  if (args.end_date != null) assertDateKey(args.end_date);
  if (args.start_time !== undefined)
    assertTimeOfDay(args.start_time, "start_time");
  if (args.end_time !== undefined) assertTimeOfDay(args.end_time, "end_time");

  const metaPatch: Record<string, unknown> = {};
  if (args.title !== undefined) metaPatch.title = args.title;

  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
    const { payload: current } = await getEvent(args.id); // not-found guard
    const payloadPatch = eventPayloadPatch(args, current);

    // §10.2: the updated_at bump is unconditional, even for a call that names
    // no field at all. `updatePayload` would treat "nothing to change" as a
    // no-op, so the field-less case goes straight to `bumpMeta` and keeps the
    // LWW cursor moving exactly as this tool always has.
    if (Object.keys(payloadPatch).length === 0) {
      await bumpMeta(args.id, "event", metaPatch);
    } else {
      // #3181: the two days are worked out from each other, so they are written
      // only over the days that were read. Otherwise an end date set in the app
      // in between is overwritten by one shifted from the days before it.
      const movesDays =
        "start_at" in payloadPatch || "end_date" in payloadPatch;
      const written = await updatePayload(
        "events_payload",
        args.id,
        "event",
        payloadPatch,
        metaPatch,
        movesDays
          ? { start_at: current.start_at, end_date: current.end_date }
          : undefined,
      );
      if (!written) continue;
    }

    const { meta, payload } = await getEvent(args.id);
    return formatItem(meta, payload);
  }
  throw new Error(
    `Event ${args.id} had its days changed somewhere else while this update was being written. ` +
      "Nothing was written. Read it again with list_schedule, then call " +
      "update_schedule_item with the days it should have now.",
  );
}

/**
 * Hide or unhide an event (#702 ③).
 *
 * Was two tools, `dismiss_schedule_item` / `undismiss_schedule_item`, over
 * this one line. Two names for one boolean means the caller picks the tool
 * from the state it thinks the item is in; one tool taking the value means
 * it states the state it wants. Renamed rather than aliased, per #419: an
 * old name kept beside the new one is a wrong instruction still on offer.
 */
export async function setScheduleDismissed(args: {
  id: string;
  dismissed: boolean;
}) {
  await getEvent(args.id);
  await updatePayload("events_payload", args.id, "event", {
    is_dismissed: args.dismissed,
  });

  const { meta, payload } = await getEvent(args.id);
  return formatItem(meta, payload);
}

export const REPEAT_SCOPES = ["this", "future", "all"] as const;
export type RepeatScope = (typeof REPEAT_SCOPES)[number];

/**
 * Delete an event — and, for an occurrence of a repeating event, only as far
 * as the caller chose (#1669).
 *
 * A one-off event is soft-deleted, as it always was. An occurrence is NOT:
 * the generator's "is this day already there?" check skips trashed rows, so a
 * soft-deleted occurrence is generated again the next time the app shows that
 * day (known-issue 017). The app therefore never deletes one plainly; its
 * scope dialog (`planRepeatScopeChoice`, run by web/src/schedule/
 * useRepeatMutations.ts) turns the three answers into three different writes,
 * and this handler performs the same three:
 *   - "this"   → dismiss the one occurrence (stays live, so nothing revives it;
 *                undone with set_schedule_dismissed)
 *   - "future" → trash the undone occurrences from its date on, detach the
 *                rest, trash the routine (`detachRoutineFrom`)
 *   - "all"    → trash the routine with every occurrence (`deleteRoutine`)
 *
 * The scope is REQUIRED for an occurrence and there is no default. The app
 * asks every time, and any default here would be the app's answer given
 * without asking — "this" quietly leaves the series running, "all" quietly
 * wipes a history. Rejecting sends the question back to the person instead.
 *
 * An occurrence whose routine is already in the trash is the exception
 * (#2961); see `deleteLeftoverOccurrence`.
 */
export async function deleteScheduleItem(args: {
  id: string;
  scope?: RepeatScope;
}) {
  const { payload } = await getEvent(args.id);
  const routineId = payload.routine_item_id;

  if (!routineId) {
    await softDeleteItem(args.id, "event");
    return { success: true, id: args.id, softDeleted: true };
  }

  if (await isRoutineInTrash(routineId)) {
    return deleteLeftoverOccurrence(
      args.id,
      routineId,
      payload.start_at,
      args.scope,
    );
  }

  switch (args.scope) {
    case "this":
      await updatePayload("events_payload", args.id, "event", {
        is_dismissed: true,
      });
      return {
        success: true,
        id: args.id,
        scope: "this",
        dismissed: true,
        routineId,
      };
    case "future": {
      const result = await detachRoutineFrom(routineId, payload.start_at ?? "");
      return {
        success: true,
        id: args.id,
        scope: "future",
        routineId,
        routineSoftDeleted: true,
        ...result,
      };
    }
    case "all": {
      const result = await deleteRoutine({ id: routineId });
      return {
        success: true,
        id: args.id,
        scope: "all",
        routineId,
        routineSoftDeleted: true,
        trashedOccurrenceIds: result.trashedOccurrenceIds,
      };
    }
    default:
      throw invalidArguments(
        `${args.id} is one occurrence of a repeating event (routine ${routineId}), so deleting it needs a scope. Ask the user which to delete, then call again with scope: "this" (only this day), "future" (this day and every later one) or "all" (the whole series).`,
      );
  }
}

/**
 * Delete an occurrence whose routine is already in the trash (#2961) — the
 * leftovers the routine's own trashing did not catch.
 *
 * The reasons the live paths exist do not hold here. Dismissing instead of
 * trashing protects the day from the generator, and a trashed routine
 * generates nothing; trashing the routine is already done. So every write is
 * a plain soft delete of occurrences (restorable with restore_item), and the
 * routine is never touched:
 *   - no scope / "this" → trash this occurrence only; no question to ask,
 *                         because there is no series left to keep or end
 *   - "future"          → trash the undone occurrences from its date on
 *   - "all"             → trash every live occurrence of the routine
 */
async function deleteLeftoverOccurrence(
  id: string,
  routineId: string,
  date: string | null,
  scope: RepeatScope | undefined,
) {
  let trashedOccurrenceIds: string[];
  switch (scope) {
    case undefined:
    case "this":
      await softDeleteItem(id, "event");
      trashedOccurrenceIds = [id];
      break;
    case "future":
      if (!date)
        throw new CodedError(
          "failed",
          `${id} has no date, so "future" has no day to count from. Use scope "this" for this occurrence or "all" for every one.`,
        );
      trashedOccurrenceIds = await trashLeftoverOccurrences(routineId, date);
      break;
    case "all":
      trashedOccurrenceIds = await trashLeftoverOccurrences(routineId);
      break;
    default:
      throw invalidArguments(
        `Unknown scope for ${id}: use "this", "future" or "all".`,
      );
  }
  return {
    success: true,
    id,
    ...(scope ? { scope } : {}),
    routineId,
    routineInTrash: true,
    trashedOccurrenceIds,
  };
}

/**
 * Mark an event done or not done (#702 ③).
 *
 * Was `toggle_schedule_complete`, which flipped whatever the row held. A
 * caller that means "mark this done" cannot predict the outcome without
 * first reading the current value, and calling it twice undoes the intent —
 * the tool was not idempotent (running it again changes the answer). Taking
 * the value instead makes the result knowable before the call. Renamed
 * rather than aliased, per #419.
 */
export async function setScheduleComplete(args: {
  id: string;
  completed: boolean;
}) {
  await getEvent(args.id);

  await updatePayload("events_payload", args.id, "event", {
    done: args.completed,
    completed_at: args.completed ? new Date().toISOString() : null,
  });

  const { meta, payload } = await getEvent(args.id);
  return formatItem(meta, payload);
}
