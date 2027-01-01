import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  localDateTimeToISO,
  REMINDER_DEFAULT_MINUTES_STORAGE_KEY,
  type DataService,
  type RoutineNode,
  type TodoNode,
} from "@life-editor/shared";
import { makeNote, makeTodo, stubDataService } from "./helpers";
import {
  briefingReads,
  createBriefingHarness,
  mockOf,
  scheduleItem,
  type BriefingReadSeed,
} from "./helpers/briefingHarness";
import { useBriefingData } from "../src/briefing/hooks/useBriefingData";

/*
 * Briefing's data layer, WRITE half (#892).
 *
 * Briefing mounts none of the Schedule / TodoTree providers, so every write
 * the paper makes is spelled out in this hook: the optimistic list update, the
 * rollback, the undo command, the ordering between a create and the note it
 * carries. The providers' own suites cover none of it, and the screen-level
 * Briefing suites stop at "which DataService method did the button call" —
 * which is the half that fails loudly. What is pinned here is the half that
 * fails quietly: a rollback that never happens leaves the screen showing a
 * status the database does not have.
 *
 * The undo commands are read off the harness rather than a live stack, so an
 * assertion can say what the command DOES, not merely that one was filed.
 */

const TODAY = "2026-08-15";

/**
 * A routine that fires every day, so the pre-anchor fill (#1768) has days to
 * materialise. The planner only needs to know a routine COULD be read; the
 * generator is what reads the template out of it.
 */
