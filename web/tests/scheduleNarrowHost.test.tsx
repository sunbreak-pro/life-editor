import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  RightSidebarProvider,
  useRightSidebarOptional,
  useTagGroupContext,
  type ScheduleItem,
  type WikiTagAssignmentUnified,
  type WikiTagUnified,
} from "@life-editor/shared";
import { CalendarTab } from "../src/schedule/CalendarTab";
import { stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #1034 / #1148 / #2990 — narrow Schedule creates events from the side
 * column's 「予定を追加」, not from a floating "+".
 *
 * #1148 put narrow's create pill on the day list's heading row; #2990 moved
 * the add to the side column for both widths and took that pill away, so the
 * drawer has one create control and it is the column's. #3214 pinned it to the
 * drawer's bottom edge.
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
 *
 * The overlay host is the real one too, recorded on the way (#3214): a press
 * on the filter screen has to be seen moving the month and the list behind it,
 * and the props alone cannot say that.
 */

const { load, WORK, GROUP } = vi.hoisted(() => ({
  load: async (key: keyof typeof import("./helpers/calendarTabHarness").modules) =>
    (await import("./helpers/calendarTabHarness")).modules[key],
  WORK: "tag-work",
  GROUP: "group-1",
}));
vi.mock("@life-editor/shared", async (orig) => {
  const shared = (await import("./helpers/calendarTabHarness")).mockShared(
    await orig<typeof import("@life-editor/shared")>(),
  );
  const at = "2026-09-01T00:00:00.000Z";
  const tag = (id: string, name: string): WikiTagUnified => ({
    id,
    name,
    color: null,
    icon: null,
    createdAt: at,
    updatedAt: at,
    isDeleted: false,
    deletedAt: null,
  });
  const onDentist: Partial<WikiTagAssignmentUnified> = {
    id: "assignment-1",
    itemId: "event-1",
    tagId: WORK,
    createdAt: at,
    updatedAt: at,
    isDeleted: false,
  };
  Object.assign(shared.useWikiTagsUnifiedContext(), {
    allTags: [tag(WORK, "Work"), tag("tag-home", "Home")],
    allAssignments: [onDentist],
  });
  Object.assign(shared.useTagGroupContext(), {
    tagGroups: [{ id: GROUP, name: "Weekdays", tagIds: [WORK] }],
  });
  return shared;
});
vi.mock("../src/schedule/useScheduleMutations", () => load("mutations"));
vi.mock("../src/schedule/useVisibleRangeItems", () => load("range"));
vi.mock("../src/schedule/useTodoLinking", () => load("todoLinking"));
vi.mock("../src/schedule/useCreatePanelNotes", () => load("panelNotes"));
vi.mock("../src/schedule/ScheduleOverlayHost", async (orig) => {
  const { harness: record } = await import("./helpers/calendarTabHarness");
  const { ScheduleOverlayHost: Real } =
    await orig<typeof import("../src/schedule/ScheduleOverlayHost")>();
  return {
    ScheduleOverlayHost: (props: ComponentProps<typeof Real>) => {
      record.props.overlays = props;
      return <Real {...props} />;
    },
  };
});
// The todo detail loads its goal links through the sync Context, which this
// harness has no stand-in for. Nothing here opens a todo.
vi.mock("../src/schedule/ScheduleTodoDetail", () => ({
  ScheduleTodoDetail: () => null,
}));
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
 * Says whether the shell's drawer is open, and opens or closes it. The real
 * Provider is mounted (only its portal is stubbed, by the harness), so this
 * reads the same `isOpen` the shell's MobileDrawer does.
 */
function DrawerProbe() {
  const sidebar = useRightSidebarOptional();
  return (
    <>
      <output data-testid="drawer">{sidebar?.isOpen ? "open" : "closed"}</output>
      <button type="button" onClick={() => sidebar?.open()}>
        probe-open
      </button>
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

/** The filter screen, or null while it is closed. */
const filterScreen = () =>
  screen.queryByRole("dialog", { name: "scheduleScreen.filterTitle" });

/** Opens the filter screen from the month header and hands back its queries. */
function openFilterScreen() {
  fireEvent.click(filterButton());
  const dialog = filterScreen();
  if (!dialog) throw new Error("the filter screen did not open");
  return within(dialog);
}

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

  it("puts it at the end of the side column, below the day's list (#3214)", () => {
    mountNarrow();
    const add = screen.getByRole("button", { name: ADD });
    expect(add.closest("[data-schedule-add-bar]")).not.toBeNull();
    expect(
      add.compareDocumentPosition(screen.getByRole("tabpanel")) &
        Node.DOCUMENT_POSITION_PRECEDING,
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
    // and nothing else. The filter opens a screen, but it is not a hamburger:
    // it only opens, and it says what is filtered. A drawer toggle put back into the row — from either file — is one more control,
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
 * #3041 / #3214 — the header's filter button opens the filter screen straight
 * away, without the drawer in between, and its badge counts every filter that
 * is on.
 *
 * The count used to be the tags alone. #2990 made a shortcut or a link set the
 * kind to Todo and open the drawer; closing it then left a month with no
 * events and nothing lit to say why. That is the scenario the last case
 * replays.
 */
describe("narrow Schedule filter button (#3041)", () => {
  it("opens the filter screen, and leaves the drawer closed", () => {
    mountNarrow();
    expect(filterScreen()).toBeNull();
    openFilterScreen();
    expect(filterScreen()).not.toBeNull();
    expect(drawerState()).toBe("closed");
  });

  it("opens the same screen as the drawer's row", () => {
    mountNarrow();
    fireEvent.click(
      screen.getByRole("button", { name: "scheduleScreen.filterRowName" }),
    );
    expect(filterScreen()).not.toBeNull();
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
      fireEvent.click(screen.getByRole("button", { name: "probe-open" }));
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

  it("counts the kind, hidden holidays, hidden repeats and tags together", () => {
    mountNarrow();
    const on = openFilterScreen();
    fireEvent.click(on.getByRole("tab", { name: "scheduleScreen.kindEvents" }));
    fireEvent.click(on.getByRole("checkbox", { name: /filterStackHolidays/ }));
    fireEvent.click(on.getByRole("checkbox", { name: /filterStackRepeats/ }));
    fireEvent.click(on.getByRole("checkbox", { name: /Work/ }));
    expect(
      filterButton().querySelector("[data-filter-count]")?.textContent,
    ).toBe("4");
    // The drawer's row wears the same number.
    expect(
      document.querySelector("[data-filter-row-count]")?.textContent,
    ).toBe("4");
    // 「すべて表示」 puts them all back, and both go plain again.
    fireEvent.click(
      on.getByRole("button", { name: "scheduleScreen.groupFilterShow" }),
    );
    expect(filterButton().getAttribute("aria-label")).toBe(FILTER);
    expect(document.querySelector("[data-filter-row-count]")).toBeNull();
  });
});

/*
 * #3214 — a press on the filter screen is not a draft: the month and the day's
 * list behind it change at once. The group writes are the ones the tag panel
 * always made; what is pinned is that the new screen still reaches them.
 */
describe("the filter screen (#3214)", () => {
  /** Made by a repeat, and carrying no tag, unlike EVENT. */
  const REPEAT: ScheduleItem = {
    ...EVENT,
    id: "event-2",
    title: "Standup",
    startTime: "09:00",
    endTime: "09:15",
    routineId: "routine-1",
  };

  beforeEach(() => {
    Object.assign(harness.range, { rangeItems: [EVENT, REPEAT] });
    const { createTagGroup, updateTagGroup, deleteTagGroup } = groupWrites();
    for (const write of [createTagGroup, updateTagGroup, deleteTagGroup]) {
      vi.mocked(write).mockClear();
    }
  });

  /** The harness's stand-in for the Context: one object, with a spy a write. */
  function groupWrites() {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- a plain function here: the harness replaces the hook
    return useTagGroupContext();
  }

  /** What the month and the list behind the screen both show of `title`. */
  function shownIn(title: string): { month: boolean; list: boolean } {
    const month = screen.getByRole("grid", {
      name: "scheduleScreen.calendar",
      hidden: true,
    });
    const list = screen.getByRole("tabpanel", { hidden: true });
    return {
      month: within(month).queryAllByText(title).length > 0,
      list: within(list).queryAllByText(title).length > 0,
    };
  }

  const BOTH = { month: true, list: true };
  const NEITHER = { month: false, list: false };

  it("moves the month and the list with the kind", () => {
    mountNarrow();
    const on = openFilterScreen();
    expect(shownIn("Dentist")).toEqual(BOTH);
    fireEvent.click(on.getByRole("tab", { name: "scheduleScreen.kindTodos" }));
    expect(shownIn("Dentist")).toEqual(NEITHER);
    fireEvent.click(on.getByRole("tab", { name: "scheduleScreen.kindEvents" }));
    expect(shownIn("Dentist")).toEqual(BOTH);
  });

  it("moves the month and the list with the repeats", () => {
    mountNarrow();
    const on = openFilterScreen();
    const repeats = on.getByRole("checkbox", { name: /filterStackRepeats/ });
    expect(shownIn("Standup")).toEqual(BOTH);
    fireEvent.click(repeats);
    expect(repeats.getAttribute("aria-checked")).toBe("false");
    expect(shownIn("Standup")).toEqual(NEITHER);
    expect(shownIn("Dentist")).toEqual(BOTH);
    fireEvent.click(repeats);
    expect(shownIn("Standup")).toEqual(BOTH);
  });

  it("moves the month and the list with a tag", () => {
    mountNarrow();
    const on = openFilterScreen();
    fireEvent.click(on.getByRole("checkbox", { name: /Work/ }));
    expect(shownIn("Dentist")).toEqual(BOTH);
    expect(shownIn("Standup")).toEqual(NEITHER);
    fireEvent.click(on.getByRole("checkbox", { name: /Work/ }));
    expect(shownIn("Standup")).toEqual(BOTH);
  });

  it("moves the month with the holidays, which the list never carries", () => {
    // Picked on the holiday itself, so an empty list is not the wrong day's.
    Object.assign(harness.scheduleItems, { date: "2026-09-22" });
    mountNarrow();
    const on = openFilterScreen();
    const holidays = on.getByRole("checkbox", { name: /filterStackHolidays/ });
    const MONTH_ONLY = { month: true, list: false };
    expect(shownIn("国民の休日")).toEqual(MONTH_ONLY);
    fireEvent.click(holidays);
    expect(shownIn("国民の休日")).toEqual(NEITHER);
    fireEvent.click(holidays);
    expect(shownIn("国民の休日")).toEqual(MONTH_ONLY);
  });

  it("saves, edits and deletes a group with the writers it always used", () => {
    mountNarrow();
    const on = openFilterScreen();
    const writes = groupWrites();

    // Home alone, which no saved group stands for.
    fireEvent.click(on.getByRole("checkbox", { name: /Home/ }));
    fireEvent.click(
      on.getByRole("button", { name: "scheduleScreen.filterGroupSaveCurrent" }),
    );
    fireEvent.change(
      on.getByRole("textbox", {
        name: "scheduleScreen.filterGroupNamePlaceholder",
      }),
      { target: { value: "Weekend" } },
    );
    fireEvent.click(
      on.getByRole("button", { name: "scheduleScreen.filterGroupSave" }),
    );
    expect(writes.createTagGroup).toHaveBeenCalledExactlyOnceWith("Weekend", [
      "tag-home",
    ]);

    fireEvent.click(
      on.getByRole("button", { name: "scheduleScreen.filterGroupEdit" }),
    );
    fireEvent.change(
      on.getByRole("textbox", { name: "scheduleScreen.filterGroupRename" }),
      { target: { value: "Office days" } },
    );
    fireEvent.click(
      on.getByRole("button", { name: "scheduleScreen.filterGroupEditTagsSave" }),
    );
    expect(writes.updateTagGroup).toHaveBeenCalledExactlyOnceWith(GROUP, {
      name: "Office days",
    });

    fireEvent.click(
      on.getByRole("button", { name: "scheduleScreen.filterGroupDelete" }),
    );
    expect(writes.deleteTagGroup).toHaveBeenCalledExactlyOnceWith(GROUP);
  });

  it("names the group on the row while its tags are the ones picked", () => {
    mountNarrow();
    const on = openFilterScreen();
    fireEvent.click(on.getByRole("button", { name: /Weekdays/ }));
    const summary = document.querySelector("[data-filter-summary]");
    expect(summary?.textContent).toBe("scheduleScreen.filterSummaryGroup");
    // Home as well, and it is no longer that group.
    fireEvent.click(on.getByRole("checkbox", { name: /Home/ }));
    expect(summary?.textContent).toBe("scheduleScreen.filterSummaryTags");
  });

  it("stays open when the drawer under it closes, with the filters kept", () => {
    mountNarrow();
    fireEvent.click(screen.getByRole("button", { name: "probe-open" }));
    fireEvent.click(
      screen.getByRole("button", { name: "scheduleScreen.filterRowName" }),
    );
    const on = within(filterScreen()!);
    fireEvent.click(on.getByRole("tab", { name: "scheduleScreen.kindTodos" }));
    fireEvent.click(
      screen.getByRole("button", { name: "probe-close", hidden: true }),
    );
    expect(drawerState()).toBe("closed");
    expect(filterScreen()).not.toBeNull();
    expect(shownIn("Dentist")).toEqual(NEITHER);
  });

  it("goes with the Calendar when it leaves the page", () => {
    const { unmount } = mountNarrow();
    openFilterScreen();
    unmount();
    expect(filterScreen()).toBeNull();
    // A fresh visit does not come back with it open.
    mountNarrow();
    expect(filterScreen()).toBeNull();
  });

  it("opens from the toolbar on Desktop, under the same name", () => {
    render(<CalendarTab dataService={stubDataService()} />);
    fireEvent.click(filterButton());
    const dialog = filterScreen()!;
    expect(dialog.style.maxWidth).toBe("30rem");
    within(dialog).getByRole("tablist", {
      name: "scheduleScreen.kindTabsLabel",
    });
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
