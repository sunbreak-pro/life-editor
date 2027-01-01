import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import type {
  DataService,
  FrequencyEditorValue,
  RepeatScope,
  RoutineNode,
  ScheduleItem,
} from "@life-editor/shared";
import {
  RoutineSplitPartialError,
  UndoRedoManager,
  useScheduleItemsRoutineSync,
  type UndoCommand,
} from "@life-editor/shared";
import {
  useRepeatMutations,
  type UseRepeatMutationsArgs,
} from "../src/schedule/useRepeatMutations";
import { stubDataService } from "./helpers";

/*
 * Schedule's repeat / scope layer, pulled out of useScheduleMutations in the
 * #675 split — and until now untested, which is why it gets a suite here
 * rather than a note saying the move was verbatim.
 *
 * What it decides is not visible from any surface a test could otherwise
 * reach: the scope the user picks in the dialog chooses between writing ONE
 * row, rewriting a template plus its future rows, or detaching / deleting a
 * whole series. Pick the wrong branch and the screen still looks plausible —
 * the damage shows up days later as occurrences the user never touched
 * quietly reverting or vanishing.
 *
 * The pure pieces underneath (`runSeriesEdit`, `seedFrequencyPatch`,
 * `useInFlightGuard`) keep their own suites in shared/tests. This one covers
 * the wiring: which service call each scope makes, and which failure gets
 * which word.
 */

const TODAY = "2026-08-13";
const RANGE_START = "2026-08-10";
const RANGE_END = "2026-08-16";
const ROUTINE_ID = "routine-1";

function occurrence(overrides: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id: "occ-1",
    date: TODAY,
    title: "Morning run",
    startTime: "07:00",
    endTime: "07:30",
    completed: false,
    completedAt: null,
    routineId: ROUTINE_ID,
    sourceDate: TODAY,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isDeleted: false,
    deletedAt: null,
    isDismissed: false,
    isAllDay: false,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function routine(overrides: Partial<RoutineNode> = {}): RoutineNode {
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
    frequencyStartDate: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  };
}

function renderRepeat(
  opts: {
    selected?: ScheduleItem | null;
    routines?: RoutineNode[];
    /** Whether the routine template write lands (#504). */
    templateLands?: boolean;
    /** Whether updateFutureOccurrences throws (#504 propagate-failed). */
    propagateThrows?: boolean;
    /** Whether the pre-anchor materialise pass lands (#296). */
    fillLands?: boolean;
    /** #2924: the window the host shows (ItemPanelHost loads one day). */
    range?: { start: string; end: string };
  } = {},
) {
  // #2924: the two splits' reversals, as spies, so a case can watch the one
  // command run them backwards.
  const endReversal = {
    undo: vi.fn(() => Promise.resolve()),
    redo: vi.fn(() => Promise.resolve()),
  };
  const releaseReversal = {
    undo: vi.fn(() => Promise.resolve()),
    redo: vi.fn(() => Promise.resolve()),
  };
  const restoreReversal = {
    undo: vi.fn(() => Promise.resolve()),
    redo: vi.fn(() => Promise.resolve()),
  };
  const ds = {
    convertEventToRoutine: vi.fn(() => Promise.resolve("routine-new")),
    // Spelled with its parameters so a case can read the `skipUndo` bag back
    // off the call (#1638).
    updateRoutine: vi.fn<
      (
        id: string,
        updates: Record<string, unknown>,
        opts?: { skipUndo?: boolean },
      ) => Promise<boolean>
    >(() => Promise.resolve(opts.templateLands ?? true)),
    // Typed through the generic rather than named params: the body ignores
    // both, and #708's assertion needs `mock.calls[0][1]` to be the opts bag.
    deleteRoutine: vi.fn<
      (
        id: string,
        opts?: { onCascadeChanged?: () => void },
      ) => Promise<{ deletedScheduleItemIds: string[]; landed: boolean }>
    >(() =>
      Promise.resolve({ deletedScheduleItemIds: ["occ-1"], landed: true }),
    ),
    // Spelled with its parameters for the same reason deleteRoutine is: #1801
    // reads the third argument (the opt-in reversal ask) back off the call.
    // The reversal it hands back is a pair of spies, so a case can tell the
    // routine layer's inverse from the editor's (#1642 P5).
    detachRoutine: vi.fn<
      (
        id: string,
        fromDate?: string,
        opts?: { keepItemIds?: string[]; reversible?: boolean },
      ) => Promise<{
        deletedScheduleItemIds: string[];
        endDateNotRestored?: boolean;
        reversal: {
          undo: () => Promise<void>;
          redo: () => Promise<void>;
        } | null;
      }>
    >((_id, _fromDate, detachOpts) =>
      Promise.resolve({
        deletedScheduleItemIds: ["occ-2"],
        reversal: detachOpts?.reversible ? restoreReversal : null,
      }),
    ),
    endRoutineSeries: vi.fn<
      (
        id: string,
        fromDate: string,
        opts?: { keepItemIds?: string[] },
      ) => Promise<{
        deletedScheduleItemIds: string[];
        detachedItems: Array<{ id: string; sourceDate: string | null }>;
        reversal: typeof endReversal;
      }>
    >(() =>
      Promise.resolve({
        deletedScheduleItemIds: ["occ-later"],
        detachedItems: [{ id: "occ-1", sourceDate: TODAY }],
        reversal: endReversal,
      }),
    ),
    releaseRoutineOccurrence: vi.fn<
      (itemId: string) => Promise<{
        routineId: string;
        sourceDate: string;
        placeholderId: string;
        reversal: typeof releaseReversal;
      } | null>
    >(() =>
      Promise.resolve({
        routineId: ROUTINE_ID,
        sourceDate: TODAY,
        placeholderId: "si-skip",
        reversal: releaseReversal,
      }),
    ),
    updateFutureOccurrences: vi.fn<
      UseRepeatMutationsArgs["updateFutureOccurrences"]
    >(() =>
      opts.propagateThrows
        ? Promise.reject(new Error("propagate failed"))
        : Promise.resolve(3),
    ),
    ensureRoutineItemsForDateRange: vi.fn(() =>
      Promise.resolve(opts.fillLands ?? true),
    ),
    reconcileRoutineScheduleItems: vi.fn<
      UseRepeatMutationsArgs["reconcileRoutineScheduleItems"]
    >(() => Promise.resolve(true)),
  };
  const applyOccurrencePatch = vi.fn();
  const dismissOccurrence = vi.fn();
  const onRepeatConvertFailed = vi.fn();
  const reload = vi.fn();
  // #2406: held so a case can run the updater it was handed.
  const setRangeItems =
    vi.fn<(next: (prev: ScheduleItem[]) => ScheduleItem[]) => void>();
  const patchRange = vi.fn();
  // #1638: the commands this layer records. Held as the raw pushes so a case
  // can run one and watch which service calls come back out.
  const pushed: Array<{
    domain: string;
    command: {
      label: string;
      confirm?: { kind: string; scope: string };
      undo: () => void | Promise<void>;
      redo: () => void | Promise<void>;
    };
  }> = [];
  const push = vi.fn(
    (domain: string, command: (typeof pushed)[number]["command"]) => {
      pushed.push({ domain, command });
    },
  );

  const hook = renderHook(() =>
    useRepeatMutations({
      setRangeItems: setRangeItems as never,
      patchRange,
      reload,
      rangeStart: opts.range?.start ?? RANGE_START,
      rangeEnd: opts.range?.end ?? RANGE_END,
      today: TODAY,
      selected: opts.selected ?? occurrence(),
      setSelectedId: vi.fn(),
      routines: opts.routines ?? [routine()],
      ...ds,
      onRepeatConvertFailed,
      applyOccurrencePatch,
      dismissOccurrence,
      push,
    }),
  );
  return {
    hook,
    ...ds,
    restoreReversal,
    endReversal,
    releaseReversal,
    applyOccurrencePatch,
    dismissOccurrence,
    onRepeatConvertFailed,
    reload,
    setRangeItems,
    patchRange,
    push,
    pushed,
  };
}

/** Park a request the way the CRUD layer does, then answer it. */
function choose(
  h: ReturnType<typeof renderRepeat>,
  request: {
    mode: "edit" | "delete";
    item: ScheduleItem;
    patch?: Partial<ScheduleItem>;
  },
  scope: RepeatScope,
) {
  act(() => h.hook.result.current.requestScope(request));
  act(() => h.hook.result.current.handleScopeChoose(scope));
}

