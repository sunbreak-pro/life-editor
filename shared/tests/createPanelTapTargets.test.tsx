import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  EventEditorPane,
  FrequencyEditor,
  ItemCreatePanel,
  ItemNoteAttach,
  RepeatScopeDialog,
  ScheduleRangeErrorBanner,
  TimeRangeField,
  TodoFocusCard,
  type EventEditorItem,
  type EventEditorLabels,
  type FrequencyEditorLabels,
  type ItemCreatePanelLabels,
  type ItemCreatePanelPools,
} from "../src/components";
import { goalsForTodoPicker } from "../src/components/briefing/goalLinkPreview";
import {
  CARD_BTN_TAP,
  ICON_TAP_NARROW,
  WRAP_BTN_TAP,
} from "../src/components/styleTokens";
import { SAMPLE_GOALS, sampleState } from "./fixtures/goalLinkState";

/*
 * #2427 → #3215 — the add dialog's control height on a phone, and that of the
 * other schedule parts it opens or sits beside.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so these pin the CLASS CONTRACT that
 * produces the size, and whether the row of date / start / end / all-day still
 * fits 375px is the separate browser check. `max-md:` and never a bare height:
 * each of these is also what Desktop draws, at its mouse size.
 */

const LABELS: ItemCreatePanelLabels = {
  typeLabel: "Item type",
  typeEvent: "Event",
  typeTodo: "Todo",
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
  attachNote: "Attach a note",
  noteSourceLabel: "Note to link",
  noteSourceNew: "New note",
  noteSourceExisting: "Choose existing",
  noteDismiss: "Never mind",
  noteTitleLabel: "Note title",
  notePlaceholder: "Note title placeholder",
  noteNewConfirm: "Stage note",
  searchNotes: "Search notes",
  notePickerEmpty: "No notes yet",
  notePickerNoMatch: "No matching notes",
  notePickerTitle: "Choose notes",
  notePickerClose: "Close the picker",
  notePickerCount: (n: number) => `${n} selected`,
  notePickerDone: "Done",
  noteLocked: "Locked",
  noteLinkHint: "Linked to the item you add below.",
  attachedNote: "Attached notes",
  removeNote: (title: string) => `Remove ${title}`,
};

const GOAL_LABELS = {
  listLabel: "Goals",
  periods: { week: "Week", month: "Month", year: "Year", free: "Own dates" },
  unconnected: "Unconnected",
  achieved: "Achieved",
  becomesAchieved: "Becomes achieved",
  losesAchievement: "Loses achievement",
  achievementLost: "Achievement lost",
  previewHeading: "On save",
  saveFailed: "Could not save",
  attach: "Link to a goal",
  attached: "Linked goals",
};

const REPEAT_LABELS: FrequencyEditorLabels = {
  frequency: "Repeat",
  frequencyNone: "None",
  frequencyDaily: "Daily",
  frequencyWeekdays: "Weekdays",
  frequencyInterval: "Every N days",
  intervalEvery: "Every",
  intervalDays: "days",
  startDate: "Starts",
  endDate: "Ends",
};
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

const noop = () => {};

function renderPanel(pools?: Partial<ItemCreatePanelPools>) {
  render(
    <ItemCreatePanel
      initial={{ date: "2026-09-30" }}
      pools={{
        todos: [],
        notes: [{ id: "note-1", title: "Standup minutes" }],
        goals: {
          goals: goalsForTodoPicker(SAMPLE_GOALS, "2026-09-30", []),
          state: sampleState(),
          onStagedChange: noop,
          labels: GOAL_LABELS,
        },
        tags: {
          tags: [{ id: "tag-1", name: "Work" }],
          tagsOf: () => [],
          onStagedChange: noop,
          labels: {
            field: "Tags",
            add: "Add a tag",
            remove: (name: string) => `Remove tag ${name}`,
            empty: "No tags",
          },
        },
        ...pools,
      }}
      handlers={{
        onSubmitEvent: noop,
        onSubmitEventAndOpen: noop,
        onCreateTodo: noop,
        onPlaceTodo: noop,
      }}
      labels={LABELS}
    />,
  );
}

const FIXED = CARD_BTN_TAP.split(" ");
const WRAPPING = WRAP_BTN_TAP.split(" ");
const SQUARE = ICON_TAP_NARROW.split(" ");

/**
 * Every `max-md:` class that sets a height, a square or vertical padding. The
 * constant has to be alone in this: `cn` is a plain join, so a second one would
 * win or lose by Tailwind's emit order.
 */
