import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useScheduleItemsAPI } from "../src/hooks/useScheduleItemsAPI";
import type { ScheduleItemsViewMirror } from "../src/hooks/useScheduleItemsViewMirror";
import type { UndoRedoLike } from "../src/hooks/useTodoTreeHistory";
import { createBumpableSync } from "./helpers/bumpableSync";
import type { ScheduleItem } from "../src/types/schedule";
import type { DataService } from "../src/services/DataService";
import {
  scheduleItemToRows,
  scheduleItemUpdatesToPatches,
} from "../src/services/scheduleItemMapper";
import { SupabaseScheduleItemsService } from "../src/services/SupabaseDataService";
import { DEFAULT_REMINDER_LEAD_MINUTES } from "../src/utils/reminderSchedule";
import { makeFakePostgrest } from "./helpers/fakePostgrest";

/*
 * The write surface pulled out of useScheduleItemsAPI in the #675 split,
 * exercised through the composer — the real entry point, so a wiring slip in
 * the split shows up here too.
 *
 * undoRedoDomainWiring already covers update / toggleComplete / delete on a
 * day the hook is NOT anchored on (#568). This suite takes the three paths it
 * never touches — create, dismiss/undismiss, bulk delete — plus the one rule
 * that only create can state: an undo command reads the anchored date LIVE
 * (#304 child-2), so a redo that fires after the user paged to another day
 * must not splice the row into the day now on screen.
 */

const { wrapper } = createBumpableSync();
const TODAY = "2026-08-13";

function item(id: string, overrides: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id,
    date: TODAY,
    title: id,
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
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z",
    ...overrides,
  };
}

/** Records the commands instead of keeping a stack, so a test can run them. */
function makeHistory() {
  const commands: Array<{ label: string; undo: () => void | Promise<void>; redo: () => void | Promise<void> }> =
    [];
  const undoRedo: UndoRedoLike = {
    push: (_domain, command) => {
      commands.push(command);
    },
    undo: () => {},
    redo: () => {},
    canUndo: () => false,
    canRedo: () => false,
    clear: () => {},
  };
  return { undoRedo, commands, labels: () => commands.map((c) => c.label) };
}

function makeDS(overrides: Partial<Record<string, unknown>> = {}) {
  const ds = {
    fetchScheduleItemsByDateAll: vi.fn(() =>
      Promise.resolve<ScheduleItem[]>([]),
    ),
    fetchDeletedScheduleItems: vi.fn(() => Promise.resolve<ScheduleItem[]>([])),
    createScheduleItem: vi.fn((id: string, date: string, title: string) =>
      Promise.resolve(item(id, { date, title })),
    ),
    /*
     * #1374: create resolves the reminder default and, when there is one,
     * follows up with a patch. Every create in this suite goes through it,
     * so the stub has to answer or the create path dies before onSaved.
     */
    updateScheduleItem: vi.fn((id: string, updates: Partial<ScheduleItem>) =>
      Promise.resolve(item(id, updates)),
    ),
    toggleScheduleItemComplete: vi.fn((id: string) =>
      Promise.resolve(item(id, { completed: true })),
    ),
    softDeleteScheduleItem: vi.fn(() => Promise.resolve()),
    restoreScheduleItem: vi.fn(() => Promise.resolve()),
    dismissScheduleItem: vi.fn(() => Promise.resolve()),
    undismissScheduleItem: vi.fn(() => Promise.resolve()),
    bulkDeleteScheduleItems: vi.fn(() => Promise.resolve(0)),
    ...overrides,
  } as unknown as DataService;
  return { ds };
}

/** A calendar host's range store, the shape useScheduleItemsViewMirror expects. */
function makeFakeMirror(initial: ScheduleItem[] = []) {
  let rows = [...initial];
  const mirror: ScheduleItemsViewMirror = {
    find: (id) => rows.find((r) => r.id === id),
    upsert: (row) => {
      rows = [...rows.filter((r) => r.id !== row.id), row];
    },
    patch: (id, next) => {
      rows = rows.map((r) => (r.id === id ? { ...r, ...next } : r));
    },
    remove: (id) => {
      rows = rows.filter((r) => r.id !== id);
    },
  };
  return { mirror, rows: () => rows };
}

