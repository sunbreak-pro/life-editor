import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { CalendarTab } from "../src/schedule/CalendarTab";
import { stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #1034 / #1148 / #2990 — narrow Schedule creates events from the side
 * column's 「予定を追加」 (the drawer's top), not from a floating "+".
 *
 * #1148 put narrow's create pill on the day list's heading row; #2990 moved
 * the add to the top of the side column for both widths and took that pill
 * away, so the drawer has one create control and it is the column's.
 *
 * #1642 P1 replaced the source-text reads of the three files involved (host,
 * narrow layout, sidebar) with one render of them together: CalendarTab
 * mounts through `helpers/calendarTabHarness` at narrow width with the REAL
 * sidebar and narrow layout. A resurrected FAB, a second create control and
 * the FAB's 96px bottom clearance each show up in that DOM.
 *
 * The same render carries the departure half of #1033 (narrow Schedule draws
 * ONE hamburger, the shell's): the date row must not grow its own toggle
 * back. The arrival half stays in scheduleNarrowHamburger.test.tsx.
 */

const { load } = vi.hoisted(() => ({
  load: async (key: keyof typeof import("./helpers/calendarTabHarness").modules) =>
    (await import("./helpers/calendarTabHarness")).modules[key],
}));
vi.mock("@life-editor/shared", async (orig) =>
  (await import("./helpers/calendarTabHarness")).mockShared(await orig<object>()),
);
vi.mock("../src/schedule/useScheduleMutations", () => load("mutations"));
vi.mock("../src/schedule/useVisibleRangeItems", () => load("range"));
vi.mock("../src/schedule/useTodoLinking", () => load("todoLinking"));
vi.mock("../src/schedule/useCreatePanelNotes", () => load("panelNotes"));
vi.mock("../src/schedule/ScheduleOverlayHost", () => load("overlays"));
// The sidebar's tag slot talks to WikiTagsUnifiedContext through its own
// import path, which the Context seam above does not reach.
vi.mock("../src/wikitag/TagPicker", () => ({
  TagPicker: () => null,
}));
// #2219: the todo detail draws the colour row too; it needs the tag Provider.
vi.mock("../src/wikitag/TagColorControls", () => ({
  TagColorControls: () => null,
}));

const ADD = "scheduleScreen.addEvent";

function mountNarrow() {
  harness.isWide = false;
  return render(<CalendarTab dataService={stubDataService()} />);
}

/** The narrow layout's own root: the lowest element holding its chrome and its grid. */
function narrowLayoutRoot(): HTMLElement {
  const grid = screen.getByRole("grid", { name: "scheduleScreen.calendar" });
  let el: HTMLElement | null = screen.getByLabelText("scheduleScreen.prev");
  while (el && !el.contains(grid)) el = el.parentElement;
  if (!el) throw new Error("the narrow layout did not render");
  return el;
}

/**
 * The date row: the lowest element holding the back stepper and "today" —
 * the two ends of the row, with the month heading and the forward stepper
 * between them.
 */
function dateRow(): HTMLElement {
  const today = screen.getByText("scheduleScreen.today");
  let el: HTMLElement | null = screen.getByLabelText("scheduleScreen.prev");
  while (el && !el.contains(today)) el = el.parentElement;
  if (!el) throw new Error("the date row did not render");
  return el;
}

beforeEach(() => {
  resetHarness();
});

describe("narrow Schedule add affordance (#1034 / #2990)", () => {
  it("has one create control, the side column's", () => {
    // A FAB, or the day row's old pill, coming back would be a second one.
    mountNarrow();
    const creators = screen
      .getAllByRole("button")
      .filter((b) => /add/i.test(b.textContent ?? ""));
    expect(creators).toHaveLength(1);
    expect(creators[0].textContent).toContain(ADD);
    expect(screen.queryByText("scheduleScreen.addCta")).toBeNull();
  });

  it("opens the creation panel from it", () => {
    mountNarrow();
    const add = screen.getByRole("button", { name: ADD });
    expect(harness.props.overlays?.create.panel).toBeNull();
    act(() => {
      fireEvent.click(add);
    });
    expect(harness.props.overlays?.create.panel).not.toBeNull();
  });

  it("puts it at the top of the side column, above the day's list", () => {
    mountNarrow();
    const add = screen.getByRole("button", { name: ADD });
    expect(add.closest("[data-schedule-filter-stack]")).not.toBeNull();
    // The caption is the picked day on narrow (#1148) — today, on mount.
    const caption = screen.getByText(/26/, { selector: "p" });
    expect(
      add.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("drops the clearance the FAB needed", () => {
    // pb-24 (96px) existed so the FAB could not cover the last agenda row.
    // With the FAB gone it is just a blank strip under the list.
    const { container } = mountNarrow();
    expect(container.querySelector(".pb-24")).toBeNull();
  });

  it("keeps the add button out of the grid's layout", () => {
    // #1148 removed narrow's day list from the main area. An add appearing in
    // the layout would mean the list came back with it, or that a second
    // create route was added where the ruling put none.
    mountNarrow();
    const add = screen.getByRole("button", { name: ADD });
    expect(narrowLayoutRoot().contains(add)).toBe(false);
  });
});

describe("narrow Schedule hamburger (#1033) — the date row", () => {
  it("no longer draws its own toggle in the date row", () => {
    // The row holds the three steppers and the tag filter (#2079) and
    // nothing else. A drawer toggle put back into it — from either file — is
    // one more control, and it is also the only thing in the row that would
    // carry `aria-expanded` (the filter is a toggle by `aria-pressed`).
    mountNarrow();
    const row = dateRow();
    const names = Array.from(row.querySelectorAll("button"))
      .map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "")
      .sort();
    expect(names).toEqual(
      [
        "scheduleScreen.next",
        "scheduleScreen.openFilter",
        "scheduleScreen.prev",
        "scheduleScreen.today",
      ].sort(),
    );
    expect(row.querySelector("[aria-expanded]")).toBeNull();
  });

  it("took the hand-rolled copy with it", () => {
    // These two catalog keys had exactly one call site, in the date row. The
    // translation echoes its key, so a control labelled with either one
    // would be findable by that key anywhere on the narrow screen.
    const { container } = mountNarrow();
    expect(
      screen.queryByLabelText(/scheduleScreen\.(open|close)Menu/),
    ).toBeNull();
    expect(container.textContent).not.toMatch(
      /scheduleScreen\.(open|close)Menu/,
    );
  });
});