/**
 * #2924: the editor's save press on a row that already repeats — parked for
 * the scope dialog — and, when `scope` is given, the answer to it.
 */
function pressSeries(
  h: ReturnType<typeof renderRepeat>,
  press: {
    repeat: Partial<FrequencyEditorValue> | null;
    fields?: Partial<ScheduleItem>;
    commitTags?: () => Promise<void> | void;
  },
  scope?: RepeatScope,
) {
  act(() =>
    h.hook.result.current.handleSeriesSave({
      repeat: press.repeat,
      fields: press.fields ?? {},
      commitTags: press.commitTags,
    }),
  );
  if (scope) act(() => h.hook.result.current.handleScopeChoose(scope));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the parked scope request", () => {
  // The seam with the CRUD layer: it decides only THAT a row belongs to a
  // series and hands the question over.
  it("holds what the CRUD layer parked, and lets the dialog be dismissed", () => {
    const h = renderRepeat();
    const item = occurrence();
    act(() =>
      h.hook.result.current.requestScope({
        mode: "edit",
        item,
        patch: { title: "Evening run" },
      }),
    );
    expect(h.hook.result.current.scopeRequest).toEqual({
      mode: "edit",
      item,
      patch: { title: "Evening run" },
    });

    act(() => h.hook.result.current.closeScopeRequest());
    expect(h.hook.result.current.scopeRequest).toBeNull();
    // A dismissed dialog writes nothing at all — that is what cancel means.
    expect(h.applyOccurrencePatch).not.toHaveBeenCalled();
    expect(h.updateRoutine).not.toHaveBeenCalled();
  });

  it("writes nothing for a row that turned out to have no series", () => {
    const h = renderRepeat();
    choose(h, { mode: "delete", item: occurrence({ routineId: null }) }, "all");
    expect(h.deleteRoutine).not.toHaveBeenCalled();
    expect(h.dismissOccurrence).not.toHaveBeenCalled();
  });
});

describe("edit scopes", () => {
  // "this" is deliberately the SAME write the CRUD path would have made
  // unasked — the manual edit then wins over any later series propagation
  // (tier-1 §Schedule rule 2).
  it("touches one row and no template for 'this'", () => {
    const h = renderRepeat();
    const patch = { title: "Evening run", startTime: "18:00" };
    choose(h, { mode: "edit", item: occurrence(), patch }, "this");
    expect(h.applyOccurrencePatch).toHaveBeenCalledWith("occ-1", patch);
    expect(h.updateRoutine).not.toHaveBeenCalled();
    expect(h.updateFutureOccurrences).not.toHaveBeenCalled();
  });

  it("anchors 'future' on the occurrence's day and 'all' on the epoch", async () => {
    const h = renderRepeat();
    const anchor = "2026-08-15";
    choose(
      h,
      {
        mode: "edit",
        item: occurrence({ date: anchor }),
        patch: { title: "Evening run" },
      },
      "future",
    );
    await waitFor(() => expect(h.updateFutureOccurrences).toHaveBeenCalled());
    expect(h.updateFutureOccurrences).toHaveBeenCalledWith(
      ROUTINE_ID,
      { title: "Evening run" },
      anchor,
      // The PRE-edit template, so rows the user edited by hand keep their edit.
      { title: "Morning run", startTime: "07:00", endTime: "07:30" },
    );

    const all = renderRepeat();
    choose(
      all,
      { mode: "edit", item: occurrence(), patch: { title: "Evening run" } },
      "all",
    );
    await waitFor(() => expect(all.updateFutureOccurrences).toHaveBeenCalled());
    expect(all.updateFutureOccurrences).toHaveBeenCalledWith(
      ROUTINE_ID,
      { title: "Evening run" },
      // "all" reaches back past every materialised day.
      "0000-01-01",
      expect.anything(),
    );
  });

  // #504: template first, and a lost template write aborts. The reverse order
  // left every future row carrying the new values while the template kept the
  // old ones — a divergence no reload could reveal, because the rows really
  // were right.
  it("says the edit did not happen when the template write is lost", async () => {
    const h = renderRepeat({ templateLands: false });
    choose(
      h,
      { mode: "edit", item: occurrence(), patch: { title: "Evening run" } },
      "all",
    );
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("series"),
    );
    expect(h.updateFutureOccurrences).not.toHaveBeenCalled();
  });

  // Template in, occurrences out. This one CANNOT say "nothing changed": the
  // rhythm from here on is new while the days already on the calendar keep the
  // old values.
  it("uses different words when only the occurrences failed", async () => {
    const h = renderRepeat({ propagateThrows: true });
    choose(
      h,
      { mode: "edit", item: occurrence(), patch: { title: "Evening run" } },
      "all",
    );
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("series-partial"),
    );
  });

  // Without the pre-edit template there is no way to tell a hand-edited row
  // from a generated one, so propagating would silently overwrite the user's
  // own edits.
  it("degrades to a single-row edit when the routine is not loaded", () => {
    const h = renderRepeat({ routines: [] });
    const patch = { title: "Evening run" };
    choose(h, { mode: "edit", item: occurrence(), patch }, "all");
    expect(h.applyOccurrencePatch).toHaveBeenCalledWith("occ-1", patch);
    expect(h.updateRoutine).not.toHaveBeenCalled();
  });
});

describe("delete scopes", () => {
  // A plain delete would be revived by the generator on its next pass
  // (Issue 017), so "this" dismisses instead.
  it("dismisses for 'this' rather than deleting the row", () => {
    const h = renderRepeat();
    choose(h, { mode: "delete", item: occurrence() }, "this");
    expect(h.dismissOccurrence).toHaveBeenCalledWith("occ-1");
    expect(h.detachRoutine).not.toHaveBeenCalled();
    expect(h.deleteRoutine).not.toHaveBeenCalled();
  });

  it("detaches from the occurrence's day for 'future'", async () => {
    const h = renderRepeat();
    choose(
      h,
      { mode: "delete", item: occurrence({ date: "2026-08-15" }) },
      "future",
    );
    await waitFor(() => expect(h.detachRoutine).toHaveBeenCalled());
    expect(h.detachRoutine).toHaveBeenCalledWith(
      ROUTINE_ID,
      "2026-08-15",
      // #1801: this entry asks the layer below for its reversal — see the
      // case after this one.
      expect.objectContaining({ reversible: true }),
    );
    // Past / completed rows survive as detached records — nothing routine-wide.
    expect(h.deleteRoutine).not.toHaveBeenCalled();
  });

  /*
   * #1801 (K-01 / K-02): the middle scope used to be the one delete the user
   * could not take back, while "this one" and "all" both could. Recording it
   * is what makes the three consistent; the inverse itself (restore the rows,
   * then the repeat) is pinned in shared/tests/routineDetachUndo.test.tsx,
   * where the DataService is. Since #1642 P5 the routine layer only builds it
   * and this layer records it — the same runner the editor's "none" uses.
   */
  it("records 'future' from the routine layer's reversal and re-reads after it", async () => {
    const h = renderRepeat();
    choose(
      h,
      { mode: "delete", item: occurrence({ date: "2026-08-15" }) },
      "future",
    );
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0].command.label).toBe("detachRoutine");
    expect(h.pushed[0].command.confirm).toEqual({
      kind: "repeat",
      scope: "all",
    });

    // The restored rows live in the host's visible-range store, which the
    // routines hook cannot reach — only a re-read puts them back on the grid.
    // Counted from wherever the detach itself left it.
    const before = h.reload.mock.calls.length;
    await act(async () => {
      await h.pushed[0].command.undo();
    });
    expect(h.restoreReversal.undo).toHaveBeenCalledTimes(1);
    expect(h.reload.mock.calls.length).toBe(before + 1);
  });

  /*
   * #1642 P5 (N-02 / N-04): the dialog's two series-wide deletes used to fail
   * in silence. "All" read the cascade and nothing else — the sidebar's delete
   * beside it said so out loud — and "this and following" swallowed the throw
   * into a bare re-read, which looks exactly like a press that did nothing.
   */
  it("N-02: says so and re-reads when 'all' did not land", async () => {
    const h = renderRepeat();
    h.deleteRoutine.mockResolvedValueOnce({
      deletedScheduleItemIds: [],
      landed: false,
    });
    choose(h, { mode: "delete", item: occurrence() }, "all");
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("delete"),
    );
    expect(h.reload).toHaveBeenCalled();
  });

  it("N-04: says so, re-reads and records nothing when 'future' did not land", async () => {
    const h = renderRepeat();
    h.detachRoutine.mockRejectedValueOnce(new Error("offline"));
    choose(
      h,
      { mode: "delete", item: occurrence({ date: "2026-08-15" }) },
      "future",
    );
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("delete-future"),
    );
    expect(h.reload).toHaveBeenCalled();
    expect(h.pushed).toHaveLength(0);
  });

  it("soft-deletes the whole routine for 'all'", async () => {
    const h = renderRepeat();
    choose(h, { mode: "delete", item: occurrence() }, "all");
    await waitFor(() =>
      expect(h.deleteRoutine).toHaveBeenCalledWith(
        ROUTINE_ID,
        expect.anything(),
      ),
    );
    expect(h.detachRoutine).not.toHaveBeenCalled();
  });

  // #708: an undo restores the occurrences and the seed event through the
  // DataService, which this store never sees — so the delete has to hand the
  // range re-read down with it, or the routine comes back to the list with an
  // empty calendar under it.
  it("hands the range re-read to deleteRoutine for the undo path", async () => {
    const h = renderRepeat();
    choose(h, { mode: "delete", item: occurrence() }, "all");
    await waitFor(() => expect(h.deleteRoutine).toHaveBeenCalled());

    const opts = h.deleteRoutine.mock.calls[0][1];
    expect(h.reload).not.toHaveBeenCalled();
    // `opts?.` because the arg is optional in the signature: if it were ever
    // dropped the next assertion is what fails, and it says why.
    opts?.onCascadeChanged?.();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  // #296: the days between today and a FUTURE anchor exist only on demand.
  // Detaching before they are materialised erases days the user did not
  // select, so a failed fill has to abort rather than press on.
  it("aborts a future delete when the pre-anchor fill did not land", async () => {
    const h = renderRepeat({ fillLands: false });
    choose(
      h,
      { mode: "delete", item: occurrence({ date: "2026-08-15" }) },
      "future",
    );
    await waitFor(() => expect(h.reload).toHaveBeenCalled());
    expect(h.detachRoutine).not.toHaveBeenCalled();
  });
});

