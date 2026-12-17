import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  RightSidebarProvider,
  useRightSidebarOptional,
  type ScheduleItem,
} from "@life-editor/shared";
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
// #3013: 「タグの色を変える」 in the event editor; the colour choice itself is
// on the (stubbed) tag chips.
vi.mock("../src/wikitag/TagColorControls", () => ({
  TagColorEditButton: () => null,
}));

const ADD = "scheduleScreen.addEvent";
const FILTER = "scheduleScreen.narrowFilter";
const FILTER_ON = "scheduleScreen.narrowFilterActive";

/**
 * Says whether the shell's drawer is open, and closes it on demand. The real
 * Provider is mounted (only its portal is stubbed, by the harness), so this
 * reads the same `isOpen` the shell's MobileDrawer does.
 */
function DrawerProbe() {
  const sidebar = useRightSidebarOptional();
  return (
    <>
      <output data-testid="drawer">{sidebar?.isOpen ? "open" : "closed"}</output>
      <button type="button" onClick={() => sidebar?.close()}>
        probe-close
      </button>
    </>
  );
}

function mountNarrow() {
  harness.isWide = false;
  return render(
    <RightSidebarProvider>
      <CalendarTab dataService={stubDataService()} />
      <DrawerProbe />
    </RightSidebarProvider>,
  );
}

const drawerState = () => screen.getByTestId("drawer").textContent;

/** The month header's filter button, whichever name it carries. */
const filterButton = () =>
  screen.getByRole("button", { name: new RegExp(`^${FILTER}`) });

/** A plain event on the day narrow opens on (the harness's today). */
const EVENT: ScheduleItem = {
  id: "event-1",
  date: "2026-09-26",
  title: "Dentist",
  startTime: "10:00",
  endTime: "11:00",
  completed: false,
  completedAt: null,
  routineId: null,
  templateId: null,
  memo: null,
  noteId: null,
  content: null,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
};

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
  // Hidden holidays are a stored pref (#1802); one case turns them off.
  localStorage.clear();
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
    // The row holds the three steppers and the filter button (#2079 / #3041)
    // and nothing else. The filter opens the drawer since #3041, but it is
    // not a hamburger: it only opens, and it says what is filtered. A drawer
    // toggle put back into the row — from either file — is one more control,
    // and it is also the only thing in the row that would carry
    // `aria-expanded` (the filter says its state by its name alone, #3054).
    mountNarrow();
    const row = dateRow();
    const names = Array.from(row.querySelectorAll("button"))
      .map((b) => b.getAttribute("aria-label") ?? b.textContent ?? "")
      .sort();
    expect(names).toEqual(
      [
        "scheduleScreen.next",
        FILTER,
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

/*
 * #3041 — the header's filter button opens the drawer, where every filter
 * lives, and its badge counts every filter that is on. The tag dialog stays,
 * one step further in, behind the drawer's 「タグで絞り込む」.
 *
 * The count used to be the tags alone. #2990 made a shortcut or a link set the
 * kind to Todo and open the drawer; closing it then left a month with no
 * events and nothing lit to say why. That is the scenario the last case
 * replays.
 */
describe("narrow Schedule filter button (#3041)", () => {
  it("opens the drawer, not the tag dialog", () => {
    mountNarrow();
    expect(drawerState()).toBe("closed");
    act(() => {
      fireEvent.click(filterButton());
    });
    expect(drawerState()).toBe("open");
    expect(harness.props.overlays?.tagFilter.open).toBe(false);
  });

  it("leaves the tag dialog to the drawer's 「タグで絞り込む」", () => {
    mountNarrow();
    act(() => {
      fireEvent.click(filterButton());
    });
    const stack = document.querySelector(
      "[data-schedule-filter-stack]",
    ) as HTMLElement;
    act(() => {
      fireEvent.click(
        within(stack).getByRole("button", { name: "scheduleScreen.openFilter" }),
      );
    });
    expect(harness.props.overlays?.tagFilter.open).toBe(true);
  });

  it("is plain with nothing filtered", () => {
    mountNarrow();
    const btn = filterButton();
    expect(btn.getAttribute("aria-label")).toBe(FILTER);
    expect(btn.hasAttribute("aria-pressed")).toBe(false);
    expect(btn.querySelector("[data-filter-count]")).toBeNull();
  });

  it("lights up for a kind left on Todo after the drawer closes", () => {
    mountNarrow();
    act(() => {
      fireEvent.click(filterButton());
    });
    act(() => {
      fireEvent.click(screen.getByRole("tab", { name: "scheduleScreen.kindTodos" }));
    });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "probe-close" }));
    });
    expect(drawerState()).toBe("closed");
    const btn = filterButton();
    expect(btn.getAttribute("aria-label")).toBe(FILTER_ON);
    expect(btn.hasAttribute("aria-pressed")).toBe(false);
    expect(btn.querySelector("[data-filter-count]")?.textContent).toBe("1");
  });

  it("counts the kind, hidden holidays and hidden repeats together", () => {
    mountNarrow();
    act(() => {
      fireEvent.click(
        screen.getByRole("tab", { name: "scheduleScreen.kindEvents" }),
      );
    });
    act(() => {
      fireEvent.click(
        screen.getByRole("checkbox", { name: /filterStackHolidays/ }),
      );
    });
    act(() => {
      fireEvent.click(
        screen.getByRole("checkbox", { name: /filterStackRepeats/ }),
      );
    });
    expect(
      filterButton().querySelector("[data-filter-count]")?.textContent,
    ).toBe("3");
    // 「すべて表示」 puts them all back, and the button goes plain again.
    act(() => {
      fireEvent.click(
        screen.getByRole("button", { name: "scheduleScreen.groupFilterShow" }),
      );
    });
    expect(filterButton().getAttribute("aria-label")).toBe(FILTER);
  });
});

/*
 * #3007, narrow half — the kind tabs sit right above the drawer's day list,
 * and a press narrows the list and the month together.
 */
describe("narrow Schedule kind tabs (#3007)", () => {
  beforeEach(() => {
    Object.assign(harness.range, { rangeItems: [EVENT] });
  });

  const month = () =>
    screen.getByRole("grid", { name: "scheduleScreen.calendar" });
  const list = () => screen.getByRole("tabpanel");

  it("sit right above the day's list", () => {
    mountNarrow();
    const tablist = screen.getByRole("tablist", {
      name: "scheduleScreen.kindTabsLabel",
    });
    const panel = list();
    expect(
      tablist.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Nothing between them: the panel is the tabs' next sibling.
    expect(tablist.nextElementSibling).toBe(panel);
  });

  it("narrow the list and the month together", () => {
    mountNarrow();
    expect(within(list()).queryAllByText("Dentist")).not.toHaveLength(0);
    expect(within(month()).queryAllByText("Dentist")).not.toHaveLength(0);

    act(() => {
      fireEvent.click(screen.getByRole("tab", { name: "scheduleScreen.kindTodos" }));
    });
    expect(within(list()).queryAllByText("Dentist")).toHaveLength(0);
    expect(within(month()).queryAllByText("Dentist")).toHaveLength(0);

    act(() => {
      fireEvent.click(
        screen.getByRole("tab", { name: "scheduleScreen.kindEvents" }),
      );
    });
    expect(within(list()).queryAllByText("Dentist")).not.toHaveLength(0);
    expect(within(month()).queryAllByText("Dentist")).not.toHaveLength(0);
  });
});
