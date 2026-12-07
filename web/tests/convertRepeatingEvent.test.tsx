import { describe, it, expect, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import type {
  DataService,
  RepeatScope,
  RoutineNode,
  ScheduleItem,
} from "@life-editor/shared";
import { useRepeatMutations } from "../src/schedule/useRepeatMutations";
import { useItemConversion } from "../src/schedule/useItemConversion";

/*
 * #2934 — Event → Todo on an occurrence of a series.
 *
 * The two hooks are called the way CalendarTab and ItemPanelHost call them:
 * side by side, with the repeat layer's `seriesConversion` handed to the
 * conversion hook as an argument (#2959). So the question is
 * the Schedule's one scope request, and the split is the #2924
 * runner — what this suite watches is the order of the writes, what a cancel
 * leaves, and what one undo puts back.
 */

// Echo the key, so a toast reads as the sentence it picked.
vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const TODAY = "2026-12-02";
const DAY = "2026-12-05";
const ROUTINE_ID = "routine-1";

function occurrence(over: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: "occ-1",
    date: DAY,
    title: "Morning run",
    startTime: "07:00",
    endTime: "07:30",
    completed: false,
    completedAt: null,
    routineId: ROUTINE_ID,
    sourceDate: DAY,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isDeleted: false,
    deletedAt: null,
    isDismissed: false,
    isAllDay: false,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...over,
  };
}

function routine(over: Partial<RoutineNode> = {}): RoutineNode {
  return {
    id: ROUTINE_ID,
    title: "Morning run",
    startTime: "07:00",
    endTime: "07:30",
    isArchived: false,
    isVisible: true,
    isDeleted: false,
    deletedAt: null,
    order: 0,
    frequencyType: "daily",
    frequencyDays: [],
    frequencyInterval: null,
    frequencyStartDate: "2026-11-01",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...over,
  };
}

const reversal = () => ({
  undo: vi.fn(() => Promise.resolve()),
  redo: vi.fn(() => Promise.resolve()),
});

