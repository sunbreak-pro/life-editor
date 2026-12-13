import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { AgendaList, LONG_PRESS_DELAY_MS } from "@life-editor/shared";
import type { ScheduleItem, TodoCalendarChip } from "@life-editor/shared";
import { toAgendaItems } from "../src/schedule/scheduleViewModels";
import { itemTapRoute } from "../src/schedule/todoChipPanel";

/*
 * #1000 — a narrow tap on a Todo row reaches the todo sheet. Since #3006 it
 * is the long press that does; the tap completes the todo (see below).
 *
 * The surface itself landed in #761 (the sheet) on top of #626 (the panel and
 * its tag editing). What was never pinned is the JOIN between the two halves:
 * the day list builds its rows from `toAgendaItems`, which gives a todo chip a
 * PREFIXED synthetic id, and `itemTapRoute` decides where a tap goes by
 * reading that prefix back. Both halves have their own tests; neither proves
 * they agree, and a rename on either side would send every narrow todo tap
 * down the "select" path — where narrow's stand-in resolves schedule_items
 * only, so the tap would go silently dead again.
 *
 * Asserted through a real render of the shared `AgendaList` rather than
 * through CalendarTab, which needs the whole Provider chain plus real layout
 * (rules/frontend.md §テスト環境の制約). Only the id argument is read: the
 * handler's second argument is a point, and under jsdom every coordinate is 0,
 * so asserting on it would be exactly the coordinate dependence the rules ban.
 *
 * No jest-dom in web/: presence comes from getBy* throwing.
 */

const event = (over: Partial<ScheduleItem> & { id: string }): ScheduleItem => ({
  date: "2026-08-12",
  title: over.id,
  startTime: "09:00",
  endTime: "10:00",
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
});

const chip = (
  over: Partial<TodoCalendarChip> & { id: string },
): TodoCalendarChip => ({
  date: "2026-08-12",
  title: over.id,
  startTime: "13:00",
  endTime: "14:00",
  isAllDay: false,
  completed: false,
  ...over,
});

/*
 * #3006 moved the todo row's tap to completion and its sheet to the long
 * press (the 2026-12-13 answer). The join this file pins moved with it: the
 * long press is what hands the prefixed id to `itemTapRoute` now (through
 * useScheduleSelection's handleItemContextMenu), and the tap hands the same
 * prefixed id to the agenda's toggle, which unwraps it (useScheduleTodayAgenda).
 */
function renderDay() {
  const onItemActivate = vi.fn();
  const onToggleComplete = vi.fn();
  const onItemContextMenu = vi.fn();
  render(
    <AgendaList
      items={toAgendaItems(
        [event({ id: "s-1", title: "会議" })],
        [chip({ id: "task-1", title: "資料をまとめる" })],
      )}
      onItemActivate={onItemActivate}
      onToggleComplete={onToggleComplete}
      onItemContextMenu={onItemContextMenu}
      labels={{
        allDay: "All-day",
        empty: "empty",
        todoStatus: "Status",
        todoStatusLabels: {
          statusNotStarted: "Not started",
          statusDone: "Done",
        },
      }}
    />,
  );
  return { onItemActivate, onToggleComplete, onItemContextMenu };
}

/** A held finger: jsdom has no PointerEvent, so a MouseEvent of that type. */
function hold(el: Element) {
  act(() => {
    el.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 10,
        clientY: 10,
      }),
    );
  });
  act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
}

describe("narrow tap on a day-list row (#1000 / #761 → #3006)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("completes a Todo row on a tap, with the prefixed id", () => {
    const { onItemActivate, onToggleComplete } = renderDay();
    fireEvent.click(screen.getByText("資料をまとめる"), { detail: 1 });

    expect(onToggleComplete).toHaveBeenCalledWith("todochip-task-1");
    expect(onItemActivate).not.toHaveBeenCalled();
  });

  it("routes a Todo row's long press to the todo sheet", () => {
    const { onItemContextMenu, onToggleComplete } = renderDay();
    const title = screen.getByText("資料をまとめる");
    hold(title);
    // The lifted finger's click is the hold's tail, not a completion.
    fireEvent.click(title, { detail: 1 });

    const id = onItemContextMenu.mock.calls[0][0] as string;
    expect(id).toBe("todochip-task-1");
    expect(itemTapRoute(id, false)).toBe("todoSheet");
    expect(onToggleComplete).not.toHaveBeenCalled();
  });

  it("leaves an event row's tap on the select path in the same list", () => {
    // The two row kinds share one list, which is what broke in #761. This is
    // what keeps them told apart.
    const { onItemActivate, onToggleComplete } = renderDay();
    fireEvent.click(screen.getByText("会議"), { detail: 1 });

    const id = onItemActivate.mock.calls[0][0] as string;
    expect(id).toBe("s-1");
    expect(itemTapRoute(id, false)).toBe("select");
    expect(onToggleComplete).not.toHaveBeenCalled();
  });

  it("opens an event row on a long press too, by the same path", () => {
    const { onItemContextMenu } = renderDay();
    hold(screen.getByText("会議"));

    const id = onItemContextMenu.mock.calls[0][0] as string;
    expect(id).toBe("s-1");
    expect(itemTapRoute(id, false)).toBe("select");
  });

  it("keeps Desktop on the select path for both kinds (#626 unchanged)", () => {
    // "Desktop の挙動は不変" as a machine check rather than a sentence: on
    // wide, a todo chip still goes to the #626 overlay via selection.
    expect(itemTapRoute("todochip-task-1", true)).toBe("select");
    expect(itemTapRoute("s-1", true)).toBe("select");
  });
});
