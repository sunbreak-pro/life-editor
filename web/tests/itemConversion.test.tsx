import { describe, it, expect, vi } from "vitest";
import { useCallback, useState } from "react";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  UndoRedoManager,
  type DataService,
  type ScheduleItem,
  type ScheduleKindFilter,
  type TodoCalendarChip,
  type TodoNode,
  type UndoCommand,
} from "@life-editor/shared";
import {
  useItemConversion,
  type UseItemConversionArgs,
} from "../src/schedule/useItemConversion";
import { useTimechartReorder } from "../src/schedule/useTimechartReorder";
import type { TimechartSources } from "../src/schedule/useTimechartGoalWrites";
import { useScheduleGridFilters } from "../src/schedule/useScheduleGridFilters";
import { stubDataService } from "./helpers";

/*
 * #625 Event <-> Todo conversion, now its own hook (#889).
 *
 * Driven directly rather than through the screen, and deliberately so:
 * D-20260812-refactor-2 makes "render the screen and click the button" the
 * default and keeps the direct route for screens jsdom cannot host —
 * CalendarTab is the named example (a Provider stack plus a real grid
 * layout). Pulling the path out is what made it reachable at all; before
 * this it sat 150 lines inside that screen with no test.
 *
 * What the cases pin is the part that is easy to lose in a move: a refusal
 * happens BEFORE any write, the confirm is what gates the write, and
 * both stores are re-read afterwards because the row changed role rather than
 * changing value.
 */

const TODAY = "2026-08-20";

function event(over?: Partial<ScheduleItem>): ScheduleItem {
  return {
    id: "s-1",
    date: TODAY,
    title: "Dentist",
    startTime: "09:00",
    endTime: "10:00",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isDeleted: false,
    deletedAt: null,
    isDismissed: false,
    isAllDay: false,
    createdAt: TODAY,
    updatedAt: TODAY,
    ...over,
  } as ScheduleItem;
}

function todo(over?: Partial<TodoNode>): TodoNode {
  return {
    id: "task-1",
    type: "task",
    title: "Write the report",
    status: "NOT_STARTED",
    parentId: null,
    order: 0,
    isAllDay: false,
    createdAt: TODAY,
    updatedAt: TODAY,
    ...over,
  } as TodoNode;
}

function setup(over?: {
  items?: ScheduleItem[];
  todos?: TodoNode[];
  confirm?: boolean;
  convertEventToTodo?: () => Promise<unknown>;
  convertTodoToEvent?: () => Promise<unknown>;
  /** #2934: the answer to the series question; null = cancelled. */
  scope?: "this" | "future" | "all" | null;
  /** #3053: the host's "the role moved" callback. */
  onConverted?: () => void;
}) {
  const convertEventToTodo = vi.fn(
    over?.convertEventToTodo ?? (() => Promise.resolve({})),
  );
  // Spelled with its parameters so a case can read the id back off the call.
  const convertTodoToEvent = vi.fn((id: string, placement?: unknown) =>
    (over?.convertTodoToEvent ?? (() => Promise.resolve({ id, placement })))(),
  );
  // #997: the two writes an undo needs beyond the inverse conversion.
  const updateTodo = vi.fn(async (id: string, patch: unknown) => ({
    id,
    patch,
  }));
  const dismissScheduleItem = vi.fn(async () => {});
  const dataService = {
    convertEventToTodo,
    convertTodoToEvent,
    updateTodo,
    dismissScheduleItem,
    getTodoById: vi.fn(async () => null),
  } as unknown as DataService;
  // Typed through its parameter so a case can read the request back — the
  // presence of `cancelLabel` is what separates "decide this" from
  // "acknowledge this".
  const askConfirm = vi.fn(
    async (request: {
      message: string;
      confirmLabel: string;
      cancelLabel?: string;
    }) => {
      void request;
      return over?.confirm ?? true;
    },
  );
  const reload = vi.fn();
  const refetchTodos = vi.fn(async () => {});
  const showToast = vi.fn();
  const closePopover = vi.fn();
  const closeTodoDetail = vi.fn();
  const push = vi.fn();
  const closeEditor = vi.fn();
  // #2934: the repeat layer's half, as spies. The real one is driven in
  // convertRepeatingEvent.test.tsx.
  const askScope = vi.fn(async (item: ScheduleItem) => {
    void item;
    return over?.scope === undefined ? "this" : over.scope;
  });
  const release = vi.fn(async () => ({
    undo: async () => {},
    redo: async () => {},
  }));
  // Passed as the argument, the way the hosts pass useScheduleMutations'
  // `seriesConversion` (#2959).
  const seriesConversion = { askScope, release };
  const view = renderHook(() =>
    useItemConversion({
      dataService,
      rangeItems: over?.items ?? [event()],
      contextItems: [],
      todoNodes: over?.todos ?? [todo()],
      listDate: TODAY,
      reload,
      refetchTodos,
      showToast,
      askConfirm,
      seriesConversion,
      closePopover,
      closeTodoDetail,
      push,
      closeEditor,
      onConverted: over?.onConverted,
    }),
  );
  return {
    view,
    askScope,
    release,
    convertEventToTodo,
    convertTodoToEvent,
    askConfirm,
    reload,
    refetchTodos,
    showToast,
    closePopover,
    closeTodoDetail,
    closeEditor,
    push,
    updateTodo,
    dismissScheduleItem,
  };
}

