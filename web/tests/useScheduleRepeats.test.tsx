import { describe, it, expect, vi } from "vitest";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { renderHook, act, waitFor } from "@testing-library/react";
import type {
  ConfirmRequest,
  RoutineNode,
  ScheduleItem,
} from "@life-editor/shared";
import { useScheduleRepeats } from "../src/schedule/useScheduleRepeats";
import type { UseScheduleRepeatsArgs } from "../src/schedule/useScheduleRepeats";
import { useRepeatRevealIntent } from "../src/schedule/useScheduleShellIntents";

/*
 * #889 — the Calendar host's repeat half, pulled out of CalendarTab.
 *
 * CalendarTab needs the whole Provider stack plus real layout to render, and
 * jsdom has neither, so nothing in this file was reachable from a test before.
 * What that hid is two rules about work that must NOT happen, plus one about
 * ORDER — none of which show up in the markup:
 *
 *   - the #408 list skips its scan unless its own tab is showing. A routine
 *     that fires on no day (#407's zombies) walks a full year before
 *     answering, so dropping the guard makes every routine write pay for a
 *     panel nobody has open.
 *   - opening a row MATERIALISES the destination day before navigating.
 *     Nothing on the nav path generates occurrences, so without it a jump onto
 *     a future-dated repeat lands on an empty day with nothing to open — the
 *     exact unreachability #408 exists to fix.
 *   - it clears the filters FIRST (#520). The destination is by definition
 *     repeat-generated, so with #466 on it is folded away the moment it is
 *     fetched.
 *
 * #1279 added a fourth: the series delete ASKS first, through the host's one
 * dialog rather than the row arming itself in place. That guard is invisible in
 * the markup too — the panel now reports the press and stops — so this is the
 * only place the refusal path is checked at all.
 *
 * `useTranslation` is stubbed to echo its key, plus the interpolated name when
 * the call passes one — the confirm has to name the row it is about, and an
 * echo that dropped the variable could not tell a named sentence from a blank
 * one.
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
  overrides: Partial<UseScheduleRepeatsArgs> & { isWide?: boolean } = {},
) {
  const setAnchorDate = vi.fn((key: string) => void key);
  const revealOnGrid = vi.fn();
  const closeSidebar = vi.fn();
  // Typed through the generic: the cases read the arguments back off
  // `mock.calls`, and the pass resolves whether it landed (#1642 P8).
  const ensureRoutineItemsForDateRange = vi.fn<
    (from: string, to: string, rs: RoutineNode[]) => Promise<boolean>
  >(() => Promise.resolve(true));
  const deleteRoutine = vi.fn(
    (id: string, options: { onCascadeChanged: () => void }) =>
      Promise.resolve({ landed: Boolean(id) && Boolean(options) }),
  );
  const reload = vi.fn();
  const showToast = vi.fn();
  const select = vi.fn((id: string) => void id);
  const openDetail = vi.fn((id: string) => void id);
  // #1279: agrees by default, so every test that is not ABOUT the question
  // reads as it did before the dialog existed.
  const askConfirm = vi.fn((request: ConfirmRequest) =>
    Promise.resolve(Boolean(request)),
  );
  const args: UseScheduleRepeatsArgs = {
    routines: [routine("routine-1")],
    selected: null,
    sidebarTab: "repeats",
    now: NOW,
    copy: {
      freq: {
        daily: "毎日",
        weekdaysFallback: "毎週",
        intervalEvery: "",
        intervalDays: "日ごと",
      },
      weekdayLabels: ["日", "月", "火", "水", "木", "金", "土"],
      formatFullDay: (key: string) => `full:${key}`,
    },
    nav: {
      setAnchorDate,
      revealOnGrid,
      isWide: overrides.isWide ?? true,
      closeSidebar,
    },
    writes: {
      ensureRoutineItemsForDateRange,
      deleteRoutine,
      reload,
      showToast,
    },
    landing: {
      rangeItems: [],
      anchorDate: "2026-08-16",
      select,
      openDetail,
    },
    askConfirm,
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
    deleteRoutine,
    reload,
    showToast,
    askConfirm,
    select,
    openDetail,
  };
}

describe("useScheduleRepeats — the #408 list", () => {
  /*
   * The guard that matters. Without it every routine write walks a full year
   * per zombie routine for a panel that is not on screen.
   */
  it("does not scan while another tab is showing", () => {
    const { hook } = setup({ sidebarTab: "flow" });
    expect(hook.result.current.repeatRows).toEqual([]);
  });

  it("scans once its own tab is showing", () => {
    const { hook } = setup({ sidebarTab: "repeats" });
    expect(hook.result.current.repeatRows).toHaveLength(1);
    expect(hook.result.current.repeatRows[0].id).toBe("routine-1");
  });

  /*
   * Deliberately UNFILTERED, unlike the summary below: the panel's whole point
   * is listing the routines the calendar cannot show.
   */
  it("lists archived and hidden routines too", () => {
    const { hook } = setup({
      routines: [
        routine("visible"),
        routine("archived", { isArchived: true }),
        routine("hidden", { isVisible: false }),
      ],
    });
    expect(hook.result.current.repeatRows.map((r) => r.id)).toEqual([
      "visible",
      "archived",
      "hidden",
    ]);
  });

  it("orders by `order`, the way the retired Routines tab did", () => {
    const { hook } = setup({
      routines: [
        routine("third", { order: 3 }),
        routine("first", { order: 1 }),
        routine("second", { order: 2 }),
      ],
    });
    expect(hook.result.current.repeatRows.map((r) => r.id)).toEqual([
      "first",
      "second",
      "third",
    ]);
  });

  it("names an untitled routine rather than showing a blank row", () => {
    const { hook } = setup({ routines: [routine("r", { title: "" })] });
    expect(hook.result.current.repeatRows[0].title).toBe(
      "scheduleScreen.untitled",
    );
  });
});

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
   * #467: on narrow the list lives in the drawer that COVERS the calendar, so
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