const DAILY_ROUTINE: RoutineNode = {
  id: "r1",
  title: "Morning stretch",
  startTime: "07:00",
  endTime: "07:15",
  isArchived: false,
  isVisible: true,
  isDeleted: false,
  deletedAt: null,
  order: 0,
  frequencyType: "daily",
  frequencyDays: [],
  frequencyInterval: null,
  frequencyStartDate: null,
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

/**
 * The slot the create panel now submits (#940): the day travels with the times
 * instead of the hook reading it off `todayKey`, so these cases say which day
 * they mean. Defaults to the paper's own day, which is what they all assumed.
 */
const slot = (
  start: string,
  end: string,
  over?: { date?: string; isAllDay?: boolean; endDate?: string },
) => ({
  date: over?.date ?? TODAY,
  start,
  end,
  endDate: over?.endDate,
  isAllDay: over?.isAllDay ?? false,
});

function renderData(
  seed: BriefingReadSeed = {},
  writes: Record<string, unknown> = {},
) {
  const ds: DataService = stubDataService({
    ...briefingReads(seed),
    ...writes,
  });
  const harness = createBriefingHarness();
  const view = renderHook(() => useBriefingData(ds, TODAY), {
    wrapper: harness.wrapper,
  });
  return { ...view, ds, harness };
}

/** A promise the test resolves by hand — the gap an optimistic paint lives in. */
function deferred<T>() {
  let settle: (value: T) => void = () => {};
  let fail: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-15T12:00:00+09:00"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useBriefingData — todo status writes (#892)", () => {
  const TODO = makeTodo({
    id: "t1",
    title: "Write report",
    status: "NOT_STARTED",
    scheduledAt: localDateTimeToISO(TODAY, "09:00"),
  });

  it("stamps completedAt on DONE and clears it on anything else", async () => {
    const { result, ds } = renderData(
      { todos: [TODO] },
      {
        updateTodo: vi
          .fn()
          .mockImplementation((id: string, patch: Partial<TodoNode>) =>
            Promise.resolve({ ...TODO, id, ...patch }),
          ),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.handleSetTodoStatus("t1", "DONE"));
    expect(mockOf(ds, "updateTodo")).toHaveBeenCalledWith("t1", {
      status: "DONE",
      completedAt: "2026-08-15T03:00:00.000Z",
    });

    // The stamp is what decides whether a closed todo still belongs on today's
    // paper, so re-opening a row has to clear it rather than leave it behind.
    await act(async () =>
      result.current.handleSetTodoStatus("t1", "NOT_STARTED"),
    );
    expect(mockOf(ds, "updateTodo")).toHaveBeenLastCalledWith("t1", {
      status: "NOT_STARTED",
      completedAt: undefined,
    });
  });

  it("paints the new status before the write resolves", async () => {
    const pending = deferred<TodoNode>();
    const { result } = renderData(
      { todos: [TODO] },
      { updateTodo: vi.fn().mockReturnValue(pending.promise) },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleSetTodoStatus("t1", "DONE"));

    // updateTodo is several sequential requests; a control that does not move
    // until they all return reads as broken.
    expect(result.current.data.todoNodes[0]?.status).toBe("DONE");

    await act(async () => {
      pending.settle({ ...TODO, status: "DONE" });
      await pending.promise;
    });
    expect(result.current.data.todoNodes[0]?.status).toBe("DONE");
  });

  it("puts the original row back when the write fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const pending = deferred<TodoNode>();
    const { result } = renderData(
      { todos: [TODO] },
      { updateTodo: vi.fn().mockReturnValue(pending.promise) },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleSetTodoStatus("t1", "DONE"));
    expect(result.current.data.todoNodes[0]?.status).toBe("DONE");

    await act(async () => {
      pending.fail(new Error("offline"));
      await pending.promise.catch(() => undefined);
    });

    // An optimistic status that survives its own failure is a lie about what
    // is stored — and the row renders in two places at once (#413).
    expect(result.current.data.todoNodes[0]?.status).toBe("NOT_STARTED");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("writes nothing when the status is already the one asked for", async () => {
    const { result, ds } = renderData(
      { todos: [TODO] },
      { updateTodo: vi.fn() },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleSetTodoStatus("t1", "NOT_STARTED"),
    );
    expect(mockOf(ds, "updateTodo")).not.toHaveBeenCalled();
  });

  it("toggles between DONE and NOT_STARTED for the morning rows", async () => {
    const done = { ...TODO, status: "DONE" as const };
    const { result, ds } = renderData(
      { todos: [done] },
      {
        updateTodo: vi
          .fn()
          .mockImplementation((id: string, patch: Partial<TodoNode>) =>
            Promise.resolve({ ...done, id, ...patch }),
          ),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.handleToggleTodo("t1"));
    expect(mockOf(ds, "updateTodo")).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ status: "NOT_STARTED" }),
    );
  });

  it("stages a todo onto today as an all-day candidate", async () => {
    const loose = makeTodo({ id: "t-loose", title: "Someday" });
    const { result, ds } = renderData(
      { todos: [loose] },
      {
        updateTodo: vi
          .fn()
          .mockImplementation((id: string, patch: Partial<TodoNode>) =>
            Promise.resolve({ ...loose, id, ...patch }),
          ),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => result.current.handleAddTodoCandidate("t-loose"));

    expect(mockOf(ds, "updateTodo")).toHaveBeenCalledWith("t-loose", {
      scheduledAt: localDateTimeToISO(TODAY, "00:00"),
      isAllDay: true,
    });
    // Landing in the unplaced group is the point — a time would promote it.
    await waitFor(() =>
      expect(result.current.todoUnplaced.map((r) => r.id)).toEqual(["t-loose"]),
    );
  });
});

describe("useBriefingData — schedule writes (#892)", () => {
  it("creates an event on the day the paper is showing", async () => {
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const { result, ds } = renderData(
      {},
      { createScheduleItem: vi.fn().mockResolvedValue(saved) },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), []),
    );

    expect(mockOf(ds, "createScheduleItem")).toHaveBeenCalledWith(
      expect.stringMatching(/^event-/),
      TODAY,
      "Coffee",
      "13:00",
      "14:00",
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
    );
    // On the paper without waiting for the Realtime bump.
    await waitFor(() =>
      expect(result.current.data.schedule.map((s) => s.id)).toEqual(["s-new"]),
    );
  });

  it("writes to another day when the panel picked one, and keeps it off today's paper (#940)", async () => {
    // The paper is always about today, but the panel it opens is Schedule's
    // and can now book any day. The write has to follow the picked day, and
    // the row must not turn up on a paper it does not belong to.
    const other = "2026-08-20";
    const saved = scheduleItem({ id: "s-new", date: other, title: "Coffee" });
    const { result, ds } = renderData(
      {},
      { createScheduleItem: vi.fn().mockResolvedValue(saved) },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent(
        "Coffee",
        slot("13:00", "14:00", { date: other, isAllDay: true }),
        [],
      ),
    );

    const call = mockOf(ds, "createScheduleItem").mock.calls[0];
    expect(call[1]).toBe(other);
    expect(call[8]).toBe(true); // isAllDay rides along
    expect(result.current.data.schedule.map((s) => s.id)).not.toContain(
      "s-new",
    );
  });

  it("prints one that started earlier and runs over today (#3181)", async () => {
    const saved = scheduleItem({
      id: "s-trip",
      date: "2026-08-13",
      endDate: "2026-08-16",
      title: "Trip",
      isAllDay: true,
    });
    const { result, ds } = renderData(
      {},
      { createScheduleItem: vi.fn().mockResolvedValue(saved) },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent(
        "Trip",
        slot("09:00", "10:00", {
          date: "2026-08-13",
          endDate: "2026-08-16",
          isAllDay: true,
        }),
        [],
      ),
    );

    expect(mockOf(ds, "createScheduleItem").mock.calls[0][11]).toBe(
      "2026-08-16",
    );
    expect(result.current.data.schedule.map((s) => s.id)).toContain("s-trip");
  });

  it("files an undo for the created event, naming the saved row (#1768)", async () => {
    // The paper's creates used to file nothing at all, so the header's Undo
    // sat disabled over an event that had just appeared. The command names
    // the SAVED row rather than the optimistic one — a redo that re-inserted
    // the optimistic copy would drop whatever the server filled in.
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const { result, ds, harness } = renderData(
      {},
      {
        createScheduleItem: vi.fn().mockResolvedValue(saved),
        softDeleteScheduleItem: vi.fn().mockResolvedValue(undefined),
        restoreScheduleItem: vi.fn().mockResolvedValue(undefined),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), []),
    );
    await waitFor(() => expect(harness.commands).toHaveLength(1));

    const [command] = harness.commands;
    expect(command?.domain).toBe("scheduleItem");
    expect(command?.label).toBe("createScheduleItem");

    await act(async () => command?.undo());
    expect(mockOf(ds, "softDeleteScheduleItem")).toHaveBeenCalledWith("s-new");
    expect(result.current.data.schedule).toEqual([]);

    await act(async () => command?.redo());
    expect(mockOf(ds, "restoreScheduleItem")).toHaveBeenCalledWith("s-new");
    expect(result.current.data.schedule.map((s) => s.id)).toEqual(["s-new"]);
  });

  it("files nothing when the create never landed (#1768)", async () => {
    // An entry whose undo soft-deletes an id the database never had is worse
    // than no entry: Ctrl+Z would report success over nothing.
    const { result, harness } = renderData(
      {},
      {
        createScheduleItem: vi.fn().mockRejectedValue(new Error("offline")),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), []),
    );

    expect(harness.commands).toEqual([]);
  });

  describe("the Settings reminder default (#1950)", () => {
    // The paper used to call createScheduleItem and stop, so the one event
    // that never reminded was the one booked from the morning paper.
    beforeEach(() => {
      localStorage.setItem(REMINDER_DEFAULT_MINUTES_STORAGE_KEY, "30");
    });
    afterEach(() => {
      localStorage.removeItem(REMINDER_DEFAULT_MINUTES_STORAGE_KEY);
    });

    it("writes the default onto the created row", async () => {
      const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
      const withReminder = {
        ...saved,
        reminderEnabled: true,
        reminderOffset: 30,
      };
      const { result, ds, harness } = renderData(
        {},
        {
          createScheduleItem: vi.fn().mockResolvedValue(saved),
          updateScheduleItem: vi.fn().mockResolvedValue(withReminder),
        },
      );
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () =>
        result.current.handleCreateEvent(
          "Coffee",
          slot("13:00", "14:00"),
          [],
        ),
      );

      expect(mockOf(ds, "updateScheduleItem")).toHaveBeenCalledWith("s-new", {
        reminderOffset: 30,
      });
      // The paper's row is a display projection without the reminder, so the
      // stored value is read off the write that set it.
      await waitFor(() =>
        expect(result.current.data.schedule.map((s) => s.id)).toEqual([
          "s-new",
        ]),
      );
      // One create, one history entry — the patch is part of the create.
      expect(harness.commands).toHaveLength(1);
    });

    it("gives an all-day event no reminder, as Schedule does", async () => {
      const saved = scheduleItem({ id: "s-new", date: TODAY, isAllDay: true });
      const { result, ds } = renderData(
        {},
        {
          createScheduleItem: vi.fn().mockResolvedValue(saved),
          updateScheduleItem: vi.fn(),
        },
      );
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () =>
        result.current.handleCreateEvent(
          "Coffee",
          slot("00:00", "23:59", { isAllDay: true }),
          [],
        ),
      );

      await waitFor(() =>
        expect(result.current.data.schedule.map((s) => s.id)).toEqual([
          "s-new",
        ]),
      );
      expect(mockOf(ds, "updateScheduleItem")).not.toHaveBeenCalled();
    });

    it("keeps the event, and its undo, when only the reminder patch fails", async () => {
      // The row exists by then, so this is "saved without a reminder" — not a
      // failed create that would leave the paper and the undo stack empty.
      const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
      const { result, harness } = renderData(
        {},
        {
          createScheduleItem: vi.fn().mockResolvedValue(saved),
          updateScheduleItem: vi.fn().mockRejectedValue(new Error("offline")),
        },
      );
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () =>
        result.current.handleCreateEvent(
          "Coffee",
          slot("13:00", "14:00"),
          [],
        ),
      );

      await waitFor(() =>
        expect(result.current.data.schedule.map((s) => s.id)).toEqual([
          "s-new",
        ]),
      );
      expect(harness.commands).toHaveLength(1);
    });
  });

  it("creates a todo on the paper's day with a concrete window", async () => {
    const saved = makeTodo({
      id: "task-new",
      title: "Draft",
      scheduledAt: localDateTimeToISO(TODAY, "13:00"),
    });
    const { result, ds } = renderData(
      {},
      { createTodo: vi.fn().mockResolvedValue(saved) },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateTodo("Draft", slot("13:00", "14:00"), []),
    );

    expect(mockOf(ds, "createTodo")).toHaveBeenCalledWith(
      expect.objectContaining({
        id: expect.stringMatching(/^task-/) as unknown as string,
        title: "Draft",
        status: "NOT_STARTED",
        parentId: null,
        scheduledAt: localDateTimeToISO(TODAY, "13:00"),
        scheduledEndAt: localDateTimeToISO(TODAY, "14:00"),
        isAllDay: false,
      }),
    );
    await waitFor(() =>
      expect(result.current.data.todos.map((t) => t.id)).toEqual(["task-new"]),
    );
  });

  it("clears the all-day flag when an existing todo is given a time", async () => {
    const loose = makeTodo({ id: "t-loose", title: "Someday" });
    const { result, ds } = renderData(
      { todos: [loose] },
      {
        updateTodo: vi
          .fn()
          .mockImplementation((id: string, patch: Partial<TodoNode>) =>
            Promise.resolve({ ...loose, id, ...patch }),
          ),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handlePlaceTodo("t-loose", slot("13:00", "14:00"), []),
    );

    // A todo given a window is by definition not an all-day candidate —
    // leaving the flag alone is what kept placed chips in the all-day lane.
    expect(mockOf(ds, "updateTodo")).toHaveBeenCalledWith("t-loose", {
      scheduledAt: localDateTimeToISO(TODAY, "13:00"),
      scheduledEndAt: localDateTimeToISO(TODAY, "14:00"),
      isAllDay: false,
    });
  });
});

