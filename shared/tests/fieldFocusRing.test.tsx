import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  GoalTreeView,
  Input,
  SettingsDayStart,
  SettingsGeneral,
  TodoAddDialog,
  buildGoalTreeModel,
  type GoalTreeLabels,
} from "../src";
import {
  FIELD,
  FIELD_FOCUS_RING,
  FIELD_MULTILINE,
  FOCUS_RING,
  FOCUS_RING_ON_ACCENT,
  FOCUS_RING_TIGHT,
} from "../src/components/styleTokens";

/*
 * A text field draws its focus ring inside its own edge (#3023). Drawn outside,
 * the ring is clipped by a scrolling parent the field touches without padding
 * (the todo editor's memo field). jsdom has no layout, so whether a ring is
 * clipped cannot be measured here; these pin the classes, and the four edges
 * on screen are chat-main's check in a real browser.
 */

const classesOf = (value: string): string[] => value.split(/\s+/);

/** Inset, and still the 2px accent ring the field had before. */
function expectInsetFieldRing(className: string): void {
  const classes = classesOf(className);
  expect(classes).toContain("focus-visible:ring-inset");
  expect(classes).toContain("focus-visible:ring-2");
  expect(classes).toContain("focus-visible:ring-lumen-accent");
  expect(classes).toContain("focus-visible:outline-none");
}

describe("field focus ring tokens", () => {
  it("draws the shared field ring inside the edge", () => {
    expectInsetFieldRing(FIELD_FOCUS_RING);
  });

  // The title fields (DETAIL_TITLE_FIELD and the add forms') left the ring for
  // an underline in #3024; titleLineField.test.tsx pins them.
  it.each([
    ["FIELD", FIELD],
    ["FIELD_MULTILINE", FIELD_MULTILINE],
  ])("%s carries the inset ring", (_name, value) => {
    expectInsetFieldRing(value);
  });

  // Buttons keep their rings: an inset ring on a filled button would sit on
  // its own fill (#880), and nothing reported them clipped.
  it("leaves the button rings as they were", () => {
    expect(FOCUS_RING).toBe(
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent focus-visible:ring-offset-2 focus-visible:ring-offset-lumen-bg",
    );
    expect(FOCUS_RING_TIGHT).toBe(
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
    );
    expect(FOCUS_RING_ON_ACCENT).toBe(
      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lumen-text",
    );
  });
});

describe("fields that draw their own ring", () => {
  it("Input", () => {
    render(<Input aria-label="Name" />);
    expectInsetFieldRing(screen.getByLabelText("Name").className);
  });

  // Its title draws an underline since #3024 (titleLineField.test.tsx); the
  // buttons still must not pick up the fields' inset ring.
  it("not the todo add dialog's buttons", () => {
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
    for (const name of ["Add", "Cancel"]) {
      expect(
        classesOf(screen.getByRole("button", { name }).className),
      ).not.toContain("focus-visible:ring-inset");
    }
  });

  it("the startup section select", () => {
    render(
      <SettingsGeneral
        value="last"
        onChange={vi.fn()}
        options={[{ value: "last", label: "Last opened" }]}
        labels={{
          heading: "General",
          description: "Startup",
          sectionLabel: "Open on start",
        }}
      />,
    );
    expectInsetFieldRing(screen.getByLabelText("Open on start").className);
  });

  it("the day start select", () => {
    render(
      <SettingsDayStart
        value={4}
        onChange={vi.fn()}
        labels={{
          heading: "Day start",
          description: "When a day turns over",
          hourLabel: "Hour",
          hint: "Applies next time",
        }}
      />,
    );
    expectInsetFieldRing(screen.getByLabelText("Hour").className);
  });

  it("the goal tree's period select", () => {
    render(
      <GoalTreeView
        model={buildGoalTreeModel({
          goals: [],
          links: [],
          todos: [],
          todayKey: "2026-09-30",
          untitled: "Untitled",
        })}
        isLoading={false}
        selectedGoalId={null}
        onSelectGoal={vi.fn()}
        onCreateGoal={vi.fn().mockResolvedValue(true)}
        onCreateLooseTodo={vi.fn().mockResolvedValue(true)}
        onSetTodoStatus={vi.fn()}
        onOpenTodo={vi.fn()}
        labels={GOAL_LABELS}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add a goal" }));
    expectInsetFieldRing(
      screen.getByRole("combobox", { name: "Add a goal" }).className,
    );
  });
});

const GOAL_LABELS: GoalTreeLabels = {
  kinds: { year: "Year", month: "Month", week: "Week" },
  periods: { year: "This year", month: "This month", week: "This week" },
  periodRanges: { year: "2026", month: "September", week: "9/27 – 10/3" },
  addHeading: "Add a goal",
  addPlaceholder: "Goal",
  addNoParentHint: " (no parent needed)",
  add: "Add",
  cancel: "Cancel",
  startDate: "From",
  endDate: "To",
  formatDateRange: (start, end) => `${start} – ${end}`,
  treeHeading: "Goals",
  unconnectedHeading: "Unconnected",
  looseHeading: "Todos without a goal",
  empty: "No goals",
  emptyAction: "Add this week's goal",
  achieved: "Achieved",
  unconnected: "Unconnected",
  formatProgress: (done, total) => `${done}/${total}`,
  status: "Status",
  statusLabels: { statusNotStarted: "Not started", statusDone: "Done" },
  formatOpenTodo: (title) => `Open ${title}`,
  formatMarkTodoDone: (title) => `Done: ${title}`,
  formatMarkTodoOpen: (title) => `Not done: ${title}`,
  formatDeleteTodo: (title) => `Delete todo: ${title}`,
  formatExpand: (title) => `Expand: ${title}`,
  formatCollapse: (title) => `Collapse: ${title}`,
  filteringBy: "Filtering by",
  resetFilters: "Reset",
  noMatch: "Nothing matches",
  completedHeading: "Completed items",
  addTodo: "Todo",
  addTodoLabel: "Add a todo",
  addTodoPlaceholder: "Todo",
  dragToMove: "Drag to move",
  addUnderTooltip: "Add below",
  editTooltip: "Rename",
  deleteTooltip: "Delete",
  formatEdit: (title) => `Edit goal: ${title}`,
  formatAddUnder: (title) => `Add under: ${title}`,
  formatDelete: (title) => `Delete goal: ${title}`,
  formatChildGoal: (kind) => `${kind} goal`,
  renameField: "Goal title",
  loading: "Loading",
  loadFailed: "Could not load",
  retry: "Retry",
};