async function renderAPI(
  ds: DataService,
  undoRedo: UndoRedoLike,
  date = TODAY,
) {
  const hook = renderHook(
    ({ d }: { d: string }) =>
      useScheduleItemsAPI({ dataService: ds, undoRedo, date: d }),
    { wrapper, initialProps: { d: date } },
  );
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

/** The real service over tables that hold `event`, whose payload is `row`. */
function makeStoredEvent(event: ScheduleItem) {
  const fake = makeFakePostgrest("user-1");
  const { meta, payload } = scheduleItemToRows(event, "user-1");
  const at = "2026-08-01T00:00:00.000Z";
  fake.tables.items_meta.push({ ...meta, created_at: at, updated_at: at });
  fake.tables.events_payload.push({ ...payload, is_deleted_cache: false });
  const service = new SupabaseScheduleItemsService(
    fake.client,
  ) as unknown as DataService;
  return { fake, service, row: fake.tables.events_payload[0] };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("create", () => {
  it("shows the optimistic row, persists it, then swaps in the saved one", async () => {
    const { ds } = makeDS();
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    const saved: ScheduleItem[] = [];
    let id = "";
    act(() => {
      id = hook.result.current.createScheduleItem(
        TODAY,
        "standup",
        "09:00",
        "09:15",
        { memo: "daily", isAllDay: false, onSaved: (s) => saved.push(s!) },
      );
    });

    // On screen before the write settles — that is what "optimistic" buys.
    expect(hook.result.current.items.map((i) => i.title)).toEqual(["standup"]);
    expect(ds.createScheduleItem).toHaveBeenCalledWith(
      id,
      TODAY,
      "standup",
      "09:00",
      "09:15",
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      "daily",
      // #3181: the last day, which a one-day event does not have.
      undefined,
    );
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].id).toBe(id);
    expect(hook.result.current.items).toHaveLength(1);
    // #1374: the create-time reminder default lands as a follow-up patch
    // rather than one more positional argument on the create signature.
    expect(ds.updateScheduleItem).toHaveBeenCalledWith(id, {
      reminderOffset: DEFAULT_REMINDER_LEAD_MINUTES,
    });
  });

  /*
   * #1374: the row exists by the time the reminder patch runs, so its
   * failure must not be reported as a failed create — the caller would see
   * onSaved(null) for an event already on the calendar.
   */
  it("still reports the create as saved when the reminder patch fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ds } = makeDS({
      updateScheduleItem: vi.fn(() => Promise.reject(new Error("offline"))),
    });
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    const saved: Array<ScheduleItem | null> = [];
    let id = "";
    act(() => {
      id = hook.result.current.createScheduleItem(
        TODAY,
        "standup",
        "09:00",
        "09:15",
        { isAllDay: false, onSaved: (s) => saved.push(s) },
      );
    });

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]?.id).toBe(id);
    expect(hook.result.current.items).toHaveLength(1);
  });

  // #376: the id the caller got back names a row that is only ABOUT to exist.
  // A caller writing an FK against it has to hear about the failure.
  it("reports a failed write as onSaved(null) and keeps no promise", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ds } = makeDS({
      createScheduleItem: vi.fn(() => Promise.reject(new Error("offline"))),
    });
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    const saved: Array<ScheduleItem | null> = [];
    act(() => {
      hook.result.current.createScheduleItem(TODAY, "t", "09:00", "10:00", {
        onSaved: (s) => saved.push(s),
      });
    });
    await waitFor(() => expect(saved).toEqual([null]));
  });

  it("keeps a create for another day off the anchored list but still persists it", async () => {
    const { ds } = makeDS();
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    act(() => {
      hook.result.current.createScheduleItem(
        "2026-08-20",
        "off-day",
        "09:00",
        "10:00",
      );
    });
    expect(hook.result.current.items).toEqual([]);
    expect(ds.createScheduleItem).toHaveBeenCalledTimes(1);
  });

  it("undoes into a soft delete and redoes into a restore", async () => {
    const { ds } = makeDS();
    const { undoRedo, commands, labels } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);
    const { mirror, rows } = makeFakeMirror();
    act(() => {
      hook.result.current.registerViewMirror(mirror);
    });

    let id = "";
    // #1638 W4: the command is pushed once the row EXISTS, so the create has
    // to settle before there is anything to undo. Before the write lands the
    // stack is still empty — asserted here so the order cannot quietly go back.
    act(() => {
      id = hook.result.current.createScheduleItem(
        TODAY,
        "standup",
        "09:00",
        "09:15",
      );
    });
    expect(labels()).toEqual([]);
    await act(async () => {});
    expect(labels()).toEqual(["createScheduleItem"]);

    await act(() => commands[0].undo());
    expect(hook.result.current.items).toEqual([]);
    expect(ds.softDeleteScheduleItem).toHaveBeenCalledWith(id);
    // #568: the grid reads its own store, so the row has to leave that too.
    expect(rows()).toHaveLength(0);

    await act(() => commands[0].redo());
    expect(hook.result.current.items.map((i) => i.id)).toEqual([id]);
    expect(ds.restoreScheduleItem).toHaveBeenCalledWith(id);
    expect(rows().map((r) => r.id)).toEqual([id]);
  });

  // #304 child-2: the command captured day A, but by the time Ctrl+Shift+Z
  // fires the view may sit on day B. Comparing against the CAPTURED date would
  // splice a day-A row into day B's list.
  it("does not splice the row back in when the view has moved to another day", async () => {
    const { ds } = makeDS();
    const { undoRedo, commands } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    await act(async () => {
      hook.result.current.createScheduleItem(
        TODAY,
        "standup",
        "09:00",
        "09:15",
      );
    });
    await act(() => commands[0].undo());

    hook.rerender({ d: "2026-08-20" });
    await waitFor(() => expect(hook.result.current.date).toBe("2026-08-20"));

    await act(() => commands[0].redo());
    expect(hook.result.current.items).toEqual([]);
    // The DB write still happens — the row exists again, it is just off-screen.
    expect(ds.restoreScheduleItem).toHaveBeenCalledTimes(1);
  });
});

