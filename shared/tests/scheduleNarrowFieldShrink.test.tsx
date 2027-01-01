import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  EventEditorPane,
  ItemCreatePanel,
  TimeRangeField,
  type EventEditorItem,
  type EventEditorLabels,
  type ItemCreatePanelLabels,
} from "../src/components";

/*
 * Narrow-width shrink guards for the schedule create / edit fields (#1036).
 *
 * On a phone the time pair ran out through the right edge of the sheet and the
 * all-day switch went with it. The cause was not a width anywhere — it was the
 * ABSENCE of `min-w-0`. A flex item defaults to `min-width: auto`, which floors
 * it at the min-content width of what it holds, and a bare <input> reports the
 * ~20-character box the browser gives it rather than the "HH:MM" it displays.
 * Two of those side by side need ~370px, so at 375px the row could only resolve
 * by overflowing; `w-full` on the input does not help, because a percentage
 * width is ignored while the parent computes its intrinsic minimum.
 *
 * Asserted on the class, not on geometry: jsdom has no layout (CLAUDE.md §7.1),
 * so every element here measures 0 and a real overflow test is impossible in
 * this environment — the browser check is the DoD's separate, human step. What
 * a class assertion CAN catch is the regression that actually happened: the
 * utility was simply never written. `cn` is plain concatenation (rules/frontend
 * §Gotchas), so a dropped class fails silently rather than erroring.
 */

/** The flex item whose minimum size is what the fix releases. */
const columnOf = (field: HTMLElement) => field.closest("label");

const EDITOR_LABELS: EventEditorLabels = {
  title: "Title",
  date: "Date",
  startDate: "Start date",
  endDate: (days) => (days > 1 ? `End date (${days} days)` : "End date"),
  allDay: "All-day",
  startTime: "Start",
  endTime: "End",
  memo: "Memo",
  save: "Save",
  originRoutine: "Generated from routine",
  delete: "Delete",
};

const ITEM: EventEditorItem = {
  id: "m1",
  title: "Dentist",
  date: "2026-08-17",
  isAllDay: false,
  startTime: "09:00",
  endTime: "10:00",
  memo: "",
  isRoutine: false,
};

const CREATE_LABELS: ItemCreatePanelLabels = {
  typeLabel: "Item type",
  typeEvent: "Event",
  typeTodo: "Todo",
  attachNote: "Attach a note",
  noteSourceLabel: "Note to link",
  noteSourceNew: "New note",
  noteSourceExisting: "Existing note",
  title: "Title",
  eventPlaceholder: "Event title",
  todoPlaceholder: "Todo title",
  date: "Date",
  startDate: "Start date",
  endDate: (days) => (days > 1 ? `End date (${days} days)` : "End date"),
  allDay: "All day",
  startTime: "Start",
  endTime: "End",
  addEvent: "Add",
  addEventAndOpen: "Add and edit",
  addTodo: "Add todo",
  placeTodo: "Place",
  sourceLabel: "How to add",
  sourceNew: "New",
  sourceExisting: "From existing",
  searchTodos: "Search todos",
  todoPickerEmpty: "No unscheduled todos",
  todoPickerNoMatch: "No matching todos",
  noteTitleLabel: "Note title",
  notePlaceholder: "Note title placeholder",
  searchNotes: "Search notes",
  notePickerEmpty: "No notes yet",
  notePickerNoMatch: "No matching notes",
  noteLinkHint: "Linked to the item you add below.",
  attachedNote: "Linked note",
  noteDismiss: "Never mind",
  noteNewConfirm: "Stage note",
  notePickerTitle: "Choose notes",
  notePickerClose: "Close the picker",
  notePickerCount: (n: number) => `${n} selected`,
  notePickerDone: "Done",
  noteLocked: "Locked",
  removeNote: (title: string) => `Remove ${title}`,
};

function renderCreatePanel() {
  render(
    <ItemCreatePanel
      initial={{ date: "2026-08-17" }}
      pools={{ todos: [], notes: [] }}
      handlers={{
        onSubmitEvent: vi.fn(),
        onSubmitEventAndOpen: vi.fn(),
        onCreateTodo: vi.fn(),
        onPlaceTodo: vi.fn(),
      }}
      labels={CREATE_LABELS}
    />,
  );
}