/*
 * #2924 rewrote these four: "none" used to detach the moment it was saved
 * (D-20260916-sched-2). It now waits for the scope dialog, and "all" is the
 * answer that runs the detach these cases pin.
 */
describe("turning a repeat off", () => {
  // #296: the occurrence the user has OPEN is pinned as a survivor. Pre-fix
  // the detach deleted the very row being edited, so a repeat ON→OFF
  // round-trip erased everything.
  it("keeps the open occurrence when detaching the series", async () => {
    const h = renderRepeat();
    pressSeries(h, { repeat: null });
    // Nothing moves until the question is answered.
    expect(h.detachRoutine).not.toHaveBeenCalled();
    act(() => h.hook.result.current.handleScopeChoose("all"));
    await waitFor(() => expect(h.detachRoutine).toHaveBeenCalled());
    expect(h.detachRoutine).toHaveBeenCalledWith(ROUTINE_ID, undefined, {
      keepItemIds: ["occ-1"],
    });
  });

  // #1642 P5 (N-04): the forward failure had no words at all — the reload
  // snapped the editor back to "repeats", indistinguishable from a click that
  // never registered.
  it("N-04: says so and records nothing when the split did not land", async () => {
    const h = renderRepeat();
    h.detachRoutine.mockRejectedValueOnce(new Error("offline"));
    pressSeries(h, { repeat: null }, "all");
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("detach"),
    );
    expect(h.reload).toHaveBeenCalled();
    expect(h.pushed).toHaveLength(0);
  });

  // #1642 P5 (K-09): every other repeat write ends on a re-read; this one did
  // not, so the optimistic unlink stood until something else refetched.
  it("K-09: re-reads the range once the split has landed", async () => {
    const h = renderRepeat();
    pressSeries(h, { repeat: null }, "all");
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.onRepeatConvertFailed).not.toHaveBeenCalled();
  });

  it("does nothing for a manual event, which has no series to detach", () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    pressSeries(h, { repeat: null });
    // No question is parked for a row with nothing to split.
    expect(h.hook.result.current.scopeRequest).toBeNull();
    act(() => h.hook.result.current.handleDetachRepeat());
    expect(h.detachRoutine).not.toHaveBeenCalled();
  });
});