function narrowHeights(el: HTMLElement): string[] {
  return el.className
    .split(/\s+/)
    .filter((cls) => /^max-md:(h|min-h|max-h|size|p|py|pt|pb)-/.test(cls))
    .sort();
}

/** A control that is always one line: the phone's one height, and no other. */
function expectControlHeightOnNarrow(el: HTMLElement) {
  expect(narrowHeights(el)).toEqual([...FIXED].sort());
}

/** The same height, as a floor under a label that may wrap. */
function expectWrappingHeightOnNarrow(el: HTMLElement) {
  expect(narrowHeights(el)).toEqual([...WRAPPING].sort());
}

/** An icon-only control: the square of that height. */
function expectSquareOnNarrow(el: HTMLElement) {
  expect(el).toHaveClass(...SQUARE);
  expect(narrowHeights(el)).toEqual(
    SQUARE.filter((cls) => !cls.includes("min-w-")).sort(),
  );
}

describe("the add dialog's controls on a phone (#2427, #3215)", () => {
  it("gives the title and date fields the one control height", () => {
    renderPanel();
    expectControlHeightOnNarrow(screen.getByRole("textbox", { name: "Title" }));
    expectControlHeightOnNarrow(screen.getByLabelText("Start date"));
    expectControlHeightOnNarrow(screen.getByLabelText("End date"));
  });

  it("gives both time fields the same height", () => {
    renderPanel();
    expectControlHeightOnNarrow(
      screen.getByRole("combobox", { name: "Start" }),
    );
    expectControlHeightOnNarrow(screen.getByRole("combobox", { name: "End" }));
  });

  it("levels the note trigger with the tag button beside it", () => {
    renderPanel();
    expectControlHeightOnNarrow(
      screen.getByRole("button", { name: "Attach a note" }),
    );
    // Its label folds in the space the largest type leaves it.
    expectWrappingHeightOnNarrow(
      screen.getByRole("button", { name: "Add a tag" }),
    );
  });

  it("gives the note trigger that height when it spans the line alone", () => {
    renderPanel({ tags: undefined });
    expectControlHeightOnNarrow(
      screen.getByRole("button", { name: "Attach a note" }),
    );
  });

  it("keeps the goal trigger, a bare row across the sheet, at 2.75rem", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("tab", { name: "Todo" }));
    const trigger = screen.getByRole("button", { name: "Link to a goal" });
    expect(trigger).toHaveClass("w-full");
    expect(narrowHeights(trigger)).toEqual(["max-md:min-h-11"]);
    expect(trigger).not.toHaveClass("min-h-11");
  });

  it("draws a tag's chip at that height, with a square × that does not shrink", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Add a tag" }));
    fireEvent.click(screen.getByRole("option", { name: "Work" }));
    const remove = screen.getByRole("button", { name: "Remove tag Work" });
    expect(remove).toHaveClass("size-5", "shrink-0");
    expectSquareOnNarrow(remove);

    const chip = remove.parentElement as HTMLElement;
    expectControlHeightOnNarrow(chip);
    // The fixed height leaves no second line, so a long name is cut instead.
    expect(chip).toHaveClass("max-md:max-w-full");
    expect(within(chip).getByText("Work")).toHaveClass(
      "min-w-0",
      "max-md:truncate",
    );
  });

  it("gives the three note buttons and the new-note fields that height", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Attach a note" }));
    for (const name of ["New note", "Choose existing", "Never mind"]) {
      expectControlHeightOnNarrow(screen.getByRole("button", { name }));
    }
    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    expectControlHeightOnNarrow(
      screen.getByRole("textbox", { name: "Note title" }),
    );
    expectControlHeightOnNarrow(
      screen.getByRole("button", { name: "Stage note" }),
    );
  });

  it("gives the note list its commit and its × at that height", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Attach a note" }));
    fireEvent.click(screen.getByRole("button", { name: "Choose existing" }));
    expectControlHeightOnNarrow(screen.getByRole("button", { name: "Done" }));
    const close = screen.getByRole("button", { name: "Close the picker" });
    expect(close).toHaveClass("size-7");
    expectSquareOnNarrow(close);
    // The notes themselves are rows of a list, which keep their height.
    expect(
      narrowHeights(screen.getByRole("option", { name: /Standup minutes/ })),
    ).toEqual(["max-md:min-h-11"]);
  });

  it("draws a staged note's chip the same way as a tag's", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Attach a note" }));
    fireEvent.click(screen.getByRole("button", { name: "New note" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Note title" }), {
      target: { value: "Minutes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Stage note" }));
    const remove = screen.getByRole("button", { name: "Remove Minutes" });
    expect(remove).toHaveClass("size-5", "shrink-0");
    expectSquareOnNarrow(remove);
    expectControlHeightOnNarrow(remove.parentElement as HTMLElement);
  });

  it("leaves the date row wrapping, so its fields cannot widen it", () => {
    renderPanel();
    const date = screen.getByLabelText("Start date");
    // #3181: the two days are a wrapping pair inside the wrapping row.
    const days = date.closest("label")?.parentElement;
    expect(days).toHaveClass("min-w-0", "flex-wrap");
    expect(days?.parentElement).toHaveClass("flex-wrap", "items-end");
    expect(date).toHaveClass("min-w-0", "appearance-none");
    const allDay = screen.getByRole("checkbox", { name: "All day" });
    expect(allDay).toHaveClass("shrink-0");
    expectControlHeightOnNarrow(allDay);
  });

  it("splits the footer's two submits equally on a phone", () => {
    // An equal start: `flex-1` with no label-width basis. The height is a
    // floor, so a wrapped primary grows, and the stretched footer row grows
    // the other buttons with it (#2814).
    renderPanel();
    for (const name of ["Add and edit", "Add"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveClass("flex-1");
      expectWrappingHeightOnNarrow(button);
      expect(button).not.toHaveClass("max-md:basis-auto");
    }
  });

  it("keeps the and-open label on one line, leaving the primary to give (#2890)", () => {
    // At 390px each half is about 1px short of 「追加して詳細へ」, which dropped
    // its last character. `whitespace-nowrap` makes the label the button's flex
    // minimum. The primary must stay breakable: two unbreakable labels can
    // overflow the sheet at 390px.
    renderPanel();
    const andOpen = screen.getByRole("button", { name: "Add and edit" });
    expect(andOpen).toHaveClass("whitespace-nowrap", "flex-1");
    // Either would undo the minimum: the label would shrink or be cut.
    expect(andOpen).not.toHaveClass("min-w-0");
    expect(andOpen).not.toHaveClass("truncate");
    const primary = screen.getByRole("button", { name: "Add" });
    expect(primary).not.toHaveClass("whitespace-nowrap");
  });

  it("stretches the footer row so its buttons share one height (#2814)", () => {
    renderPanel();
    const row = screen.getByRole("button", { name: "Add" }).parentElement;
    expect(row).toBe(
      screen.getByRole("button", { name: "Add and edit" }).parentElement,
    );
    expect(row).toHaveClass("flex", "items-stretch");
    expect(row).not.toHaveClass("items-center");
  });
});

