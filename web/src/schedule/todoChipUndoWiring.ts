import {
  addDaysKey,
  localDateTimeToISO,
  todoScheduleSlot,
} from "@life-editor/shared";
import type {
  TodoCalendarDrop,
  TodoNode,
  TodoScheduleSlot,
  UpdateNodeOptions,
} from "@life-editor/shared";

/*
 * What each Schedule gesture writes onto a TodoNode, and whether that write is
 * undoable (#569).
 *
 * Extracted out of CalendarTab as pure functions for one reason: inside the
 * host these decisions were invisible to every test we can afford to run. The
 * calendar needs the whole Provider stack and a laid-out grid to render, and
 * jsdom has no layout at all, so the labels could be deleted or swapped
 * (place ↔ move) and all seven gates still went green. Here they are ordinary
 * inputs and outputs — see web/tests/todoChipUndoWiring.test.ts.
 *
 * The host keeps only the parts that are genuinely about the host: unwrapping
 * the synthetic chip id, finding the todo, and calling updateNode.
 */

/** A patch for `updateNode`, plus the options that decide its undo entry. */
export interface TodoChipWrite {
  patch: Partial<TodoNode>;
  /** Absent = a silent persist (no undo command). */
  options?: UpdateNodeOptions;
}

/**
 * A concrete day + window on the calendar. `isAllDay:false` rides along on
 * every timed placement: a block sitting in the time body is by definition not
 * an all-day one, and leaving the flag alone is what let a placed chip keep
 * rendering in the all-day lane.
 */
export function timedPlacement(
  dateKey: string,
  start: string,
  end: string,
): Partial<TodoNode> {
  return {
    scheduledAt: localDateTimeToISO(dateKey, start),
    scheduledEndAt: localDateTimeToISO(dateKey, end),
    isAllDay: false,
  };
}

/**
 * A day with no time (#2406): the creation panel's all-day check on the todo
 * tab. The shape "move to today" gives a day-less row and the all-day lane drop
 * writes —
 * the day at 00:00 plus the flag — so a todo made all-day here is the same row
 * as one staged there. `scheduledEndAt` is left out, as those two leave it.
 */
export function allDayPlacement(dateKey: string): Partial<TodoNode> {
  return {
    scheduledAt: localDateTimeToISO(dateKey, "00:00"),
    isAllDay: true,
  };
}

/**
 * What the detail panel's date and time row writes (#2401), in the shapes the
 * gestures above write: null is todoMoveOutWrite's day-less row, all-day the
 * day at 00:00, timed a day and a window. No undo options here: the row rides the
 * panel's one save press, which carries its own label.
 *
 * An end at or before the start is an overnight todo: its date alone changed,
 * or its start moved and the time field carried the end past midnight
 * (`allowOvernight`). It lands on the next day, or the slot would read it as
 * degenerate and turn the todo all-day (#562).
 */
export function todoScheduleWrite(
  slot: TodoScheduleSlot | null,
): Partial<TodoNode> {
  if (slot === null) return todoMoveOutWrite().patch;
  if (slot.isAllDay) return allDayPlacement(slot.date);
  const placed = timedPlacement(slot.date, slot.startTime, slot.endTime);
  return slot.endTime > slot.startTime
    ? placed
    : {
        ...placed,
        scheduledEndAt: localDateTimeToISO(
          addDaysKey(slot.date, 1),
          slot.endTime,
        ),
      };
}

/**
 * Grid drag of a todo chip (A-2 / #297). The grid routes "place" (an all-day
 * chip dragged into the time body — A-3 / #298) and "move" (a timed block
 * dragged elsewhere) through the SAME callback, but the undo toast has to tell
 * them apart. The todo's current shape is what separates them: only an all-day
 * candidate can be placed.
 *
 * A missing todo still produces a write — the host has already decided this id
 * is on the grid, and refusing here would silently drop the drag — it just
 * takes the "move" wording, the safer of the two to be wrong about (an
 * unplaced chip has no position to have moved from, so this case does not
 * arise in practice).
 */
export function todoChipMoveWrite(
  todo: TodoNode | undefined,
  dateISO: string,
  startISO: string,
  endISO: string,
): TodoChipWrite {
  return {
    patch: timedPlacement(dateISO, startISO, endISO),
    options: { undoLabel: todo?.isAllDay ? "todoChipPlace" : "todoChipMove" },
  };
}

/**
 * Bottom-handle drag (#297): only the end moves, and the grid hands over the
 * time alone — the day comes from the todo's own start. Returns null when there
 * is no usable start (an unscheduled todo, or a stored value that does not
 * parse): without a day there is nothing to anchor the new end to, and writing
 * one anyway would move the todo to an arbitrary date.
 */