describe("turning a repeat on", () => {
  // #407: the manual branch decides on `selected.routineId == null`, and the
  // conversion's optimistic patch lands asynchronously — so a second click
  // inside that window used to mint a SECOND routine whose loser twin kept
  // generating occurrences forever.
  it("converts a manual event once, ignoring a second click while in flight", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() => expect(h.reload).toHaveBeenCalled());
    expect(h.convertEventToRoutine).toHaveBeenCalledTimes(1);
    // The editor reads as busy rather than swallowing the click in silence.
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ frequencyType: "daily", sourceDate: TODAY }),
    );
  });

  // #870: the editor sends the repeat BEFORE the field patch (its scope dialog
  // has to stay last), so a time changed in the same press has not reached
  // `selected` yet. Reading the template off `selected` alone put the new time
  // on the seed day and the old one on every generated day after it.
  it("templates the series on times changed by the same save press", async () => {
    const h = renderRepeat({
      selected: occurrence({
        routineId: null,
        startTime: "09:00",
        endTime: "09:30",
      }),
    });
    act(() =>
      h.hook.result.current.handleChangeRepeat(
        { frequencyType: "daily" },
        { title: "Evening run", startTime: "13:00", endTime: "13:30" },
      ),
    );
    await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({
        title: "Evening run",
        startTime: "13:00",
        endTime: "13:30",
      }),
    );
    // The same values have to reach the materialiser: it is what fills the rest
    // of the visible range, and the reported symptom was those days — not the
    // template — showing the pre-edit time.
    await waitFor(() =>
      expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalled(),
    );
    expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalledWith(
      // Never before today or before the seed day — a repeat starts at the
      // occurrence it was turned on from.
      TODAY,
      RANGE_END,
      [expect.objectContaining({ startTime: "13:00", endTime: "13:30" })],
    );
  });

  // The other half of the same fix: a press that moved only the frequency
  // sends an empty field patch, and an absent key must read as "leave it" —
  // spreading it whole would blank the title the seed already has.
  it("keeps the item's own values when the press changed no fields", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }, {}),
    );
    await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({
        title: "Morning run",
        startTime: "07:00",
        endTime: "07:30",
        sourceDate: TODAY,
      }),
    );
  });

  // #2082: the end date is drafted in the same press as the rhythm, so it has
  // to ride the conversion — and reach the materialiser, which is what keeps
  // the visible range from being filled past the end.
  it("carries an end date picked in the same press", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    act(() =>
      h.hook.result.current.handleChangeRepeat({
        frequencyType: "daily",
        frequencyEndDate: "2026-12-31",
      }),
    );
    await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ frequencyEndDate: "2026-12-31" }),
    );
    await waitFor(() =>
      expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalled(),
    );
    expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalledWith(
      TODAY,
      RANGE_END,
      [expect.objectContaining({ frequencyEndDate: "2026-12-31" })],
    );
  });

  // #1642 P7 (N-10): the seed keeps its reminder through the in-place attach,
  // so the series has to be given the same one — both the template and the
  // node that fills the visible range — or every generated day is silent.
  it("carries the seed's reminder to the series", async () => {
    const h = renderRepeat({
      selected: occurrence({ routineId: null, reminderOffset: 15 }),
    });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ reminderOffset: 15 }),
    );
    await waitFor(() =>
      expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalled(),
    );
    expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalledWith(
      TODAY,
      RANGE_END,
      [expect.objectContaining({ reminderEnabled: true, reminderOffset: 15 })],
    );
  });

  // Same press, #870's ordering: the field patch lands after the repeat, so a
  // reminder set or cleared by this save is read off `fields`, and a cleared
  // one (null) must win over the reminder `selected` still shows.
  it("uses a reminder set or cleared by the same save press", async () => {
    const set = renderRepeat({ selected: occurrence({ routineId: null }) });
    act(() =>
      set.hook.result.current.handleChangeRepeat(
        { frequencyType: "daily" },
        { reminderOffset: 30 },
      ),
    );
    await waitFor(() => expect(set.convertEventToRoutine).toHaveBeenCalled());
    expect(set.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ reminderOffset: 30 }),
    );

    const cleared = renderRepeat({
      selected: occurrence({ routineId: null, reminderOffset: 15 }),
    });
    act(() =>
      cleared.hook.result.current.handleChangeRepeat(
        { frequencyType: "daily" },
        { reminderOffset: null },
      ),
    );
    await waitFor(() =>
      expect(cleared.convertEventToRoutine).toHaveBeenCalled(),
    );
    expect(cleared.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ reminderOffset: null }),
    );
    await waitFor(() =>
      expect(cleared.ensureRoutineItemsForDateRange).toHaveBeenCalled(),
    );
    expect(cleared.ensureRoutineItemsForDateRange).toHaveBeenCalledWith(
      TODAY,
      RANGE_END,
      [expect.objectContaining({ reminderEnabled: false })],
    );
  });

  // #2098: a daily / weekdays series begins on the event it was made from.
  // Without a start the generator had no lower bound, and the range fill put
  // occurrences on the days before a future-dated seed.
  it("starts a daily series on the seed's own day", async () => {
    const seedDate = "2026-08-15";
    const h = renderRepeat({
      selected: occurrence({ routineId: null, date: seedDate }),
    });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({
        frequencyStartDate: seedDate,
        sourceDate: seedDate,
      }),
    );
    await waitFor(() =>
      expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalled(),
    );
    expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalledWith(
      seedDate,
      RANGE_END,
      [expect.objectContaining({ frequencyStartDate: seedDate })],
    );
  });

  it("says so when the conversion did not land", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    h.convertEventToRoutine.mockRejectedValueOnce(new Error("refused"));
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("attach"),
    );
  });

  /*
   * #1771 (K-12). The repeat lands, the bulk INSERT of its occurrences does
   * not, and the user is left with a routine in the Repeats tab and an empty
   * calendar. `ensure` reports that by RETURNING false — it catches and logs
   * its own error — so the report used to sit behind a catch nothing threw
   * into, and the only trace was one console warning.
   */
  it("says so when the occurrences could not be generated (#1771)", async () => {
    const h = renderRepeat({
      selected: occurrence({ routineId: null }),
      fillLands: false,
    });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("materialise"),
    );
    // The repeat itself is on: the report is about the days, not the rhythm.
    expect(h.convertEventToRoutine).toHaveBeenCalledTimes(1);
  });

  it("stays quiet when the retry pass fills the range", async () => {
    // The first pass can lose today's row to the always-on generator and roll
    // its whole batch back, which is what the second pass is for. Reporting
    // that would cry off a repeat sitting on screen, correct.
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    h.ensureRoutineItemsForDateRange.mockResolvedValueOnce(false);
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() =>
      expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalledTimes(2),
    );
    await waitFor(() => expect(h.reload).toHaveBeenCalled());
    expect(h.onRepeatConvertFailed).not.toHaveBeenCalled();
  });

  it("says nothing when both passes land", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    await waitFor(() => expect(h.reload).toHaveBeenCalled());
    expect(h.onRepeatConvertFailed).not.toHaveBeenCalled();
  });

  // An existing series takes the template path instead: patch the routine,
  // then re-shape the days already materialised. #2924 rewrote this case: it
  // used to write on the press; now "all" from the scope dialog does.
  it("edits the template and reconciles for a row that already repeats", async () => {
    const h = renderRepeat();
    pressSeries(h, { repeat: { frequencyType: "weekdays" } });
    expect(h.updateRoutine).not.toHaveBeenCalled();
    act(() => h.hook.result.current.handleScopeChoose("all"));
    await waitFor(() =>
      expect(h.reconcileRoutineScheduleItems).toHaveBeenCalled(),
    );
    // The open row is kept, and the sweep is the whole series (#2924).
    expect(
      (h.reconcileRoutineScheduleItems.mock.calls[0] as unknown[])[3],
    ).toEqual({
      keepItemIds: ["occ-1"],
      sweepWholeSeries: true,
    });
    expect(h.updateRoutine).toHaveBeenCalledWith(
      ROUTINE_ID,
      expect.objectContaining({ frequencyType: "weekdays" }),
      // #1638: the template write is silent — the one command this layer
      // pushes covers it together with the reconcile below.
      { skipUndo: true },
    );
    expect(h.convertEventToRoutine).not.toHaveBeenCalled();
    // Reshaping to a rhythm the template never took would leave the two
    // contradicting each other, so a lost template write skips reconcile.
    const lost = renderRepeat({ templateLands: false });
    pressSeries(lost, { repeat: { frequencyType: "weekdays" } }, "all");
    await waitFor(() =>
      expect(lost.onRepeatConvertFailed).toHaveBeenCalledWith("update"),
    );
    expect(lost.reconcileRoutineScheduleItems).not.toHaveBeenCalled();
  });
});

/*
 * #1638 — every act in this layer leaves ONE entry on the history, and each of
 * them carries the scope it reached (the host turns that into the question in
 * front of the keystroke).
 *
 * The series edits are the reason the commands are built here rather than in
 * the layer below: one press writes the occurrence, the template and the days
 * already on the calendar, and three separate commands would mean three
 * Ctrl+Z presses to get back to where the user started (B-05).
 */
describe("what lands on the undo history", () => {
  it("records turning a repeat ON as one command that detaches on undo", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });

    await act(async () => {
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" });
    });
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0].command.confirm).toEqual({
      kind: "repeat",
      scope: "all",
    });

    await act(async () => {
      await h.pushed[0].command.undo();
    });
    // The inverse the editor already offers as "なし": the seed stays, the
    // generated days go.
    expect(h.detachRoutine).toHaveBeenCalledWith("routine-new", undefined, {
      keepItemIds: ["occ-1"],
    });

    await act(async () => {
      await h.pushed[0].command.redo();
    });
    expect(h.convertEventToRoutine).toHaveBeenCalledTimes(2);
  });

  it("gives the seed its last day back in the detach that undoes the repeat (#3181)", async () => {
    const h = renderRepeat({
      selected: occurrence({ routineId: null, endDate: "2099-01-03" }),
    });

    await act(async () => {
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" });
    });
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    // On the grid it is a one-day occurrence at once, as it is in the DB.
    expect(h.patchRange).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ routineId: "routine-new", endDate: undefined }),
    );
    expect("endDate" in h.patchRange.mock.calls[0][1]).toBe(true);
    await act(async () => {
      await h.pushed[0].command.undo();
    });

    expect(h.detachRoutine).toHaveBeenCalledWith("routine-new", undefined, {
      keepItemIds: ["occ-1"],
      restoreEndDate: { itemId: "occ-1", endDate: "2099-01-03" },
    });
  });

  // The undo did happen, so it must not throw; but the event is short of its
  // last days, and the "undone" notice alone would say it is back as it was.
  it("says so when that detach could not give the last day back (#3181)", async () => {
    const h = renderRepeat({
      selected: occurrence({ routineId: null, endDate: "2099-01-03" }),
    });

    await act(async () => {
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" });
    });
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    h.detachRoutine.mockResolvedValueOnce({
      deletedScheduleItemIds: [],
      endDateNotRestored: true,
      reversal: null,
    });
    await act(async () => {
      await h.pushed[0].command.undo();
    });

    expect(h.onRepeatConvertFailed.mock.calls).toEqual([["end-date"]]);
  });

  // The same press moved the first day, perhaps past the old last one. The
  // field edit's own undo holds both days; this one must not write half of them.
  it("leaves the last day out of that detach when the press dropped it (#3181)", async () => {
    const h = renderRepeat({
      selected: occurrence({ routineId: null, endDate: "2099-01-03" }),
    });

    await act(async () => {
      h.hook.result.current.handleChangeRepeat(
        { frequencyType: "daily" },
        { date: "2099-01-05", endDate: undefined },
      );
    });
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    await act(async () => {
      await h.pushed[0].command.undo();
    });

    expect(h.detachRoutine).toHaveBeenCalledWith("routine-new", undefined, {
      keepItemIds: ["occ-1"],
    });
  });

  it("records turning a repeat OFF as one command that converts back on undo", async () => {
    const h = renderRepeat();

    pressSeries(h, { repeat: null }, "all");
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0].command.confirm).toEqual({
      kind: "repeat",
      scope: "all",
    });

    await act(async () => {
      await h.pushed[0].command.undo();
    });
    // Rebuilt from the rhythm the routine had, seeded on the survivor the
    // detach pinned.
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ frequencyType: "daily", sourceDate: TODAY }),
    );
  });

  it("records a rhythm change as one command covering the reconcile", async () => {
    const h = renderRepeat();

    pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "all");
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    // The template write itself no longer pushes (skipUndo), so this is the
    // only entry and it owns the reconcile as well.
    expect(h.updateRoutine.mock.calls[0][2]).toEqual({ skipUndo: true });

    h.reconcileRoutineScheduleItems.mockClear();
    await act(async () => {
      await h.pushed[0].command.undo();
    });
    expect(h.updateRoutine).toHaveBeenCalledWith(
      ROUTINE_ID,
      expect.objectContaining({ frequencyType: "daily" }),
      { skipUndo: true },
    );
    // The days the new rhythm had created or removed are re-shaped back.
    expect(h.reconcileRoutineScheduleItems).toHaveBeenCalledTimes(1);
  });

  it("records a 'this and future' edit as one command and puts every part back", async () => {
    const h = renderRepeat();
    const item = occurrence();

    choose(
      h,
      { mode: "edit", item, patch: { title: "Evening run" } },
      "future",
    );
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0].command.confirm).toEqual({
      kind: "repeat",
      scope: "future",
    });
    // The single-row write on the way stayed out of the history (B-05).
    expect(h.applyOccurrencePatch).toHaveBeenCalledWith(
      "occ-1",
      { title: "Evening run" },
      { skipUndo: true },
    );

    h.updateFutureOccurrences.mockClear();
    await act(async () => {
      await h.pushed[0].command.undo();
    });
    expect(h.applyOccurrencePatch).toHaveBeenLastCalledWith(
      "occ-1",
      { title: "Morning run" },
      { skipUndo: true },
    );
    expect(h.updateRoutine).toHaveBeenLastCalledWith(
      ROUTINE_ID,
      { title: "Morning run" },
      { skipUndo: true },
    );
    // Propagated with the POST-edit template as the yardstick, so exactly the
    // rows this edit touched are the ones put back.
    expect(h.updateFutureOccurrences).toHaveBeenCalledWith(
      ROUTINE_ID,
      { title: "Morning run" },
      TODAY,
      expect.objectContaining({ title: "Evening run" }),
    );
  });

  it("marks an 'all' edit with the wider scope", async () => {
    const h = renderRepeat();

    choose(
      h,
      { mode: "edit", item: occurrence(), patch: { title: "Evening run" } },
      "all",
    );
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0].command.confirm).toEqual({
      kind: "repeat",
      scope: "all",
    });
  });

  it("records nothing when the template write was lost", async () => {
    const h = renderRepeat({ templateLands: false });

    choose(
      h,
      { mode: "edit", item: occurrence(), patch: { title: "Evening run" } },
      "future",
    );
    await waitFor(() =>
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("series"),
    );
    expect(h.pushed).toHaveLength(0);
  });
});