describe("an event's last day (#3181)", () => {
  /** What the DB would be sent for the nth update. */
  const sent = (ds: DataService, call: number) => {
    const [, updates] = vi.mocked(ds.updateScheduleItem).mock.calls[call];
    return scheduleItemUpdatesToPatches(updates, "user-1", "now").payloadPatch;
  };

  async function renderWith(row: ScheduleItem, date = TODAY) {
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() => Promise.resolve([row])),
    });
    const { undoRedo, commands } = makeHistory();
    const hook = await renderAPI(ds, undoRedo, date);
    return { ds, commands, hook };
  }

  it("goes to the service with the create, and onto the optimistic row", async () => {
    const { ds } = makeDS();
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    act(() => {
      hook.result.current.createScheduleItem(TODAY, "trip", "22:00", "06:00", {
        endDate: "2026-08-15",
      });
    });

    expect(hook.result.current.items[0].endDate).toBe("2026-08-15");
    expect(vi.mocked(ds.createScheduleItem).mock.calls[0][11]).toBe(
      "2026-08-15",
    );
    await act(async () => {});
  });

  it("is not kept when it is the first day", async () => {
    const { ds } = makeDS();
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    act(() => {
      hook.result.current.createScheduleItem(TODAY, "one", "09:00", "10:00", {
        endDate: TODAY,
      });
    });

    expect("endDate" in hook.result.current.items[0]).toBe(false);
    expect(
      vi.mocked(ds.createScheduleItem).mock.calls[0][11],
    ).toBeUndefined();
    await act(async () => {});
  });

  it("shows a create that started earlier and runs over the anchored day", async () => {
    const { ds } = makeDS();
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    act(() => {
      hook.result.current.createScheduleItem(
        "2026-08-11",
        "trip",
        "09:00",
        "10:00",
        { endDate: "2026-08-14" },
      );
    });

    expect(hook.result.current.items.map((i) => i.title)).toEqual(["trip"]);
    await act(async () => {});
  });

  it("is written as NULL again by the undo of giving one to a one-day event", async () => {
    const { ds, commands, hook } = await renderWith(item("s-1"));

    act(() => {
      hook.result.current.updateScheduleItem("s-1", { endDate: "2026-08-15" });
    });
    await act(async () => {});
    expect(sent(ds, 0)).toEqual({ end_date: "2026-08-15" });
    expect(hook.result.current.items[0].endDate).toBe("2026-08-15");

    await act(() => commands[0].undo());
    expect(sent(ds, 1)).toEqual({ end_date: null });
    expect(hook.result.current.items[0].endDate).toBeUndefined();

    await act(() => commands[0].redo());
    expect(sent(ds, 2)).toEqual({ end_date: "2026-08-15" });
  });

  it("comes back with the first day when a move is undone", async () => {
    const { ds, commands, hook } = await renderWith(
      item("s-1", { endDate: "2026-08-15" }),
    );

    act(() => {
      hook.result.current.updateScheduleItem("s-1", {
        date: "2026-08-20",
        endDate: "2026-08-22",
      });
    });
    await act(async () => {});
    await act(() => commands[0].undo());

    expect(sent(ds, 1)).toEqual({ start_at: TODAY, end_date: "2026-08-15" });
  });

  // The DB can refuse the dates after the title of the same save is stored.
  it("tells the caller when the write did not land, and only then", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ds, hook } = await renderWith(item("s-1"));
    const onFailed = vi.fn();
    const edit = () =>
      act(async () => {
        hook.result.current.updateScheduleItem(
          "s-1",
          { title: "trip", endDate: "2026-08-15" },
          { onFailed },
        );
      });

    await edit();
    expect(onFailed).not.toHaveBeenCalled();

    vi.mocked(ds.updateScheduleItem).mockRejectedValueOnce(
      new Error("violates check constraint"),
    );
    await edit();
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it("undoes to none when the row it had ended on its first day", async () => {
    const { ds, commands, hook } = await renderWith(
      item("s-1", { endDate: TODAY }),
    );
    await act(async () => {
      hook.result.current.updateScheduleItem("s-1", { endDate: "2026-08-15" });
    });
    await act(() => commands[0].undo());
    expect(sent(ds, 1)).toEqual({ end_date: null });
  });

  /*
   * Over the real service and the 0049 CHECKs. The undo knows the first day it
   * moved and nothing of the last day given since, and the two would be one
   * day. Stored like that, the event looked like a one-day event that no
   * later move could be saved for.
   */
  it("refuses an undo that would put the first day on the last, and moves nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { service, row } = makeStoredEvent(
      item("s-1", { date: "2026-08-12" }),
    );
    const { undoRedo, commands } = makeHistory();
    const hook = await renderAPI(service, undoRedo, "2026-08-12");
    const { mirror, rows } = makeFakeMirror([...hook.result.current.items]);
    act(() => {
      hook.result.current.registerViewMirror(mirror);
    });
    const move = (patch: Partial<ScheduleItem>, onFailed?: () => void) =>
      act(async () => {
        hook.result.current.updateScheduleItem("s-1", patch, { onFailed });
        mirror.patch("s-1", patch);
      });

    await move({ date: "2026-08-10" });
    await waitFor(() => expect(row.start_at).toBe("2026-08-10"));
    row.end_date = "2026-08-12"; // update_schedule_item, from the MCP

    await act(async () => {
      await expect(commands[0].undo()).rejects.toThrow(/end_date_range/);
    });
    const stored = { start_at: "2026-08-10", end_date: "2026-08-12" };
    expect(row).toMatchObject(stored);
    expect(rows()[0].date).toBe("2026-08-10");

    // The same move made by hand is refused the same way, and says so.
    const onFailed = vi.fn();
    await move({ date: "2026-08-12" }, onFailed);
    await waitFor(() => expect(onFailed).toHaveBeenCalledTimes(1));
    expect(row).toMatchObject(stored);

    // Once the row is read again its days move together, past the old last one.
    await move({ date: "2026-08-13", endDate: "2026-08-15" });
    await waitFor(() =>
      expect(row).toMatchObject({
        start_at: "2026-08-13",
        end_date: "2026-08-15",
      }),
    );
  });

  it("is cleared by a patch that brings it back to the first day", async () => {
    const { ds, hook } = await renderWith(
      item("s-1", { endDate: "2026-08-15" }),
    );

    act(() => {
      hook.result.current.updateScheduleItem("s-1", { endDate: TODAY });
    });
    await act(async () => {});

    expect(sent(ds, 0)).toEqual({ end_date: null });
    expect(hook.result.current.items[0].endDate).toBeUndefined();
  });
});