describe("useBriefingData — attaching a note to a create (#892)", () => {
  it("links an existing note only after the item's row exists", async () => {
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const create = deferred<typeof saved>();
    const { result, ds } = renderData(
      { notes: [makeNote("n1", { title: "Ship it" })] },
      {
        createScheduleItem: vi.fn().mockReturnValue(create.promise),
        createItemLink: vi
          .fn()
          .mockImplementation((id: string, from: string, to: string) =>
            Promise.resolve({ id, fromItemId: from, toItemId: to }),
          ),
        createNoteUnified: vi.fn(),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), [{
        kind: "existing",
        id: "n1",
      }]),
    );

    // `wiki_tag_connections.from_item_id` is an FK re-checked by the RLS insert
    // policy, so the link must FOLLOW the create rather than race it (#371).
    expect(mockOf(ds, "createItemLink")).not.toHaveBeenCalled();

    await act(async () => {
      create.settle(saved);
      await create.promise;
    });
    await waitFor(() =>
      expect(mockOf(ds, "createItemLink")).toHaveBeenCalledWith(
        expect.stringMatching(/^link-/),
        "s-new",
        "n1",
      ),
    );
    expect(mockOf(ds, "createNoteUnified")).not.toHaveBeenCalled();
  });

  it("creates the note first when the panel staged a new one", async () => {
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const { result, ds } = renderData(
      {},
      {
        createScheduleItem: vi.fn().mockResolvedValue(saved),
        createNoteUnified: vi.fn().mockResolvedValue(undefined),
        createItemLink: vi
          .fn()
          .mockImplementation((id: string, from: string, to: string) =>
            Promise.resolve({ id, fromItemId: from, toItemId: to }),
          ),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), [{
        kind: "new",
        title: "Why this meeting",
      }]),
    );

    await waitFor(() =>
      expect(mockOf(ds, "createNoteUnified")).toHaveBeenCalledWith(
        expect.objectContaining({
          id: expect.stringMatching(/^note-/) as unknown as string,
          title: "Why this meeting",
          type: "note",
        }),
      ),
    );
    const noteId = mockOf(ds, "createNoteUnified").mock.calls[0]?.[0] as {
      id: string;
    };
    expect(mockOf(ds, "createItemLink")).toHaveBeenCalledWith(
      expect.stringMatching(/^link-/),
      "s-new",
      noteId.id,
    );
  });

  // #2337: offline the create is held and returns, so only the link fails.
  it("trashes a note it just made when the link fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const { result, ds } = renderData(
      {},
      {
        createScheduleItem: vi.fn().mockResolvedValue(saved),
        createNoteUnified: vi.fn().mockResolvedValue(undefined),
        createItemLink: vi.fn().mockRejectedValue(new Error("Failed to fetch")),
        softDeleteNoteUnified: vi.fn().mockResolvedValue(undefined),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), [{
        kind: "new",
        title: "Why this meeting",
      }]),
    );

    const created = () =>
      (mockOf(ds, "createNoteUnified").mock.calls[0]?.[0] as { id: string }).id;
    await waitFor(() =>
      expect(mockOf(ds, "softDeleteNoteUnified")).toHaveBeenCalledWith(
        created(),
      ),
    );
    spy.mockRestore();
  });

  it("leaves an existing note alone when the link fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const { result, ds } = renderData(
      { notes: [makeNote("n1")] },
      {
        createScheduleItem: vi.fn().mockResolvedValue(saved),
        createItemLink: vi.fn().mockRejectedValue(new Error("Failed to fetch")),
        softDeleteNoteUnified: vi.fn().mockResolvedValue(undefined),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), [{
        kind: "existing",
        id: "n1",
      }]),
    );

    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(mockOf(ds, "softDeleteNoteUnified")).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("keeps the created item when attaching the note fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const saved = scheduleItem({ id: "s-new", date: TODAY, title: "Coffee" });
    const { result } = renderData(
      { notes: [makeNote("n1")] },
      {
        createScheduleItem: vi.fn().mockResolvedValue(saved),
        createItemLink: vi.fn().mockRejectedValue(new Error("rls")),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () =>
      result.current.handleCreateEvent("Coffee", slot("13:00", "14:00"), [{
        kind: "existing",
        id: "n1",
      }]),
    );

    // Fire and forget: a lost attachment must not roll the event back.
    await waitFor(() =>
      expect(result.current.data.schedule.map((s) => s.id)).toEqual(["s-new"]),
    );
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("offers live notes newest-first to the panel's picker", async () => {
    const { result } = renderData({
      notes: [
        makeNote("n-old", { title: "Old", updatedAt: "2026-08-01T00:00:00Z" }),
        makeNote("n-new", { title: "New", updatedAt: "2026-08-14T00:00:00Z" }),
        makeNote("n-dead", { title: "Gone", isDeleted: true }),
      ],
    });
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.noteOptions.map((o) => o.id)).toEqual([
      "n-new",
      "n-old",
    ]);
  });
});