/*
 * #1642 P4 (K-16 / N-05 / N-14): a failing undo / redo body throws and says
 * nothing itself. Replayed through the real manager, because the contract is
 * what IT does with the outcome: a throw keeps the command on its side
 * (#1668), and the host turns the failed outcome into its one `undoFailed`
 * toast. Each body here used to resolve over the failure — so the command
 * moved across under "Undid: ..." — or raise the hook's own toast beside it.
 */
describe("a failing undo / redo (#1642 P4)", () => {
  async function managed(h: ReturnType<typeof renderRepeat>) {
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    const manager = new UndoRedoManager();
    manager.push(h.pushed[0].command as UndoCommand, "routine");
    return manager;
  }

  async function expectKept(
    h: ReturnType<typeof renderRepeat>,
    manager: UndoRedoManager,
    direction: "undo" | "redo",
  ) {
    let outcome: Awaited<ReturnType<UndoRedoManager["undo"]>> = null;
    await act(async () => {
      outcome = await manager[direction]();
    });
    expect(outcome).toMatchObject({ ok: false });
    expect(h.onRepeatConvertFailed).not.toHaveBeenCalled();
    expect(direction === "undo" ? manager.canUndo() : manager.canRedo()).toBe(
      true,
    );
  }

  const editFuture = (h: ReturnType<typeof renderRepeat>) =>
    choose(
      h,
      { mode: "edit", item: occurrence(), patch: { title: "Evening run" } },
      "future",
    );

  it("K-16: keeps a series-edit undo whose template write is lost", async () => {
    const h = renderRepeat();
    editFuture(h);
    const manager = await managed(h);
    h.updateRoutine.mockResolvedValueOnce(false);

    await expectKept(h, manager, "undo");
    // Aborted before the days were rewritten over a template that refused.
    expect(h.updateFutureOccurrences).toHaveBeenCalledTimes(1);
  });

  it("K-16: keeps a series-edit undo whose propagation is lost", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const h = renderRepeat();
    editFuture(h);
    const manager = await managed(h);
    h.updateFutureOccurrences.mockRejectedValueOnce(new Error("offline"));

    await expectKept(h, manager, "undo");
  });

  it("N-05: keeps a rhythm undo whose reconcile did not land", async () => {
    const h = renderRepeat();
    pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "all");
    const manager = await managed(h);
    h.reconcileRoutineScheduleItems.mockResolvedValueOnce(false);

    await expectKept(h, manager, "undo");
  });

  it("N-05: keeps a rhythm undo whose template write is lost, and skips the reconcile", async () => {
    const h = renderRepeat();
    pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "all");
    const manager = await managed(h);
    h.reconcileRoutineScheduleItems.mockClear();
    h.updateRoutine.mockResolvedValueOnce(false);

    await expectKept(h, manager, "undo");
    expect(h.reconcileRoutineScheduleItems).not.toHaveBeenCalled();
  });

  it("N-14: keeps a repeat-OFF undo whose fill did not land", async () => {
    // Both passes fail: the second exists to retry the first (#1771).
    const h = renderRepeat({ fillLands: false });
    pressSeries(h, { repeat: null }, "all");
    const manager = await managed(h);

    await expectKept(h, manager, "undo");
  });

  it("N-14: keeps a repeat-ON redo whose fill did not land", async () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    act(() =>
      h.hook.result.current.handleChangeRepeat({ frequencyType: "daily" }),
    );
    const manager = await managed(h);
    await act(async () => {
      await manager.undo();
    });
    h.ensureRoutineItemsForDateRange.mockResolvedValue(false);

    await expectKept(h, manager, "redo");
  });
});

/*
 * #2406: a repeat picked in the creation panel, applied to the row the panel
 * just saved. Unlike the editor's conversion it records nothing itself — the
 * reversal it resolves is folded into the create's one command, so one
 * Ctrl+Z takes the event and its series back together and the two can never
 * land on the stack in the wrong order.
 */