/*
 * #3181 — an edit whose write is refused. What it painted comes off both lists
 * again, or the next edit would take it for the value to undo to. The day is
 * read again after that, but the read after a lost write is likely lost too:
 * here every one of them is, unless a test answers it.
 */
describe("an edit that did not land", () => {
  const offline = () => new Error("Failed to fetch");

  /** The row in the grid's list, and in the anchored day's only on TODAY. */
  async function renderOnGrid(row: ScheduleItem) {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() =>
        Promise.resolve(row.date === TODAY ? [row] : []),
      ),
    });
    const { undoRedo, commands } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);
    const { mirror, rows } = makeFakeMirror([row]);
    act(() => {
      hook.result.current.registerViewMirror(mirror);
    });
    vi.mocked(ds.fetchScheduleItemsByDateAll)
      .mockClear()
      .mockRejectedValue(offline());
    return {
      ds,
      commands,
      hook,
      mirror,
      /** The host's order: the hook first, then its own list. */
      edit: (
        patch: Partial<ScheduleItem>,
        opts?: { skipUndo?: boolean; onFailed?: () => void },
      ) =>
        act(async () => {
          hook.result.current.updateScheduleItem(row.id, patch, opts);
          mirror.patch(row.id, patch);
        }),
      /** The row in every list that holds it. */
      shown: () => [...hook.result.current.items, ...rows()],
      /** The next write, left open until the test settles it. */
      holdWrite: () => {
        let refuse: () => void = () => {};
        vi.mocked(ds.updateScheduleItem).mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              refuse = () => reject(offline());
            }),
        );
        return () => act(async () => refuse());
      },
      /** The next read of the day, left open until the test answers it. */
      holdRead: () => {
        let answer: (rows: ScheduleItem[]) => void = () => {};
        vi.mocked(ds.fetchScheduleItemsByDateAll).mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        );
        return (rows: ScheduleItem[]) => act(async () => answer(rows));
      },
      written: () =>
        vi.mocked(ds.updateScheduleItem).mock.calls.map(([, u]) => u),
    };
  }

  const expectShown = (
    rows: ScheduleItem[],
    count: number,
    fields: Partial<ScheduleItem>,
  ) => {
    expect(rows).toHaveLength(count);
    for (const row of rows) expect(row).toMatchObject(fields);
  };

  describe.each([
    ["today", TODAY, 2],
    ["another day", "2026-08-20", 1],
  ])("on %s", (_name, date, lists) => {
    it("leaves the next edit to be undone to what was stored", async () => {
      const grid = await renderOnGrid(item("s-1", { date }));
      vi.mocked(grid.ds.updateScheduleItem).mockRejectedValueOnce(offline());

      await grid.edit({ date: "2026-08-25" });
      expect(grid.ds.fetchScheduleItemsByDateAll).toHaveBeenCalledTimes(1);
      expectShown(grid.shown(), lists, { date });
      // `error` has the calendar give its whole screen to a load error.
      expect(grid.hook.result.current.error).toBeNull();

      await grid.edit({ date: "2026-08-24" });
      await act(() => grid.commands[1].undo());
      expect(grid.written()[2]).toEqual({ date });
      expectShown(grid.shown(), lists, { date });
    });

    it("keeps a newer value of the same field, undone to what was stored", async () => {
      const grid = await renderOnGrid(item("s-1", { date }));
      const refuse = grid.holdWrite();
      await grid.edit({ date: "2026-08-25" });
      await grid.edit({ date: "2026-08-24" });

      await refuse();
      expectShown(grid.shown(), lists, { date: "2026-08-24" });

      // Copied off the screen while the refused day was still on it.
      await act(() => grid.commands[1].undo());
      expect(grid.written()[2]).toEqual({ date });
    });

    it("keeps another field saved meanwhile", async () => {
      const grid = await renderOnGrid(item("s-1", { date }));
      const refuse = grid.holdWrite();
      await grid.edit({ date: "2026-08-25" });
      await grid.edit({ memo: "passport" });

      await refuse();
      expectShown(grid.shown(), lists, { date, memo: "passport" });
    });
  });

  it.each([
    ["in the order they were made", [0, 1]],
    ["in the other order", [1, 0]],
  ])("is back to what was stored when two are refused %s", async (_n, order) => {
    const grid = await renderOnGrid(item("s-1"));
    const refusals = [grid.holdWrite()];
    await grid.edit({ date: "2026-08-15" });
    refusals.push(grid.holdWrite());
    await grid.edit({ date: "2026-08-14" });

    for (const i of order) await refusals[i]();
    expectShown(grid.shown(), 2, { date: TODAY });
  });

  /*
   * Over the real service: the row moved, the answer got lost, and the client
   * cannot tell that from a write that failed.
   */
  it("is undone to the day it did reach when only the answer was lost", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { fake, service, row } = makeStoredEvent(item("s-1"));
    const { undoRedo, commands } = makeHistory();
    const hook = await renderAPI(service, undoRedo);
    const { mirror } = makeFakeMirror([...hook.result.current.items]);
    act(() => {
      hook.result.current.registerViewMirror(mirror);
    });
    const range = ["2026-08-01", "2026-08-31"] as const;
    const reload = async () => {
      const list = await service.fetchScheduleItemsByDateRange(...range);
      for (const found of list) mirror.upsert(found);
    };
    const move = (date: string) =>
      act(async () => {
        hook.result.current.updateScheduleItem(
          "s-1",
          { date },
          { onFailed: () => void reload() },
        );
        mirror.patch("s-1", { date });
      });

    fake.loseAnswer.current = (table) =>
      table === "events_payload" ? { message: "Failed to fetch" } : null;
    await move("2026-08-15");
    await waitFor(() => expect(mirror.find("s-1")?.date).toBe("2026-08-15"));
    expect(row.start_at).toBe("2026-08-15");
    // It is not on the anchored day any more.
    await waitFor(() => expect(hook.result.current.items).toEqual([]));
    fake.loseAnswer.current = null;

    await move("2026-08-16");
    await waitFor(() => expect(row.start_at).toBe("2026-08-16"));
    await act(() => commands[1].undo());
    expect(row.start_at).toBe("2026-08-15");
  });

  // 15 → 14 → 15, and only the first is lost: what it wrote is on screen, but
  // it is the third that put it there.
  it("leaves a value written again since as it is stored", async () => {
    const grid = await renderOnGrid(item("s-1"));
    const refuse = grid.holdWrite();
    await grid.edit(
      { date: "2026-08-15" },
      { onFailed: () => grid.mirror.patch("s-1", { date: "2026-08-15" }) },
    );
    await grid.edit({ date: "2026-08-14" });
    await grid.edit({ date: "2026-08-15" });

    const answer = grid.holdRead();
    await refuse();
    await answer([]);
    expectShown(grid.shown(), 1, { date: "2026-08-15" });

    await grid.edit({ date: "2026-08-16" });
    await act(() => grid.commands[3].undo());
    expect(grid.written()[4]).toEqual({ date: "2026-08-15" });
  });

  describe("the day read again after it", () => {
    type Grid = Awaited<ReturnType<typeof renderOnGrid>>;
    const late = [item("late")];

    it("takes the place of what was put back", async () => {
      const grid = await renderOnGrid(item("s-1"));
      const answer = grid.holdRead();
      vi.mocked(grid.ds.updateScheduleItem).mockRejectedValueOnce(offline());
      await grid.edit({ title: "renamed" });
      await answer(late);
      expect(grid.hook.result.current.items).toEqual(late);
    });

    it("does not take off a memo saved while it was out", async () => {
      const grid = await renderOnGrid(item("s-1"));
      const answer = grid.holdRead();
      vi.mocked(grid.ds.updateScheduleItem).mockRejectedValueOnce(offline());
      await grid.edit({ date: "2026-08-15" });
      await grid.edit({ memo: "passport" });
      await answer([item("s-1")]);
      expectShown(grid.shown(), 2, { date: TODAY, memo: "passport" });
    });

    it.each<[string, (grid: Grid) => unknown]>([
      ["an undo", (g) => g.commands[0].undo()],
      ["a redo", (g) => g.commands[0].redo()],
      ["a completion", (g) => g.hook.result.current.toggleComplete("s-1")],
      [
        "a create",
        (g) =>
          g.hook.result.current.createScheduleItem(
            TODAY,
            "new",
            "09:00",
            "10:00",
          ),
      ],
      ["a delete", (g) => g.hook.result.current.deleteScheduleItem("s-1")],
    ])("is dropped for %s begun while it was out", async (_name, write) => {
      const grid = await renderOnGrid(item("s-1"));
      await grid.edit({ memo: "passport" });
      const answer = grid.holdRead();
      vi.mocked(grid.ds.updateScheduleItem).mockRejectedValueOnce(offline());
      await grid.edit({ title: "renamed" });

      await act(async () => {
        await write(grid);
      });
      await answer(late);
      expect(grid.hook.result.current.items).not.toEqual(late);
    });

    it("is not waited for while another write is still out", async () => {
      const grid = await renderOnGrid(item("s-1"));
      const refuse = grid.holdWrite();
      await grid.edit({ date: "2026-08-15" });
      grid.holdWrite();
      await grid.edit({ memo: "passport" });

      vi.mocked(grid.ds.fetchScheduleItemsByDateAll).mockResolvedValue([
        item("s-1"),
      ]);
      await refuse();
      expectShown(grid.shown(), 2, { date: TODAY, memo: "passport" });
    });

    it("is dropped when another day is shown by then", async () => {
      const grid = await renderOnGrid(item("s-1"));
      const answer = grid.holdRead();
      vi.mocked(grid.ds.updateScheduleItem).mockRejectedValueOnce(offline());
      await grid.edit({ title: "renamed" });

      const next = [item("s-2", { date: "2026-08-20" })];
      vi.mocked(grid.ds.fetchScheduleItemsByDateAll).mockResolvedValue(next);
      grid.hook.rerender({ d: "2026-08-20" });
      await waitFor(() =>
        expect(grid.hook.result.current.items).toEqual(next),
      );
      await answer(late);
      expect(grid.hook.result.current.items).toEqual(next);
    });
  });

  it("gets its end date back, on a copy that lost the field as well", async () => {
    const grid = await renderOnGrid(item("s-1", { endDate: "2026-08-15" }));
    const refuse = grid.holdWrite();
    await grid.edit({ endDate: undefined });
    act(() => grid.mirror.upsert(item("s-1")));

    await refuse();
    expectShown(grid.shown(), 2, { endDate: "2026-08-15" });
  });

  it("is put back before the host is told, undoable or not", async () => {
    const grid = await renderOnGrid(item("s-1"));
    vi.mocked(grid.ds.updateScheduleItem).mockRejectedValueOnce(offline());
    let told: string | undefined;
    await grid.edit(
      { title: "renamed" },
      {
        skipUndo: true,
        onFailed: () => {
          told = grid.mirror.find("s-1")?.title;
        },
      },
    );
    expect(told).toBe("s-1");
    expectShown(grid.shown(), 2, { title: "s-1" });
    expect(grid.commands).toEqual([]);
  });
});