function setup(
  opts: {
    item?: ScheduleItem;
    routines?: RoutineNode[];
    convertEventToTodo?: () => Promise<unknown>;
    releaseFails?: boolean;
  } = {},
) {
  const item = opts.item ?? occurrence();
  // What each scope's split hands back, so a case can watch one command run
  // the split backwards after the event.
  const reversals = {
    this: reversal(),
    future: reversal(),
    all: reversal(),
  };
  const calls: string[] = [];
  const repeat = {
    convertEventToRoutine: vi.fn(() => Promise.resolve("routine-new")),
    updateRoutine: vi.fn(() => Promise.resolve(true)),
    deleteRoutine: vi.fn(() =>
      Promise.resolve({ deletedScheduleItemIds: [], landed: true }),
    ),
    // Typed through the generic so a case can read the arguments back.
    detachRoutine: vi.fn<
      (
        id: string,
        fromDate?: string,
        opts?: { keepItemIds?: string[]; reversible?: boolean },
      ) => Promise<{
        deletedScheduleItemIds: string[];
        reversal: ReturnType<typeof reversal>;
      }>
    >(() => {
      calls.push("detachRoutine");
      return Promise.resolve({
        deletedScheduleItemIds: ["occ-later"],
        reversal: reversals.all,
      });
    }),
    endRoutineSeries: vi.fn<
      (
        id: string,
        fromDate: string,
        opts?: { keepItemIds?: string[] },
      ) => Promise<{
        deletedScheduleItemIds: string[];
        detachedItems: Array<{ id: string; sourceDate: string | null }>;
        reversal: ReturnType<typeof reversal>;
      }>
    >(() => {
      calls.push("endRoutineSeries");
      return Promise.resolve({
        deletedScheduleItemIds: ["occ-later"],
        detachedItems: [{ id: "occ-1", sourceDate: DAY }],
        reversal: reversals.future,
      });
    }),
    releaseRoutineOccurrence: vi.fn<
      (itemId: string) => Promise<{
        routineId: string;
        sourceDate: string;
        placeholderId: string;
        reversal: ReturnType<typeof reversal>;
      } | null>
    >(() => {
      calls.push("releaseRoutineOccurrence");
      return opts.releaseFails
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({
            routineId: ROUTINE_ID,
            sourceDate: DAY,
            placeholderId: "si-skip",
            reversal: reversals.this,
          });
    }),
    updateFutureOccurrences: vi.fn(() => Promise.resolve(0)),
    ensureRoutineItemsForDateRange: vi.fn(() => Promise.resolve(true)),
    reconcileRoutineScheduleItems: vi.fn(() => Promise.resolve(true)),
  };
  const convertEventToTodo = vi.fn<
    (id: string, init: { order: number }) => Promise<unknown>
  >(() => {
    calls.push("convertEventToTodo");
    return (opts.convertEventToTodo ?? (() => Promise.resolve({})))();
  });
  const convertTodoToEvent = vi.fn<
    (id: string, placement: unknown) => Promise<unknown>
  >(() => {
    calls.push("convertTodoToEvent");
    return Promise.resolve({});
  });
  const dataService = {
    convertEventToTodo,
    convertTodoToEvent,
    dismissScheduleItem: vi.fn(async () => {}),
  } as unknown as DataService;

  const onRepeatConvertFailed = vi.fn();
  const setRangeItems = vi.fn();
  const reload = vi.fn();
  const showToast = vi.fn();
  const closeEditor = vi.fn();
  const askConfirm = vi.fn(async () => true);
  const push = vi.fn();

  const view = renderHook(() => {
    const mutations = useRepeatMutations({
      setRangeItems,
      patchRange: vi.fn(),
      reload,
      rangeStart: "2026-11-30",
      rangeEnd: "2026-12-06",
      today: TODAY,
      selected: item,
      setSelectedId: vi.fn(),
      routines: opts.routines ?? [routine()],
      ...repeat,
      onRepeatConvertFailed,
      applyOccurrencePatch: vi.fn(),
      dismissOccurrence: vi.fn(),
      push,
    });
    const conversion = useItemConversion({
      dataService,
      rangeItems: [item],
      contextItems: [],
      todoNodes: [],
      listDate: TODAY,
      reload,
      refetchTodos: async () => {},
      showToast,
      askConfirm,
      seriesConversion: mutations.seriesConversion,
      closePopover: vi.fn(),
      closeTodoDetail: vi.fn(),
      push,
      closeEditor,
    });
    return { ...mutations, ...conversion };
  });

  const press = () =>
    act(async () => view.result.current.handleConvertToTodo(item.id));
  const answer = (scope: RepeatScope) =>
    act(async () => view.result.current.handleScopeChoose(scope));
  /** Every write either step can make, in one list. */
  const writes = () => [
    ...repeat.detachRoutine.mock.calls,
    ...repeat.endRoutineSeries.mock.calls,
    ...repeat.releaseRoutineOccurrence.mock.calls,
    ...convertEventToTodo.mock.calls,
  ];
  const command = () => {
    expect(push).toHaveBeenCalledTimes(1);
    return push.mock.calls[0][1] as {
      label: string;
      confirm?: { kind: string; scope: string };
      undo: () => Promise<void>;
      redo: () => Promise<void>;
    };
  };
  return {
    view,
    item,
    repeat,
    reversals,
    calls,
    convertEventToTodo,
    convertTodoToEvent,
    onRepeatConvertFailed,
    setRangeItems,
    showToast,
    closeEditor,
    askConfirm,
    push,
    press,
    answer,
    writes,
    command,
  };
}