describe("a repeat picked while creating (#2406)", () => {
  const saved = occurrence({ id: "evt-new", routineId: null });
  const DAILY = { frequencyType: "daily" as const };

  async function convert(h: ReturnType<typeof renderRepeat>) {
    const box: {
      reversal?: { undo: () => Promise<void>; redo: () => Promise<void> } | null;
    } = {};
    await act(async () => {
      box.reversal = await h.hook.result.current.convertSavedToRepeat(
        saved,
        DAILY,
      );
    });
    return box.reversal ?? null;
  }

  it("converts the saved row in place, starting on its own day", async () => {
    // `selected` is some other row: the saved one is not the selection on
    // narrow (a plain create selects nothing), and it must not matter.
    const h = renderRepeat({ selected: occurrence({ id: "occ-other" }) });
    await convert(h);
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "evt-new",
      expect.objectContaining({
        frequencyType: "daily",
        sourceDate: TODAY,
        frequencyStartDate: TODAY,
      }),
    );
    expect(h.patchRange).toHaveBeenCalledWith("evt-new", {
      routineId: "routine-new",
      sourceDate: TODAY,
    });
    expect(h.ensureRoutineItemsForDateRange).toHaveBeenCalled();
    expect(h.reload).toHaveBeenCalled();
  });

  it("records nothing of its own, and hands the reversal back", async () => {
    const h = renderRepeat();
    const reversal = await convert(h);
    expect(h.push).not.toHaveBeenCalled();
    expect(reversal).not.toBeNull();
  });

  it("undoes by detaching with the seed kept, and takes the generated days off the range", async () => {
    const h = renderRepeat();
    const reversal = await convert(h);
    h.reload.mockClear();
    await act(async () => {
      await reversal?.undo();
    });
    expect(h.detachRoutine).toHaveBeenCalledWith("routine-new", undefined, {
      keepItemIds: ["evt-new"],
    });
    // Re-shaped locally rather than re-read: the create's own undo trashes
    // the seed right after, and a re-read in between could bring it back.
    expect(h.reload).not.toHaveBeenCalled();
    const updater = h.setRangeItems.mock.calls.at(-1)?.[0];
    const kept = updater?.([
      occurrence({ id: "evt-new", routineId: "routine-new" }),
      occurrence({ id: "gen-1", routineId: "routine-new" }),
      occurrence({ id: "other", routineId: "routine-x" }),
      occurrence({ id: "manual", routineId: null }),
    ]);
    expect(kept?.map((i) => i.id)).toEqual(["evt-new", "other", "manual"]);
  });

  it("redoes by converting again and re-reading the range", async () => {
    const h = renderRepeat();
    const reversal = await convert(h);
    await act(async () => {
      await reversal?.undo();
    });
    h.reload.mockClear();
    h.convertEventToRoutine.mockResolvedValueOnce("routine-redo");
    await act(async () => {
      await reversal?.redo();
    });
    expect(h.convertEventToRoutine).toHaveBeenCalledTimes(2);
    expect(h.reload).toHaveBeenCalled();
    // A second undo detaches the routine the redo minted, not the first one.
    await act(async () => {
      await reversal?.undo();
    });
    expect(h.detachRoutine).toHaveBeenLastCalledWith(
      "routine-redo",
      undefined,
      { keepItemIds: ["evt-new"] },
    );
  });

  it("survives a full undo / redo round trip through the manager", async () => {
    // What the create's companion does with it: one command, series first
    // on the way back (useScheduleItemsCRUD.pushCreated).
    const h = renderRepeat();
    const reversal = await convert(h);
    const ownUndo = vi.fn(() => Promise.resolve());
    const ownRedo = vi.fn(() => Promise.resolve());
    const manager = new UndoRedoManager();
    manager.push(
      {
        label: "createScheduleItem",
        undo: async () => {
          await reversal!.undo();
          await ownUndo();
        },
        redo: async () => {
          await ownRedo();
          await reversal!.redo();
        },
      } as UndoCommand,
      "scheduleItem",
    );
    let outcome: Awaited<ReturnType<UndoRedoManager["undo"]>> = null;
    await act(async () => {
      outcome = await manager.undo();
    });
    expect(outcome).toMatchObject({ ok: true });
    expect(h.detachRoutine.mock.invocationCallOrder[0]).toBeLessThan(
      ownUndo.mock.invocationCallOrder[0],
    );
    await act(async () => {
      outcome = await manager.redo();
    });
    expect(outcome).toMatchObject({ ok: true });
    expect(ownRedo.mock.invocationCallOrder[0]).toBeLessThan(
      h.convertEventToRoutine.mock.invocationCallOrder[1],
    );
    expect(manager.canUndo()).toBe(true);
  });

  it("says so, and hands back nothing, when the conversion did not land", async () => {
    const h = renderRepeat();
    h.convertEventToRoutine.mockRejectedValueOnce(new Error("offline"));
    const reversal = await convert(h);
    expect(reversal).toBeNull();
    expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("attach");
    expect(h.push).not.toHaveBeenCalled();
  });

  it("does nothing for a repeat with no type", async () => {
    const h = renderRepeat();
    let reversal: unknown = "unset";
    await act(async () => {
      reversal = await h.hook.result.current.convertSavedToRepeat(saved, {});
    });
    expect(reversal).toBeNull();
    expect(h.convertEventToRoutine).not.toHaveBeenCalled();
  });
});

/*
 * #2924 — a repeat change or "none" on a row that already repeats asks this /
 * following / all, once per save press, and writes nothing until it is
 * answered. The six answers are the Issue's table; the open occurrence
 * survives every one of them.
 */