/** The single command the last successful conversion pushed. */
function pushedCommand(push: ReturnType<typeof vi.fn>) {
  expect(push).toHaveBeenCalledTimes(1);
  return push.mock.calls[0][1] as {
    label: string;
    undo: () => void | Promise<void>;
    redo: () => void | Promise<void>;
  };
}

describe("useItemConversion — Event → Todo", () => {
  it("asks first, then writes and re-reads both stores", async () => {
    // Both, because the row left one list and joined another — neither store
    // finds that out on its own.
    const h = setup();
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    expect(h.askConfirm).toHaveBeenCalledTimes(1);
    expect(h.convertEventToTodo).toHaveBeenCalledWith("s-1", { order: 0 });
    await waitFor(() => expect(h.reload).toHaveBeenCalledTimes(1));
    expect(h.refetchTodos).toHaveBeenCalledTimes(1);
    expect(h.closePopover).toHaveBeenCalledTimes(1);
    // #998: the narrow sheet edits EVENTS, and this row has stopped being one.
    expect(h.closeEditor).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when the confirm is declined", async () => {
    const h = setup({ confirm: false });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    expect(h.convertEventToTodo).not.toHaveBeenCalled();
    expect(h.reload).not.toHaveBeenCalled();
    // #997: nothing happened, so there must be nothing on the stack to undo.
    expect(h.push).not.toHaveBeenCalled();
    // #998: a declined confirm must not drop the user's selection — the sheet
    // stays on the row it was asking about.
    expect(h.closeEditor).not.toHaveBeenCalled();
  });

  it("asks the series question instead of the plain confirm for a routine occurrence (#2934)", async () => {
    // D-20260810-sched-5 refused this with an acknowledge-only dialog. Now
    // the row converts: the repeat layer asks this / following / all, the row
    // leaves its series, and only then does the plain conversion run.
    const h = setup({ items: [event({ routineId: "routine-1" })] });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    expect(h.askConfirm).not.toHaveBeenCalled();
    expect(h.askScope).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(h.convertEventToTodo).toHaveBeenCalledWith("s-1", { order: 0 }),
    );
    expect(h.release).toHaveBeenCalledWith(
      expect.objectContaining({ id: "s-1" }),
      "this",
    );
    expect(h.release.mock.invocationCallOrder[0]).toBeLessThan(
      h.convertEventToTodo.mock.invocationCallOrder[0],
    );
    expect(h.closeEditor).toHaveBeenCalledTimes(1);
  });

  it("writes nothing and keeps the sheet open when the series question is cancelled (#2934)", async () => {
    const h = setup({ items: [event({ routineId: "routine-1" })], scope: null });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    expect(h.release).not.toHaveBeenCalled();
    expect(h.convertEventToTodo).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
    // #998: the sheet stays on the row it was asking about.
    expect(h.closeEditor).not.toHaveBeenCalled();
  });

  it("asks in its own host's repeat layer when another host is mounted too (#2934, #2959)", async () => {
    // CalendarTab and the app-wide ItemPanelHost can be mounted at once, and a
    // press in one must not open the other's scope dialog. The other host is
    // mounted LAST, so a layer picked by "whoever mounted latest" would fail.
    const own = setup({ items: [event({ routineId: "routine-1" })] });
    const other = setup({ items: [event({ routineId: "routine-1" })] });
    await act(async () => own.view.result.current.handleConvertToTodo("s-1"));

    expect(own.askScope).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(own.release).toHaveBeenCalledTimes(1));
    expect(other.askScope).not.toHaveBeenCalled();
    expect(other.release).not.toHaveBeenCalled();
    expect(other.convertEventToTodo).not.toHaveBeenCalled();
    expect(other.closeEditor).not.toHaveBeenCalled();
  });

  it("does nothing for an id neither store holds", async () => {
    const h = setup();
    await act(async () => h.view.result.current.handleConvertToTodo("s-gone"));

    expect(h.askConfirm).not.toHaveBeenCalled();
    expect(h.convertEventToTodo).not.toHaveBeenCalled();
  });

  it("reports a failed write instead of a success", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({
      convertEventToTodo: () => Promise.reject(new Error("offline")),
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    await waitFor(() => expect(h.showToast).toHaveBeenCalled());
    expect(h.showToast.mock.calls[0][0]).toBe("danger");
  });
});