describe("converting an occurrence of a series asks first (#2934)", () => {
  it("asks once with the Schedule's scope request and writes nothing before the answer", async () => {
    const h = setup();
    await h.press();

    expect(h.view.result.current.scopeRequest).toMatchObject({
      mode: "convert",
      item: { id: "occ-1" },
      scopes: ["this", "future", "all"],
    });
    // The plain path's confirm is not asked as well.
    expect(h.askConfirm).not.toHaveBeenCalled();
    expect(h.writes()).toEqual([]);
    expect(h.closeEditor).not.toHaveBeenCalled();
  });

  it("writes nothing at all when the question is cancelled", async () => {
    const h = setup();
    await h.press();
    await act(async () => h.view.result.current.closeScopeRequest());

    expect(h.view.result.current.scopeRequest).toBeNull();
    expect(h.writes()).toEqual([]);
    expect(h.push).not.toHaveBeenCalled();
    expect(h.showToast).not.toHaveBeenCalled();
    // The editor stays on the row it was asking about.
    expect(h.closeEditor).not.toHaveBeenCalled();
  });

  it("writes nothing when another question takes the dialog's place", async () => {
    const h = setup();
    await h.press();
    await act(async () =>
      h.view.result.current.requestScope({ mode: "delete", item: h.item }),
    );
    await act(async () => h.view.result.current.handleScopeChoose("this"));

    expect(h.writes()).toEqual([]);
  });

  it("offers two choices on the first day of the series, where following is all", async () => {
    const h = setup({ routines: [routine({ frequencyStartDate: DAY })] });
    await h.press();
    expect(h.view.result.current.scopeRequest).toMatchObject({
      mode: "convert",
      scopes: ["this", "all"],
    });
  });
});

describe("each answer takes the row out of its series, then converts it (#2934)", () => {
  it("this one only: releases the row (the series skips the day), then converts", async () => {
    const h = setup();
    await h.press();
    await h.answer("this");

    await waitFor(() =>
      expect(h.showToast).toHaveBeenCalledWith(
        "success",
        "itemConvert.toTodoDone",
      ),
    );
    expect(h.repeat.releaseRoutineOccurrence).toHaveBeenCalledWith("occ-1");
    expect(h.convertEventToTodo).toHaveBeenCalledWith("occ-1", { order: 0 });
    expect(h.calls).toEqual(["releaseRoutineOccurrence", "convertEventToTodo"]);
    expect(h.repeat.endRoutineSeries).not.toHaveBeenCalled();
    expect(h.repeat.detachRoutine).not.toHaveBeenCalled();
    expect(h.closeEditor).toHaveBeenCalledTimes(1);
  });

  it("this and following: ends the series the day before, keeping the open row, then converts", async () => {
    const h = setup();
    await h.press();
    await h.answer("future");

    await waitFor(() => expect(h.convertEventToTodo).toHaveBeenCalled());
    expect(h.repeat.endRoutineSeries).toHaveBeenCalledWith(ROUTINE_ID, DAY, {
      keepItemIds: ["occ-1"],
    });
    expect(h.calls).toEqual(["endRoutineSeries", "convertEventToTodo"]);
    // The days the split trashed leave the range at once.
    const reshape = h.setRangeItems.mock.calls[0][0] as (
      prev: ScheduleItem[],
    ) => ScheduleItem[];
    const after = reshape([
      h.item,
      occurrence({ id: "occ-later", date: "2026-12-06" }),
    ]);
    expect(after.map((i) => i.id)).toEqual(["occ-1"]);
    expect(after[0].routineId).toBeNull();
  });

  it("all: the series goes from today on, keeping the open row, then converts", async () => {
    const h = setup();
    await h.press();
    await h.answer("all");

    await waitFor(() => expect(h.convertEventToTodo).toHaveBeenCalled());
    // From TODAY (fromDate left out), as the editor's "none" detaches: the
    // days before today stay as one-offs. The restoring undo is asked for.
    expect(h.repeat.detachRoutine).toHaveBeenCalledWith(ROUTINE_ID, undefined, {
      keepItemIds: ["occ-1"],
      reversible: true,
    });
    expect(h.calls).toEqual(["detachRoutine", "convertEventToTodo"]);
    // The trashed days leave the range, and the days left behind lose the
    // series as the server unlinked them.
    const reshape = h.setRangeItems.mock.calls[0][0] as (
      prev: ScheduleItem[],
    ) => ScheduleItem[];
    const after = reshape([
      occurrence({ id: "occ-past", date: "2026-11-30" }),
      h.item,
      occurrence({ id: "occ-later", date: "2026-12-06" }),
    ]);
    expect(after.map((i) => [i.id, i.routineId])).toEqual([
      ["occ-past", null],
      ["occ-1", null],
    ]);
  });

  it("all on the series' first day stands in for following", async () => {
    const h = setup({ routines: [routine({ frequencyStartDate: DAY })] });
    await h.press();
    await h.answer("all");

    await waitFor(() => expect(h.convertEventToTodo).toHaveBeenCalled());
    expect(h.repeat.detachRoutine).toHaveBeenCalledTimes(1);
    expect(h.repeat.endRoutineSeries).not.toHaveBeenCalled();
  });
});

