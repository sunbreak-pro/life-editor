import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { renderHook, act, waitFor } from "@testing-library/react";
import {
  SYNC_DOMAINS,
  SyncContext,
  clearDomainSnapshots,
  useRoutinesAPI,
  writeDomainSnapshot,
  type RoutineNode,
  type ScheduleItem,
  type WebSyncContextValue,
} from "@life-editor/shared";
import { stubDataService } from "./helpers";
import { useScheduleRepeats } from "../src/schedule/useScheduleRepeats";
import type { UseScheduleRepeatsArgs } from "../src/schedule/useScheduleRepeats";
import { useRepeatRevealIntent } from "../src/schedule/useScheduleShellIntents";

/*
 * #889 — the Calendar host's repeat half, pulled out of CalendarTab.
 *
 * CalendarTab needs the whole Provider stack plus real layout to render, and
 * jsdom has neither, so nothing in this file was reachable from a test before.
 * What that hid is a rule about work that must happen first, plus one about
 * ORDER — neither of which shows up in the markup:
 *
 *   - opening a row MATERIALISES the destination day before navigating.
 *     Nothing on the nav path generates occurrences, so without it a jump onto
 *     a future-dated repeat lands on an empty day with nothing to open — the
 *     exact unreachability #408 exists to fix.
 *   - it clears the filters FIRST (#520). The destination is by definition
 *     repeat-generated, so with #466 on it is folded away the moment it is
 *     fetched.
 *
 * #2990 took the side column's repeat list away, and with it the row panel,
 * the press-by-width and the series delete (the list lives in Settings now,
 * #3040). What is left is the jump, which Settings' 「次の回を表示」 reaches
 * through `requestReveal`.
 *
 * `useTranslation` is stubbed to echo its key, plus the interpolated name when
 * the call passes one.
 */

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${String(vars.name)}` : key,
  }),
}));

const NOW = new Date("2026-08-16T09:00:00");

function routine(
  id: string,
  overrides: Partial<RoutineNode> = {},
): RoutineNode {
  return {
    id,
    title: id,
    startTime: "08:00",
    endTime: "09:00",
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
    ...overrides,
  };
}

function item(id: string, overrides: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id,
    date: "2026-08-16",
    title: id,
    startTime: "08:00",
    endTime: "09:00",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    createdAt: "2026-08-16T00:00:00.000Z",
    updatedAt: "2026-08-16T00:00:00.000Z",
    ...overrides,
  };
}

function setup(
  options: Partial<UseScheduleRepeatsArgs> & {
    isWide?: boolean;
    sidebarTab?: string;
  } = {},
) {
  // The column's tab went with #2990; a case still written against it passes
  // one, and it no longer means anything to the hook.
  const overrides = { ...options };
  delete overrides.sidebarTab;
  const setAnchorDate = vi.fn((key: string) => void key);
  const revealOnGrid = vi.fn();
  const closeSidebar = vi.fn();
  // Typed through the generic: the cases read the arguments back off
  // `mock.calls`, and the pass resolves whether it landed (#1642 P8).
  const ensureRoutineItemsForDateRange = vi.fn<
    (from: string, to: string, rs: RoutineNode[]) => Promise<boolean>
  >(() => Promise.resolve(true));
  const reload = vi.fn();
  const showToast = vi.fn();
  const select = vi.fn((id: string) => void id);
  const args: UseScheduleRepeatsArgs = {
    routines: [routine("routine-1")],
    selected: null,
    now: NOW,
    nav: {
      setAnchorDate,
      revealOnGrid,
      isWide: overrides.isWide ?? true,
      closeSidebar,
    },
    writes: {
      ensureRoutineItemsForDateRange,
      reload,
      showToast,
    },
    landing: {
      rangeItems: [],
      anchorDate: "2026-08-16",
      select,
    },
    ...overrides,
  };
  const hook = renderHook(
    (a: UseScheduleRepeatsArgs) => useScheduleRepeats(a),
    {
      initialProps: args,
    },
  );
  return {
    hook,
    args,
    setAnchorDate,
    revealOnGrid,
    closeSidebar,
    ensureRoutineItemsForDateRange,
    reload,
    showToast,
    select,
  };
}

describe("useScheduleRepeats — the selected occurrence's frequency", () => {
  it("is null for a manual event", () => {
    const { hook } = setup({ selected: item("manual") });
    expect(hook.result.current.repeatValue).toBeNull();
  });

  it("reads the source routine of a generated occurrence", () => {
    const { hook } = setup({
      routines: [
        routine("routine-1", {
          frequencyType: "weekdays",
          frequencyDays: [1, 3],
        }),
      ],
      selected: item("occurrence", { routineId: "routine-1" }),
    });
    expect(hook.result.current.repeatValue).toEqual({
      frequencyType: "weekdays",
      frequencyDays: [1, 3],
      frequencyInterval: null,
      frequencyStartDate: null,
      // #2082: a routine with no end reads as null, so the editor's
      // "unchanged?" comparison sees the same value on both sides.
      frequencyEndDate: null,
    });
  });

  it("carries the series' end date into the editor (#2082)", () => {
    const { hook } = setup({
      routines: [routine("routine-1", { frequencyEndDate: "2026-12-31" })],
      selected: item("occurrence", { routineId: "routine-1" }),
    });
    expect(hook.result.current.repeatValue?.frequencyEndDate).toBe(
      "2026-12-31",
    );
  });
});

describe("useScheduleRepeats — opening a row (#408 / #520 / #467)", () => {
  it("clears the filters BEFORE it navigates", async () => {
    const { hook, revealOnGrid, setAnchorDate } = setup();
    act(() => hook.result.current.handleOpenRepeat("routine-1"));
    await waitFor(() => expect(setAnchorDate).toHaveBeenCalled());
    expect(revealOnGrid.mock.invocationCallOrder[0]).toBeLessThan(
      setAnchorDate.mock.invocationCallOrder[0],
    );
  });

  /*
   * Nothing on the nav path generates occurrences, so the destination day has
   * to be materialised or the jump lands on an empty day.
   */
  it("materialises the destination day, then reloads", async () => {
    const { hook, ensureRoutineItemsForDateRange, reload, setAnchorDate } =
      setup();
    act(() => hook.result.current.handleOpenRepeat("routine-1"));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    const day = setAnchorDate.mock.calls[0][0];
    expect(ensureRoutineItemsForDateRange).toHaveBeenCalledWith(day, day, [
      expect.objectContaining({ id: "routine-1" }),
    ]);
    expect(
      ensureRoutineItemsForDateRange.mock.invocationCallOrder[0],
    ).toBeLessThan(reload.mock.invocationCallOrder[0]);
  });

  /*
   * #1642 P8 (N-16): `ensure` reports a failed pass by RETURNING false — it
   * catches and logs its own error — so the catch this used to rely on never
   * fired, and the jump landed on an empty day with nothing said.
   */
  it("N-16: says so when the destination day could not be filled", async () => {
    const { hook, ensureRoutineItemsForDateRange, reload, showToast } = setup();
    ensureRoutineItemsForDateRange.mockResolvedValue(false);
    act(() => hook.result.current.handleOpenRepeat("routine-1"));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        "danger",
        "scheduleScreen.repeatJumpFailed",
      ),
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the destination day was filled", async () => {
    const { hook, reload, showToast } = setup();
    act(() => hook.result.current.handleOpenRepeat("routine-1"));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(showToast).not.toHaveBeenCalled();
  });

  // The reload has to run even when the materialise throws — otherwise a
  // transient failure leaves the view on whatever it happened to be showing.
  it("still reloads when materialising fails", async () => {
    const { hook, ensureRoutineItemsForDateRange, reload } = setup();
    ensureRoutineItemsForDateRange.mockRejectedValue(new Error("nope"));
    act(() => hook.result.current.handleOpenRepeat("routine-1"));
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it("does nothing for a routine that fires on no day (#407)", async () => {
    const { hook, setAnchorDate, ensureRoutineItemsForDateRange } = setup({
      routines: [
        routine("zombie", { frequencyType: "weekdays", frequencyDays: [] }),
      ],
    });
    act(() => hook.result.current.handleOpenRepeat("zombie"));
    expect(setAnchorDate).not.toHaveBeenCalled();
    expect(ensureRoutineItemsForDateRange).not.toHaveBeenCalled();
  });

  it("does nothing for an id the list no longer holds", () => {
    const { hook, setAnchorDate } = setup();
    act(() => hook.result.current.handleOpenRepeat("gone"));
    expect(setAnchorDate).not.toHaveBeenCalled();
  });

  /*
   * #467: on narrow the side column is a drawer that COVERS the calendar, so
   * a jump with it left open lands on a day the user cannot see. On Desktop the
   * panel sits beside the grid and closing it would collapse something the user
   * deliberately opened.
   */
  it.each([
    ["Mobile", false, 1],
    ["Desktop", true, 0],
  ])("closes the drawer on %s", async (_layout, isWide, times) => {
    const { hook, closeSidebar, setAnchorDate } = setup({ isWide });
    act(() => hook.result.current.handleOpenRepeat("routine-1"));
    await waitFor(() => expect(setAnchorDate).toHaveBeenCalled());
    expect(closeSidebar).toHaveBeenCalledTimes(times);
  });
});

describe("useScheduleRepeats — landing a jump", () => {
  /*
   * #1830 (moved in from CalendarTab by #1642 P2). The jump only FETCHES the
   * day, so the occurrence's id is unknown when the jump is asked for: the
   * request parks the series and fires once a row of it turns up on the
   * anchored day — and only then, and only once.
   */
  it("waits for the series' row on the anchored day, then selects it once", async () => {
    const s = setup();
    act(() => s.hook.result.current.requestReveal("routine-1"));
    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalled());
    const next = s.setAnchorDate.mock.calls[0][0];
    const land = (items: ScheduleItem[], anchorDate: string) =>
      s.hook.rerender({
        ...s.args,
        landing: { ...s.args.landing, rangeItems: items, anchorDate },
      });
    // Nothing yet: the range has not delivered the row.
    expect(s.select).not.toHaveBeenCalled();

    // A row of the series on ANOTHER day is not the one asked for.
    land([item("occ-other", { routineId: "routine-1", date: "2000-01-01" })], next);
    expect(s.select).not.toHaveBeenCalled();

    land([item("occ-next", { routineId: "routine-1", date: next })], next);
    expect(s.select).toHaveBeenCalledTimes(1);
    expect(s.select).toHaveBeenCalledWith("occ-next");

    // One shot: a later range update does not fire it again.
    land([item("occ-next", { routineId: "routine-1", date: next }), item("x")], next);
    expect(s.select).toHaveBeenCalledTimes(1);
  });
});

describe("useScheduleRepeats — the Settings show-next arriving (#3040)", () => {
  /*
   * Settings' 「次の回を表示」 crosses sections as an intent, and CalendarTab
   * hands it to the same requestReveal the row panel uses. Composed here the
   * way CalendarTab composes them, because CalendarTab itself does not render
   * in jsdom. The section was just mounted when the intent arrives, so the
   * routine list may not hold the routine yet — the jump has to wait for it
   * rather than eat the intent with nothing to jump to.
   */
  interface Props {
    args: UseScheduleRepeatsArgs;
    pending: string | null;
    settled: boolean;
  }

  function arrive(initial: Omit<Props, "args"> & { routines?: RoutineNode[] }) {
    const s = setup({ sidebarTab: "flow" });
    const onConsume = vi.fn();
    const props = (p: Omit<Props, "args"> & { routines?: RoutineNode[] }) => ({
      args: { ...s.args, routines: p.routines ?? s.args.routines },
      pending: p.pending,
      settled: p.settled,
    });
    const hook = renderHook(
      ({ args, pending, settled }: Props) => {
        const repeats = useScheduleRepeats(args);
        useRepeatRevealIntent({
          pendingRepeatReveal: pending,
          onConsumeRepeatReveal: onConsume,
          routines: args.routines,
          routinesSettled: settled,
          requestReveal: repeats.requestReveal,
        });
        return repeats;
      },
      { initialProps: props(initial) },
    );
    return { s, hook, onConsume, props };
  }

  it("materialises the next day, moves there and consumes the intent once", async () => {
    const { s, onConsume } = arrive({ pending: "routine-1", settled: true });

    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalledTimes(1));
    expect(s.setAnchorDate).toHaveBeenCalledWith("2026-08-16");
    expect(s.ensureRoutineItemsForDateRange).toHaveBeenCalledTimes(1);
    expect(s.ensureRoutineItemsForDateRange.mock.calls[0][0]).toBe(
      "2026-08-16",
    );
    expect(s.revealOnGrid).toHaveBeenCalledTimes(1);
    expect(onConsume).toHaveBeenCalledTimes(1);
  });

  it("waits for the routine list before jumping", async () => {
    const { s, hook, onConsume, props } = arrive({
      pending: "routine-1",
      settled: false,
      routines: [],
    });
    expect(s.setAnchorDate).not.toHaveBeenCalled();
    expect(onConsume).not.toHaveBeenCalled();

    hook.rerender(props({ pending: "routine-1", settled: true }));

    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalledTimes(1));
    expect(onConsume).toHaveBeenCalledTimes(1);
  });

  it("drops an intent for a routine the settled list does not hold", () => {
    const { s, onConsume } = arrive({
      pending: "routine-gone",
      settled: true,
    });

    expect(onConsume).toHaveBeenCalledTimes(1);
    expect(s.setAnchorDate).not.toHaveBeenCalled();
    expect(s.ensureRoutineItemsForDateRange).not.toHaveBeenCalled();
  });

  it("jumps once while the intent is still up", async () => {
    // The consume is the shell's state, so the intent can still be up when a
    // dependency moves again (here the routine list re-reads). Each jump runs
    // a materialising pass, and two concurrent ones could both create the day.
    const { s, hook, props } = arrive({ pending: "routine-1", settled: true });
    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalledTimes(1));

    hook.rerender(
      props({
        pending: "routine-1",
        settled: true,
        routines: [routine("routine-1"), routine("routine-2")],
      }),
    );

    expect(s.setAnchorDate).toHaveBeenCalledTimes(1);
    expect(s.ensureRoutineItemsForDateRange).toHaveBeenCalledTimes(1);
  });

  it("jumps when the routine list mounts on the snapshot Settings left behind", async () => {
    /*
     * #3049: the Settings card has just read the routines, so the Schedule's
     * routine list mounts on a fresh snapshot and skips its read. The list
     * reaches the hook through a layout effect, one render after the first,
     * and `confirmed` used to be true on that first render already: the
     * effect saw an empty, "settled" list and dropped every jump Settings
     * asked for. Driven through the real routine hook, the way CalendarTab
     * derives `routinesSettled`, so the case fails again if useDomainLoad
     * reports `confirmed` before the list is in (#3051).
     */
    const sync: WebSyncContextValue = {
      syncVersion: 0,
      domainVersions: Object.fromEntries(
        SYNC_DOMAINS.map((d) => [d, 0]),
      ) as WebSyncContextValue["domainVersions"],
      triggerSync: async () => {},
      epoch: 1,
      getRevision: () => 4,
    };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SyncContext.Provider value={sync}>{children}</SyncContext.Provider>
    );
    const fetchAllRoutines = vi.fn().mockResolvedValue([routine("routine-1")]);
    const ds = stubDataService({ fetchAllRoutines });
    clearDomainSnapshots();
    writeDomainSnapshot("routines", ds, undefined, [routine("routine-1")], {
      epoch: 1,
      revision: 4,
    });
    const requestReveal = vi.fn();
    const onConsume = vi.fn();

    renderHook(
      () => {
        const { routines, routinesConfirmed, error } = useRoutinesAPI({
          dataService: ds,
        });
        useRepeatRevealIntent({
          pendingRepeatReveal: "routine-1",
          onConsumeRepeatReveal: onConsume,
          routines,
          routinesSettled: routinesConfirmed || error != null,
          requestReveal,
        });
      },
      { wrapper },
    );

    await waitFor(() => expect(onConsume).toHaveBeenCalledTimes(1));
    expect(requestReveal).toHaveBeenCalledTimes(1);
    expect(requestReveal).toHaveBeenCalledWith("routine-1");
    // The skip is what this case is about: no read landed to rescue the jump.
    expect(fetchAllRoutines).not.toHaveBeenCalled();
    clearDomainSnapshots();
  });

  it("does nothing without an intent", () => {
    const { s, onConsume } = arrive({ pending: null, settled: true });

    expect(onConsume).not.toHaveBeenCalled();
    expect(s.setAnchorDate).not.toHaveBeenCalled();
  });
});