describe("useItemConversion — Todo → Event", () => {
  it("asks first, then writes and re-reads both stores", async () => {
    const h = setup();
    await act(async () => h.view.result.current.handleConvertToEvent("task-1"));

    expect(h.convertTodoToEvent).toHaveBeenCalledTimes(1);
    expect(h.convertTodoToEvent.mock.calls[0][0]).toBe("task-1");
    await waitFor(() => expect(h.reload).toHaveBeenCalledTimes(1));
    expect(h.closeTodoDetail).toHaveBeenCalledTimes(1);
    // #998 is one-directional: the event editor is not open on a todo, so the
    // two closes must not cross-wire.
    expect(h.closeEditor).not.toHaveBeenCalled();
  });

  it("refuses a todo that has children, before any write", async () => {
    // D-20260810-sched-4: events have no hierarchy, so a parent cannot become
    // one. The service checks again against the DB; this check exists so the
    // common case gets a sentence instead of a red toast.
    const h = setup({
      todos: [todo(), todo({ id: "task-2", parentId: "task-1" })],
    });
    await act(async () => h.view.result.current.handleConvertToEvent("task-1"));

    expect(h.convertTodoToEvent).not.toHaveBeenCalled();
    expect(h.askConfirm).toHaveBeenCalledTimes(1);
  });

  it("still converts a CHILD todo, after saying it loses its parent", async () => {
    const h = setup({
      todos: [todo({ id: "task-2", parentId: "task-1" }), todo()],
    });
    await act(async () => h.view.result.current.handleConvertToEvent("task-2"));

    expect(h.askConfirm.mock.calls[0][0]).toHaveProperty("cancelLabel");
    expect(h.convertTodoToEvent).toHaveBeenCalledTimes(1);
  });
});

