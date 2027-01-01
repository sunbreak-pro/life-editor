// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, it, expect } from "vitest";
import {
  eventToTodoBlock,
  todoToEventBlock,
  todoToEventPlacement,
  eventToTodoSlot,
  eventRestore,
  todoRestorePatch,
} from "../src/utils/itemConversion";
import { todoUpdatesToPatches } from "../src/services/todoMapper";
import { todosToCalendarChips } from "../src/utils/todoCalendarChips";
import type { TodoNode } from "../src/types/todoTree";
import type { ScheduleItem } from "../src/types/schedule";

/*
 * #625 — the decisions a host makes BEFORE calling the conversion. Pinned
 * here for the same reason as todoTrayDeleteGuard: CalendarTab / KanbanView
 * need the whole Provider stack plus real layout to render, so anything
 * decided inside them is invisible to every test we can afford to run.
 */

function event(over: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: "event-1",
    date: "2026-08-10",
    title: "Dentist",
    startTime: "10:00",
    endTime: "11:00",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  };
}

function todo(over: Partial<TodoNode> = {}): TodoNode {
  return {
    id: "task-1",
    type: "task",
    title: "Write the brief",
    parentId: null,
    order: 0,
    createdAt: "2026-08-01T00:00:00.000Z",
    ...over,
  };
}

describe("eventToTodoBlock (#625)", () => {
  it("passes a plain one-off event", () => {
    expect(eventToTodoBlock(event())).toBeNull();
  });

  // #2934: the host no longer stops here. It reads "routine" as "take the row
  // out of its series first" and asks this / following / all.
  it("names a routine-derived occurrence — a Todo has no repeat", () => {
    expect(eventToTodoBlock(event({ routineId: "routine-1" }))).toBe("routine");
  });
});

describe("todoToEventBlock (#625)", () => {
  it("passes a leaf todo", () => {
    const nodes = [todo(), todo({ id: "task-2" })];
    expect(todoToEventBlock(nodes, "task-1")).toBeNull();
  });

  it("blocks a todo with children, naming how many and which row", () => {
    const nodes = [
      todo(),
      todo({ id: "child-1", parentId: "task-1" }),
      todo({ id: "child-2", parentId: "task-1" }),
      // A grandchild counts too: the whole subtree keeps pointing at the row
      // whose role would change.
      todo({ id: "grand-1", parentId: "child-1" }),
    ];
    expect(todoToEventBlock(nodes, "task-1")).toEqual({
      kind: "children",
      childCount: 3,
      title: "Write the brief",
    });
  });

  it("treats an unknown id as unblocked", () => {
    expect(todoToEventBlock([todo()], "nope")).toBeNull();
  });
});

describe("todoToEventPlacement (#625)", () => {
  it("puts an unplaced todo on today, all day", () => {
    expect(todoToEventPlacement(todo(), "2026-08-11")).toEqual({
      date: "2026-08-11",
      startTime: "00:00",
      endTime: "00:00",
      isAllDay: true,
    });
  });

  it("keeps a placed todo's own slot, not today's", () => {
    // Built in LOCAL time on purpose: the chip the user sees is local, and the
    // placement has to be the SAME slot (routed through todosToCalendarChips).
    const start = new Date(2026, 7, 5, 14, 30);
    const end = new Date(2026, 7, 5, 15, 45);
    const placed = todo({
      scheduledAt: start.toISOString(),
      scheduledEndAt: end.toISOString(),
    });
    expect(todoToEventPlacement(placed, "2026-08-11")).toEqual({
      date: "2026-08-05",
      startTime: "14:30",
      endTime: "15:45",
      isAllDay: false,
    });
  });

  it("keeps an all-day chip all-day, on its own date", () => {
    const start = new Date(2026, 7, 5, 0, 0);
    const placed = todo({ scheduledAt: start.toISOString(), isAllDay: true });
    expect(todoToEventPlacement(placed, "2026-08-11")).toEqual({
      date: "2026-08-05",
      startTime: "00:00",
      endTime: "00:00",
      isAllDay: true,
    });
  });
});