describe("dismiss / undismiss", () => {
  it("dismisses, and undo brings the row back to the grid whole", async () => {
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() => Promise.resolve([item("s-1")])),
    });
    const { undoRedo, commands, labels } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);
    // The host drops dismissed rows entirely, so its store starts empty here —
    // which is exactly why the undo has to upsert a whole row, not patch a field.
    const { mirror, rows } = makeFakeMirror();
    act(() => {
      hook.result.current.registerViewMirror(mirror);
    });

    act(() => hook.result.current.dismiss("s-1"));
    expect(hook.result.current.items[0].isDismissed).toBe(true);
    expect(ds.dismissScheduleItem).toHaveBeenCalledWith("s-1");
    expect(labels()).toEqual(["dismissScheduleItem"]);

    await act(() => commands[0].undo());
    expect(hook.result.current.items[0].isDismissed).toBe(false);
    expect(ds.undismissScheduleItem).toHaveBeenCalledWith("s-1");
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ id: "s-1", isDismissed: false });

    await act(() => commands[0].redo());
    expect(rows()).toHaveLength(0);
  });

  // Undo-free on purpose: undismiss IS the undo of a dismiss, and the button
  // that offers it only exists on rows the user already dismissed.
  // #1638 (A-02): "bring the skipped day back" is the mirror image of the skip
  // next to it, and the skip has been undoable since #568. One of the pair
  // being final read as a bug in the other.
  it("undismisses, and the undo skips the day again", async () => {
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() =>
        Promise.resolve([item("s-1", { isDismissed: true })]),
      ),
    });
    const { undoRedo, commands, labels } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);
    const { mirror, rows } = makeFakeMirror();
    act(() => hook.result.current.registerViewMirror(mirror));

    act(() => void hook.result.current.undismiss("s-1"));
    expect(hook.result.current.items[0].isDismissed).toBe(false);
    expect(ds.undismissScheduleItem).toHaveBeenCalledWith("s-1");
    expect(labels()).toEqual(["undismissScheduleItem"]);

    await act(() => commands[0].undo());
    expect(hook.result.current.items[0].isDismissed).toBe(true);
    expect(ds.dismissScheduleItem).toHaveBeenCalledWith("s-1");
    // The grid drops a dismissed row entirely, so the undo takes it off there.
    expect(rows()).toHaveLength(0);

    await act(() => commands[0].redo());
    expect(hook.result.current.items[0].isDismissed).toBe(false);
    expect(ds.undismissScheduleItem).toHaveBeenCalledTimes(2);
  });
});