export function todoChipResizeWrite(
  todo: TodoNode | undefined,
  endISO: string,
): TodoChipWrite | null {
  if (!todo?.scheduledAt) return null;
  const start = new Date(todo.scheduledAt);
  if (Number.isNaN(start.getTime())) return null;
  const dateKey = `${start.getFullYear()}-${String(
    start.getMonth() + 1,
  ).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  return {
    patch: { scheduledEndAt: localDateTimeToISO(dateKey, endISO) },
    options: { undoLabel: "todoChipResize" },
  };
}

/**
 * A timed chip dropped back onto the all-day lane (#562) — the reverse of
 * "place", and the same staging shape "Add to today" writes: the day at 00:00
 * plus the all-day flag. `scheduledEndAt` is deliberately left as it is, so the
 * next place rewrites both ends from a sane pair.
 */
export function todoChipAllDayWrite(dateISO: string): TodoChipWrite {
  return {
    patch: {
      scheduledAt: localDateTimeToISO(dateISO, "00:00"),
      isAllDay: true,
    },
    options: { undoLabel: "todoChipAllDay" },
  };
}

/**
 * A todo dragged from the side column's "その他" list onto the calendar (#1627).
 * A time slot places it exactly the way a grid drag does (same write, same
 * undo label logic); the all-day lane or a month cell gives it the day with no
 * time — the #562 all-day shape. Both are undoable: the row leaves the list it
 * was dragged from, so a mis-drop needs a way back that is not a hunt.
 */
export function todoCalendarDropWrite(
  todo: TodoNode | undefined,
  drop: TodoCalendarDrop,
): TodoChipWrite {
  return drop.startTime && drop.endTime
    ? todoChipMoveWrite(todo, drop.dateISO, drop.startTime, drop.endTime)
    : todoChipAllDayWrite(drop.dateISO);
}

/**
 * The #298 staging shape (A-3 — 案 c): the todo gets today with the time still
 * TBD, which surfaces it in today's list and as an all-day chip on the grid.
 * "Move to today" below writes it for a day-less or all-day row.
 */
export function todoAddCandidateWrite(todayKey: string): TodoChipWrite {
  return {
    patch: {
      scheduledAt: localDateTimeToISO(todayKey, "00:00"),
      isAllDay: true,
    },
    options: { undoLabel: "todoAddToToday" },
  };
}

/**
 * "その他の Todo", "move to today" (#1406). Since the list holds rows parked on
 * OTHER days as well as day-less ones, this is a date change, not a fresh
 * placement: a row that already carries a time keeps it and only the day moves
 * (the Issue's 「日付だけを変え、hour 以下はそのまま引き継ぐ」). A day-less row,
 * or an all-day one, takes the #298 staging shape — exactly what
 * todoAddCandidateWrite writes — so the two routes agree where they overlap.
 *
 * The end travels with the start by its LOCAL clock, not by the span's
 * length: an overnight 23:00–01:00 becomes 23:00 today and 01:00 today, which
 * todoScheduleSlot rescues into an all-day candidate (#562) rather than
 * drawing a block backwards. Rare enough to accept over a second write.
 */
export function todoMoveToTodayWrite(
  todo: TodoNode | undefined,
  todayKey: string,
): TodoChipWrite {
  const slot = todo ? todoScheduleSlot(todo) : null;
  if (!slot || slot.isAllDay) return todoAddCandidateWrite(todayKey);
  return {
    patch: timedPlacement(todayKey, slot.startTime, slot.endTime),
    options: { undoLabel: "todoAddToToday" },
  };
}

/**
 * A row taken off its day (#1406) — the reverse of the move above, written
 * today by the detail panel's cleared date (todoScheduleWrite). The row goes
 * back to having no day at all: a todo stores its time INSIDE `scheduledAt`,
 * so there is no way to keep "14:00" without also keeping a date, and sending
 * it to some other day would be inventing one (D-20260902-sched-1 queues the
 * alternative). `isAllDay` is cleared with it so the next placement starts
 * from a clean row. Undoable, as the move in is.
 */
export function todoMoveOutWrite(): TodoChipWrite {
  return {
    patch: {
      scheduledAt: undefined,
      scheduledEndAt: undefined,
      isAllDay: false,
    },
    options: { undoLabel: "todoRemoveFromToday" },
  };
}

/**
 * Creation panel, "place an existing todo" (#376) — the same result as a drag,
 * reached through a form, so it carries the same "place" label.
 *
 * Except when a note rides along: that attaches a separate link row this panel
 * has no un-write for, so an undo would move the todo back and leave the note
 * attached to it — a half-reversal made worse by the toast claiming the whole
 * thing was undone. With no note there is no second row and nothing to be left
 * behind, so the placement is undoable exactly as the drag is.
 *
 * #2406: `isAllDay` is the panel's all-day check, which the todo tab offers
 * now too. It places the todo on the day with no time (`allDayPlacement`).
 */
export function placeTodoWrite(
  dateKey: string,
  start: string,
  end: string,
  hasNote: boolean,
  isAllDay = false,
): TodoChipWrite {
  return {
    patch: isAllDay
      ? allDayPlacement(dateKey)
      : timedPlacement(dateKey, start, end),
    options: hasNote ? undefined : { undoLabel: "todoChipPlace" },
  };
}
