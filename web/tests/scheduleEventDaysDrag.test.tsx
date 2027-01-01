import { describe, it, expect, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import {
  ScheduleItemsProvider,
  UndoRedoProvider,
  WeekTimeGrid,
  expandScheduleItems,
  useScheduleItemsContext,
  useUndoRedoContext,
  type DataService,
  type ScheduleItem,
} from "@life-editor/shared";
import { createBumpableSync, stubDataService } from "./helpers";
import { toWeekGridItems } from "../src/schedule/scheduleViewModels";
import { useVisibleRangeItems } from "../src/schedule/useVisibleRangeItems";
import {
  useScheduleMutations,
  type UseScheduleMutationsArgs,
} from "../src/schedule/useScheduleMutations";

/*
 * #3181 — one gesture from end to end: a day in the middle of an event is
 * dropped on the next one, the whole event goes with it, and Ctrl+Z brings the
 * whole of it back.
 *
 * The real grid, range store, mutation layer and Providers over a stubbed
 * DataService, because the promise spans all of them: the grid answers with a
 * distance, the mutation turns it into both dates, and the provider remembers
 * both for the undo. CalendarTab, which wires them in the app, needs a dozen
 * more Contexts; the wiring itself is checked by its types.
 */

const WEEK = "2026-06-14"; // a Sunday
const WEEK_END = "2026-06-20";

const TRIP: ScheduleItem = {
  id: "trip",
  date: "2026-06-15",
  endDate: "2026-06-17",
  title: "Trip",
  startTime: "00:00",
  endTime: "00:00",
  isAllDay: true,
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
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
};

const loadDateRange = vi.fn(async () => [TRIP]);

let undo: () => void = () => {};
const onUpdateFailed = vi.fn();

function Week() {
  const items = useScheduleItemsContext();
  const history = useUndoRedoContext();
  const range = useVisibleRangeItems({
    loadDateRange,
    rangeStart: WEEK,
    rangeEnd: WEEK_END,
  });
  const { registerViewMirror } = items;
  useEffect(
    () => registerViewMirror(range.viewMirror),
    [registerViewMirror, range.viewMirror],
  );
  useEffect(() => {
    undo = () => history.undo("scheduleItem");
  }, [history]);
  const args: UseScheduleMutationsArgs = {
    rangeItems: range.rangeItems,
    contextItems: items.items,
    setRangeItems: range.setRangeItems,
    patchRange: range.patchRange,
    reload: range.reload,
    rangeStart: WEEK,
    rangeEnd: WEEK_END,
    today: WEEK,
    selected: null,
    setSelectedId: vi.fn(),
    onSelectItem: vi.fn(),
    createScheduleItem: items.createScheduleItem,
    updateScheduleItem: items.updateScheduleItem,
    dismiss: vi.fn(),
    deleteScheduleItem: vi.fn(),
    routines: [],
    convertEventToRoutine: vi.fn(),
    updateRoutine: vi.fn(),
    deleteRoutine: vi.fn(),
    detachRoutine: vi.fn(),
    endRoutineSeries: vi.fn(),
    releaseRoutineOccurrence: vi.fn(),
    updateFutureOccurrences: vi.fn(),
    ensureRoutineItemsForDateRange: vi.fn(),
    reconcileRoutineScheduleItems: vi.fn(),
    onMoveTodoChip: vi.fn(),
    onResizeTodoChip: vi.fn(),
    onDropTodoChipAllDay: vi.fn(),
    onRepeatConvertFailed: vi.fn(),
    onDuplicateFailed: vi.fn(),
    onCreateFailed: vi.fn(),
    onUpdateFailed,
    copyTagsFrom: vi.fn(),
    push: history.push,
    copySuffix: " (copy)",
  };
  const mutations = useScheduleMutations(args);
  return (
    <WeekTimeGrid
      data={{
        weekStart: WEEK,
        items: toWeekGridItems(
          expandScheduleItems(range.rangeItems, WEEK, WEEK_END),
          [],
        ),
      }}
      labels={{ weekdays: [], allDay: "All-day" }}
      handlers={{
        onMoveItem: mutations.handleMoveItem,
        onShiftItem: mutations.handleShiftItem,
      }}
    />
  );
}

function setup(
  updateScheduleItem = vi.fn(async () => TRIP),
  anchoredDay: ScheduleItem[] = [],
) {
  const ds = stubDataService({
    fetchScheduleItemsByDateAll: vi.fn(async () => anchoredDay),
    fetchDeletedScheduleItems: vi.fn(async () => []),
    updateScheduleItem,
  }) as DataService;
  const { wrapper: SyncWrapper } = createBumpableSync();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SyncWrapper>
      <UndoRedoProvider>
        <ScheduleItemsProvider dataService={ds} date={WEEK}>
          {children}
        </ScheduleItemsProvider>
      </UndoRedoProvider>
    </SyncWrapper>
  );
  return { ds, ...render(<Week />, { wrapper }) };
}

