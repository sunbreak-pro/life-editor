import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  GoalDetailPanel,
  TodoAddDialog,
  buildGoalTreeModel,
  type Goal,
  type GoalDetailLabels,
  type GoalTreeLabels,
} from "../src";
import {
  ItemActionPopover,
  QuickCaptureSheet,
  type QuickCaptureLabels,
} from "../src/components";
import { DETAIL_TITLE_FIELD } from "../src/components/ResponsiveDetailFrame";
import {
  CARD_BTN_TAP,
  FIELD,
  FORM_TITLE_FIELD,
  TITLE_LINE_FIELD,
} from "../src/components/styleTokens";

/*
 * An item's title field draws one rule under the text instead of a box
 * (#3024), in the two editors, the schedule bubble's in-place form, the two
 * add forms, the todo add dialog and the goal panel. jsdom has no layout, so
 * whether the row below stays put when the rule thickens cannot be measured
 * here; these pin the classes, and the look in light and dark is chat-main's
 * check in a real browser.
 */

const classesOf = (value: string): string[] => value.split(/\s+/);

/** Classes of the box the title fields used to draw. */
const BOX_CLASSES = [
  "border",
  "rounded-md",
  "rounded-lumen-md",
  "bg-lumen-bg",
  "bg-lumen-bg-secondary",
];

/** The underline shape, with no box and no ring left over. */
function expectTitleLine(className: string): void {
  const classes = classesOf(className);
  for (const c of classesOf(TITLE_LINE_FIELD)) expect(classes).toContain(c);
  for (const c of BOX_CLASSES) expect(classes).not.toContain(c);
  expect(classes.filter((c) => c.includes("ring"))).toEqual([]);
}

/** A field that is not a title keeps its box (and its inset ring, #3023). */
function expectBox(className: string): void {
  const classes = classesOf(className);
  expect(classes).toContain("border");
  expect(classes).toContain("rounded-lumen-md");
  expect(classes).toContain("focus-visible:ring-2");
  expect(classes).not.toContain("bg-transparent");
  expect(classes).not.toContain("border-b");
}

describe("the title line shape", () => {
  it("keeps only a 2px strong bottom rule, transparent, with a narrow inset", () => {
    const classes = classesOf(TITLE_LINE_FIELD);
    expect(classes).toEqual(
      expect.arrayContaining([
        "border-b-2",
        "border-lumen-border-strong",
        "bg-transparent",
        "rounded-none",
        "px-0.5",
      ]),
    );
    // 1px in the plain border colour read as no rule at all on dark (#3035).
    expect(classes).not.toContain("border-b");
    expect(classes).not.toContain("border-lumen-border");
    for (const c of BOX_CLASSES) expect(classes).not.toContain(c);
    // No resting shadow: the only one is the focus rule below.
    expect(classes.filter((c) => /(^|:)shadow/.test(c))).toEqual([
      "focus-visible:shadow-[inset_0_-1px_0_0_var(--color-lumen-accent)]",
    ]);
  });

  it("thickens the rule to 3px accent on focus instead of drawing a ring", () => {
    const focus = classesOf(TITLE_LINE_FIELD).filter((c) =>
      c.startsWith("focus-visible:"),
    );
    // The 2px border turns accent and a 1px inset shadow sits on top of it,
    // so the line is 3px without the box growing.
    expect(focus).toEqual([
      "focus-visible:outline-none",
      "focus-visible:border-lumen-accent",
      "focus-visible:shadow-[inset_0_-1px_0_0_var(--color-lumen-accent)]",
    ]);
    // The width stays the resting one: a focus-only width would grow the box.
    expect(focus.some((c) => /:border-b(-|$)/.test(c))).toBe(false);
  });
});

