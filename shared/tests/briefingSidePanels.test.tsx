import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  BriefingCarryoverPanel,
  EveningTodosPanel,
  EveningUpcomingPanel,
  type EveningScheduleEntry,
  type EveningUpcomingLabels,
} from "../src/components";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "../src/components/styleTokens";
import { EVENING_LABELS } from "./helpers/eveningFixtures";

/*
 * #2285 — the papers' blocks that moved into the detail panel. The rows they
 * kept are pinned where they always were (briefingView / briefingRowWrap /
 * briefingTapTargets); this suite covers what the move changed: each block's
 * four states in its new home, and the upcoming rows' actions.
 */

const CARRYOVER_LABELS = {
  carryoverTitle: "CARRYOVER",
  todoStatus: "Status",
  statusNotStarted: "Not started",
  statusDone: "Done",
  editInTodos: "Edit in Todos",
  editInTodosFor: (title: string) => `Edit in Todos: ${title}`,
};

const UPCOMING_LABELS: EveningUpcomingLabels = {
  upcomingTitle: EVENING_LABELS.upcomingTitle,
  noUpcoming: EVENING_LABELS.noUpcoming,
  tomorrowTag: EVENING_LABELS.tomorrowTag,
  allDay: EVENING_LABELS.allDay,
  goToDay: "Go to this day's schedule",
  edit: "Edit",
  showRepeat: "See the repeat",
};

const UPCOMING: EveningScheduleEntry[] = [
  {
    id: "e1",
    title: "Dentist",
    startTime: "19:00",
    isAllDay: false,
    isTomorrow: false,
    date: "2026-10-18",
    isRoutine: false,
  },
  {
    id: "e2",
    title: "Morning run",
    startTime: "07:00",
    isAllDay: false,
    isTomorrow: true,
    date: "2026-10-19",
    isRoutine: true,
  },
];

function renderUpcoming(schedule = UPCOMING, loading = false) {
  const onGoToDay = vi.fn();
  const onOpenEditor = vi.fn();
  render(
    <EveningUpcomingPanel
      loading={loading}
      schedule={schedule}
      labels={UPCOMING_LABELS}
      onGoToDay={onGoToDay}
      onOpenEditor={onOpenEditor}
    />,
  );
  return { onGoToDay, onOpenEditor };
}

const rowButton = (title: string) =>
  screen.getByRole("button", { name: new RegExp(title) });

describe("今後の予定 with an event past midnight (#3181)", () => {
  it("opens one day's row at a time, each on its own day", () => {
    const bus = { id: "bus", title: "Night bus", isAllDay: false, isRoutine: false };
    const { onGoToDay } = renderUpcoming([
      { ...bus, startTime: "22:30", isTomorrow: false, date: "2026-10-18" },
      { ...bus, startTime: "00:00", isTomorrow: true, date: "2026-10-19" },
    ]);
    const [tonight, morning] = screen.getAllByRole("button", {
      name: /Night bus/,
    });
    fireEvent.click(morning);
    expect(morning).toHaveAttribute("aria-expanded", "true");
    expect(tonight).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByText(UPCOMING_LABELS.goToDay));
    expect(onGoToDay).toHaveBeenCalledWith(
      expect.objectContaining({ id: "bus", date: "2026-10-19" }),
    );
  });
});