describe("bulk delete", () => {
  it("drops every id from the list and reports what the service deleted", async () => {
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() =>
        Promise.resolve([item("s-1"), item("s-2"), item("s-3")]),
      ),
      bulkDeleteScheduleItems: vi.fn(() => Promise.resolve(2)),
    });
    const { undoRedo, labels } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    let deleted = -1;
    await act(async () => {
      deleted = await hook.result.current.bulkDeleteScheduleItems([
        "s-1",
        "s-3",
      ]);
    });
    expect(deleted).toBe(2);
    expect(hook.result.current.items.map((i) => i.id)).toEqual(["s-2"]);
    // #1638 (A-10): one command for the batch — it was one action, so one
    // Ctrl+Z reverses it. Trash stays the longer-lived recovery path.
    expect(labels()).toEqual(["deleteScheduleItem"]);
  });

  it("restores every row of the batch on undo, and re-deletes on redo", async () => {
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() =>
        Promise.resolve([item("s-1"), item("s-2")]),
      ),
      bulkDeleteScheduleItems: vi.fn(() => Promise.resolve(2)),
    });
    const { undoRedo, commands } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    await act(async () => {
      await hook.result.current.bulkDeleteScheduleItems(["s-1", "s-2"]);
    });
    await act(() => commands[0].undo());
    expect(hook.result.current.items.map((i) => i.id).sort()).toEqual([
      "s-1",
      "s-2",
    ]);
    expect(ds.restoreScheduleItem).toHaveBeenCalledWith("s-1");
    expect(ds.restoreScheduleItem).toHaveBeenCalledWith("s-2");

    await act(() => commands[0].redo());
    expect(hook.result.current.items).toEqual([]);
    expect(ds.bulkDeleteScheduleItems).toHaveBeenCalledTimes(2);
  });

  it("returns 0 when the service fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ds } = makeDS({
      fetchScheduleItemsByDateAll: vi.fn(() => Promise.resolve([item("s-1")])),
      bulkDeleteScheduleItems: vi.fn(() => Promise.reject(new Error("boom"))),
    });
    const { undoRedo } = makeHistory();
    const hook = await renderAPI(ds, undoRedo);

    let deleted = -1;
    await act(async () => {
      deleted = await hook.result.current.bulkDeleteScheduleItems(["s-1"]);
    });
    expect(deleted).toBe(0);
  });
});
