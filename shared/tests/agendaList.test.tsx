import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  AgendaList,
  agendaRowHeightPx,
  type AgendaItem,
} from "../src/components";
import { LONG_PRESS_DELAY_MS } from "../src/hooks/useLongPress";

/*
 * AgendaList — pure day agenda. All-day rows first, then timed rows in the
 * order given (host sorts). A now-line divider splits past from upcoming when
 * nowMinutes is supplied. Completion is a TODO row's alone since #1373: its
 * checkbox fires onToggleComplete, and an event row carries no control and no
 * strikethrough at all.
 */

const LABELS = {
  allDay: "All-day",
  empty: "Nothing today",
  nowLabel: "Now",
  todoStatus: "Status",
  todoStatusLabels: {
    statusNotStarted: "Not started",
    statusDone: "Done",
  },
};

const ITEMS: AgendaItem[] = [
  {
    id: "allday",
    title: "Trash day",
    startTime: "00:00",
    endTime: "00:00",
    isAllDay: true,
  },
  {
    id: "a",
    title: "Stretch",
    startTime: "07:00",
    endTime: "07:15",
    variant: "routine",
    completed: true,
  },
  {
    id: "b",
    title: "Project review",
    startTime: "15:00",
    endTime: "16:00",
    variant: "event",
  },
  {
    id: "t",
    title: "Write report",
    startTime: "09:00",
    endTime: "10:00",
    variant: "task",
  },
];

function renderList(props?: Partial<Parameters<typeof AgendaList>[0]>) {
  const onToggleComplete = vi.fn();
  const onSelectItem = vi.fn();
  render(
    <AgendaList
      items={ITEMS}
      onToggleComplete={onToggleComplete}
      onSelectItem={onSelectItem}
      labels={LABELS}
      {...props}
    />,
  );
  return { onToggleComplete, onSelectItem };
}