describe("TimeRangeField", () => {
  it("lets both time columns shrink below the input's intrinsic width", () => {
    render(
      <TimeRangeField
        start="09:00"
        end="10:00"
        onChange={vi.fn()}
        labels={{ start: "Start", end: "End" }}
      />,
    );

    for (const name of ["Start", "End"]) {
      const column = columnOf(screen.getByRole("combobox", { name }));
      expect(column?.className).toContain("min-w-0");
      expect(column?.className).toContain("flex-1");
    }
  });
});

describe("EventEditorPane date row", () => {
  it("lets the date column shrink so the all-day switch keeps its seat", () => {
    render(
      <EventEditorPane
        item={ITEM}
        labels={EDITOR_LABELS}
        handlers={{ onSave: vi.fn() }}
        options={{ canEditDate: true, canEditAllDay: true }}
      />,
    );

    // The switch is `shrink-0` on purpose (it is a fixed label), so the date
    // beside it is the only side that can give — and it can only give once the
    // automatic minimum is released.
    expect(screen.getByRole("switch", { name: "All-day" }).className).toContain(
      "shrink-0",
    );
    expect(columnOf(screen.getByLabelText("Start date"))?.className).toContain(
      "min-w-0",
    );
  });

  /*
   * #1403: the column shrank, the INPUT did not. WebKit pins a date input to
   * its intrinsic width unless `appearance: none` is set, ignoring `w-full`,
   * so on iOS the field kept painting past its column and under the switch.
   * Asserted on the input's own classes and on the row's gap, for the same
   * jsdom reason as above.
   */
  it("lets the date input itself follow its column and keeps a gap to the switch", () => {
    render(
      <EventEditorPane
        item={ITEM}
        labels={EDITOR_LABELS}
        handlers={{ onSave: vi.fn() }}
        options={{ canEditDate: true, canEditAllDay: true }}
      />,
    );

    const input = screen.getByLabelText("Start date");
    expect(input.className).toContain("appearance-none");
    expect(input.className).toContain("min-w-0");
    // #3181: the days are a pair of their own, and the switch sits beside it.
    expect(columnOf(input)?.parentElement?.parentElement?.className).toContain(
      "gap-3",
    );
  });

  it("keeps the shrink guard on the time pair it renders", () => {
    render(
      <EventEditorPane
        item={ITEM}
        labels={EDITOR_LABELS}
        handlers={{ onSave: vi.fn() }}
        options={{ canEditDate: true, canEditAllDay: true }}
      />,
    );

    expect(
      columnOf(screen.getByRole("combobox", { name: "Start" }))?.className,
    ).toContain("min-w-0");
  });
});

describe("ItemCreatePanel date row", () => {
  it("lets the date column shrink on every tab that shows it", () => {
    renderCreatePanel();

    // #2406: the creation panel's all-day is a round check (the editor above
    // keeps its switch); it holds its seat the same way.
    expect(
      screen.getByRole("checkbox", { name: "All day" }).className,
    ).toContain("shrink-0");
    expect(columnOf(screen.getByLabelText("Start date"))?.className).toContain(
      "min-w-0",
    );
    // #1403: the input-side half of the fix, mirrored from the editor.
    expect(screen.getByLabelText("Start date").className).toContain(
      "appearance-none",
    );
    expect(
      columnOf(screen.getByLabelText("Start date"))?.parentElement
        ?.parentElement?.className,
    ).toContain("gap-3");
    // The time pair is on the same screen as the date on every creating tab —
    // the todo tab renders it too, which is why the overflow was reported
    // there as well.
    expect(
      columnOf(screen.getByRole("combobox", { name: "End" }))?.className,
    ).toContain("min-w-0");
  });

  /*
   * #2406: the times joined the date's line. On a phone the line wraps rather
   * than overflowing, and the time pair — a flex item of that line now —
   * needs its own release from the automatic minimum, or it would floor at
   * its two inputs' intrinsic width just as the columns inside it did.
   */
  it("wraps the one-line day and time row instead of overflowing", () => {
    renderCreatePanel();
    const days = columnOf(screen.getByLabelText("Start date"))?.parentElement;
    expect(days?.className).toContain("min-w-0");
    expect(days?.className).toContain("flex-wrap");
    const row = days?.parentElement;
    expect(row?.className).toContain("flex-wrap");
    const pair = columnOf(
      screen.getByRole("combobox", { name: "Start" }),
    )?.parentElement;
    expect(pair?.parentElement).toBe(row);
    expect(pair?.className).toContain("min-w-0");
  });
});