describe("the title fields use the line", () => {
  it("the event and todo editors, at their own size", () => {
    expectTitleLine(DETAIL_TITLE_FIELD);
    expect(classesOf(DETAIL_TITLE_FIELD)).toEqual(
      expect.arrayContaining([
        "py-2",
        "text-base",
        "font-semibold",
        ...CARD_BTN_TAP.split(" "),
      ]),
    );
    // Left beside the constant, Tailwind's emit order would pick between them.
    expect(classesOf(DETAIL_TITLE_FIELD)).not.toContain("max-md:min-h-11");
  });

  it("the add forms, at FIELD's size", () => {
    expectTitleLine(FORM_TITLE_FIELD);
    expect(classesOf(FORM_TITLE_FIELD)).toEqual(
      expect.arrayContaining(["py-2", "text-sm", ...CARD_BTN_TAP.split(" ")]),
    );
  });

  it("the schedule bubble's in-place form, but not its date field", () => {
    render(
      <ItemActionPopover
        position={{ x: 100, y: 100 }}
        summary={<p>Gym</p>}
        onClose={vi.fn()}
        quickEdit={{
          value: { title: "Gym", date: "2026-12-12" },
          labels: {
            hint: "Double-click to edit",
            title: "Title",
            date: "Date",
            start: "Start",
            end: "End",
            save: "Save",
            cancel: "Cancel",
          },
          onCommit: vi.fn(),
        }}
      />,
    );
    fireEvent.doubleClick(screen.getByText("Gym"));
    const title = screen.getByLabelText("Title").className;
    expectTitleLine(title);
    expect(classesOf(title)).toEqual(
      expect.arrayContaining(["py-1", "text-xs"]),
    );
    expectBox(screen.getByLabelText("Date").className);
  });

  it("the quick add sheet and the full add page, but not their date fields", () => {
    render(
      <QuickCaptureSheet
        open
        onClose={vi.fn()}
        sheetTitle="Add item"
        quickTitle="Quick add"
        detailLabel="More details"
        whenLabel="When"
        closeLabel="Close"
        initial={{ date: "2026-12-12" }}
        pools={{ todos: [], notes: [] }}
        handlers={{
          onSubmitEvent: vi.fn(),
          onSubmitEventAndOpen: vi.fn(),
          onCreateTodo: vi.fn(),
          onPlaceTodo: vi.fn(),
        }}
        labels={QUICK_LABELS}
      />,
    );
    expect(screen.getByLabelText("Title").className).toBe(FORM_TITLE_FIELD);
    expectBox(screen.getByLabelText("Start date").className);
    expect(classesOf(screen.getByLabelText("Start date").className)).toEqual(
      expect.arrayContaining(classesOf(FIELD)),
    );

    // The full page is <ItemCreatePanel>, the same panel Briefing opens.
    fireEvent.click(screen.getByText("More details"));
    screen.getByRole("dialog", { name: "Add item" });
    expect(screen.getByLabelText("Title").className).toBe(FORM_TITLE_FIELD);
    expectBox(screen.getByLabelText("Start date").className);
    expect(classesOf(screen.getByLabelText("Start date").className)).toEqual(
      expect.arrayContaining(classesOf(FIELD)),
    );
  });

  it("the todo add dialog", () => {
    render(
      <TodoAddDialog
        open
        onClose={vi.fn()}
        onSubmit={vi.fn()}
        labels={{
          title: "Add a todo",
          titleLabel: "Title",
          submit: "Add",
          cancel: "Cancel",
          close: "Close",
        }}
      />,
    );
    const title = screen.getByLabelText("Title").className;
    expectTitleLine(title);
    expect(classesOf(title)).toEqual(
      expect.arrayContaining(["py-1.5", "text-sm"]),
    );
  });

  it("the goal panel's name", () => {
    const goal: Goal = {
      id: "w1",
      title: "Run 3 times",
      periodKind: "week",
      periodKey: "2026-09-27",
      sortOrder: 0,
      parentGoalId: null,
      manualAchievedAt: null,
      periodEndDecision: null,
      decidedAt: null,
      carriedFromGoalId: null,
      legacyKey: null,
      isDeleted: false,
      createdAt: "2026-09-27T00:00:00Z",
      updatedAt: "2026-09-27T00:00:00Z",
    };
    const node = buildGoalTreeModel({
      goals: [goal],
      links: [],
      todos: [],
      todayKey: "2026-09-30",
      untitled: "Untitled",
    }).byId.get("w1");
    if (!node) throw new Error("no goal node");
    render(
      <GoalDetailPanel
        node={node}
        parentOptions={[]}
        parentGoal={null}
        onRename={vi.fn()}
        onChangeParent={vi.fn()}
        onSetManualAchieved={vi.fn()}
        onDelete={vi.fn()}
        onSelectGoal={vi.fn()}
        onSetTodoStatus={vi.fn()}
        onOpenTodo={vi.fn()}
        labels={GOAL_LABELS}
      />,
    );
    const field = screen.getByRole("textbox", { name: "Goal title" });
    expect(field).toHaveValue("Run 3 times");
    expectTitleLine(field.className);
    // The size the <Input> it replaced gave it.
    expect(classesOf(field.className)).toEqual(
      expect.arrayContaining([
        "h-9",
        "text-sm",
        "font-medium",
        "max-md:text-base",
      ]),
    );
  });
});

const QUICK_LABELS: QuickCaptureLabels = {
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
  attachedNote: "Note:",
  noteDismiss: "Never mind",
  noteNewConfirm: "Stage note",
  notePickerTitle: "Choose notes",
  notePickerClose: "Close the picker",
  notePickerCount: (n: number) => `${n} selected`,
  notePickerDone: "Done",
  noteLocked: "Locked",
  removeNote: (title: string) => `Remove ${title}`,
};

const GOAL_LABELS: GoalDetailLabels = {
  titleLabel: "Goal title",
  parentLabel: "Goal above",
  parentNone: "None",
  unlinkParent: "Remove",
  formatUnlinkParent: (title) => `Remove from the goal above: ${title}`,
  todosHeading: "Linked todos",
  todosEmpty: "No todos",
  linkTodos: "Link todos",
  childrenHeading: "Goals under this one",
  formatEarlierChildren: (count) => `${count} more`,
  markAchieved: "Mark as achieved",
  unmarkAchieved: "Remove the achieved mark",
  manualHint: "Hint",
  deleteGoal: "Delete goal",
  formatPeriod: (kind, key) => `${kind} · ${key}`,
  tree: {
    kinds: { year: "Year", month: "Month", week: "Week" },
    formatDateRange: (start: string, end: string) => `${start} – ${end}`,
    statusLabels: { statusNotStarted: "Not started", statusDone: "Done" },
    status: "Status",
    achieved: "Achieved",
    unconnected: "Unconnected",
    formatProgress: (done: number, total: number) => `${done}/${total}`,
    formatOpenTodo: (title: string) => `Open ${title}`,
  } as unknown as GoalTreeLabels,
};