describe("useItemConversion — undo (#997)", () => {
  it("pushes nothing for a write that failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({
      convertEventToTodo: () => Promise.reject(new Error("offline")),
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    await waitFor(() =>
      expect(h.showToast).toHaveBeenCalledWith("danger", expect.anything()),
    );
    expect(h.push).not.toHaveBeenCalled();
  });

  it("labels the Event -> Todo command", async () => {
    const h = setup();
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(pushedCommand(h.push).label).toBe("convertEventToTodo");
  });

  it("puts the event back on its OWN slot, dismissed flag included", async () => {
    // Values deliberately unlike the fixture defaults, so the assertion cannot
    // pass by landing on today's 09:00-10:00 by accident.
    const h = setup({
      items: [
        event({
          date: "2026-08-14",
          startTime: "13:15",
          endTime: "14:45",
          isAllDay: false,
          isDismissed: true,
        }),
      ],
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));

    await act(async () => {
      await pushedCommand(h.push).undo();
    });

    expect(h.convertTodoToEvent).toHaveBeenCalledWith("s-1", {
      date: "2026-08-14",
      startTime: "13:15",
      endTime: "14:45",
      isAllDay: false,
    });
    // convertTodoToEvent always writes is_dismissed = false, so without this
    // the row would come back visible.
    expect(h.dismissScheduleItem).toHaveBeenCalledWith("s-1");
    expect(h.reload).toHaveBeenCalledTimes(2);
  });

  it("re-runs the same forward conversion on redo", async () => {
    const h = setup();
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const cmd = pushedCommand(h.push);

    await act(async () => {
      await cmd.undo();
    });
    await act(async () => {
      await cmd.redo();
    });

    expect(h.convertEventToTodo).toHaveBeenCalledTimes(2);
    expect(h.convertEventToTodo.mock.calls[1]).toEqual(["s-1", { order: 0 }]);
  });

  it("restores the Todo's role AND every field the conversion dropped", async () => {
    const h = setup({
      todos: [
        todo({ id: "task-parent" }),
        todo({
          id: "task-1",
          parentId: "task-parent",
          order: 7,
          status: "DONE",
          isExpanded: true,
          priority: 2,
          color: "amber",
          icon: "star",
          timeMemo: "morning",
          reminderEnabled: true,
          reminderOffset: 15,
        }),
      ],
    });
    await act(async () => h.view.result.current.handleConvertToEvent("task-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));

    await act(async () => {
      await pushedCommand(h.push).undo();
    });

    // The ROLE, back at the position it held.
    expect(h.convertEventToTodo).toHaveBeenCalledWith("task-1", { order: 7 });
    // The FIELDS the re-role cannot carry: convertEventToTodo builds its
    // TodoNode from the event alone, so anything not in that literal comes
    // back NULL or false.
    expect(h.updateTodo).toHaveBeenCalledWith(
      "task-1",
      expect.objectContaining({
        parentId: "task-parent",
        status: "DONE",
        isExpanded: true,
        priority: 2,
        color: "amber",
        icon: "star",
        timeMemo: "morning",
        reminderEnabled: true,
        reminderOffset: 15,
      }),
    );
    // Order matters: tasks_payload does not exist until the re-role lands, so
    // a patch sent first would have nothing to write onto.
    expect(h.convertEventToTodo.mock.invocationCallOrder[0]).toBeLessThan(
      h.updateTodo.mock.invocationCallOrder[0],
    );
  });

  it("hands a failed undo back and leaves the report to the host (#1772, #1642 P4)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({
      convertTodoToEvent: () => Promise.reject(new Error("offline")),
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));

    await act(async () => {
      await expect(pushedCommand(h.push).undo()).rejects.toThrow("offline");
    });

    // The re-throw is the only thing the manager reads: a closure that
    // resolves is a closure that worked, and the host would stack "Undid: ..."
    // over the failure and move the command to redo. The report is the
    // host's one `undoFailed` toast (N-06) — this hook adds none of its own.
    expect(h.showToast).not.toHaveBeenCalledWith("danger", expect.anything());
  });

  it("hands a failed REDO back the same way (#1772)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    const h = setup({
      // First call is the forward conversion and must land, or there is no
      // command to redo; the redo is the one that breaks.
      convertEventToTodo: () =>
        ++calls === 1
          ? Promise.resolve({})
          : Promise.reject(new Error("offline")),
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    const cmd = pushedCommand(h.push);

    await act(async () => {
      await cmd.undo();
    });
    await act(async () => {
      await expect(cmd.redo()).rejects.toThrow("offline");
    });

    expect(h.showToast).not.toHaveBeenCalledWith("danger", expect.anything());
  });

  it("hands a failed Todo -> Event undo back too (#1772)", async () => {
    // The other direction runs its own pair of closures, and the bug was in
    // all four — fixing one file half is what would slip through.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({
      convertEventToTodo: () => Promise.reject(new Error("offline")),
    });
    await act(async () => h.view.result.current.handleConvertToEvent("task-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));

    await act(async () => {
      await expect(pushedCommand(h.push).undo()).rejects.toThrow("offline");
    });

    expect(h.showToast).not.toHaveBeenCalledWith("danger", expect.anything());
  });
});

/*
 * #1642 P4 (N-13): a quick second Ctrl+Z after Event → Todo → Event reaches
 * the older command while the newer one's inverse is still in flight on the
 * same id. That body used to return quietly, which the manager reads as
 * "worked" — the command moved to redo without running. It throws now, so it
 * stays for the next press. Replayed through the real manager.
 */