describe("useBriefingData — row deletes and their undo (#892)", () => {
  it("soft-deletes a manual row and files an undo that restores it", async () => {
    const row = scheduleItem({ id: "s1", date: TODAY, title: "Dentist" });
    const { result, ds, harness } = renderData(
      { scheduleByDate: { [TODAY]: [row] } },
      {
        softDeleteScheduleItem: vi.fn().mockResolvedValue(undefined),
        restoreScheduleItem: vi.fn().mockResolvedValue(undefined),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleDeleteScheduleItem("s1"));
    expect(mockOf(ds, "softDeleteScheduleItem")).toHaveBeenCalledWith("s1");
    expect(result.current.data.schedule).toEqual([]);

    const [command] = harness.commands;
    expect(command?.domain).toBe("scheduleItem");
    expect(command?.label).toBe("deleteScheduleItem");

    // Same soft delete, same Trash, same restore as the row's own section —
    // and Ctrl+Z has to put the row back on the paper as well as in the DB.
    // The restore waits for the delete it reverses (#1682), so the DB half is
    // one await behind the paper.
    await act(async () => command?.undo());
    expect(mockOf(ds, "restoreScheduleItem")).toHaveBeenCalledWith("s1");
    expect(result.current.data.schedule.map((s) => s.id)).toEqual(["s1"]);

    await act(async () => command?.redo());
    expect(result.current.data.schedule).toEqual([]);
  });

  it("asks which occurrences before touching a routine row", async () => {
    const row = scheduleItem({
      id: "s-routine",
      date: TODAY,
      title: "Morning stretch",
      routineId: "r1",
    });
    const { result, ds, harness } = renderData(
      { scheduleByDate: { [TODAY]: [row] } },
      { softDeleteScheduleItem: vi.fn() },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleDeleteScheduleItem("s-routine"));

    // A plain delete here would be regenerated (known-issue 017).
    expect(mockOf(ds, "softDeleteScheduleItem")).not.toHaveBeenCalled();
    expect(result.current.deleteScopeItem?.id).toBe("s-routine");
    expect(result.current.data.schedule).toHaveLength(1);
    // Nothing is filed on the undo stack for a question nobody has answered.
    expect(harness.commands).toEqual([]);

    act(() => result.current.closeDeleteScope());
    expect(result.current.deleteScopeItem).toBeNull();
  });

  it("routes this / future / all to the three routine paths", async () => {
    const row = scheduleItem({
      id: "s-routine",
      date: TODAY,
      routineId: "r1",
    });
    const writes = {
      dismissScheduleItem: vi.fn().mockResolvedValue(undefined),
      detachRoutine: vi
        .fn()
        .mockResolvedValue({ deletedScheduleItemIds: ["s-routine"] }),
      softDeleteRoutine: vi
        .fn()
        .mockResolvedValue({ deletedScheduleItemIds: ["s-routine"] }),
    };

    for (const [scope, called, others] of [
      ["this", "dismissScheduleItem", ["detachRoutine", "softDeleteRoutine"]],
      ["future", "detachRoutine", ["dismissScheduleItem", "softDeleteRoutine"]],
      ["all", "softDeleteRoutine", ["dismissScheduleItem", "detachRoutine"]],
    ] as const) {
      const { result, ds, unmount } = renderData(
        { scheduleByDate: { [TODAY]: [row] } },
        writes,
      );
      await waitFor(() => expect(result.current.loading).toBe(false));
      act(() => result.current.handleDeleteScheduleItem("s-routine"));
      await act(async () => result.current.handleDeleteScopeChoose(scope));

      expect(mockOf(ds, called)).toHaveBeenCalled();
      for (const other of others)
        expect(mockOf(ds, other)).not.toHaveBeenCalled();
      await waitFor(() => expect(result.current.data.schedule).toEqual([]));
      unmount();
      vi.clearAllMocks();
    }
  });

  it("files an undo for the dismissed occurrence (#1768)", async () => {
    // "this" is a Dismiss, and a dismiss reverses exactly — so the paper owes
    // the same command Schedule's own dismiss files. "this and following"
    // has its own block below (#1974).
    const row = scheduleItem({
      id: "s-routine",
      date: TODAY,
      routineId: "r1",
    });
    const { result, ds, harness } = renderData(
      { scheduleByDate: { [TODAY]: [row] } },
      {
        dismissScheduleItem: vi.fn().mockResolvedValue(undefined),
        undismissScheduleItem: vi.fn().mockResolvedValue(undefined),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleDeleteScheduleItem("s-routine"));
    await act(async () => result.current.handleDeleteScopeChoose("this"));

    expect(mockOf(ds, "dismissScheduleItem")).toHaveBeenCalledWith("s-routine");
    await waitFor(() => expect(result.current.data.schedule).toEqual([]));

    const [command] = harness.commands;
    expect(command?.domain).toBe("scheduleItem");
    expect(command?.label).toBe("dismissScheduleItem");

    await act(async () => command?.undo());
    expect(mockOf(ds, "undismissScheduleItem")).toHaveBeenCalledWith(
      "s-routine",
    );
    expect(result.current.data.schedule.map((s) => s.id)).toEqual([
      "s-routine",
    ]);
  });

  it("materialises the days up to a future anchor before detaching (#1768)", async () => {
    // `detachRoutine` erases the occurrences from the anchor on, and the
    // days between today and the anchor only exist on demand. Without this
    // fill they are erased as days the user never selected — the paper's
    // private copy of this branch had no fill at all.
    const anchor = "2026-08-20";
    const row = scheduleItem({
      id: "s-routine",
      date: anchor,
      routineId: "r1",
    });
    const order: string[] = [];
    const { result, ds } = renderData(
      { scheduleByDate: { [TODAY]: [row] } },
      {
        fetchAllRoutines: vi.fn().mockResolvedValue([DAILY_ROUTINE]),
        fetchScheduleItemsByDateRange: vi
          .fn()
          .mockImplementation((start: string, end: string) => {
            order.push(`range ${start}..${end}`);
            return Promise.resolve([]);
          }),
        bulkCreateScheduleItems: vi.fn().mockImplementation(() => {
          order.push("fill");
          return Promise.resolve(undefined);
        }),
        detachRoutine: vi.fn().mockImplementation(() => {
          order.push("detach");
          return Promise.resolve({ deletedScheduleItemIds: ["s-routine"] });
        }),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleDeleteScheduleItem("s-routine"));
    await act(async () => result.current.handleDeleteScopeChoose("future"));

    // Up to the day BEFORE the anchor: the anchor itself is the day the user
    // chose to delete.
    await waitFor(() =>
      expect(order).toEqual([`range ${TODAY}..2026-08-19`, "fill", "detach"]),
    );
    expect(mockOf(ds, "detachRoutine")).toHaveBeenCalledWith("r1", anchor);
  });

  it("does not detach when the fill did not land (#1768)", async () => {
    // #296: the days the fill failed to write are exactly the ones the detach
    // would then erase for good, so a half-done fill aborts the whole thing.
    const anchor = "2026-08-20";
    const row = scheduleItem({
      id: "s-routine",
      date: anchor,
      routineId: "r1",
    });
    const { result, ds } = renderData(
      { scheduleByDate: { [TODAY]: [row] } },
      {
        fetchAllRoutines: vi.fn().mockResolvedValue([DAILY_ROUTINE]),
        fetchScheduleItemsByDateRange: vi
          .fn()
          .mockRejectedValue(new Error("offline")),
        bulkCreateScheduleItems: vi.fn().mockResolvedValue(undefined),
        detachRoutine: vi.fn().mockResolvedValue({
          deletedScheduleItemIds: ["s-routine"],
        }),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleDeleteScheduleItem("s-routine"));
    await act(async () => result.current.handleDeleteScopeChoose("future"));

    expect(mockOf(ds, "detachRoutine")).not.toHaveBeenCalled();
  });

  /*
   * #1974 (D-20260919-sched-2 = B): "this and following" from the paper goes
   * on the undo stack, the way Schedule's own dialog put it there in #1801.
   * The paper called the service directly, so the same act was undoable from
   * one screen and silently not from the other.
   */
  describe("undoing this and following (#1974)", () => {
    const row = scheduleItem({
      id: "s-routine",
      date: TODAY,
      title: "Morning stretch",
      routineId: "r1",
    });
    const survivor = scheduleItem({
      id: "s-past",
      date: TODAY,
      title: "Earlier stretch",
      routineId: "r1",
    });

    function renderDetach(over: Record<string, unknown> = {}) {
      const order: string[] = [];
      const view = renderData(
        { scheduleByDate: { [TODAY]: [survivor, row] } },
        {
          detachRoutine: vi.fn().mockImplementation(() => {
            order.push("detach");
            return Promise.resolve({
              deletedScheduleItemIds: ["s-routine"],
              detachedItems: [{ id: "s-past", sourceDate: TODAY }],
            });
          }),
          bulkRestoreScheduleItems: vi.fn().mockImplementation(() => {
            order.push("restore rows");
            return Promise.resolve({ conflictedIds: [] });
          }),
          reattachRoutineOccurrences: vi.fn().mockImplementation(() => {
            order.push("relink survivors");
            return Promise.resolve({
              reattachedIds: ["s-past"],
              conflictedIds: [],
            });
          }),
          restoreRoutine: vi.fn().mockImplementation(() => {
            order.push("restore routine");
            return Promise.resolve(undefined);
          }),
          ...over,
        },
      );
      return { ...view, order };
    }

    async function detach(view: ReturnType<typeof renderDetach>) {
      await waitFor(() => expect(view.result.current.loading).toBe(false));
      act(() => view.result.current.handleDeleteScheduleItem("s-routine"));
      await act(async () =>
        view.result.current.handleDeleteScopeChoose("future"),
      );
      await waitFor(() => expect(view.harness.commands).toHaveLength(1));
    }

    it("files one command, named as the split", async () => {
      const view = renderDetach();
      await detach(view);

      const [command] = view.harness.commands;
      expect(command?.domain).toBe("routine");
      expect(command?.label).toBe("detachRoutine");
      // Same question before the undo as Schedule's: it reaches the series.
      expect(command?.confirm).toEqual({ kind: "repeat", scope: "all" });
    });

    it("brings the trashed rows back before the repeat, and paints them", async () => {
      const view = renderDetach();
      await detach(view);
      expect(view.result.current.data.schedule.map((s) => s.id)).toEqual([
        "s-past",
      ]);

      await act(async () => view.harness.commands[0]?.undo());

      // Rows first: the generator skips only a day it can SEE as the
      // routine's, so a routine restored ahead of its rows would mint new ids
      // for them (#708) — and beside the survivors left unlinked (#2319).
      expect(view.order).toEqual([
        "detach",
        "restore rows",
        "relink survivors",
        "restore routine",
      ]);
      expect(mockOf(view.ds, "bulkRestoreScheduleItems")).toHaveBeenCalledWith([
        "s-routine",
      ]);
      expect(mockOf(view.ds, "restoreRoutine")).toHaveBeenCalledWith("r1");
      const back = view.result.current.data.schedule.find(
        (s) => s.id === "s-routine",
      );
      expect(back?.isRoutine).toBe(true);
    });

    it("links the survivor back, and writes no tag on the way back", async () => {
      // #2319: an unlinked survivor is a day the generator fills a second
      // time once the repeat returns, so the undo links it back. The tags the
      // split handed the survivors stay where it put them; the series' own
      // rows are not rebuilt. That is the documented cost the scope dialog
      // states before the press (D-20260919-sched-2 = B).
      const tagWrites = {
        assignTagToItem: vi.fn(),
        unassignTagFromItem: vi.fn(),
      };
      const view = renderDetach(tagWrites);
      await detach(view);

      await act(async () => view.harness.commands[0]?.undo());

      const past = view.result.current.data.schedule.find(
        (s) => s.id === "s-past",
      );
      expect(mockOf(view.ds, "reattachRoutineOccurrences")).toHaveBeenCalledWith(
        "r1",
        [{ id: "s-past", sourceDate: TODAY }],
      );
      expect(past?.isRoutine).toBe(true);
      for (const write of Object.values(tagWrites))
        expect(write).not.toHaveBeenCalled();
    });

    it("leaves a row the generator already re-made in the trash", async () => {
      // #932: the day already shows a live occurrence under a new id, so
      // painting the old one back would draw that day twice.
      const view = renderDetach({
        bulkRestoreScheduleItems: vi
          .fn()
          .mockResolvedValue({ conflictedIds: ["s-routine"] }),
      });
      await detach(view);

      await act(async () => view.harness.commands[0]?.undo());

      expect(view.result.current.data.schedule.map((s) => s.id)).toEqual([
        "s-past",
      ]);
    });

    it("re-runs the split on redo rather than replaying the ids", async () => {
      const view = renderDetach();
      await detach(view);
      await act(async () => view.harness.commands[0]?.undo());

      await act(async () => view.harness.commands[0]?.redo());

      expect(mockOf(view.ds, "detachRoutine")).toHaveBeenCalledTimes(2);
      expect(mockOf(view.ds, "detachRoutine")).toHaveBeenLastCalledWith(
        "r1",
        TODAY,
      );
      expect(view.result.current.data.schedule.map((s) => s.id)).toEqual([
        "s-past",
      ]);
    });

    it("files nothing when the split did not land", async () => {
      const view = renderDetach({
        detachRoutine: vi.fn().mockRejectedValue(new Error("offline")),
      });
      await waitFor(() => expect(view.result.current.loading).toBe(false));
      act(() => view.result.current.handleDeleteScheduleItem("s-routine"));
      await act(async () =>
        view.result.current.handleDeleteScopeChoose("future"),
      );

      expect(view.harness.commands).toEqual([]);
    });

    it("hands a failed undo back to the stack", async () => {
      // #1668: a reversal that did not run must not be reported as done; the
      // manager keeps the command so the user can press again.
      const view = renderDetach({
        restoreRoutine: vi.fn().mockRejectedValue(new Error("offline")),
      });
      await detach(view);

      await expect(view.harness.commands[0]?.undo()).rejects.toThrow("offline");
    });
  });

  it("soft-deletes a todo and files an undo that restores it", async () => {
    const todo = makeTodo({
      id: "t1",
      title: "Write report",
      scheduledAt: localDateTimeToISO(TODAY, "09:00"),
    });
    const { result, ds, harness } = renderData(
      { todos: [todo] },
      {
        softDeleteTodo: vi.fn().mockResolvedValue(undefined),
        restoreTodo: vi.fn().mockResolvedValue(undefined),
      },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.handleDeleteTodo("t1"));
    expect(mockOf(ds, "softDeleteTodo")).toHaveBeenCalledWith("t1");
    expect(result.current.data.todos).toEqual([]);

    const [command] = harness.commands;
    expect(command?.domain).toBe("todoTree");
    expect(command?.label).toBe("deleteTodo");

    await act(async () => command?.undo());
    expect(mockOf(ds, "restoreTodo")).toHaveBeenCalledWith("t1");
    expect(result.current.data.todos.map((t) => t.id)).toEqual(["t1"]);
  });
});