/*
 * #739 (D-20260811-sched-1 = B) — the other direction keeps its slot too.
 *
 * The values are asserted by DRAWING the chip the converted Todo would produce
 * (todosToCalendarChips, the same function the calendar uses) rather than by
 * comparing ISO strings: the columns are UTC and the grid is local, so a raw
 * string comparison would pass in one timezone and fail in the next. What the
 * Issue actually promises is "the 8/20 10:00 event stays an 8/20 10:00 block".
 */
describe("eventToTodoSlot (#739)", () => {
  /** The chip the calendar would draw for a Todo carrying this slot. */
  const chipFor = (slot: ReturnType<typeof eventToTodoSlot>) =>
    todosToCalendarChips(
      [todo({ ...slot, title: "Dentist" })],
      "0000-01-01",
      "9999-12-31",
    )[0];

  it("lands a timed event on the same day and time", () => {
    const slot = eventToTodoSlot({
      date: "2026-08-20",
      startTime: "10:00",
      endTime: "11:30",
      isAllDay: false,
    });
    expect(slot.isAllDay).toBe(false);
    expect(chipFor(slot)).toMatchObject({
      date: "2026-08-20",
      startTime: "10:00",
      endTime: "11:30",
      isAllDay: false,
    });
  });

  it("keeps an all-day event all day, on its own date", () => {
    const slot = eventToTodoSlot({
      date: "2026-08-20",
      startTime: null,
      endTime: null,
      isAllDay: true,
    });
    expect(slot.isAllDay).toBe(true);
    // The flag alone would leave the Todo unplaced — it needs a day.
    expect(slot.scheduledAt).toBeDefined();
    expect(chipFor(slot)).toMatchObject({
      date: "2026-08-20",
      isAllDay: true,
    });
  });

  it("gives a missing end the chip's default block rather than a zero-length one", () => {
    const slot = eventToTodoSlot({
      date: "2026-08-20",
      startTime: "10:00",
      endTime: null,
      isAllDay: false,
    });
    expect(slot.scheduledEndAt).toBeUndefined();
    // A zero-length span is rescued into an ALL-DAY chip (#562), which would
    // move the item off the very time it was converted at.
    expect(chipFor(slot)).toMatchObject({
      date: "2026-08-20",
      startTime: "10:00",
      endTime: "11:00",
      isAllDay: false,
    });
  });

  it("drops an end that is not after the start, for the same reason", () => {
    const slot = eventToTodoSlot({
      date: "2026-08-20",
      startTime: "10:00",
      endTime: "10:00",
      isAllDay: false,
    });
    expect(slot.scheduledEndAt).toBeUndefined();
    expect(chipFor(slot)).toMatchObject({
      startTime: "10:00",
      isAllDay: false,
    });
  });

  it("keeps the first day of a timed event that runs over several (#3181)", () => {
    // 06:00 is a time on the last day; on the first it would end the block
    // before it starts.
    for (const endTime of ["06:00", "23:30"]) {
      const slot = eventToTodoSlot({
        date: "2026-08-20",
        startTime: "22:00",
        endTime,
        endDate: "2026-08-22",
        isAllDay: false,
      });
      expect(chipFor(slot)).toMatchObject({
        date: "2026-08-20",
        startTime: "22:00",
        endTime: "23:59",
        isAllDay: false,
      });
    }
  });

  it("keeps the first day of an all-day event that runs over several (#3181)", () => {
    const slot = eventToTodoSlot({
      date: "2026-08-20",
      startTime: null,
      endTime: null,
      endDate: "2026-08-22",
      isAllDay: true,
    });
    expect(slot.scheduledEndAt).toBeUndefined();
    expect(chipFor(slot)).toMatchObject({ date: "2026-08-20", isAllDay: true });
  });

  it("leaves a dateless event unplaced", () => {
    expect(
      eventToTodoSlot({
        date: null,
        startTime: "10:00",
        endTime: "11:00",
        isAllDay: false,
      }),
    ).toEqual({ isAllDay: false });
  });

  it("round-trips a placed Todo through both directions unchanged", () => {
    // The asymmetry #739 exists to close: Todo→Event kept the slot,
    // Event→Todo threw it away, so a there-and-back moved the item.
    const start = new Date(2026, 7, 20, 10, 0);
    const end = new Date(2026, 7, 20, 11, 30);
    const placed = todo({
      scheduledAt: start.toISOString(),
      scheduledEndAt: end.toISOString(),
    });
    const asEvent = todoToEventPlacement(placed, "2026-08-11");
    const backAsTodo = eventToTodoSlot({
      date: asEvent.date,
      startTime: asEvent.startTime,
      endTime: asEvent.endTime,
      isAllDay: asEvent.isAllDay,
    });
    expect(chipFor(backAsTodo)).toMatchObject({
      date: "2026-08-20",
      startTime: "10:00",
      endTime: "11:30",
      isAllDay: false,
    });
  });
});