describe("FrequencyEditor's weekday chips (#2427, #3215)", () => {
  function renderWeekdays() {
    render(
      <FrequencyEditor
        value={{
          frequencyType: "weekdays",
          frequencyDays: [1],
          frequencyInterval: null,
          frequencyStartDate: null,
          frequencyEndDate: null,
        }}
        onChange={noop}
        weekdayLabels={WEEKDAYS}
        labels={REPEAT_LABELS}
      />,
    );
    return WEEKDAYS.map((name) => screen.getByRole("button", { name }));
  }

  it("is a round square of the one control height, pressed where it is drawn", () => {
    const chips = renderWeekdays();
    expect(chips).toHaveLength(7);
    for (const chip of chips) {
      // 34px on Desktop. Both sides change together, so the circle stays one.
      expect(chip).toHaveClass("size-[34px]", "rounded-full");
      expectSquareOnNarrow(chip);
      expect(chip.className).not.toContain("after:");
    }
  });

  it("lets the gap give way before the seventh day wraps", () => {
    // The chips grow with the font-size setting: at 22px on a 360px phone,
    // seven of them and six 0.375rem gaps are wider than the sheet.
    const [first] = renderWeekdays();
    const row = first.parentElement as HTMLElement;
    expect(row).toHaveClass("flex-wrap", "gap-1.5");
    const gaps = row.className
      .split(/\s+/)
      .filter((cls) => cls.startsWith("max-md:gap-"));
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toContain("min(0.375rem,");
    expect(gaps[0]).toContain("var(--spacing-lumen-control-narrow)*7");
  });
});