describe("an undo that reaches a conversion still in flight (#1642 P4)", () => {
  it("throws for the older command, so it stays on the undo side", async () => {
    let release: (() => void) | undefined;
    let calls = 0;
    const h = setup({
      todos: [todo({ id: "s-1" })],
      // Call 1 = the forward Event → Todo; call 2 = the newer command's
      // inverse, held open.
      convertEventToTodo: () =>
        ++calls === 1
          ? Promise.resolve({})
          : new Promise((resolve) => (release = () => resolve({}))),
    });
    const manager = new UndoRedoManager();
    h.push.mockImplementation((domain: string, command: UndoCommand) =>
      manager.push(command, domain),
    );
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(manager.canUndo()).toBe(true));
    await act(async () => h.view.result.current.handleConvertToEvent("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(2));

    let newer: Promise<unknown> | undefined;
    act(() => {
      newer = manager.undo();
    });
    const older = await manager.undo();

    expect(older).toMatchObject({ ok: false });
    expect(h.showToast).not.toHaveBeenCalledWith("danger", expect.anything());
    await act(async () => {
      release?.();
      await newer;
    });
    expect(manager.canUndo()).toBe(true);
    expect(manager.canRedo()).toBe(true);
  });
});

/*
 * #3053: the host hears that a row changed role, so it can put a filter back
 * that would hide the row. Only when a role write landed: a declined confirm,
 * a cancelled series question and a refused write leave the row where it was.
 */
describe("useItemConversion — telling the host the role moved (#3053)", () => {
  it("tells the host once an Event → Todo write lands", async () => {
    const onConverted = vi.fn();
    const h = setup({ onConverted });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    await waitFor(() => expect(onConverted).toHaveBeenCalledTimes(1));
    expect(h.convertEventToTodo.mock.invocationCallOrder[0]).toBeLessThan(
      onConverted.mock.invocationCallOrder[0],
    );
  });

  it("tells the host once a Todo → Event write lands", async () => {
    const onConverted = vi.fn();
    const h = setup({ onConverted });
    await act(async () => h.view.result.current.handleConvertToEvent("task-1"));

    await waitFor(() => expect(onConverted).toHaveBeenCalledTimes(1));
    expect(h.convertTodoToEvent.mock.invocationCallOrder[0]).toBeLessThan(
      onConverted.mock.invocationCallOrder[0],
    );
  });

  it("tells the host when an occurrence leaves its series and converts (#2934)", async () => {
    const onConverted = vi.fn();
    const h = setup({
      items: [event({ routineId: "routine-1" })],
      onConverted,
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    await waitFor(() => expect(onConverted).toHaveBeenCalledTimes(1));
    expect(h.release).toHaveBeenCalledTimes(1);
  });

  it.each(["handleConvertToTodo", "handleConvertToEvent"] as const)(
    "says nothing when the confirm of %s is declined",
    async (handler) => {
      const onConverted = vi.fn();
      const h = setup({ confirm: false, onConverted });
      await act(async () =>
        h.view.result.current[handler](
          handler === "handleConvertToTodo" ? "s-1" : "task-1",
        ),
      );

      expect(onConverted).not.toHaveBeenCalled();
    },
  );

  it("says nothing when the series question is cancelled", async () => {
    const onConverted = vi.fn();
    const h = setup({
      items: [event({ routineId: "routine-1" })],
      scope: null,
      onConverted,
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));

    expect(onConverted).not.toHaveBeenCalled();
  });

  it.each([
    ["an Event → Todo", "handleConvertToTodo", [event()]],
    ["a Todo → Event", "handleConvertToEvent", [event()]],
    [
      "an occurrence's",
      "handleConvertToTodo",
      [event({ routineId: "routine-1" })],
    ],
  ] as const)(
    "says nothing when %s write is refused",
    async (_, handler, items) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const onConverted = vi.fn();
      const refuse = () => Promise.reject(new Error("offline"));
      const h = setup({
        items: [...items],
        convertEventToTodo: refuse,
        convertTodoToEvent: refuse,
        onConverted,
      });
      await act(async () =>
        h.view.result.current[handler](
          handler === "handleConvertToTodo" ? "s-1" : "task-1",
        ),
      );

      await waitFor(() =>
        expect(h.showToast).toHaveBeenCalledWith("danger", expect.anything()),
      );
      expect(onConverted).not.toHaveBeenCalled();
    },
  );

  it.each(["handleConvertToTodo", "handleConvertToEvent"] as const)(
    "tells the host again on the undo and the redo of %s",
    async (handler) => {
      const onConverted = vi.fn();
      const h = setup({ onConverted });
      await act(async () =>
        h.view.result.current[handler](
          handler === "handleConvertToTodo" ? "s-1" : "task-1",
        ),
      );
      await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
      const cmd = pushedCommand(h.push);

      await act(async () => {
        await cmd.undo();
      });
      expect(onConverted).toHaveBeenCalledTimes(2);
      await act(async () => {
        await cmd.redo();
      });
      expect(onConverted).toHaveBeenCalledTimes(3);
    },
  );

  it("says nothing on an undo whose role write is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onConverted = vi.fn();
    const h = setup({
      convertTodoToEvent: () => Promise.reject(new Error("offline")),
      onConverted,
    });
    await act(async () => h.view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    onConverted.mockClear();

    await act(async () => {
      await expect(pushedCommand(h.push).undo()).rejects.toThrow("offline");
    });

    expect(onConverted).not.toHaveBeenCalled();
  });

  it("reaches the callback of the latest render from an undo pushed earlier", async () => {
    // The command sits on the stack across renders; the host's callback reads
    // the kind it holds NOW, so the copy from the push must not be the one run.
    const first = vi.fn();
    const latest = vi.fn();
    const push = vi.fn();
    const base: UseItemConversionArgs = {
      dataService: {
        convertEventToTodo: vi.fn(async () => ({})),
        convertTodoToEvent: vi.fn(async () => ({})),
        updateTodo: vi.fn(async () => ({})),
        dismissScheduleItem: vi.fn(async () => {}),
      } as unknown as DataService,
      rangeItems: [event()],
      contextItems: [],
      todoNodes: [],
      listDate: TODAY,
      reload: () => {},
      refetchTodos: async () => {},
      showToast: () => {},
      askConfirm: async () => true,
      seriesConversion: {
        askScope: async () => null,
        release: async () => null,
      },
      closePopover: () => {},
      closeTodoDetail: () => {},
      closeEditor: () => {},
      push,
      onConverted: first,
    };
    const view = renderHook((a: UseItemConversionArgs) => useItemConversion(a), {
      initialProps: base,
    });
    await act(async () => view.result.current.handleConvertToTodo("s-1"));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
    expect(first).toHaveBeenCalledTimes(1);

    view.rerender({ ...base, onConverted: latest });
    await act(async () => {
      await pushedCommand(push).undo();
    });

    expect(first).toHaveBeenCalledTimes(1);
    expect(latest).toHaveBeenCalledTimes(1);
  });
});

/*
 * #3251 — the place a todo was given by hand on the timechart, around a
 * conversion. The todo tree is not told of a move until its next read, so the
 * tree here stays as it was first read: task-1 at 0, task-2 never arranged.
 * Putting task-2 first takes task-1 from 0 to 1.
 */
describe("the place given by hand, after a conversion is undone (#3251)", () => {
  const TREE = [
    todo({ id: "task-1", chartOrder: 0 }),
    todo({ id: "task-2" }),
  ];

  /** A service that keeps its todos, beside the timechart's own save hook. */
  function setupWithTimechart() {
    let rows = TREE.map((n) => ({ ...n }));
    const service: { gate: (id: string) => Promise<void> } = {
      gate: async () => {},
    };
    const placeOf = (id: string) => rows.find((n) => n.id === id)?.chartOrder;
    const updateTodo = vi.fn(async (id: string, patch: Partial<TodoNode>) => {
      await service.gate(id);
      // As SupabaseTodosService does for a row that is no todo any more.
      if (!rows.some((n) => n.id === id)) throw new Error(`no todo ${id}`);
      rows = rows.map((n) => (n.id === id ? { ...n, ...patch } : n));
    });
    const convertTodoToEvent = vi.fn(async (id: string) => {
      rows = rows.filter((n) => n.id !== id);
    });
    const getTodoById = vi.fn(
      async (id: string) => rows.find((n) => n.id === id) ?? null,
    );
    const dataService = stubDataService({
      updateTodo,
      convertTodoToEvent,
      getTodoById,
      convertEventToTodo: vi.fn(async (id: string) => {
        rows = [...rows, todo({ id })];
      }),
    });
    const push = vi.fn();
    const showToast = vi.fn();
    // One identity for every render: the save hook subscribes with them.
    const noop = (): void => {};
    const view = renderHook(() => {
      const [sources, setSources] = useState<TimechartSources>({
        goals: [],
        links: [],
        todos: TREE,
      });
      const { moveRow } = useTimechartReorder({
        dataService,
        sources,
        setSources,
        moveReadFence: noop,
        reload: noop,
      });
      const { handleConvertToEvent } = useItemConversion({
        dataService,
        rangeItems: [],
        contextItems: [],
        todoNodes: TREE,
        listDate: TODAY,
        reload: () => {},
        refetchTodos: async () => {},
        showToast,
        askConfirm: async () => true,
        seriesConversion: {
          askScope: async () => null,
          release: async () => null,
        },
        closePopover: () => {},
        closeTodoDetail: () => {},
        closeEditor: () => {},
        push,
      });
      return { moveRow, handleConvertToEvent };
    });
    return {
      service,
      placeOf,
      getTodoById,
      convertTodoToEvent,
      showToast,
      putFirst: (id: "task-1" | "task-2") =>
        act(async () =>
          view.result.current.moveRow({
            group: { kind: "looseTodos" },
            id,
            order: id === "task-1" ? ["task-1", "task-2"] : ["task-2", "task-1"],
          }),
        ),
      convertTask1: () =>
        act(async () => view.result.current.handleConvertToEvent("task-1")),
      undo: async () => {
        await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
        await act(async () => pushedCommand(push).undo());
      },
    };
  }

  /** Stops the writes of the orders until `open`, and can refuse task-1's. */
  function hold(service: { gate: (id: string) => Promise<void> }) {
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    let refused: string | null = null;
    service.gate = async (id) => {
      await opened;
      if (id !== refused) return;
      refused = null;
      throw new Error("offline");
    };
    return {
      open: () => act(async () => open()),
      refuse: (id: string) => {
        refused = id;
        return act(async () => open());
      },
    };
  }

  it("is the one of a move still being saved, which goes before the conversion", async () => {
    const h = setupWithTimechart();
    const orders = hold(h.service);
    await h.putFirst("task-2");
    await h.convertTask1();
    // Converted now, the move would find no todo to write task-1's number on.
    expect(h.convertTodoToEvent).not.toHaveBeenCalled();

    await orders.open();
    await h.undo();
    expect(h.placeOf("task-1")).toBe(1);
    expect(h.placeOf("task-2")).toBe(0);
  });

  it("is the one of a move that was saved and has not reached the tree", async () => {
    const h = setupWithTimechart();
    await h.putFirst("task-2");
    await waitFor(() => expect(h.placeOf("task-1")).toBe(1));
    await h.convertTask1();
    await h.undo();
    expect(h.placeOf("task-1")).toBe(1);
  });

  it("is the last one saved when the move is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setupWithTimechart();
    await h.putFirst("task-2");
    await waitFor(() => expect(h.placeOf("task-1")).toBe(1));
    // Back to 0, which is refused, and is also what the tree still holds.
    const orders = hold(h.service);
    await h.putFirst("task-1");
    await h.convertTask1();
    await orders.refuse("task-1");
    await h.undo();
    expect(h.placeOf("task-1")).toBe(1);
  });

  it("does not hold the conversion back when the todo cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setupWithTimechart();
    h.getTodoById.mockRejectedValue(new Error("offline"));
    const orders = hold(h.service);
    await h.putFirst("task-2");
    await h.convertTask1();
    await orders.open();
    await h.undo();
    expect(h.showToast).toHaveBeenCalledWith("success", expect.any(String));
    // Still known from the move itself, which was waited for.
    expect(h.placeOf("task-1")).toBe(1);
  });
});