describe("持ち越し in the panel (#2285)", () => {
  function renderCarryover(
    entries: Parameters<typeof BriefingCarryoverPanel>[0]["entries"],
    loading = false,
  ) {
    return render(
      <BriefingCarryoverPanel
        loading={loading}
        entries={entries}
        labels={CARRYOVER_LABELS}
        onToggleTodo={vi.fn()}
        onJumpToTodos={vi.fn()}
      />,
    );
  }

  it("is left out with no rows, as the paper left it out", () => {
    const { container } = renderCarryover([]);
    expect(container.innerHTML).toBe("");
  });

  it("holds its heading over a skeleton while the paper loads", () => {
    const { container } = renderCarryover([], true);
    expect(screen.getByRole("region", { name: "CARRYOVER" })).toBeTruthy();
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("is ruled off from the block above it, like the charts", () => {
    renderCarryover([
      { id: "c1", title: "Old todo", daysLabel: "day 3", completed: false },
    ]);
    expect(screen.getByRole("region", { name: "CARRYOVER" })).toHaveClass(
      "border-t",
      "pt-4",
    );
  });

  /*
   * #2992 — the date and its checkbox read as two loose pieces: a 56px rail,
   * a 12px gap, and the checkbox's own padding. Every one of the three is
   * narrower now; the checkbox's hit area is the shared control's and is not.
   */
  it("keeps the day and its checkbox close, at every panel width (#2992)", () => {
    renderCarryover([
      { id: "c1", title: "Old todo", daysLabel: "day 3", completed: false },
    ]);
    const row = screen.getByText("Old todo").closest("li");
    expect(row).toHaveClass("gap-x-1.5", "@max-md:gap-x-1");
    expect(row).not.toHaveClass("gap-x-3");
    expect(row).not.toHaveClass("@max-md:gap-x-2");

    const day = screen.getByText("day 3");
    expect(day).toHaveClass("w-10", "flex-shrink-0", "whitespace-nowrap");
    expect(day).not.toHaveClass("w-14");
    expect([...day.classList].filter((c) => c.startsWith("@"))).toEqual([]);

    const box = within(row!).getByRole("checkbox");
    // Desktop pulls the circle further toward the date (#3036); the phone
    // keeps the margin #2992 gave it.
    expect(box).toHaveClass("-mr-0.5", "-ml-2", "max-md:-ml-0.5");
    expect(box).not.toHaveClass("-mx-0.5");
    // The press area is the shared control's, untouched: 44px on Desktop,
    // the one control height on a phone.
    expect(box).toHaveClass(
      "min-h-11",
      "min-w-11",
      ...ICON_TAP_NARROW.split(" "),
    );
  });

  /*
   * #2992 — the jump is an ordinary bordered button that says what it does,
   * at every width, instead of an arrow whose word showed only when wide.
   */
  it("offers each row a labelled「Todo で編集」that opens that todo (#2992)", () => {
    const onJumpToTodos = vi.fn();
    const onToggleTodo = vi.fn();
    render(
      <BriefingCarryoverPanel
        loading={false}
        entries={[
          { id: "c1", title: "Old todo", daysLabel: "day 3", completed: false },
          { id: "c2", title: "Older todo", daysLabel: "day 12", completed: true },
        ]}
        labels={CARRYOVER_LABELS}
        onToggleTodo={onToggleTodo}
        onJumpToTodos={onJumpToTodos}
      />,
    );
    const buttons = screen.getAllByRole("button", { name: /^Edit in Todos: / });
    expect(buttons).toHaveLength(2);
    for (const btn of buttons) {
      // Printed, not tucked behind a container breakpoint.
      expect(btn.textContent).toBe("Edit in Todos");
      expect([...btn.querySelectorAll("*")]).toHaveLength(0);
      expect(btn).toHaveClass(
        "border",
        "border-lumen-border-strong",
        "bg-lumen-bg",
        "whitespace-nowrap",
      );
    }

    const second = screen.getByRole("button", {
      name: "Edit in Todos: Older todo",
    });
    fireEvent.click(second);
    expect(onJumpToTodos).toHaveBeenCalledExactlyOnceWith("c2");
    expect(onToggleTodo).not.toHaveBeenCalled();
  });

  it("drops the rule when it opens the panel", () => {
    renderCarryover([
      { id: "c1", title: "Old todo", daysLabel: "day 3", completed: false },
    ]);
    expect(screen.getByRole("region", { name: "CARRYOVER" })).toHaveClass(
      "first:mt-0",
      "first:border-t-0",
      "first:pt-0",
    );
  });
});

describe("残りの Todo in the panel (#2285)", () => {
  function renderTodos(loading: boolean) {
    return render(
      <EveningTodosPanel
        loading={loading}
        todos={[]}
        labels={EVENING_LABELS}
        onSetTodoStatus={vi.fn()}
      />,
    );
  }

  it("says it is empty when no todo is left", () => {
    renderTodos(false);
    const region = screen.getByRole("region", {
      name: EVENING_LABELS.todosTitle,
    });
    expect(within(region).getByText(EVENING_LABELS.noTodos)).toBeTruthy();
  });

  it("draws a skeleton, not a false「none」, while the paper loads", () => {
    const { container } = renderTodos(true);
    expect(screen.queryByText(EVENING_LABELS.noTodos)).toBeNull();
    expect(container.querySelector(".animate-pulse")).not.toBeNull();
  });
});

describe("今後の予定 in the panel, with row actions (#2285)", () => {
  it("says it is empty when nothing is coming up", () => {
    renderUpcoming([]);
    expect(screen.getByText(EVENING_LABELS.noUpcoming)).toBeTruthy();
  });

  it("draws a skeleton while the paper loads", () => {
    renderUpcoming(UPCOMING, true);
    expect(screen.queryByText("Dentist")).toBeNull();
    expect(screen.queryByText(EVENING_LABELS.noUpcoming)).toBeNull();
  });

  it("prints each row's time, title and the tomorrow tag, with no actions yet", () => {
    renderUpcoming();
    expect(rowButton("Dentist").textContent).toContain("19:00");
    expect(rowButton("Morning run").textContent).toContain(
      EVENING_LABELS.tomorrowTag,
    );
    expect(screen.queryByRole("group")).toBeNull();
    expect(rowButton("Dentist").getAttribute("aria-expanded")).toBe("false");
  });

  it("opens an event row's actions under it: go to the day, and edit", () => {
    const { onGoToDay, onOpenEditor } = renderUpcoming();
    fireEvent.click(rowButton("Dentist"));
    expect(rowButton("Dentist").getAttribute("aria-expanded")).toBe("true");
    const group = screen.getByRole("group", { name: "Dentist" });
    expect(rowButton("Dentist").getAttribute("aria-controls")).toBe(group.id);
    expect(within(group).queryByText(UPCOMING_LABELS.showRepeat)).toBeNull();

    fireEvent.click(
      within(group).getByRole("button", { name: UPCOMING_LABELS.goToDay }),
    );
    expect(onGoToDay).toHaveBeenCalledExactlyOnceWith(UPCOMING[0]);
    fireEvent.click(
      within(group).getByRole("button", { name: UPCOMING_LABELS.edit }),
    );
    expect(onOpenEditor).toHaveBeenCalledExactlyOnceWith(UPCOMING[0]);
  });

  it("offers a routine row「繰り返しを見る」instead of「編集」", () => {
    const { onOpenEditor } = renderUpcoming();
    fireEvent.click(rowButton("Morning run"));
    const group = screen.getByRole("group", { name: "Morning run" });
    expect(
      within(group).queryByRole("button", { name: UPCOMING_LABELS.edit }),
    ).toBeNull();
    fireEvent.click(
      within(group).getByRole("button", { name: UPCOMING_LABELS.showRepeat }),
    );
    expect(onOpenEditor).toHaveBeenCalledExactlyOnceWith(UPCOMING[1]);
  });

  it("keeps one row open at a time, and closes it on a second press", () => {
    renderUpcoming();
    fireEvent.click(rowButton("Dentist"));
    fireEvent.click(rowButton("Morning run"));
    expect(screen.getAllByRole("group")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Morning run" })).toBeTruthy();
    expect(rowButton("Dentist").getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(rowButton("Morning run"));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("sizes the row and its actions below md only", () => {
    renderUpcoming();
    fireEvent.click(rowButton("Dentist"));
    // A row of a list keeps its 2.75rem (#3215).
    const row = rowButton("Dentist");
    expect(row).toHaveClass("max-md:min-h-11");
    expect(row).not.toHaveClass("min-h-11");

    const actions = within(screen.getByRole("group")).getAllByRole("button");
    expect(actions.length).toBeGreaterThan(0);
    for (const el of actions) {
      expect(el).toHaveClass("py-1", ...CARD_BTN_TAP.split(" "));
      expect(el).not.toHaveClass("max-md:min-h-11");
    }
  });
});
