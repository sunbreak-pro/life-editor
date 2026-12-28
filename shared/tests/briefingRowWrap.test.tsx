import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  BriefingCarryoverPanel,
  BriefingView,
  type BriefingData,
  type BriefingLabels,
} from "../src/components";
import { CARD_BTN_TAP } from "../src/components/styleTokens";

/*
 * #1820 — the narrow paper gives「今日のスケジュール」its title column back.
 *
 * The 390px audit measured a 343px row spent as 時刻 63 + タイトル 69 +
 * Routine タグ 69 + 操作 101 + gap 40. Only the title carries `min-w-0`, so it
 * is the only thing that shrinks: a five-character event title broke over two
 * lines and a 22-character todo over three. The 101px belongs to the 44px
 * boxes the two actions had then, which this change kept — it moves the cluster to
 * its own line below `md` instead of shrinking it back.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so nothing here re-measures anything.
 * Every assertion pins the CLASS CONTRACT that produces the wrap, the same way
 * briefingTapTargets.test.tsx pins the one that produces the touch box.
 */

const LABELS: BriefingLabels = {
  masthead: "BRIEFING",
  focusLabel: "FOCUS",
  aiTitle: "AI",
  aiSource: "Claude",
  noFocus: "No focus",
  goalMark: "Goals:",
  scheduleTitle: "PROMISES",
  noSchedule: "Nothing scheduled",
  noTodos: "No todos today",
  routineTag: "Routine",
  allDay: "All day",
  timeColumn: "Time",
  eventsColumn: "Events",
  todosColumn: "Todos",
  untimed: "No time",
  ongoing: "Now on",
  nowLine: "Current time",
  columnSwitch: "Columns",
  addEvent: "Add an event",
  addTodo: "Add a todo",
  moreCount: (count: number) => `+${count} more`,
  close: "Close",
  carryoverTitle: "CARRYOVER",
  todoStatus: "Status",
  statusNotStarted: "Not started",
  statusDone: "Done",
  editInTodos: "Edit in Todos",
  editInTodosFor: (title: string) => `Edit in Todos: ${title}`,
};

const DATA: BriefingData = {
  dateLine: "2026-09-06",
  briefing: null,
  schedule: [
    {
      id: "e1",
      title: "風呂に入る",
      startTime: "21:00",
      isAllDay: false,
      isRoutine: true,
      completed: false,
    },
  ],
  todos: [
    {
      id: "t1",
      title: "Write report",
      status: "NOT_STARTED",
      startTime: "",
      purposes: [],
    },
  ],
  carryover: [],
  todoNodes: [],
};

function renderMorning(data: BriefingData = DATA) {
  render(
    <BriefingView
      loading={false}
      data={data}
      labels={LABELS}
      focusText={null}
      onToggleTodo={vi.fn()}
      onOpenItem={vi.fn()}
      onAddItem={vi.fn()}
    />,
  );
}

/** The action cluster a row's 編集 button sits in. */
function clusterOf(name: string): HTMLElement {
  const btn = screen.getByRole("button", { name });
  const cluster = btn.parentElement;
  if (cluster === null) throw new Error(`no cluster around ${name}`);
  return cluster;
}

/*
 * #1820's wrap was for the row action cluster, and since #2223 the schedule
 * table has no row actions at all — a title opens its editor, deleting is
 * the editor's. What the issue protected still holds there: nothing but the
 * title competes for a cell's width, and the title is the part that shrinks.
 */
describe("#1820 — the schedule table's titles keep their width", () => {
  it("draws no action cluster on a table row", () => {
    renderMorning();
    const table = document.querySelector("table");
    if (table === null) throw new Error("no schedule table");
    // No 編集 ↗ and no 削除 🗑 on any row: only the title and the checkbox.
    expect(
      table.querySelectorAll(
        "tbody svg.lucide-arrow-up-right, tbody svg.lucide-trash-2",
      ),
    ).toHaveLength(0);
  });

  it("lets the title take the cell and shrink before anything else", () => {
    renderMorning();
    for (const name of ["風呂に入る", "Write report"]) {
      expect(screen.getByRole("button", { name })).toHaveClass(
        "min-w-0",
        "flex-1",
      );
    }
  });
});