describe("useScheduleRepeats — deleting a row", () => {
  /*
   * #1279. Deleting takes the whole series, finished past occurrences
   * included, and undo only restores the template — too much to hang on one
   * press of a small icon. The panel used to arm the row instead; the question
   * lives here now so the sidebar asks the same way for a repeat as it already
   * did for a todo, and so the modal can own the focus and the announcement.
   */
  it("asks first, naming the row and painting the answer as destructive", async () => {
    const { hook, askConfirm, deleteRoutine } = setup();
    act(() => hook.result.current.handleDeleteRepeat("routine-1"));
    await waitFor(() => expect(deleteRoutine).toHaveBeenCalled());
    expect(askConfirm).toHaveBeenCalledTimes(1);
    expect(askConfirm).toHaveBeenCalledWith({
      message: "scheduleScreen.repeatDeleteConfirm:routine-1",
      confirmLabel: "scheduleScreen.delete",
      cancelLabel: "scheduleScreen.scopeCancel",
      danger: true,
    });
    // Asked BEFORE the write, not alongside it.
    expect(askConfirm.mock.invocationCallOrder[0]).toBeLessThan(
      deleteRoutine.mock.invocationCallOrder[0],
    );
  });

  // A refusal has to leave the screen exactly as it was — no write, and no
  // re-read either, since nothing changed to re-read.
  it("writes nothing when the question is refused", async () => {
    const { hook, askConfirm, deleteRoutine, reload, showToast } = setup();
    askConfirm.mockResolvedValue(false);
    act(() => hook.result.current.handleDeleteRepeat("routine-1"));
    await waitFor(() => expect(askConfirm).toHaveBeenCalled());
    expect(deleteRoutine).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  /*
   * The sentence has to name what the list names. A blank title renders as
   * `scheduleScreen.untitled` in the row, so asking about "" would put an
   * empty pair of quotes in front of the least recoverable action here.
   */
  it("falls back to the same untitled name the row shows", async () => {
    const { hook, askConfirm } = setup({
      routines: [routine("blank", { title: "" })],
    });
    act(() => hook.result.current.handleDeleteRepeat("blank"));
    await waitFor(() => expect(askConfirm).toHaveBeenCalled());
    expect(askConfirm.mock.calls[0][0].message).toBe(
      "scheduleScreen.repeatDeleteConfirm:scheduleScreen.untitled",
    );
  });

  it("re-reads the visible range and says nothing when it lands", async () => {
    const { hook, deleteRoutine, reload, showToast } = setup();
    act(() => hook.result.current.handleDeleteRepeat("routine-1"));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(deleteRoutine.mock.calls[0][0]).toBe("routine-1");
    expect(showToast).not.toHaveBeenCalled();
  });

  /*
   * deleteRoutine drops the row optimistically and swallows the service error.
   * Silence would leave the list short one row while every occurrence stays on
   * the grid, with no way to tell which is true.
   */
  it("says so when the write did not land", async () => {
    const { hook, deleteRoutine, showToast } = setup();
    deleteRoutine.mockResolvedValue({ landed: false });
    act(() => hook.result.current.handleDeleteRepeat("routine-1"));
    await waitFor(() => expect(showToast).toHaveBeenCalled());
    expect(showToast).toHaveBeenCalledWith(
      "danger",
      "scheduleScreen.repeatDeleteFailed",
    );
  });

  // #708: an undo restores the occurrences and the seed event straight through
  // the DataService, so the visible range has to be re-read there too.
  it("passes a cascade hook that re-reads the range", async () => {
    const { hook, deleteRoutine, reload } = setup();
    act(() => hook.result.current.handleDeleteRepeat("routine-1"));
    await waitFor(() => expect(deleteRoutine).toHaveBeenCalled());
    reload.mockClear();
    deleteRoutine.mock.calls[0][1].onCascadeChanged();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("useScheduleRepeats — landing a panel jump", () => {
  /*
   * #1678 / #1830 (moved in from CalendarTab by #1642 P2). The jump only
   * FETCHES the day, so the occurrence's id is unknown when the panel is
   * pressed: the request parks the series and fires once a row of it turns up
   * on the anchored day — and only then, and only once.
   */
  async function jump(
    via: "requestReveal" | "requestEditDetail",
  ): Promise<{
    s: ReturnType<typeof setup>;
    land: (items: ScheduleItem[], anchorDate: string) => void;
    next: string;
  }> {
    const s = setup();
    act(() => s.hook.result.current[via]("routine-1"));
    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalled());
    const next = s.setAnchorDate.mock.calls[0][0];
    const land = (items: ScheduleItem[], anchorDate: string) =>
      s.hook.rerender({
        ...s.args,
        landing: { ...s.args.landing, rangeItems: items, anchorDate },
      });
    return { s, land, next };
  }

  it.each([
    ["requestReveal", "select", "openDetail"],
    ["requestEditDetail", "openDetail", "select"],
  ] as const)(
    "%s waits for the series' row on the anchored day, then %s it once",
    async (via, fires, silent) => {
      const { s, land, next } = await jump(via);
      // Nothing yet: the range has not delivered the row.
      expect(s[fires]).not.toHaveBeenCalled();

      // A row of the series on ANOTHER day is not the one asked for.
      land([item("occ-other", { routineId: "routine-1", date: "2000-01-01" })], next);
      expect(s[fires]).not.toHaveBeenCalled();

      land([item("occ-next", { routineId: "routine-1", date: next })], next);
      expect(s[fires]).toHaveBeenCalledTimes(1);
      expect(s[fires]).toHaveBeenCalledWith("occ-next");
      expect(s[silent]).not.toHaveBeenCalled();

      // One shot: a later range update does not fire it again.
      land([item("occ-next", { routineId: "routine-1", date: next }), item("x")], next);
      expect(s[fires]).toHaveBeenCalledTimes(1);
    },
  );

  it("closes the panel before jumping", async () => {
    const s = setup();
    act(() => s.hook.result.current.openRepeatPanel("routine-1", { x: 1, y: 2 }));
    expect(s.hook.result.current.repeatPanel).not.toBeNull();
    act(() => s.hook.result.current.requestReveal("routine-1"));
    expect(s.hook.result.current.repeatPanel).toBeNull();
    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalled());
  });
});

describe("useScheduleRepeats — pressing a row, by width (#2083)", () => {
  /*
   * Narrow has no row panel (ScheduleOverlays draws it only on wide), and the
   * press used to be handed `openRepeatPanel` regardless — state nothing on a
   * phone ever read, so the tap did nothing. Narrow now goes straight to the
   * series' editor, the panel's own "edit detail".
   */
  it("opens the panel on Desktop and does not navigate", () => {
    const s = setup({ isWide: true });
    act(() =>
      s.hook.result.current.handleRepeatRowPress("routine-1", { x: 3, y: 4 }),
    );
    expect(s.hook.result.current.repeatPanel).toEqual({
      id: "routine-1",
      x: 3,
      y: 4,
    });
    expect(s.setAnchorDate).not.toHaveBeenCalled();
  });

  it("opens the editor of the next occurrence on narrow", async () => {
    const s = setup({ isWide: false });
    act(() =>
      s.hook.result.current.handleRepeatRowPress("routine-1", { x: 0, y: 0 }),
    );
    // No panel on this width — the press is the jump plus "edit detail".
    expect(s.hook.result.current.repeatPanel).toBeNull();
    await waitFor(() => expect(s.setAnchorDate).toHaveBeenCalled());
    // The list is a drawer over the calendar on narrow (#467).
    expect(s.closeSidebar).toHaveBeenCalled();
    const next = s.setAnchorDate.mock.calls[0][0];
    s.hook.rerender({
      ...s.args,
      landing: {
        ...s.args.landing,
        rangeItems: [item("occ-next", { routineId: "routine-1", date: next })],
        anchorDate: next,
      },
    });
    expect(s.openDetail).toHaveBeenCalledWith("occ-next");
    expect(s.select).not.toHaveBeenCalled();
  });

  it("says why on narrow when the series fires on no day", () => {
    const s = setup({
      isWide: false,
      routines: [
        routine("routine-1", { frequencyType: "weekdays", frequencyDays: [] }),
      ],
    });
    act(() =>
      s.hook.result.current.handleRepeatRowPress("routine-1", { x: 0, y: 0 }),
    );
    expect(s.showToast).toHaveBeenCalledWith(
      "info",
      "scheduleScreen.repeatNeverFires",
    );
    expect(s.setAnchorDate).not.toHaveBeenCalled();
    expect(s.openDetail).not.toHaveBeenCalled();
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

  it("jumps when the list is handed over one render after 'settled'", async () => {
    /*
     * What RoutineProvider does on a mount that may skip its read (the Settings
     * card has just left a fresh snapshot behind): `confirmed` is true from the
     * first render, and the snapshot's list arrives through a layout effect, one
     * synchronous render later. The first effect pass therefore sees an empty
     * list that already calls itself settled — and used to drop the jump, which
     * is every jump Settings asks for in the real app.
     */
    const listeners = new Set<() => void>();
    let list: readonly { id: string }[] = [];
    const subscribe = (l: () => void): (() => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    };
    const requestReveal = vi.fn();
    const onConsume = vi.fn();

    renderHook(() => {
      const routines = useSyncExternalStore(subscribe, () => list);
      useLayoutEffect(() => {
        list = [{ id: "routine-1" }];
        listeners.forEach((l) => l());
      }, []);
      useRepeatRevealIntent({
        pendingRepeatReveal: "routine-1",
        onConsumeRepeatReveal: onConsume,
        routines,
        routinesSettled: true,
        requestReveal,
      });
    });

    await waitFor(() => expect(onConsume).toHaveBeenCalledTimes(1));
    expect(requestReveal).toHaveBeenCalledTimes(1);
    expect(requestReveal).toHaveBeenCalledWith("routine-1");
  });

  it("does nothing without an intent", () => {
    const { s, onConsume } = arrive({ pending: null, settled: true });

    expect(onConsume).not.toHaveBeenCalled();
    expect(s.setAnchorDate).not.toHaveBeenCalled();
  });
});