/*
 * #3053 end to end over the two hooks CalendarTab joins: the real kind filter
 * (useScheduleGridFilters) and the real conversion, wired the way the host
 * wires them (CalendarTab's `showEveryKind`). The store re-read is played by
 * `reload`, which swaps the day's rows for what they are after the write.
 */
const chip = (id: string): TodoCalendarChip => ({
  id,
  date: TODAY,
  title: "Converted",
  startTime: "09:00",
  endTime: "10:00",
  isAllDay: false,
  completed: false,
});

interface DayRows {
  items: ScheduleItem[];
  chips: TodoCalendarChip[];
  todos: TodoNode[];
}

function convertUnderKind(opts: {
  before: DayRows;
  after: DayRows;
  kind: ScheduleKindFilter;
  /** False plays the host before #3053, to show the case can fail. */
  wired?: boolean;
}) {
  const setPopover = vi.fn();
  const dataService = {
    convertEventToTodo: vi.fn(async () => ({})),
    convertTodoToEvent: vi.fn(async () => ({})),
  } as unknown as DataService;
  const view = renderHook(() => {
    const [rows, setRows] = useState(opts.before);
    const filters = useScheduleGridFilters({
      rangeItems: rows.items,
      rangeTodoChips: rows.chips,
      tagGroups: [],
      allTags: [],
      allAssignments: [],
      rangeStart: TODAY,
      rangeEnd: TODAY,
      holidayColor: "#888888",
      holidaysHidden: true,
      setHolidaysHidden: () => {},
      selected: null,
      setSelectedId: () => {},
      setPopover,
    });
    const { kind, setKind } = filters;
    const showEveryKind = useCallback(() => {
      if (kind !== "all") setKind("all");
    }, [kind, setKind]);
    const conversion = useItemConversion({
      dataService,
      rangeItems: rows.items,
      contextItems: [],
      todoNodes: rows.todos,
      listDate: TODAY,
      reload: () => setRows(opts.after),
      refetchTodos: async () => {},
      showToast: () => {},
      askConfirm: async () => true,
      seriesConversion: {
        askScope: async () => null,
        release: async () => null,
      },
      closePopover: () => {},
      closeTodoDetail: () => {},
      closeEditor: () => {},
      onConverted: opts.wired === false ? undefined : showEveryKind,
    });
    return { filters, conversion, rows };
  });
  if (opts.kind !== "all") {
    act(() => view.result.current.filters.setKind(opts.kind));
  }
  setPopover.mockClear();
  return { view, setPopover };
}