describe("a series' repeat change asks first (#2924)", () => {
  const NEXT_MONTH = "2026-09-14";

  it("parks the whole press and writes nothing before the answer", () => {
    const h = renderRepeat();
    const commitTags = vi.fn();
    pressSeries(h, {
      repeat: { frequencyType: "weekdays" },
      fields: { title: "Evening run" },
      commitTags,
    });
    expect(h.hook.result.current.scopeRequest).toMatchObject({
      mode: "repeat",
      repeat: { frequencyType: "weekdays" },
      patch: { title: "Evening run" },
      scopes: ["this", "future", "all"],
    });
    for (const write of [
      h.updateRoutine,
      h.detachRoutine,
      h.endRoutineSeries,
      h.releaseRoutineOccurrence,
      h.convertEventToRoutine,
      h.reconcileRoutineScheduleItems,
      h.updateFutureOccurrences,
      h.applyOccurrencePatch,
      commitTags,
    ]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it("writes nothing at all when the question is cancelled", () => {
    const h = renderRepeat();
    const commitTags = vi.fn();
    pressSeries(h, {
      repeat: null,
      fields: { title: "Evening run" },
      commitTags,
    });
    act(() => h.hook.result.current.closeScopeRequest());
    expect(h.hook.result.current.scopeRequest).toBeNull();
    expect(h.detachRoutine).not.toHaveBeenCalled();
    expect(h.applyOccurrencePatch).not.toHaveBeenCalled();
    expect(commitTags).not.toHaveBeenCalled();
    expect(h.pushed).toHaveLength(0);
  });

  it("asks once for a rhythm change and a title in one press, and applies the answer to both", async () => {
    const h = renderRepeat();
    pressSeries(
      h,
      {
        repeat: { frequencyType: "weekdays" },
        fields: { title: "Evening run" },
      },
      "this",
    );
    await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
    // The answer took the question away; no second one was parked.
    expect(h.hook.result.current.scopeRequest).toBeNull();
    expect(h.applyOccurrencePatch).toHaveBeenCalledWith(
      "occ-1",
      { title: "Evening run" },
      { skipUndo: true },
    );
    // The new series is templated on the same press's title.
    expect(h.convertEventToRoutine).toHaveBeenCalledWith(
      "occ-1",
      expect.objectContaining({ title: "Evening run" }),
    );
  });

  it("offers two choices on the first day of the series, where following is all", () => {
    const h = renderRepeat({
      routines: [routine({ frequencyStartDate: TODAY })],
    });
    pressSeries(h, { repeat: null });
    expect(h.hook.result.current.scopeRequest).toMatchObject({
      scopes: ["this", "all"],
    });
  });

  describe("none", () => {
    it("all: detaches from today, keeping the open row, and writes its fields after", async () => {
      const h = renderRepeat();
      pressSeries(h, { repeat: null, fields: { memo: "moved" } }, "all");
      await waitFor(() =>
        expect(h.applyOccurrencePatch).toHaveBeenCalledWith(
          "occ-1",
          { memo: "moved" },
          { skipUndo: true },
        ),
      );
      // `undefined` = the service's own (day-start-aware) today: the days
      // before it stay as one-offs (detachRoutine.test pins the service side).
      expect(h.detachRoutine).toHaveBeenCalledWith(ROUTINE_ID, undefined, {
        keepItemIds: ["occ-1"],
      });
    });

    it("following: ends the series before the OPEN day, not before today", async () => {
      const h = renderRepeat({
        selected: occurrence({ date: NEXT_MONTH, sourceDate: NEXT_MONTH }),
      });
      pressSeries(h, { repeat: null }, "future");
      await waitFor(() => expect(h.endRoutineSeries).toHaveBeenCalled());
      expect(h.endRoutineSeries).toHaveBeenCalledWith(ROUTINE_ID, NEXT_MONTH, {
        keepItemIds: ["occ-1"],
      });
      // The days from today up to it are left to the series: no detach, no
      // fill ahead of a destructive write.
      expect(h.detachRoutine).not.toHaveBeenCalled();
      expect(h.ensureRoutineItemsForDateRange).not.toHaveBeenCalled();
      // The range drops what the split trashed and unlinks what it kept.
      await waitFor(() => expect(h.setRangeItems).toHaveBeenCalled());
      const update = h.setRangeItems.mock.calls[0][0];
      expect(update([occurrence(), occurrence({ id: "occ-later" })])).toEqual([
        occurrence({ routineId: null, sourceDate: null }),
      ]);
    });

    it("this: takes only the open row out of the series", async () => {
      const h = renderRepeat();
      pressSeries(h, { repeat: null }, "this");
      await waitFor(() =>
        expect(h.releaseRoutineOccurrence).toHaveBeenCalledWith("occ-1"),
      );
      expect(h.detachRoutine).not.toHaveBeenCalled();
      expect(h.endRoutineSeries).not.toHaveBeenCalled();
      await waitFor(() => expect(h.pushed).toHaveLength(1));
      expect(h.pushed[0].command.confirm).toEqual({
        kind: "repeat",
        scope: "this",
      });
    });

    it("says the split half landed when it could not be put back", async () => {
      const h = renderRepeat();
      h.releaseRoutineOccurrence.mockRejectedValueOnce(
        new RoutineSplitPartialError(
          "releaseRoutineOccurrence",
          new Error("offline"),
        ),
      );
      pressSeries(h, { repeat: null }, "this");
      await waitFor(() =>
        expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("split-rollback-failed"),
      );
      // Not "this event still repeats": the row may already be a one-off.
      expect(h.onRepeatConvertFailed).not.toHaveBeenCalledWith("detach");
      expect(h.pushed).toHaveLength(0);
    });

    it("says so and records nothing when the split did not land", async () => {
      const h = renderRepeat();
      h.endRoutineSeries.mockRejectedValueOnce(new Error("offline"));
      pressSeries(h, { repeat: null, fields: { title: "X" } }, "future");
      await waitFor(() =>
        expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("detach"),
      );
      expect(h.applyOccurrencePatch).not.toHaveBeenCalled();
      expect(h.pushed).toHaveLength(0);
      expect(h.reload).toHaveBeenCalled();
    });
  });

  describe("a rhythm change", () => {
    it("all: sends the same title to the template and the untouched rows after the reconcile", async () => {
      const h = renderRepeat();
      pressSeries(
        h,
        {
          repeat: { frequencyType: "weekdays" },
          fields: { title: "Evening run" },
        },
        "all",
      );
      await waitFor(() =>
        expect(h.updateFutureOccurrences).toHaveBeenCalled(),
      );
      expect(h.updateRoutine).toHaveBeenCalledWith(
        ROUTINE_ID,
        expect.objectContaining({
          frequencyType: "weekdays",
          title: "Evening run",
        }),
        { skipUndo: true },
      );
      expect(h.updateFutureOccurrences).toHaveBeenCalledWith(
        ROUTINE_ID,
        { title: "Evening run" },
        "0000-01-01",
        { title: "Morning run", startTime: "07:00", endTime: "07:30" },
      );
      // The reconcile still knows the untouched rows by their OLD title.
      expect(
        h.reconcileRoutineScheduleItems.mock.invocationCallOrder[0],
      ).toBeLessThan(h.updateFutureOccurrences.mock.invocationCallOrder[0]);
    });

    it("following: ends the old series on the open day, then grows the new one from that row", async () => {
      const h = renderRepeat({
        selected: occurrence({ date: NEXT_MONTH, sourceDate: NEXT_MONTH }),
      });
      pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "future");
      await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
      expect(h.endRoutineSeries).toHaveBeenCalledWith(ROUTINE_ID, NEXT_MONTH, {
        keepItemIds: ["occ-1"],
      });
      expect(h.endRoutineSeries.mock.invocationCallOrder[0]).toBeLessThan(
        h.convertEventToRoutine.mock.invocationCallOrder[0],
      );
      expect(h.convertEventToRoutine).toHaveBeenCalledWith(
        "occ-1",
        expect.objectContaining({
          title: "Morning run",
          frequencyType: "weekdays",
          sourceDate: NEXT_MONTH,
        }),
      );
    });

    it("this: takes the open row out, then grows the new series from it", async () => {
      const h = renderRepeat();
      pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "this");
      await waitFor(() => expect(h.convertEventToRoutine).toHaveBeenCalled());
      expect(h.releaseRoutineOccurrence).toHaveBeenCalledWith("occ-1");
      expect(
        h.releaseRoutineOccurrence.mock.invocationCallOrder[0],
      ).toBeLessThan(h.convertEventToRoutine.mock.invocationCallOrder[0]);
      expect(h.endRoutineSeries).not.toHaveBeenCalled();
    });

    it("says the split half landed when ending the series could not be put back", async () => {
      const h = renderRepeat({
        selected: occurrence({ date: NEXT_MONTH, sourceDate: NEXT_MONTH }),
      });
      h.endRoutineSeries.mockRejectedValueOnce(
        new RoutineSplitPartialError("endRoutineSeries", new Error("offline")),
      );
      pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "future");
      await waitFor(() =>
        expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("split-rollback-failed"),
      );
      expect(h.onRepeatConvertFailed).not.toHaveBeenCalledWith("update");
      expect(h.convertEventToRoutine).not.toHaveBeenCalled();
    });

    it("says the rhythm stayed when the row is still converting from an earlier press", async () => {
      const h = renderRepeat();
      let finishRelease: () => void = () => {};
      h.releaseRoutineOccurrence.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishRelease = () => resolve(null);
          }),
      );
      pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "this");
      await waitFor(() =>
        expect(h.releaseRoutineOccurrence).toHaveBeenCalledTimes(1),
      );
      pressSeries(h, { repeat: { frequencyType: "daily" } }, "this");
      expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("update");
      expect(h.releaseRoutineOccurrence).toHaveBeenCalledTimes(1);
      await act(async () => finishRelease());
    });

    it("names the half that landed when the new series does not start", async () => {
      const h = renderRepeat();
      h.convertEventToRoutine.mockRejectedValueOnce(new Error("offline"));
      pressSeries(h, { repeat: { frequencyType: "weekdays" } }, "this");
      await waitFor(() =>
        expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("split-partial"),
      );
      // The skip that did land can still be undone.
      await waitFor(() => expect(h.pushed).toHaveLength(1));
      await act(async () => {
        await h.pushed[0].command.undo();
      });
      expect(h.releaseReversal.undo).toHaveBeenCalledTimes(1);
    });
  });

  it("records one press as one command, undone backwards, fields included", async () => {
    const h = renderRepeat();
    pressSeries(
      h,
      {
        repeat: { frequencyType: "weekdays" },
        fields: { title: "Evening run" },
      },
      "future",
    );
    await waitFor(() => expect(h.pushed).toHaveLength(1));
    expect(h.pushed[0].command.confirm).toEqual({
      kind: "repeat",
      scope: "future",
    });
    await act(async () => {
      await h.pushed[0].command.undo();
    });
    // The new series goes first (its seed kept), then the old one comes back.
    expect(h.detachRoutine).toHaveBeenCalledWith("routine-new", undefined, {
      keepItemIds: ["occ-1"],
    });
    expect(h.detachRoutine.mock.invocationCallOrder[0]).toBeLessThan(
      h.endReversal.undo.mock.invocationCallOrder[0],
    );
    expect(h.applyOccurrencePatch).toHaveBeenLastCalledWith(
      "occ-1",
      { title: "Morning run" },
      { skipUndo: true },
    );
  });

  it("writes the staged tags once, after the answer and before the split", async () => {
    const h = renderRepeat();
    const commitTags = vi.fn();
    pressSeries(h, { repeat: null, commitTags }, "this");
    await waitFor(() => expect(h.releaseRoutineOccurrence).toHaveBeenCalled());
    expect(commitTags).toHaveBeenCalledTimes(1);
    expect(commitTags.mock.invocationCallOrder[0]).toBeLessThan(
      h.releaseRoutineOccurrence.mock.invocationCallOrder[0],
    );
  });

  /*
   * The split copies the series' tags onto the row it cuts loose, so it must
   * read them after the staged writes are done, not merely after they began.
   */
  it("holds the split until the staged tag writes have finished", async () => {
    const h = renderRepeat();
    let finishTags: () => void = () => {};
    const commitTags = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishTags = resolve;
        }),
    );
    pressSeries(h, { repeat: null, commitTags }, "this");
    expect(commitTags).toHaveBeenCalledTimes(1);
    // Several turns of the event loop with the writes still out.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(h.releaseRoutineOccurrence).not.toHaveBeenCalled();
    await act(async () => finishTags());
    await waitFor(() =>
      expect(h.releaseRoutineOccurrence).toHaveBeenCalledWith("occ-1"),
    );
  });

  it("still runs the split when the tag writes failed, which the tag layer reports itself", async () => {
    const h = renderRepeat();
    const commitTags = vi.fn(() => Promise.reject(new Error("tags offline")));
    pressSeries(h, { repeat: null, commitTags }, "this");
    await waitFor(() =>
      expect(h.releaseRoutineOccurrence).toHaveBeenCalledWith("occ-1"),
    );
    expect(h.onRepeatConvertFailed).not.toHaveBeenCalled();
  });

  it.each([
    [null, "detachRoutine"],
    [{ frequencyType: "weekdays" as const }, "updateRoutine"],
  ])(
    "labels the undo of a split by what the press did (%o)",
    async (repeat, label) => {
      const h = renderRepeat();
      pressSeries(h, { repeat }, "this");
      await waitFor(() => expect(h.pushed).toHaveLength(1));
      expect(h.pushed[0].command.label).toBe(label);
    },
  );

  it("says the press did not land when the row has left its series since", () => {
    const h = renderRepeat({ selected: occurrence({ routineId: null }) });
    pressSeries(h, { repeat: { frequencyType: "weekdays" } });
    expect(h.hook.result.current.scopeRequest).toBeNull();
    expect(h.onRepeatConvertFailed).toHaveBeenCalledWith("update");
  });

  /*
   * ItemPanelHost loads one day where the calendar shows a week (or a month on
   * narrow), and the result used to follow that window. Only the fill — what
   * is drawn — may still differ; every write that decides the series is the
   * same.
   */
  const PRESSES: Array<
    [string, Partial<FrequencyEditorValue> | null, RepeatScope]
  > = [
    ["none / all", null, "all"],
    ["none / following", null, "future"],
    ["none / this", null, "this"],
    ["rhythm / all", { frequencyType: "weekdays" }, "all"],
    ["rhythm / following", { frequencyType: "weekdays" }, "future"],
    ["rhythm / this", { frequencyType: "weekdays" }, "this"],
  ];
  it.each(PRESSES)(
    "decides the same writes whatever window the host shows (%s)",
    async (_name, repeat, scope) => {
      const run = async (range?: { start: string; end: string }) => {
        // A day ahead of today, so "following" stays its own answer.
        const h = renderRepeat({
          range,
          selected: occurrence({ date: NEXT_MONTH, sourceDate: NEXT_MONTH }),
        });
        pressSeries(h, { repeat, fields: { title: "Evening run" } }, scope);
        await waitFor(() => {
          expect(h.pushed).toHaveLength(1);
          expect(h.applyOccurrencePatch).toHaveBeenCalled();
        });
        return {
          routine: h.updateRoutine.mock.calls,
          // [routine, window, template, opts]: the window is the drawn part.
          reconcile: h.reconcileRoutineScheduleItems.mock.calls.map(
            (c: unknown[]) => [c[0], c[2], c[3]],
          ),
          rows: h.updateFutureOccurrences.mock.calls,
          row: h.applyOccurrencePatch.mock.calls,
          detach: h.detachRoutine.mock.calls,
          end: h.endRoutineSeries.mock.calls,
          release: h.releaseRoutineOccurrence.mock.calls,
          convert: h.convertEventToRoutine.mock.calls,
          label: h.pushed[0].command.label,
        };
      };
      const calendar = await run();
      const panel = await run({ start: TODAY, end: TODAY });
      expect(panel).toEqual(calendar);
    },
  );
});