describe("one undo gives back the occurrence of the series (#2934)", () => {
  it.each(["this", "future", "all"] as const)(
    "%s: records ONE command; undo restores the event, then the series",
    async (scope) => {
      const h = setup();
      await h.press();
      await h.answer(scope);
      await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));

      const cmd = h.command();
      expect(cmd.label).toBe("convertEventToTodo");
      // Reaches days that are not on screen, so the undo asks first.
      expect(cmd.confirm).toEqual({ kind: "repeat", scope });

      h.calls.length = 0;
      await act(async () => cmd.undo());
      expect(h.convertTodoToEvent).toHaveBeenCalledWith("occ-1", {
        date: DAY,
        startTime: "07:00",
        endTime: "07:30",
        isAllDay: false,
      });
      expect(h.reversals[scope].undo).toHaveBeenCalledTimes(1);
      // The event first: the series' relink writes the event's own row.
      expect(h.calls[0]).toBe("convertTodoToEvent");
      expect(h.convertTodoToEvent.mock.invocationCallOrder[0]).toBeLessThan(
        h.reversals[scope].undo.mock.invocationCallOrder[0],
      );

      await act(async () => cmd.redo());
      expect(h.reversals[scope].redo).toHaveBeenCalledTimes(1);
      expect(h.reversals[scope].redo.mock.invocationCallOrder[0]).toBeLessThan(
        h.convertEventToTodo.mock.invocationCallOrder[1],
      );
    },
  );
});

describe("a conversion that does not land after the split (#2934)", () => {
  it("puts the series back and says the conversion failed, recording nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({
      convertEventToTodo: () => Promise.reject(new Error("offline")),
    });
    await h.press();
    await h.answer("future");

    await waitFor(() =>
      expect(h.showToast).toHaveBeenCalledWith("danger", "itemConvert.failed"),
    );
    expect(h.reversals.future.undo).toHaveBeenCalledTimes(1);
    expect(h.push).not.toHaveBeenCalled();
    expect(h.showToast).not.toHaveBeenCalledWith("success", expect.anything());
  });

  it("says the repeat is not as it was when it cannot be put back either", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({
      convertEventToTodo: () => Promise.reject(new Error("offline")),
    });
    h.reversals.this.undo.mockImplementation(() =>
      Promise.reject(new Error("offline")),
    );
    await h.press();
    await h.answer("this");

    await waitFor(() =>
      expect(h.showToast).toHaveBeenCalledWith(
        "danger",
        "itemConvert.failedSeriesChanged",
      ),
    );
    // Never "nothing changed" over a series that was split.
    expect(h.showToast).not.toHaveBeenCalledWith(
      "danger",
      "itemConvert.failed",
    );
    expect(h.push).not.toHaveBeenCalled();
  });

  it("converts nothing when the row could not leave its series, and says so once", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = setup({ releaseFails: true });
    await h.press();
    await h.answer("this");

    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("convert"),
    );
    expect(h.convertEventToTodo).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
    expect(h.showToast).not.toHaveBeenCalled();
  });
});