describe("todoRestorePatch (#997)", () => {
  it("names every field an undo has to put back", () => {
    // A literal key set on purpose: adding a TodoNode field without deciding
    // whether an undo restores it turns this red, which is the only moment
    // anyone will think about it.
    expect(Object.keys(todoRestorePatch(todo())).sort()).toEqual([
      "chartOrder",
      "color",
      "icon",
      "isAllDay",
      "isExpanded",
      "order",
      "parentId",
      "priority",
      "reminderEnabled",
      "reminderOffset",
      "scheduledAt",
      "scheduledEndAt",
      "status",
      "timeMemo",
    ]);
  });

  it("keeps a null status null rather than promoting it", () => {
    // The mapper branches on key PRESENCE, so a present-but-undefined key
    // writes NULL (an exact restore) while an absent one leaves the column at
    // whatever the conversion defaulted it to.
    const patch = todoRestorePatch(todo({ status: undefined }));
    expect("status" in patch).toBe(true);
    expect(patch.status).toBeUndefined();
  });

  it("carries back the parent link the confirm dialog warned about", () => {
    expect(todoRestorePatch(todo({ parentId: "task-parent" })).parentId).toBe(
      "task-parent",
    );
  });

  it("writes back the place given by hand on the timechart, and NULL for a todo never arranged (#3251)", () => {
    // Through the mapper: the todo has no key at all when it was never
    // arranged, and the column still has to be written.
    const written = (before: TodoNode): unknown =>
      todoUpdatesToPatches(
        todoRestorePatch(before),
        "user-1",
        "2026-12-28T00:00:00.000Z",
      ).payloadPatch.chart_order;
    expect(written(todo({ chartOrder: 3 }))).toBe(3);
    expect(written(todo({ chartOrder: 0 }))).toBe(0);
    expect(written(todo())).toBeNull();
  });
});

describe("eventRestore (#997)", () => {
  it("hands back the event's own slot", () => {
    expect(
      eventRestore(
        event({ date: "2026-08-14", startTime: "13:15", endTime: "14:45" }),
      ).placement,
    ).toEqual({
      date: "2026-08-14",
      startTime: "13:15",
      endTime: "14:45",
      isAllDay: false,
    });
  });

  it("hands back the last day, and no key for a one-day event (#3181)", () => {
    expect(
      eventRestore(event({ date: "2026-08-14", endDate: "2026-08-16" }))
        .placement.endDate,
    ).toBe("2026-08-16");
    expect("endDate" in eventRestore(event()).placement).toBe(false);
  });

  it("recovers an end time the forward conversion threw away", () => {
    // An all-day event's chip slot carries no end at all (eventToTodoSlot
    // drops it deliberately), so re-deriving the placement from the converted
    // row could not put this back. Reading the snapshot can.
    const before = event({
      date: "2026-08-14",
      startTime: "09:00",
      endTime: "17:30",
      isAllDay: true,
    });
    const slot = eventToTodoSlot({
      date: before.date,
      startTime: before.startTime,
      endTime: before.endTime,
      isAllDay: true,
    });
    expect(slot.scheduledEndAt).toBeUndefined();
    expect(eventRestore(before).placement.endTime).toBe("17:30");
  });

  it("reports a dismissed event so the flag can go back", () => {
    expect(eventRestore(event({ isDismissed: true })).dismissed).toBe(true);
    expect(eventRestore(event()).dismissed).toBe(false);
  });
});