const daysDrawn = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("[data-week-grid-allday]"))
    .filter((cell) => cell.textContent?.includes("Trip"))
    .map((cell) => cell.getAttribute("data-week-grid-allday"));

/** The real gesture, on the middle day's bar. */
async function dropMiddleDayOneLater(container: HTMLElement): Promise<void> {
  const middle = container.querySelector<HTMLElement>(
    '[data-week-grid-allday="2026-06-16"]',
  )!;
  middle.getBoundingClientRect = () => ({ width: 100 }) as DOMRect;
  act(() => {
    middle.querySelector("button")!.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 250,
        clientY: 10,
      }),
    );
  });
  act(() => {
    window.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 350, clientY: 10 }),
    );
  });
  await act(async () => {
    window.dispatchEvent(new MouseEvent("pointerup", {}));
  });
}

const before = ["2026-06-15", "2026-06-16", "2026-06-17"];

describe("dropping a middle day one day later (#3181)", () => {
  it("moves both ends of the event, and Ctrl+Z brings both back", async () => {
    const { ds, container } = setup();
    await waitFor(() => expect(daysDrawn(container)).toEqual(before));

    await dropMiddleDayOneLater(container);

    expect(ds.updateScheduleItem).toHaveBeenLastCalledWith("trip", {
      date: "2026-06-16",
      endDate: "2026-06-18",
    });
    expect(daysDrawn(container)).toEqual([
      "2026-06-16",
      "2026-06-17",
      "2026-06-18",
    ]);

    await act(async () => undo());
    expect(ds.updateScheduleItem).toHaveBeenCalledTimes(2);
    expect(ds.updateScheduleItem).toHaveBeenLastCalledWith("trip", {
      date: TRIP.date,
      endDate: TRIP.endDate,
    });
    expect(daysDrawn(container)).toEqual(before);
  });

  it("goes back to the saved days, and says so, when the write is refused", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    onUpdateFailed.mockClear();
    const { container } = setup(
      vi.fn(async () => {
        throw new Error("violates check constraint");
      }),
    );
    await waitFor(() => expect(daysDrawn(container)).toEqual(before));

    await dropMiddleDayOneLater(container);

    await waitFor(() => expect(daysDrawn(container)).toEqual(before));
    expect(onUpdateFailed).toHaveBeenCalledTimes(1);
  });

  /*
   * With the connection gone the reload after the refusal fails too, and the
   * lists are all there is to know where the event was.
   */
  it.each([
    ["in the anchored day's list too", [TRIP]],
    ["on the grid alone", []],
  ])(
    "undoes the next drop to the saved days when nothing could be read (%s)",
    async (_name, anchoredDay) => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const offline = new Error("Failed to fetch");
      const { ds, container } = setup(
        vi.fn(async () => TRIP).mockRejectedValueOnce(offline),
        anchoredDay,
      );
      await waitFor(() => expect(daysDrawn(container)).toEqual(before));

      loadDateRange.mockClear().mockRejectedValueOnce(offline);
      vi.mocked(ds.fetchScheduleItemsByDateAll).mockRejectedValueOnce(offline);
      await dropMiddleDayOneLater(container);
      expect(loadDateRange).toHaveBeenCalledTimes(1);
      expect(daysDrawn(container)).toEqual(before);

      await dropMiddleDayOneLater(container);
      await act(async () => undo());
      expect(ds.updateScheduleItem).toHaveBeenCalledTimes(3);
      expect(ds.updateScheduleItem).toHaveBeenLastCalledWith("trip", {
        date: TRIP.date,
        endDate: TRIP.endDate,
      });
      expect(daysDrawn(container)).toEqual(before);
    },
  );
});