/*
 * #3219: a rhythm change for the whole series records its undo even when a
 * later step half landed. Whether that undo is safe depends on which ROWS are
 * left, which call assertions cannot show, so these run the real reconcile
 * over an in-memory calendar.
 */
describe("undoing a rhythm change that half landed (#3219)", () => {
  type Fault = "sweep" | "create" | "propagate" | "propagate-title";

  const OLD = { title: "Morning run", startTime: "07:00", endTime: "07:30" };
  const NEW = { title: "Evening run", startTime: "19:00", endTime: "19:30" };
  // TODAY is a Thursday. The series moves from Thu + Fri to Thu + Sat, so the
  // change has a day to sweep (the 14th) and a day to create (the 15th).
  const BEFORE = { frequencyType: "weekdays" as const, frequencyDays: [4, 5] };
  const AFTER = { frequencyType: "weekdays" as const, frequencyDays: [4, 6] };

  function seedRows(): ScheduleItem[] {
    const on = (date: string, over: Partial<ScheduleItem> = {}) =>
      occurrence({ id: `occ-${date}`, date, sourceDate: date, ...OLD, ...over });
    return [
      on("2026-08-07"),
      on(TODAY),
      on("2026-08-14"),
      on("2026-08-20"),
      // Edited by hand: neither the change nor its undo may touch it.
      on("2026-08-21", { title: "Race day" }),
    ];
  }

  /** Render the hook over a calendar whose next write of one kind fails. */
  function renderOverCalendar(fault: Fault | null) {
    let rows = seedRows();
    let template = routine(BEFORE);
    let pending = fault;
    const failOn = (kind: Fault) => {
      if (pending !== kind) return;
      pending = null;
      throw new Error(`${kind} failed`);
    };
    const patchRows = (
      hit: (row: ScheduleItem) => boolean,
      patch: Partial<ScheduleItem>,
    ) => {
      rows = rows.map((row) => (hit(row) ? { ...row, ...patch } : row));
    };

    const ds = stubDataService({
      fetchScheduleItemsByRoutineId: async () => rows,
      bulkSoftDeleteScheduleItems: async (ids: string[]) => {
        failOn("sweep");
        rows = rows.filter((row) => !ids.includes(row.id));
        return ids.length;
      },
      bulkCreateScheduleItems: async (
        items: Parameters<DataService["bulkCreateScheduleItems"]>[0],
      ) => {
        failOn("create");
        rows = [
          ...rows,
          ...items.map((i) =>
            occurrence({
              id: i.id,
              date: i.date,
              sourceDate: i.date,
              title: i.title,
              startTime: i.startTime,
              endTime: i.endTime,
            }),
          ),
        ];
      },
    });
    const sync = renderHook(() =>
      useScheduleItemsRoutineSync({ dataService: ds }),
    ).result.current;

    const h = renderRepeat({
      selected: rows.find((row) => row.date === TODAY),
      routines: [template],
    });
    h.updateRoutine.mockImplementation(async (_id, updates) => {
      template = { ...template, ...updates };
      return true;
    });
    h.reconcileRoutineScheduleItems.mockImplementation(
      sync.reconcileRoutineScheduleItems,
    );
    // Same order as SupabaseScheduleItemsService: pick the rows that match the
    // yardstick, write the times (events_payload), then the title
    // (items_meta). The two writes are separate requests, so the second can
    // fail with the first already in.
    h.updateFutureOccurrences.mockImplementation(
      async (_id, updates, fromDate, yardstick) => {
        failOn("propagate");
        const ids = new Set(
          rows
            .filter(
              (row) =>
                row.date >= fromDate &&
                (!yardstick ||
                  (row.title === yardstick.title &&
                    row.startTime === yardstick.startTime &&
                    row.endTime === yardstick.endTime)),
            )
            .map((row) => row.id),
        );
        const { title, ...times } = updates;
        if (ids.size === 0) return 0;
        patchRows((row) => ids.has(row.id), times);
        failOn("propagate-title");
        if (title !== undefined) patchRows((row) => ids.has(row.id), { title });
        return ids.size;
      },
    );
    h.applyOccurrencePatch.mockImplementation(
      (id: string, patch: Partial<ScheduleItem>) =>
        patchRows((row) => row.id === id, patch),
    );

    return {
      h,
      calendar: () =>
        rows
          .map((r) => `${r.date} ${r.title} ${r.startTime}-${r.endTime}`)
          .sort(),
      series: () => ({
        days: template.frequencyDays,
        title: template.title,
        startTime: template.startTime,
        endTime: template.endTime,
      }),
    };
  }

  async function changeRhythm(fault: Fault | null) {
    const c = renderOverCalendar(fault);
    const before = c.calendar();
    pressSeries(c.h, { repeat: AFTER, fields: NEW }, "all");
    await waitFor(() => expect(c.h.pushed).toHaveLength(1));
    return { ...c, before };
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T12:00:00`) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each<[string, Fault]>([
    ["the reconcile failed before writing anything", "sweep"],
    ["the reconcile swept the old days but created none", "create"],
    ["the propagation failed before writing anything", "propagate"],
    ["the propagation wrote the times but not the title", "propagate-title"],
  ])("puts every row back, and redoes in full, when %s", async (_n, fault) => {
    const clean = await changeRhythm(null);
    const c = await changeRhythm(fault);
    expect(c.h.onRepeatConvertFailed).toHaveBeenCalledWith("series-partial");
    expect(c.calendar()).not.toEqual(clean.calendar());

    await act(async () => {
      await c.h.pushed[0].command.undo();
    });
    expect(c.calendar()).toEqual(c.before);
    expect(c.series()).toEqual({ days: BEFORE.frequencyDays, ...OLD });

    await act(async () => {
      await c.h.pushed[0].command.redo();
    });
    expect(c.calendar()).toEqual(clean.calendar());
    expect(c.series()).toEqual({ days: AFTER.frequencyDays, ...NEW });
  });
});