/** What the grid draws, and the day list, for the one converted id. */
function shownOnTheDay(
  view: ReturnType<typeof convertUnderKind>["view"],
  gridId: string,
): { grid: boolean; list: boolean } {
  const { filters, rows } = view.result.current;
  const day = filters.filterDayRows(rows.items, rows.chips);
  return {
    grid: filters.gridItems.some((i) => i.id === gridId),
    list: day.items.length + day.todoChips.length === 1,
  };
}

const EVENT_DAY: DayRows = { items: [event()], chips: [], todos: [] };
const TODO_DAY: DayRows = {
  items: [],
  chips: [chip("s-1")],
  todos: [todo({ id: "s-1" })],
};

describe("converting a row under a kind filter (#3053)", () => {
  it("shows the new Todo when an event is converted under 予定", async () => {
    const { view } = convertUnderKind({
      before: EVENT_DAY,
      after: TODO_DAY,
      kind: "events",
    });
    await act(async () => view.result.current.conversion.handleConvertToTodo("s-1"));

    await waitFor(() => expect(view.result.current.filters.kind).toBe("all"));
    expect(shownOnTheDay(view, "todochip-s-1")).toEqual({
      grid: true,
      list: true,
    });
  });

  it("shows the new event when a Todo is converted under Todo", async () => {
    const { view } = convertUnderKind({
      before: TODO_DAY,
      after: EVENT_DAY,
      kind: "todos",
    });
    await act(async () =>
      view.result.current.conversion.handleConvertToEvent("s-1"),
    );

    await waitFor(() => expect(view.result.current.filters.kind).toBe("all"));
    expect(shownOnTheDay(view, "s-1")).toEqual({ grid: true, list: true });
  });

  it("would hide the row without the host's callback (the reported bug)", async () => {
    const { view } = convertUnderKind({
      before: EVENT_DAY,
      after: TODO_DAY,
      kind: "events",
      wired: false,
    });
    await act(async () => view.result.current.conversion.handleConvertToTodo("s-1"));

    await waitFor(() =>
      expect(view.result.current.rows.chips).toHaveLength(1),
    );
    expect(view.result.current.filters.kind).toBe("events");
    expect(shownOnTheDay(view, "todochip-s-1")).toEqual({
      grid: false,
      list: false,
    });
  });

  it("leaves the kind and an open bubble alone under すべて", async () => {
    const { view, setPopover } = convertUnderKind({
      before: EVENT_DAY,
      after: TODO_DAY,
      kind: "all",
    });
    await act(async () => view.result.current.conversion.handleConvertToTodo("s-1"));

    await waitFor(() =>
      expect(view.result.current.rows.chips).toHaveLength(1),
    );
    expect(view.result.current.filters.kind).toBe("all");
    // setKind closes the bubble, which an undo may find open on another row.
    expect(setPopover).not.toHaveBeenCalled();
  });
});