describe("the height on the other screens FIELD reaches (#2427)", () => {
  const editorLabels: EventEditorLabels = {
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
  const item: EventEditorItem = {
    id: "m1",
    title: "Dentist",
    date: "2026-08-17",
    isAllDay: false,
    startTime: "09:00",
    endTime: "10:00",
    memo: "",
    isRoutine: false,
  };
  const renderEditor = () =>
    render(
      <EventEditorPane
        item={item}
        labels={editorLabels}
        handlers={{ onSave: vi.fn() }}
        options={{ canEditDate: true, canEditAllDay: true }}
      />,
    );

  it("keeps the edit panel's memo at its own 120px on a phone", () => {
    // Any phone height beside `min-h-[120px]` would win below 768px and
    // shrink the memo there. (#2936 raised it from 72px.)
    renderEditor();
    const memo = screen.getByRole("textbox", { name: "Memo" });
    expect(memo).toHaveClass("min-h-[120px]");
    expect(narrowHeights(memo)).toEqual([]);
  });

  it("keeps the all-day switch level with the date field beside it", () => {
    renderEditor();
    expectControlHeightOnNarrow(screen.getByLabelText("Start date"));
    expectControlHeightOnNarrow(
      screen.getByRole("switch", { name: "All-day" }),
    );
  });

  it("levels TimeRangeField with them wherever it is drawn", () => {
    render(
      <TimeRangeField
        start="09:00"
        end="10:00"
        onChange={noop}
        labels={{ start: "From", end: "To" }}
      />,
    );
    expectControlHeightOnNarrow(screen.getByRole("combobox", { name: "From" }));
    expectControlHeightOnNarrow(screen.getByRole("combobox", { name: "To" }));
  });
});

describe("the schedule's smaller parts on a phone (#3215)", () => {
  it("levels the note attachment's trigger, field and commit", () => {
    render(
      <ItemNoteAttach
        notes={[{ id: "note-1", title: "Standup minutes" }]}
        onAttach={noop}
        labels={{
          attachNote: "Attach a note",
          noteSourceLabel: "Note to link",
          noteSourceNew: "New",
          noteSourceExisting: "Existing",
          noteTitleLabel: "Note title",
          notePlaceholder: "Note title",
          searchNotes: "Search notes",
          notePickerEmpty: "No notes yet",
          notePickerNoMatch: "No matching notes",
          attach: "Attach",
          attachedNote: "Attached",
        }}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Attach a note" });
    expectControlHeightOnNarrow(trigger);
    fireEvent.click(trigger);
    expectControlHeightOnNarrow(
      screen.getByRole("textbox", { name: "Note title" }),
    );
    expectControlHeightOnNarrow(screen.getByRole("button", { name: "Attach" }));
  });

  it("levels the linked todo's open button with its ×", () => {
    render(
      <TodoFocusCard
        todo={{ title: "Pay rent", statusText: "Open", scheduleText: "No day" }}
        onOpen={noop}
        onDismiss={noop}
        labels={{ heading: "Todo", open: "Open details", dismiss: "Close" }}
      />,
    );
    expectControlHeightOnNarrow(
      screen.getByRole("button", { name: "Open details" }),
    );
    expectSquareOnNarrow(screen.getByRole("button", { name: "Close" }));
  });

  it("gives the retry over a stale calendar the height on one line", () => {
    render(
      <ScheduleRangeErrorBanner
        labels={{
          message: "Could not load your schedule",
          retry: "Retry",
        }}
        onRetry={noop}
      />,
    );
    const retry = screen.getByRole("button", { name: "Retry" });
    expectControlHeightOnNarrow(retry);
    // The message beside it is what wraps.
    expect(retry).toHaveClass("max-md:shrink-0");
  });

  it("leaves the scope dialog's buttons to Button, and its rows at 2.75rem", () => {
    render(
      <RepeatScopeDialog
        open
        mode="edit"
        labels={{
          title: "Edit recurring event",
          thisOnly: "This event only",
          thisAndFuture: "This and following events",
          all: "All events",
          cancel: "Cancel",
          confirm: "Save",
        }}
        onChoose={noop}
        onClose={noop}
      />,
    );
    for (const name of ["Cancel", "Save"]) {
      expectWrappingHeightOnNarrow(screen.getByRole("button", { name }));
    }
    const row = screen.getByRole("radio", { name: "All events" }).closest("label");
    expect(narrowHeights(row as HTMLElement)).toEqual(["max-md:min-h-11"]);
  });
});
