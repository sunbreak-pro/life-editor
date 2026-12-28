import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  BriefingCarryoverPanel,
  BriefingView,
  EveningView,
  type BriefingData,
  type BriefingLabels,
} from "../src/components";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "../src/components/styleTokens";
import { EVENING_LABELS, emptyEveningBlocks } from "./helpers/eveningFixtures";

/*
 * #1559 — the phone size of the BRIEFING lane's own controls. Since #3215 they
 * all stand at one height, drawn and pressed alike, the icon-only ones as a
 * square of it.
 *
 * The 390px audit (#1512) measured three targets on the papers themselves: the
 * 夕刊 mood stars at 35×35, the「今日のスケジュールに追加」+ at 31.5 tall, and a
 * todo row's 編集 / 削除 at the same 31.5. The shared chrome around them was
 * settled in #1556 (shared/tests/sharedTapTargets.test.tsx); this file is that
 * suite's per-section twin and asserts nothing outside briefing/.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so none of this re-measures anything:
 * every assertion pins the CLASS CONTRACT that produces the size, exactly as
 * sharedTapTargets.test.tsx and web/tests/taskListCheckboxSize.test.ts do.
 *
 * Each case has a Desktop half, because all three controls are drawn by ONE
 * component at every width. An unprefixed size would change the mouse-sized box
 * too, so the phone's are `max-md:`-prefixed and the painted padding is pinned
 * beside them.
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
  schedule: [],
  todos: [
    {
      id: "t1",
      title: "Write report",
      status: "NOT_STARTED",
      startTime: "",
      purposes: [],
    },
  ],
  carryover: [
    { id: "c1", title: "Old todo", daysLabel: "3日目", completed: false },
  ],
  todoNodes: [],
};

// The paper and, beside it, the carryover block it keeps in the panel (#2285).
function renderMorning(data: BriefingData = DATA) {
  render(
    <>
      <BriefingView
        loading={false}
        data={data}
        labels={LABELS}
        focusText={null}
        onToggleTodo={vi.fn()}
        onOpenItem={vi.fn()}
        onAddItem={vi.fn()}
      />
      <BriefingCarryoverPanel
        loading={false}
        entries={DATA.carryover}
        labels={LABELS}
        onToggleTodo={vi.fn()}
        onJumpToTodos={vi.fn()}
      />
    </>,
  );
}

function renderEvening(mood: number | null) {
  render(
    <EveningView
      loading={false}
      dateLine="2026-09-06"
      mood={mood}
      onSelectMood={vi.fn()}
      editorSlot={<div>editor</div>}
      focusText=""
      onFocusChange={vi.fn()}
      onFocusBlur={vi.fn()}
      labels={EVENING_LABELS}
      {...emptyEveningBlocks()}
    />,
  );
}

/** The phone's size is there, and no older one is left to outrank it. */
function expectTap(el: Element, tap: string): void {
  expect(el).toHaveClass(...tap.split(" "));
  expect(el.className).not.toMatch(
    /max-md:(min-h|min-w|h|w|size)-(11|lumen-tap-touch)\b/,
  );
}

describe("#1559 — the briefing papers' own controls on a phone", () => {
  it("squares all five 夕刊 mood stars, filled and empty alike", () => {
    // mood=2 so the row renders BOTH className branches: the size lives in a
    // shared base and a copy-paste that only reached one branch would leave
    // three of the five stars at 35px.
    renderEvening(2);
    for (const n of [1, 2, 3, 4, 5]) {
      const star = screen.getByRole("button", { name: `Mood ${n}/5` });
      expectTap(star, ICON_TAP_NARROW);
      // Without centring the glyph would sit against the box's leading edge
      // as soon as the box is wider than the 26px star.
      expect(star).toHaveClass("inline-flex", "items-center", "justify-center");
      // Desktop: the painted 34px box (26px glyph in p-1) is untouched.
      expect(star).toHaveClass("p-1");
      // #2673: on a phone the five boxes touch; Desktop keeps the gap.
      expect(star.parentElement).toHaveClass("gap-1.5", "max-md:gap-0");
    }
  });

  it("draws each column's「+」as the square it is pressed at (#2223, #3215)", () => {
    renderMorning();
    for (const name of [LABELS.addEvent, LABELS.addTodo]) {
      const add = screen.getByRole("button", { name });
      expectTap(add, ICON_TAP_NARROW);
      expect(add).toHaveClass("items-center", "justify-center");
      // Desktop: the 26×26 box #623 chose, so the hairline under the headings
      // holds, with TAP_TARGET_TALL's invisible ::after over it.
      expect(add).toHaveClass("p-1.5", "relative", "after:h-11");
      // On a phone that extension would reach past the drawn square.
      expect(add).toHaveClass("max-md:after:hidden");
    }
  });

  it("sizes the column switch on a phone only", () => {
    renderMorning();
    for (const name of [LABELS.eventsColumn, LABELS.todosColumn]) {
      const btn = screen.getByRole("button", { name });
      expectTap(btn, CARD_BTN_TAP);
      expect(btn).toHaveClass("py-1");
    }
  });

  it("sizes the all-day chips and the button that folds them (#3215)", () => {
    const allDay = [1, 2, 3, 4].map((n) => ({
      id: `a${n}`,
      title: `Trip ${n}`,
      startTime: "",
      endTime: "",
      isAllDay: true,
      isRoutine: false,
      completed: false,
    }));
    renderMorning({ ...DATA, schedule: allDay });
    for (const name of ["Trip 1", "Trip 2", "+2 more"]) {
      const btn = screen.getByRole("button", { name });
      expectTap(btn, CARD_BTN_TAP);
      expect(btn).toHaveClass("py-0.5");
    }
  });

  // #2992: the row's jump is a labelled button now, so it takes the height
  // alone and the words set its width.
  it("sizes a carryover row's「Todo で編集」on a phone only", () => {
    renderMorning();
    const btn = screen.getByRole("button", {
      name: LABELS.editInTodosFor("Old todo"),
    });
    expectTap(btn, CARD_BTN_TAP);
    expect(btn).not.toHaveClass("after:h-11");
    // Desktop: the prototype's 2rem box, at the row's type step.
    expect(btn).toHaveClass("min-h-8", "px-2.5", "py-1", "text-xs");
  });

  // The checkbox is smaller than the row on a phone, so the title keeps the
  // row line at 2.75rem instead of borrowing its height from the checkbox.
  it("keeps a carryover row 2.75rem tall on a phone through its title", () => {
    renderMorning();
    const title = screen.getByRole("button", { name: "Old todo" });
    expect(title).toHaveClass("@max-md:min-h-11");
  });
});