describe("AgendaList", () => {
  it("renders all-day badge then timed rows", () => {
    renderList();
    expect(screen.getByText("All-day")).toBeInTheDocument();
    expect(screen.getByText("Trash day")).toBeInTheDocument();
    expect(screen.getByText("Stretch")).toBeInTheDocument();
    expect(screen.getByText("Project review")).toBeInTheDocument();
  });

  it("shows all-day as plain words in the time column, with no frame (#2570)", () => {
    renderList();
    const label = screen.getByText("All-day");
    expect(label.className).not.toMatch(/\bborder\b|\brounded\b/);
    expect(label.className).not.toContain("border-lumen-border-strong");
    // Same column as the timed rows' start time, so the titles line up.
    expect(label.className).toContain("w-11");
    expect(label.className).toContain("whitespace-nowrap");
  });

  it("draws no rule between rows (#2570)", () => {
    renderList();
    for (const title of [
      "Trash day",
      "Stretch",
      "Project review",
      "Write report",
    ]) {
      const row = screen.getByText(title).closest("li");
      expect(row?.className.split(/\s+/)).not.toContain("border-b");
    }
  });

  it("keeps the row-end kind icons and the todo checkbox (#2570)", () => {
    renderList();
    const routineRow = screen.getByText("Stretch").closest("li");
    const todoRow = screen.getByText("Write report").closest("li");
    expect(routineRow?.querySelector("svg.lucide-repeat")).not.toBeNull();
    expect(
      todoRow?.querySelector(
        "svg.lucide-square-check-big, svg.lucide-check-square",
      ),
    ).not.toBeNull();
    expect(todoRow?.querySelector('[role="checkbox"]')).not.toBeNull();
  });

  it("places the now-line divider between past and upcoming rows", () => {
    renderList({ nowMinutes: 14 * 60 + 30 }); // 14:30
    const past = screen.getByText("Stretch"); // 07:00 → above the line
    const now = screen.getByText("Now");
    const future = screen.getByText("Project review"); // 15:00 → below the line
    // DOM order: past ... now ... future
    expect(
      past.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      now.compareDocumentPosition(future) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("omits the now-line when nowMinutes is null", () => {
    renderList({ nowMinutes: null });
    expect(screen.queryByText("Now")).toBeNull();
  });

  it("trails the now-line after the list when every row is past", () => {
    renderList({ nowMinutes: 23 * 60 }); // 23:00 → both timed rows are past
    const last = screen.getByText("Project review"); // 15:00, final timed row
    const now = screen.getByText("Now");
    expect(
      last.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("leads with the now-line when every row is upcoming", () => {
    renderList({ nowMinutes: 5 * 60 }); // 05:00 → both timed rows upcoming
    const now = screen.getByText("Now");
    const first = screen.getByText("Stretch"); // 07:00, first timed row
    expect(
      now.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("gives an EVENT / ROUTINE row no completion control at all (#1373)", () => {
    renderList();
    // One control on the whole list, and it belongs to the todo row.
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    for (const title of ["Trash day", "Stretch", "Project review"]) {
      const row = screen.getByText(title).closest("li");
      expect(row?.querySelector('[role="checkbox"]')).toBeNull();
      expect(row?.querySelector("button[aria-pressed]")).toBeNull();
    }
  });

  it("never strikes an EVENT row through, even when it is completed (#1373)", () => {
    // "Stretch" is completed: true. The MCP set_schedule_complete tool still
    // writes that flag, and with the toggle gone a struck-through event would
    // be a state the user can see but cannot clear.
    renderList();
    expect(screen.getByText("Stretch").className).not.toContain("line-through");
  });

  it("shows the empty label when there are no items", () => {
    render(<AgendaList items={[]} labels={LABELS} />);
    expect(screen.getByText("Nothing today")).toBeInTheDocument();
  });

  it("renders a todo row with the todo dot and the CheckSquare glyph (#593)", () => {
    renderList();
    const row = screen.getByText("Write report").closest("li");
    expect(row).not.toBeNull();
    expect(row?.querySelector(".bg-lumen-chip-task-dot")).not.toBeNull();
    // #593: the row's variant cue is a shape (CheckSquare), not the dot's hue.
    expect(row?.querySelector("svg")).not.toBeNull();
    // Event rows keep dot-only (no glyph — #593 touches todo only).
    const eventRow = screen.getByText("Project review").closest("li");
    expect(eventRow?.querySelector("svg")).toBeNull();
  });

  /*
   * #761: a todo row answers the same press an event does. #1367: it answers
   * with the 朝刊's checkbox — same role, same aria-checked, same words — not
   * with the event pill. Asserted through the row's own control rather than a
   * click position: jsdom has no layout, so anything read off coordinates
   * here would pass on a broken list.
   */
  it("fires onToggleComplete from a todo row's checkbox (#1367)", () => {
    const { onToggleComplete } = renderList();
    const row = screen.getByText("Write report").closest("li");
    const box = row?.querySelector<HTMLButtonElement>('[role="checkbox"]');
    expect(box).not.toBeNull();
    expect(box).toHaveAttribute("aria-label", "Status: Not started");
    expect(box).toHaveAttribute("aria-checked", "false");
    fireEvent.click(box!);
    expect(onToggleComplete).toHaveBeenCalledWith("t");
  });

  it("reads a completed todo as a checked box with a struck title (#1367)", () => {
    render(
      <AgendaList
        items={[
          {
            id: "done",
            title: "Write report",
            startTime: "09:00",
            endTime: "10:00",
            variant: "task",
            completed: true,
          },
        ]}
        onToggleComplete={vi.fn()}
        labels={LABELS}
      />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Status: Done" }),
    ).toHaveAttribute("aria-checked", "true");
    // The same treatment the 朝刊 gives a DONE row (EveningView).
    expect(screen.getByText("Write report").className).toContain(
      "line-through",
    );
  });

  it("keeps the control on an ALL-DAY todo row, unlike an all-day event", () => {
    // A todo staged as "today, time TBD" is all-day by construction, and it is
    // the commonest row on the Mobile day list — leaving it informational
    // would put completion out of reach exactly where it is wanted (#761,
    // carried across to the checkbox by #1367).
    const onToggleComplete = vi.fn();
    render(
      <AgendaList
        items={[
          {
            id: "staged",
            title: "Buy stamps",
            startTime: "00:00",
            endTime: "00:00",
            isAllDay: true,
            variant: "task",
          },
          {
            id: "trash",
            title: "Trash day",
            startTime: "00:00",
            endTime: "00:00",
            isAllDay: true,
          },
        ]}
        onToggleComplete={onToggleComplete}
        labels={LABELS}
      />,
    );
    // Nothing is pressable on the all-day EVENT row (#1373).
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(1); // the todo row only
    fireEvent.click(boxes[0]);
    expect(onToggleComplete).toHaveBeenCalledWith("staged");
  });
});

/*
 * #3006 — what a row does when pressed. A todo row's press completes it (the
 * checkbox's handler), an event row's press selects (Desktop) or activates
 * (narrow), and the edit is the right-click or a long press, reported with
 * the row's <li>. Nothing reads a coordinate: where the panel opens is the
 * host's, measured in a real browser.
 *
 * jsdom does not turn Enter on a <button> into a click, so the keyboard is
 * pinned as the click a browser sends for Enter (detail 0) on a native button.
 */
describe("AgendaList — pressing a row (#3006)", () => {
  function renderPress(over?: Partial<Parameters<typeof AgendaList>[0]>) {
    const onToggleComplete = vi.fn();
    const onSelectItem = vi.fn();
    const onItemActivate = vi.fn();
    const onItemContextMenu = vi.fn();
    render(
      <AgendaList
        items={ITEMS}
        onToggleComplete={onToggleComplete}
        onSelectItem={onSelectItem}
        onItemContextMenu={onItemContextMenu}
        labels={LABELS}
        {...over}
      />,
    );
    const rowButton = (title: string) =>
      screen.getByText(title).closest("button") as HTMLButtonElement;
    const row = (title: string) =>
      screen.getByText(title).closest("li") as HTMLElement;
    return {
      onToggleComplete,
      onSelectItem,
      onItemActivate,
      onItemContextMenu,
      rowButton,
      row,
    };
  }

  it("completes a todo row on a click, with the checkbox's handler", () => {
    const { onToggleComplete, onSelectItem, onItemContextMenu, rowButton } =
      renderPress();
    fireEvent.click(rowButton("Write report"), { detail: 1 });
    expect(onToggleComplete).toHaveBeenCalledWith("t");
    expect(onSelectItem).not.toHaveBeenCalled();
    expect(onItemContextMenu).not.toHaveBeenCalled();
  });

  it("completes a todo row on Enter (the keyboard's click on a native button)", () => {
    const { onToggleComplete, rowButton } = renderPress();
    const button = rowButton("Write report");
    expect(button.tagName).toBe("BUTTON");
    expect(button.type).toBe("button");
    fireEvent.click(button, { detail: 0 });
    expect(onToggleComplete).toHaveBeenCalledWith("t");
  });

  it("only selects an event row on a click when the host gives no activate (Desktop)", () => {
    const { onToggleComplete, onSelectItem, onItemContextMenu, rowButton } =
      renderPress();
    fireEvent.click(rowButton("Project review"), { detail: 1 });
    expect(onSelectItem).toHaveBeenCalledWith("b");
    expect(onToggleComplete).not.toHaveBeenCalled();
    expect(onItemContextMenu).not.toHaveBeenCalled();
  });

  it("activates an event row on a tap when the host gives one (narrow), and still completes a todo", () => {
    const onItemActivate = vi.fn();
    const { onToggleComplete, onSelectItem, rowButton } = renderPress({
      onSelectItem: undefined,
      onItemActivate,
    });
    fireEvent.click(rowButton("Project review"), { detail: 1 });
    expect(onItemActivate).toHaveBeenCalledTimes(1);
    expect(onItemActivate.mock.calls[0][0]).toBe("b");
    fireEvent.click(rowButton("Write report"), { detail: 1 });
    expect(onToggleComplete).toHaveBeenCalledWith("t");
    expect(onItemActivate).toHaveBeenCalledTimes(1);
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it.each(["Write report", "Project review", "Stretch", "Trash day"])(
    "edits %s on a right-click, with the row's element, and keeps the browser's menu off",
    (title) => {
      const { onItemContextMenu, onToggleComplete, rowButton, row } =
        renderPress();
      const notCancelled = fireEvent.contextMenu(rowButton(title));
      expect(notCancelled).toBe(false);
      expect(onItemContextMenu).toHaveBeenCalledTimes(1);
      const [id, el] = onItemContextMenu.mock.calls[0];
      expect(id).toBe(ITEMS.find((i) => i.title === title)!.id);
      expect(el).toBe(row(title));
      expect(onToggleComplete).not.toHaveBeenCalled();
    },
  );

  it("edits from a right-click on the todo checkbox too", () => {
    const { onItemContextMenu, row } = renderPress();
    const box = row("Write report").querySelector('[role="checkbox"]')!;
    fireEvent.contextMenu(box);
    expect(onItemContextMenu).toHaveBeenCalledWith("t", row("Write report"));
  });

  it("leaves the browser's menu alone when the host takes no right-click", () => {
    const { rowButton } = renderPress({ onItemContextMenu: undefined });
    expect(fireEvent.contextMenu(rowButton("Project review"))).toBe(true);
  });

  it("has no double-click left: a double-click opens nothing", () => {
    const { onItemContextMenu, onSelectItem, onItemActivate, rowButton } =
      renderPress();
    fireEvent.doubleClick(rowButton("Project review"));
    expect(onItemContextMenu).not.toHaveBeenCalled();
    expect(onSelectItem).not.toHaveBeenCalled();
    expect(onItemActivate).not.toHaveBeenCalled();
  });

  it("edits a todo row on a long press and does not complete it with the lifted finger", () => {
    vi.useFakeTimers();
    try {
      const { onItemContextMenu, onToggleComplete, rowButton, row } =
        renderPress();
      const button = rowButton("Write report");
      act(() => {
        button.dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientX: 10,
            clientY: 10,
          }),
        );
      });
      act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
      expect(onItemContextMenu).toHaveBeenCalledWith("t", row("Write report"));
      fireEvent.click(button, { detail: 1 });
      expect(onToggleComplete).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops iOS's callout and text selection on the rows a hold can edit", () => {
    const { row } = renderPress();
    const cls = row("Write report").className.split(/\s+/);
    expect(cls).toContain("select-none");
    expect(cls).toContain("[-webkit-touch-callout:none]");
  });

  it("lets a long title shrink, so the checkbox stays in the column", () => {
    // `truncate` on the title only engages when the button may shrink below
    // its content; without `min-w-0` the checkbox was pushed out (390px:
    // 480px of content in a 304px row).
    const { rowButton } = renderPress();
    expect(rowButton("Write report").className.split(/\s+/)).toContain(
      "min-w-0",
    );
    expect(screen.getByText("Write report").className).toContain("truncate");
  });

  it("describes each row with the host's hint line", () => {
    const { rowButton } = renderPress({ rowDescriptionId: "press-hint" });
    for (const title of ["Write report", "Project review"]) {
      expect(rowButton(title).getAttribute("aria-describedby")).toBe(
        "press-hint",
      );
    }
  });

  it("leaves the todo glyph off when the list shows todos only", () => {
    const { row } = renderPress({ hideTodoIcon: true });
    const todoRow = row("Write report");
    expect(
      todoRow.querySelector("svg.lucide-square-check-big, svg.lucide-check-square"),
    ).toBeNull();
    // The checkbox is the state, not the kind: it stays.
    expect(todoRow.querySelector('[role="checkbox"]')).not.toBeNull();
    // Only the todo glyph goes; a repeat keeps its own.
    expect(row("Stretch").querySelector("svg.lucide-repeat")).not.toBeNull();
  });

  it("keeps the todo glyph under the other kinds", () => {
    const { row } = renderPress();
    expect(
      row("Write report").querySelector(
        "svg.lucide-square-check-big, svg.lucide-check-square",
      ),
    ).not.toBeNull();
  });
});

/*
 * Dayflow (#691) — Mobile's stand-in for the week grid. jsdom has no layout,
 * so nothing here reads a measured box: durations are asserted through the
 * inline minHeight the component writes, gaps and end times through text.
 */
const DAYFLOW_ITEMS: AgendaItem[] = [
  // 13:30–16:30 (180 min) — in progress at 14:32.
  { id: "long", title: "Workshop", startTime: "13:30", endTime: "16:30" },
  // 60-minute hole, then a 60-minute row.
  { id: "short", title: "Standup", startTime: "17:30", endTime: "18:30" },
  // Back-to-back with the row above → no gap marker.
  { id: "next", title: "Dinner", startTime: "18:30", endTime: "19:00" },
];

const formatGapLabel = (m: number) => `Free ${m}m`;

function renderDayflow(props?: Partial<Parameters<typeof AgendaList>[0]>) {
  render(
    <AgendaList
      items={DAYFLOW_ITEMS}
      dayflow
      formatGapLabel={formatGapLabel}
      labels={LABELS}
      {...props}
    />,
  );
}

describe("AgendaList — dayflow (#691)", () => {
  it("puts an in-progress row BELOW the now-line", () => {
    // 14:32, inside 13:30–16:30. Splitting on the start time filed it under
    // "past" while its own status said 着手中.
    renderDayflow({ nowMinutes: 14 * 60 + 32 });
    const now = screen.getByText("Now");
    const running = screen.getByText("Workshop");
    expect(
      now.compareDocumentPosition(running) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("still files a finished row above the now-line", () => {
    renderDayflow({ nowMinutes: 17 * 60 }); // 17:00 — Workshop ended at 16:30
    const past = screen.getByText("Workshop");
    const now = screen.getByText("Now");
    expect(
      past.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("draws the now-line on a day with nothing on it", () => {
    render(<AgendaList items={[]} nowMinutes={9 * 60} labels={LABELS} />);
    expect(screen.getByText("Now")).toBeInTheDocument();
    expect(screen.getByText("Nothing today")).toBeInTheDocument();
  });

  it("shows the end time under the start time", () => {
    renderDayflow();
    const row = screen.getByText("Workshop").closest("li");
    expect(row?.textContent).toContain("13:30");
    expect(row?.textContent).toContain("16:30");
  });

  it("leaves the end time off without dayflow (Desktop sidebar column)", () => {
    render(<AgendaList items={DAYFLOW_ITEMS} labels={LABELS} />);
    const row = screen.getByText("Workshop").closest("li");
    expect(row?.textContent).toContain("13:30");
    expect(row?.textContent).not.toContain("16:30");
  });

  it("gives a longer row more height, up to the cap", () => {
    renderDayflow();
    const long = screen
      .getByText("Workshop")
      .closest("li")
      ?.querySelector("button");
    const short = screen
      .getByText("Dinner")
      .closest("li")
      ?.querySelector("button");
    expect(long?.style.minHeight).toBe(`${agendaRowHeightPx(180)}px`);
    expect(short?.style.minHeight).toBe(`${agendaRowHeightPx(30)}px`);
    expect(agendaRowHeightPx(180)).toBeGreaterThan(agendaRowHeightPx(30));
    // Capped: a whole day off must not push everything after it off screen.
    expect(agendaRowHeightPx(600)).toBe(agendaRowHeightPx(300));
    expect(agendaRowHeightPx(600)).toBeLessThan(120);
  });

  it("marks the free stretch between two rows, but not a back-to-back pair", () => {
    renderDayflow();
    expect(screen.getByText("Free 60m")).toBeInTheDocument();
    // Standup 17:30–18:30 → Dinner 18:30: zero hole, so no marker.
    expect(screen.queryByText("Free 0m")).toBeNull();
    expect(screen.getAllByText(/^Free /)).toHaveLength(1);
  });

  it("omits gap markers when no formatter is supplied", () => {
    render(<AgendaList items={DAYFLOW_ITEMS} dayflow labels={LABELS} />);
    expect(screen.queryByText(/^Free /)).toBeNull();
  });
});

/*
 * #1580 — a tag's colour on an agenda row.
 *
 * Here the tag takes the DOT and not the row face, unlike the month chip and
 * the week block. An agenda row sits on the page background with its title in
 * the page ink, so filling it would mean recolouring text every other row
 * keeps — and a list of full-width colour bands reads as a warning stack
 * rather than as a day. The dot is already what says which kind a row is, so
 * handing it to the tag is the same substitution the other two surfaces make.
 */
describe("AgendaList — tag colour on the row dot (#1580)", () => {
  const dotOf = (title: string) =>
    screen
      .getByText(title)
      .parentElement?.querySelector("span[aria-hidden]") as HTMLElement;

  it("paints the dot with the tag colour instead of the variant token", () => {
    renderList({
      items: [
        {
          id: "b",
          title: "Project review",
          startTime: "15:00",
          endTime: "16:00",
          variant: "event",
          tagColor: "#1e3a8a",
        },
      ],
    });
    const dot = dotOf("Project review");
    expect(dot.style.backgroundColor).toBe("rgb(30, 58, 138)");
    expect(dot.className).not.toContain("bg-lumen-chip-event-dot");
  });

  it("leaves an untagged row's dot on its variant token", () => {
    renderList();
    const dot = dotOf("Project review");
    expect(dot.style.backgroundColor).toBe("");
    expect(dot.className).toContain("bg-lumen-chip-event-dot");
  });

  it("does not recolour the row's title", () => {
    // The title keeps the page ink — that is the whole reason this surface
    // colours the dot rather than the face.
    renderList({
      items: [
        {
          id: "b",
          title: "Project review",
          startTime: "15:00",
          endTime: "16:00",
          variant: "event",
          tagColor: "#1e3a8a",
        },
      ],
    });
    const title = screen.getByText("Project review");
    expect(title.style.color).toBe("");
    expect(title.className).toContain("text-lumen-text");
  });
});