/*
 * #2182 — the carryover row shares `RowActions`, so it inherited the
 * full-width cluster #1820 gave the narrow paper, but not the `flex-wrap` that
 * lets the cluster leave the line. The 390px screen squeezed the title button
 * to 0px: one character per line, with 編集 pushed past the right edge.
 */
describe("#2182 — the narrow carryover row wraps its action too", () => {
  const LONG_TITLE = "長めの繰り越しタスクの題を最後まで読める形で出す";

  // In the detail panel since #2285 — the drawer on a phone, so the narrow
  // rules still apply to it.
  function renderWithCarryover() {
    render(
      <BriefingCarryoverPanel
        loading={false}
        entries={[
          {
            id: "c1",
            title: LONG_TITLE,
            daysLabel: "3日目",
            completed: false,
          },
        ]}
        labels={LABELS}
        onToggleTodo={vi.fn()}
        onJumpToTodos={vi.fn()}
      />,
    );
  }

  function carryoverRow(): HTMLElement {
    const row = screen
      .getByText("長めの繰り越しタスクの題を最後まで読める形で出す")
      .closest("li");
    if (row === null) throw new Error("no carryover row");
    return row;
  }

  it("lets the row wrap in a narrow panel and holds it to one line in a wide one", () => {
    renderWithCarryover();
    const row = carryoverRow();
    expect(row).toHaveClass("flex-wrap", "@md:flex-nowrap");
    expect(row).toHaveClass("gap-x-1.5", "gap-y-1");
    // #2992: the labelled button is wider than the arrow it replaced, so
    // the wrap is what keeps it off the title below `@md`.
    // The cluster is the full-width one the narrow rows always used.
    const cluster = clusterOf(LABELS.editInTodosFor(LONG_TITLE));
    expect(cluster.parentElement).toBe(row);
    expect(cluster).toHaveClass("@max-md:w-full", "@max-md:justify-end");
  });

  it("keeps the title on the first line beside its checkbox", () => {
    renderWithCarryover();
    const title = screen
      .getByText("長めの繰り越しタスクの題を最後まで読める形で出す")
      .closest("button");
    if (title === null) throw new Error("no title button");
    // A 0 basis below @md: the title cannot wrap down as an item of its own.
    expect(title).toHaveClass("min-w-0", "@max-md:flex-1");
    expect(title).not.toHaveClass("flex-1");
  });

  /*
   * #2285 follow-up — the 320px Desktop panel kept `md:flex-nowrap`, since a
   * viewport breakpoint only sees the wide window: the row could not wrap and
   * the title became a five-line column beside 編集. The rows now measure
   * their own list, so the panel's width is what decides.
   */
  it("measures the panel, not the viewport", () => {
    renderWithCarryover();
    const row = carryoverRow();
    expect(row.parentElement).toHaveClass("@container");
    const viewportGated = (el: Element): string[] =>
      [...el.classList].filter((c) => /^(max-)?md:/.test(c));
    const title = screen
      .getByText("長めの繰り越しタスクの題を最後まで読める形で出す")
      .closest("button");
    if (title === null) throw new Error("no title button");
    const cluster = clusterOf(LABELS.editInTodosFor(LONG_TITLE));
    // Layout answers the container. Only what belongs to the phone, not to a
    // narrow panel, stays a viewport rule: the button's one control height
    // (#3215), and the gap that closes between two of them (#2673).
    expect(viewportGated(row)).toEqual([]);
    expect(viewportGated(title)).toEqual([]);
    expect(viewportGated(cluster)).toEqual(["max-md:gap-0"]);
    const button = screen.getByRole("button", {
      name: LABELS.editInTodosFor(LONG_TITLE),
    });
    // #2992: a labelled button, so the height alone rather than the icon-only
    // square that also sets a width.
    expect(viewportGated(button)).toEqual(CARD_BTN_TAP.split(" "));
  });
});
