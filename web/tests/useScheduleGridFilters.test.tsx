import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useState } from "react";
import type {
  ScheduleItem,
  TagGroupNode,
  TodoCalendarChip,
  WikiTagAssignmentUnified,
  WikiTagUnified,
} from "@life-editor/shared";
import { useScheduleGridFilters } from "../src/schedule/useScheduleGridFilters";
import type { UseScheduleGridFiltersArgs } from "../src/schedule/useScheduleGridFilters";

/*
 * #889 — the calendar's two filters and everything drawn from them, pulled out
 * of CalendarTab.
 *
 * Four rules live here, and not one of them is visible in the markup:
 *
 *   1. The lens runs AFTER the repeat filter, and the order decides the
 *      COUNTS. Run it over the unfiltered list and a row the repeat filter
 *      already took away is counted twice, so "N hidden" overshoots.
 *   2. The membership SET is the one application point, not each consumer.
 *      It was gated on `isWide` while the controls that turn the lens off were
 *      Desktop-only; #2079 gave narrow its own filter button, so the gate went
 *      and both widths narrow the same way.
 *   3. Turning the repeat filter ON drops a repeat-generated selection (#466).
 *   4. Narrowing the tag set past the selection drops it too (#468) — but
 *      CLEARING the lens keeps it, because clearing hides nothing.
 *   5. The lit chip is DERIVED from the tag set, never stored beside it
 *      (#1173), so the two cannot disagree after an untick.
 *
 * Rules 3 and 4 used to be two nearly-identical callbacks sitting 200 lines
 * from the filters they guard, which is how one gets updated without the
 * other. None of this was reachable from a test before: CalendarTab needs the
 * whole Provider stack plus real layout, and jsdom has neither.
 */

const STAMP = "2026-08-16T00:00:00.000Z";

function item(id: string, overrides: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id,
    date: "2026-08-16",
    title: id,
    startTime: "10:00",
    endTime: "11:00",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

function chip(
  id: string,
  overrides: Partial<TodoCalendarChip> = {},
): TodoCalendarChip {
  return {
    id,
    date: "2026-08-16",
    title: id,
    startTime: "13:00",
    endTime: "14:00",
    isAllDay: false,
    completed: false,
    ...overrides,
  };
}

const tag = (id: string): WikiTagUnified => ({
  id,
  name: id,
  color: null,
  icon: null,
  createdAt: STAMP,
  updatedAt: STAMP,
  isDeleted: false,
  deletedAt: null,
});

const group = (id: string, ...tagIds: string[]): TagGroupNode => ({
  id,
  name: id,
  tagIds,
  createdAt: STAMP,
  updatedAt: STAMP,
});

const assign = (itemId: string, tagId: string): WikiTagAssignmentUnified => ({
  id: `${tagId}:${itemId}`,
  itemId,
  tagId,
  // #1580 / migration 0030 — see wikiTagUnified.ts.
  createdAt: STAMP,
  isDisplayColor: false,
  updatedAt: STAMP,
  isDeleted: false,
  deletedAt: null,
});

function setup(overrides: Partial<UseScheduleGridFiltersArgs> = {}) {
  const setSelectedId = vi.fn((id: string | null) => void id);
  const setPopover = vi.fn((p: null) => void p);
  const args: UseScheduleGridFiltersArgs = {
    rangeItems: [],
    rangeTodoChips: [],
    tagGroups: [],
    allTags: [],
    allAssignments: [],
    // #1626: a window with no holiday in it (8/11 山の日 is just outside),
    // so every case below keeps counting exactly the rows it was written for.
    rangeStart: "2026-08-17",
    rangeEnd: "2026-08-23",
    holidayColor: "#e03e3e",
    // #1802: holiday visibility is a pref the host owns now, so the suite
    // stands in for it with real state. A vi.fn() setter would make
    // handleToggleHolidays look like a no-op and hide the wiring this file is
    // here to pin. `overrides.holidaysHidden` still chooses the start value.
    holidaysHidden: false,
    setHolidaysHidden: () => {},
    selected: null,
    setSelectedId,
    setPopover,
    ...overrides,
  };
  const hook = renderHook(
    (a: UseScheduleGridFiltersArgs) => {
      const [holidaysHidden, setLocal] = useState(a.holidaysHidden);
      // Both: the host's write (so a case can watch WHICH function the toggle
      // calls) and the value the next render reads back.
      const setHolidaysHidden = (v: boolean | ((prev: boolean) => boolean)) => {
        a.setHolidaysHidden(v);
        setLocal(v);
      };
      return useScheduleGridFilters({
        ...a,
        holidaysHidden,
        setHolidaysHidden,
      });
    },
    { initialProps: args },
  );
  return { hook, args, setSelectedId, setPopover };
}

describe("useScheduleGridFilters — rule 1: the counts do not double-count", () => {
  /*
   * One row that BOTH filters would hide: it is repeat-generated AND carries
   * none of the lens's tags. Run the lens over the unfiltered list and it is
   * counted
   * once by each, so the two "N hidden" lines together claim more rows than
   * the grid is actually missing.
   */
  it("does not count a row the repeat filter already took away", () => {
    const rangeItems = [
      item("manual-tagged"),
      item("from-repeat", { routineId: "routine-1" }),
    ];
    const { hook } = setup({
      rangeItems,
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("manual-tagged", "tag-1")],
    });

    // Both filters on: the repeat row is gone via the repeat filter, and the
    // lens must not report it a second time.
    act(() => hook.result.current.handleToggleRepeats());
    act(() => hook.result.current.handleSelectGroup("group-1"));

    expect(hook.result.current.hiddenRepeats).toBe(1);
    expect(hook.result.current.hiddenByTags).toBe(0);
    // And the one row both filters left alone is what the grid draws.
    expect(hook.result.current.monthItems.map((i) => i.id)).toEqual([
      "manual-tagged",
    ]);
  });

  it("counts a lens-only exclusion normally", () => {
    const { hook } = setup({
      rangeItems: [item("tagged"), item("untagged")],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("tagged", "tag-1")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.hiddenByTags).toBe(1);
    expect(hook.result.current.hiddenRepeats).toBe(0);
  });

  // The chip count comes out of the same call the grid uses, so a chip can
  // never promise a number the grid then contradicts — todo chips included.
  it("counts todo chips in the chip row, like the grid does", () => {
    const { hook } = setup({
      rangeItems: [item("tagged-event")],
      rangeTodoChips: [chip("task-1"), chip("task-2")],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [
        assign("tagged-event", "tag-1"),
        assign("task-1", "tag-1"),
      ],
    });
    expect(hook.result.current.groupChips).toEqual([
      { id: "group-1", label: "group-1", count: 2 },
    ]);
  });
});

describe("useScheduleGridFilters — rule 2: one membership set for every layer", () => {
  /*
   * #2079: narrow has its own filter button now, so the lens applies on every
   * width. It used to be ignored below 768px because nothing on a phone could
   * clear it — that test pinned the old gate and was rewritten with it.
   */
  it("narrows the month, todo chips included, through one set", () => {
    const { hook } = setup({
      rangeItems: [item("tagged"), item("untagged")],
      rangeTodoChips: [chip("task-1")],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("tagged", "tag-1")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    // The untagged event and the untagged todo chip both go.
    expect(hook.result.current.hiddenByTags).toBe(2);
    expect(hook.result.current.monthItems.map((i) => i.id).sort()).toEqual([
      "tagged",
    ]);
  });

  /*
   * Resolving through the ACTIVE tag list is what makes a tag deleted
   * mid-session degrade to "no filter" rather than an empty grid with no lit
   * chip to turn off. A group left with no live tag is not offered at all.
   */
  it("degrades to no filter when the group's tags are gone", () => {
    const { hook } = setup({
      rangeItems: [item("a"), item("b")],
      tagGroups: [group("group-1", "tag-gone")],
      allTags: [],
      allAssignments: [],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.activeGroupId).toBeNull();
    expect(hook.result.current.hiddenByTags).toBe(0);
    expect(hook.result.current.groupChips).toEqual([]);
  });
});

describe("useScheduleGridFilters — rules 3 and 4: the selection guards", () => {
  it("drops a repeat-generated selection when the repeat filter goes on (#466)", () => {
    const occurrence = item("occ", { routineId: "routine-1" });
    const { hook, setSelectedId, setPopover } = setup({
      rangeItems: [occurrence],
      selected: occurrence,
    });
    act(() => hook.result.current.handleToggleRepeats());
    expect(setSelectedId).toHaveBeenCalledWith(null);
    expect(setPopover).toHaveBeenCalledWith(null);
  });

  it("keeps a manual selection — the filter was never hiding it", () => {
    const manual = item("manual");
    const { hook, setSelectedId } = setup({
      rangeItems: [manual],
      selected: manual,
    });
    act(() => hook.result.current.handleToggleRepeats());
    expect(setSelectedId).not.toHaveBeenCalled();
  });

  it("keeps the selection when the filter goes back OFF", () => {
    const occurrence = item("occ", { routineId: "routine-1" });
    const { hook, setSelectedId } = setup({
      rangeItems: [occurrence],
      selected: occurrence,
    });
    act(() => hook.result.current.handleToggleRepeats());
    setSelectedId.mockClear();
    act(() => hook.result.current.handleToggleRepeats());
    expect(setSelectedId).not.toHaveBeenCalled();
  });

  it("drops a selection the picked group excludes (#468)", () => {
    const outsider = item("outsider");
    const { hook, setSelectedId, setPopover } = setup({
      rangeItems: [item("tagged"), outsider],
      selected: outsider,
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("tagged", "tag-1")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(setSelectedId).toHaveBeenCalledWith(null);
    expect(setPopover).toHaveBeenCalledWith(null);
  });

  /*
   * Routine inheritance: an occurrence stays selected when its SERIES carries
   * the tag. Tags hang off the routine, not off the generated rows (#468) —
   * testing only the row's own id would drop every occurrence on every pick.
   */
  it("keeps an occurrence whose SERIES carries the tag", () => {
    const occurrence = item("occ", { routineId: "routine-1" });
    const { hook, setSelectedId } = setup({
      rangeItems: [occurrence],
      selected: occurrence,
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("routine-1", "tag-1")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(setSelectedId).not.toHaveBeenCalled();
  });

  /*
   * The guard is `next.length === 0`, shared by every route that changes the
   * tag set: a chip cleared, the last checkbox unticked, "show all". An empty
   * lens hides nothing, so there is no selection to protect from it. This case
   * pins the OUTCOME rather than the guard.
   */
  it("keeps the selection when the lens is CLEARED — clearing hides nothing", () => {
    const outsider = item("outsider");
    const { hook, setSelectedId } = setup({
      rangeItems: [outsider],
      selected: outsider,
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    setSelectedId.mockClear();
    act(() => hook.result.current.handleSelectGroup(null));
    expect(setSelectedId).not.toHaveBeenCalled();
  });
});

describe("useScheduleGridFilters — the two ways filters get cleared", () => {
  /*
   * #520: being TAKEN to a row drops BOTH filters. Either one alone reproduces
   * the whole bug — the day changes with nothing on it.
   */
  it("revealOnGrid drops both", () => {
    const { hook } = setup({
      rangeItems: [item("manual"), item("occ", { routineId: "r" })],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [],
    });
    act(() => {
      hook.result.current.handleToggleRepeats();
      hook.result.current.handleSelectGroup("group-1");
    });
    act(() => hook.result.current.revealOnGrid());
    expect(hook.result.current.repeatsHidden).toBe(false);
    expect(hook.result.current.activeGroupId).toBeNull();
    expect(hook.result.current.hiddenRepeats).toBe(0);
  });

  /*
   * #506: creation clears the LENS only. A new manual event is not
   * repeat-generated, so that filter was never hiding it — and dropping it too
   * would undo a setting the user did not ask about.
   */
  it("clearTagLens leaves the repeat filter alone", () => {
    const { hook } = setup({
      rangeItems: [item("occ", { routineId: "r" })],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [],
    });
    act(() => {
      hook.result.current.handleToggleRepeats();
      hook.result.current.handleSelectGroup("group-1");
    });
    act(() => hook.result.current.clearTagLens());
    expect(hook.result.current.activeGroupId).toBeNull();
    expect(hook.result.current.repeatsHidden).toBe(true);
  });
});

describe("useScheduleGridFilters — what each surface draws", () => {
  it("puts a day's rows through the grid's filters (#2990)", () => {
    // The side column's list — today's on Desktop, the picked day's on
    // narrow — hides what the calendar hides.
    const day = [item("manual"), item("from-repeat", { routineId: "r" })];
    const chips = [chip("task-1")];
    const { hook } = setup({ rangeItems: day, rangeTodoChips: chips });

    act(() => hook.result.current.handleToggleRepeats());
    const shown = hook.result.current.filterDayRows(day, chips);
    expect(shown.items.map((i) => i.id)).toEqual(["manual"]);
    expect(shown.todoChips.map((c) => c.id)).toEqual(["task-1"]);
  });

  it("hands a day's rows back untouched with nothing filtering", () => {
    // Same arrays, so a memo downstream keeps its result.
    const day = [item("manual")];
    const chips = [chip("task-1")];
    const { hook } = setup({ rangeItems: day, rangeTodoChips: chips });
    const shown = hook.result.current.filterDayRows(day, chips);
    expect(shown.items).toBe(day);
    expect(shown.todoChips).toBe(chips);
  });

  it("merges events and todo chips into both grids", () => {
    const { hook } = setup({
      rangeItems: [item("event-1")],
      rangeTodoChips: [chip("task-1")],
    });
    expect(hook.result.current.gridItems).toHaveLength(2);
    expect(hook.result.current.monthItems).toHaveLength(2);
  });

  it("counts an event of several days once, however many days it draws (#3181)", () => {
    const trip = item("trip", {
      date: "2026-08-18",
      endDate: "2026-08-20",
      isAllDay: true,
      routineId: null,
    });
    const { hook } = setup({
      rangeItems: [trip],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
    });
    expect(hook.result.current.monthItems.map((r) => r.date)).toEqual([
      "2026-08-18",
      "2026-08-19",
      "2026-08-20",
    ]);

    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.monthItems).toEqual([]);
    expect(hook.result.current.hiddenByTags).toBe(1);
  });

  it("keeps drawing the days of the month being left (#3002)", () => {
    // Paging moves the window before the new rows land, and the old month is
    // on screen for the whole slide.
    const { hook } = setup({
      rangeStart: "2026-08-30",
      rangeEnd: "2026-10-03",
      rangeItems: [
        item("august", { date: "2026-08-05" }),
        item("august-trip", { date: "2026-08-10", endDate: "2026-08-11" }),
      ],
    });
    const drawn = hook.result.current.monthItems.filter(
      (r) => r.variant !== "holiday",
    );
    expect(drawn.map((r) => r.date)).toEqual([
      "2026-08-05",
      "2026-08-10",
      "2026-08-11",
    ]);
  });
});

describe("useScheduleGridFilters — rule 5: the many-tag lens (#1173)", () => {
  /*
   * The union is the whole reason the one-tag calendar became a many-tag
   * group. Ticking a second tag ADDS its rows; an intersection would make the
   * obvious act — "also show me home" — empty the grid, since almost nothing
   * carries two life tags at once.
   */
  it("unions the ticked tags rather than intersecting them", () => {
    const { hook } = setup({
      rangeItems: [item("work-row"), item("home-row"), item("untagged")],
      allTags: [tag("tag-work"), tag("tag-home")],
      allAssignments: [
        assign("work-row", "tag-work"),
        assign("home-row", "tag-home"),
      ],
    });

    act(() => hook.result.current.handleToggleTag("tag-work"));
    expect(hook.result.current.monthItems.map((i) => i.id)).toEqual([
      "work-row",
    ]);

    act(() => hook.result.current.handleToggleTag("tag-home"));
    expect(hook.result.current.monthItems.map((i) => i.id)).toEqual([
      "work-row",
      "home-row",
    ]);
    // Only the untagged row is missing, and the count says so.
    expect(hook.result.current.hiddenByTags).toBe(1);
  });

  it("unticking the last tag turns the lens off entirely", () => {
    const { hook } = setup({
      rangeItems: [item("work-row"), item("untagged")],
      allTags: [tag("tag-work")],
      allAssignments: [assign("work-row", "tag-work")],
    });
    act(() => hook.result.current.handleToggleTag("tag-work"));
    expect(hook.result.current.hiddenByTags).toBe(1);
    act(() => hook.result.current.handleToggleTag("tag-work"));
    // Not "a lens that owns nothing" — no lens at all.
    expect(hook.result.current.hiddenByTags).toBe(0);
    expect(hook.result.current.monthItems).toHaveLength(2);
    expect(hook.result.current.selectedTagIds).toEqual([]);
  });

  /*
   * Rule 5: `activeGroupId` is derived from the tick list, so reaching a
   * group's exact tag set BY HAND lights its chip, and unticking one tag of an
   * applied group puts it out again. Storing the id beside the ticks would let
   * the chip stay lit over a set that is no longer that group.
   */
  it("derives the lit chip from the ticks, in both directions", () => {
    const { hook } = setup({
      rangeItems: [item("work-row")],
      tagGroups: [group("group-1", "tag-work", "tag-home")],
      allTags: [tag("tag-work"), tag("tag-home")],
      allAssignments: [assign("work-row", "tag-work")],
    });

    // Reached by hand, in the other order: still this group.
    act(() => hook.result.current.handleToggleTag("tag-home"));
    act(() => hook.result.current.handleToggleTag("tag-work"));
    expect(hook.result.current.activeGroupId).toBe("group-1");

    // One tag off: no longer this group, but the grid stays narrowed.
    act(() => hook.result.current.handleToggleTag("tag-home"));
    expect(hook.result.current.activeGroupId).toBeNull();
    expect(hook.result.current.selectedTagIds).toEqual(["tag-work"]);
  });

  it("applying a group copies its tags into the tick list", () => {
    const { hook } = setup({
      rangeItems: [item("work-row")],
      tagGroups: [group("group-1", "tag-work", "tag-home")],
      allTags: [tag("tag-work"), tag("tag-home")],
      allAssignments: [assign("work-row", "tag-work")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.selectedTagIds).toEqual([
      "tag-work",
      "tag-home",
    ]);
    expect(hook.result.current.activeGroupId).toBe("group-1");
  });

  /*
   * A group holding a soft-deleted tag keeps its chip and stays applicable —
   * the dead id simply drops out of the union. Treating the group as broken
   * instead would take away a working filter over a tag the user still has.
   */
  it("drops only the dead tag from a partly-deleted group", () => {
    const { hook } = setup({
      rangeItems: [item("work-row"), item("untagged")],
      tagGroups: [group("group-1", "tag-work", "tag-gone")],
      allTags: [tag("tag-work")],
      allAssignments: [assign("work-row", "tag-work")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.selectedTagIds).toEqual(["tag-work"]);
    expect(hook.result.current.activeGroupId).toBe("group-1");
    expect(hook.result.current.groupChips).toEqual([
      { id: "group-1", label: "group-1", count: 1 },
    ]);
  });

  /*
   * The number next to a tag in the panel is what ticking it ALONE would
   * leave — the only reading that survives the union, where ticking a second
   * tag can only ever add rows.
   */
  it("counts each tag as if it were the only one ticked", () => {
    const { hook } = setup({
      rangeItems: [item("work-row"), item("home-row"), item("untagged")],
      rangeTodoChips: [chip("task-1")],
      allTags: [tag("tag-work"), tag("tag-home")],
      allAssignments: [
        assign("work-row", "tag-work"),
        assign("task-1", "tag-work"),
        assign("home-row", "tag-home"),
      ],
    });
    act(() => hook.result.current.handleToggleTag("tag-work"));
    // Unchanged by what is ticked: the count answers "what would this tag
    // show", not "what does the current lens show".
    expect(hook.result.current.tagCounts.get("tag-work")).toBe(2);
    expect(hook.result.current.tagCounts.get("tag-home")).toBe(1);
  });
});

/*
 * #1626 — holidays, the third thing the grid folds away.
 *
 * They come from neither of the two lists above: there is no row anywhere to
 * filter, so they are computed from the window's bounds and appended. That is
 * exactly what makes them easy to break — the other two filters must not see
 * them, and their own toggle must reach both grids at once.
 */
describe("useScheduleGridFilters — holidays (#1626)", () => {
  const SEPTEMBER = { rangeStart: "2026-09-01", rangeEnd: "2026-09-30" };

  it("draws the window's holidays on both grids, in the shared colour", () => {
    const { hook } = setup({ ...SEPTEMBER, holidayColor: "#123456" });
    const onMonth = hook.result.current.monthItems.filter(
      (i) => i.variant === "holiday",
    );
    const onWeek = hook.result.current.gridItems.filter(
      (i) => i.variant === "holiday",
    );
    expect(onMonth.map((i) => `${i.date} ${i.title}`)).toEqual([
      "2026-09-21 敬老の日",
      "2026-09-22 国民の休日",
      "2026-09-23 秋分の日",
    ]);
    // The same three on the week grid, all-day so they land in the lane.
    expect(onWeek.map((i) => i.date)).toEqual(onMonth.map((i) => i.date));
    expect(onWeek.every((i) => i.isAllDay)).toBe(true);
    // One colour for all of them — the Issue's rule, and the reason the
    // Settings card has a single swatch rather than one per holiday.
    expect(new Set(onMonth.map((i) => i.tagColor))).toEqual(
      new Set(["#123456"]),
    );
  });

  /*
   * #1802: the filter starts from a stored preference rather than from false.
   * The two filters beside it deliberately do not — the case after this one
   * keeps that difference visible.
   */
  it("starts hidden when the host arrives with the pref already set", () => {
    const { hook } = setup({ ...SEPTEMBER, holidaysHidden: true });
    expect(hook.result.current.holidaysHidden).toBe(true);
    expect(hook.result.current.hiddenHolidays).toBe(3);
    expect(
      hook.result.current.monthItems.filter((i) => i.variant === "holiday"),
    ).toHaveLength(0);
    // The other two are session filters and start off however the pref for
    // holidays was set.
    expect(hook.result.current.repeatsHidden).toBe(false);
    expect(hook.result.current.selectedTagIds).toEqual([]);
  });

  it("writes a toggle back through the host's setter", () => {
    // Not the stateful wrapper this time: the point is WHICH function the
    // toggle calls, which is what makes the value outlive the session.
    const setHolidaysHidden = vi.fn();
    const { hook } = setup({ ...SEPTEMBER, setHolidaysHidden });
    act(() => hook.result.current.handleToggleHolidays());
    expect(setHolidaysHidden).toHaveBeenCalledTimes(1);
    // An updater, not a bare value — two toggles in one tick must not collapse.
    const updater = setHolidaysHidden.mock.calls[0][0] as (
      p: boolean,
    ) => boolean;
    expect(typeof updater).toBe("function");
    expect(updater(false)).toBe(true);
    expect(updater(true)).toBe(false);
  });

  it("hides them on both grids, and says how many", () => {
    const { hook } = setup(SEPTEMBER);
    expect(hook.result.current.hiddenHolidays).toBe(0);

    act(() => hook.result.current.handleToggleHolidays());

    expect(hook.result.current.holidaysHidden).toBe(true);
    expect(hook.result.current.hiddenHolidays).toBe(3);
    expect(
      hook.result.current.monthItems.some((i) => i.variant === "holiday"),
    ).toBe(false);
    expect(
      hook.result.current.gridItems.some((i) => i.variant === "holiday"),
    ).toBe(false);

    act(() => hook.result.current.handleToggleHolidays());
    expect(
      hook.result.current.monthItems.filter((i) => i.variant === "holiday"),
    ).toHaveLength(3);
  });

  it("keeps holidays out of the other two filters' counts", () => {
    // A repeat-generated row with no tags, in a window that also holds three
    // holidays. Both existing counts are about ROWS, and a holiday is not one
    // — counting it here would make "N hidden" name days the user never had
    // anything on.
    const rangeItems = [
      item("occurrence", { date: "2026-09-21", routineId: "r1" }),
    ];
    const { hook } = setup({ ...SEPTEMBER, rangeItems });

    act(() => hook.result.current.handleToggleRepeats());
    act(() => hook.result.current.handleToggleHolidays());

    expect(hook.result.current.hiddenRepeats).toBe(1);
    expect(hook.result.current.hiddenHolidays).toBe(3);
    expect(hook.result.current.hiddenByTags).toBe(0);
    // The repeat filter took the only real row; the holiday filter took the
    // rest. Nothing is left, and nothing was counted twice.
    expect(hook.result.current.monthItems).toHaveLength(0);
  });

  it("puts the holiday ahead of the day's own rows", () => {
    // A Desktop month cell draws two chips and folds the rest into "他 N 件"
    // in the order it is handed them. Appended last, the holiday would be the
    // first thing hidden on a busy day — and it is context for the whole day
    // rather than one more thing on it.
    const rangeItems = [
      item("a", { date: "2026-09-21" }),
      item("b", { date: "2026-09-21" }),
    ];
    const { hook } = setup({ ...SEPTEMBER, rangeItems });
    const sameDay = hook.result.current.monthItems.filter(
      (i) => i.date === "2026-09-21",
    );
    expect(sameDay.map((i) => i.id)).toEqual(["holiday-2026-09-21", "a", "b"]);
  });

  it("leaves the side column's day list alone", () => {
    // `filterDayRows` feeds the list in the side column, and it is built from
    // schedule ROWS. A holiday has none, so it must not appear there at all.
    const { hook } = setup(SEPTEMBER);
    const shown = hook.result.current.filterDayRows([], []);
    expect(shown.items).toEqual([]);
    expect(shown.todoChips).toEqual([]);
  });

  it("counts the window's holidays beside 「祝日を表示」, hidden or not", () => {
    const { hook } = setup(SEPTEMBER);
    expect(hook.result.current.holidayCount).toBe(3);
    act(() => hook.result.current.handleToggleHolidays());
    expect(hook.result.current.holidayCount).toBe(3);
    expect(hook.result.current.hiddenHolidays).toBe(3);
  });
});

/*
 * #2142 — the filter panel's Release and its tag editor both come through
 * handleSelectGroup: null takes the group off, and fresh tag ids override the
 * group's stored ones for the render in which the edit has not landed yet.
 */
describe("useScheduleGridFilters — Release and an edited group (#2142)", () => {
  it("empties the tick list on null", () => {
    const { hook } = setup({
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.selectedTagIds).toEqual(["tag-1"]);
    act(() => hook.result.current.handleSelectGroup(null));
    expect(hook.result.current.selectedTagIds).toEqual([]);
  });

  it("applies the ids it is handed over the group's stored ones", () => {
    const { hook } = setup({
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1"), tag("tag-2")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    act(() =>
      hook.result.current.handleSelectGroup("group-1", ["tag-1", "tag-2"]),
    );
    expect(hook.result.current.selectedTagIds).toEqual(["tag-1", "tag-2"]);
  });
});

/*
 * #3007 / #2990 — the kind tabs すべて / 予定 / Todo. A third filter after the
 * other two, so its count is only what they left; it closes a bubble on any
 * change and drops a selection when events stop being drawn.
 */
describe("useScheduleGridFilters — the kind (#3007)", () => {
  it("keeps only events under 予定 and only todo chips under Todo", () => {
    const { hook } = setup({
      rangeItems: [item("event-1")],
      rangeTodoChips: [chip("task-1")],
    });

    act(() => hook.result.current.setKind("events"));
    expect(hook.result.current.gridRangeItems.map((i) => i.id)).toEqual([
      "event-1",
    ]);
    expect(hook.result.current.gridTodoChips).toEqual([]);
    expect(hook.result.current.hiddenByKind).toBe(1);

    act(() => hook.result.current.setKind("todos"));
    expect(hook.result.current.gridRangeItems).toEqual([]);
    expect(hook.result.current.gridTodoChips.map((c) => c.id)).toEqual([
      "task-1",
    ]);
    expect(hook.result.current.hiddenByKind).toBe(1);
  });

  it("does not count a row a filter before it already took away", () => {
    const { hook } = setup({
      rangeItems: [item("manual"), item("from-repeat", { routineId: "r" })],
      rangeTodoChips: [chip("task-1")],
    });
    act(() => hook.result.current.handleToggleRepeats());
    act(() => hook.result.current.setKind("todos"));
    // The repeat row went with the repeat filter; the kind took only "manual".
    expect(hook.result.current.hiddenRepeats).toBe(1);
    expect(hook.result.current.hiddenByKind).toBe(1);
    expect(hook.result.current.hiddenTotal).toBe(2);
  });

  it("counts a group chip as what it leaves under the kind", () => {
    const { hook } = setup({
      rangeItems: [item("event-1")],
      rangeTodoChips: [chip("task-1")],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("event-1", "tag-1"), assign("task-1", "tag-1")],
    });
    expect(hook.result.current.groupChips[0].count).toBe(2);
    act(() => hook.result.current.setKind("events"));
    expect(hook.result.current.groupChips[0].count).toBe(1);
    expect(hook.result.current.tagCounts.get("tag-1")).toBe(1);
  });

  it("closes the bubble on any change and drops a selection under Todo", () => {
    const { hook, setSelectedId, setPopover } = setup({
      rangeItems: [item("event-1")],
      selected: item("event-1"),
    });
    act(() => hook.result.current.setKind("events"));
    expect(setPopover).toHaveBeenCalledWith(null);
    expect(setSelectedId).not.toHaveBeenCalled();

    act(() => hook.result.current.setKind("todos"));
    expect(setSelectedId).toHaveBeenCalledWith(null);
  });

  /*
   * #3054: two hosts list setKind in their effects' dependencies, so a new
   * identity per selection would re-run them on every click.
   */
  it("keeps one identity across selections", () => {
    const { hook, args } = setup({ rangeItems: [item("event-1")] });
    const before = hook.result.current.setKind;
    hook.rerender({ ...args, selected: item("event-1") });
    expect(hook.result.current.setKind).toBe(before);
  });

  it("still drops the selection made after it was handed out", () => {
    const { hook, args, setSelectedId } = setup({
      rangeItems: [item("event-1")],
    });
    const setKind = hook.result.current.setKind;
    hook.rerender({ ...args, selected: item("event-1") });
    act(() => setKind("todos"));
    expect(setSelectedId).toHaveBeenCalledWith(null);
  });

  it("puts the day's rows through the kind as well", () => {
    const day = [item("event-1")];
    const chips = [chip("task-1")];
    const { hook } = setup({ rangeItems: day, rangeTodoChips: chips });
    act(() => hook.result.current.setKind("todos"));
    const shown = hook.result.current.filterDayRows(day, chips);
    expect(shown.items).toEqual([]);
    expect(shown.todoChips.map((c) => c.id)).toEqual(["task-1"]);
  });

  it("is dropped by revealOnGrid, like the other two (#520)", () => {
    const { hook } = setup({ rangeItems: [item("event-1")] });
    act(() => hook.result.current.setKind("todos"));
    act(() => hook.result.current.revealOnGrid());
    expect(hook.result.current.kind).toBe("all");
  });

  it("is dropped with the lens by a create, the repeat filter kept (#506)", () => {
    const { hook } = setup({
      rangeItems: [item("occ", { routineId: "r" })],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
    });
    act(() => {
      hook.result.current.handleToggleRepeats();
      hook.result.current.handleSelectGroup("group-1");
      hook.result.current.setKind("events");
    });
    act(() => hook.result.current.clearForCreate());
    expect(hook.result.current.kind).toBe("all");
    expect(hook.result.current.selectedTagIds).toEqual([]);
    expect(hook.result.current.repeatsHidden).toBe(true);
  });
});

/*
 * #2990 — the side column's 「すべて表示」 and the counts it sits beside.
 */
describe("useScheduleGridFilters — showing everything (#2990)", () => {
  const SEPTEMBER = { rangeStart: "2026-09-01", rangeEnd: "2026-09-30" };

  it("says nothing is hidden until a filter is on", () => {
    const { hook } = setup(SEPTEMBER);
    expect(hook.result.current.anyHidden).toBe(false);
    expect(hook.result.current.hiddenTotal).toBe(0);
    act(() => hook.result.current.setKind("events"));
    expect(hook.result.current.anyHidden).toBe(true);
  });

  it("puts every filter back, holidays included through the host's pref", () => {
    const setHolidaysHidden = vi.fn();
    const { hook } = setup({
      ...SEPTEMBER,
      rangeItems: [item("occ", { date: "2026-09-02", routineId: "r" })],
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      holidaysHidden: true,
      setHolidaysHidden,
    });
    act(() => {
      hook.result.current.handleToggleRepeats();
      hook.result.current.handleSelectGroup("group-1");
      hook.result.current.setKind("todos");
    });
    expect(hook.result.current.hiddenTotal).toBe(1 + 3);

    act(() => hook.result.current.showAll());
    expect(hook.result.current.repeatsHidden).toBe(false);
    expect(hook.result.current.selectedTagIds).toEqual([]);
    expect(hook.result.current.kind).toBe("all");
    expect(hook.result.current.holidaysHidden).toBe(false);
    // The same value Settings' 「祝日を表示」 reads (#1802).
    expect(setHolidaysHidden).toHaveBeenLastCalledWith(false);
    expect(hook.result.current.anyHidden).toBe(false);
  });

  it("counts the repeat rows in the window beside 「繰り返しを表示」", () => {
    const { hook } = setup({
      rangeItems: [item("manual"), item("occ", { routineId: "r" })],
    });
    expect(hook.result.current.repeatCount).toBe(1);
    act(() => hook.result.current.handleToggleRepeats());
    expect(hook.result.current.repeatCount).toBe(1);
  });

  it("narrows 「その他の Todo」 by the tag lens", () => {
    const { hook } = setup({
      tagGroups: [group("group-1", "tag-1")],
      allTags: [tag("tag-1")],
      allAssignments: [assign("task-a", "tag-1")],
    });
    const rows = [{ id: "task-a" }, { id: "task-b" }];
    expect(hook.result.current.filterOtherTodos(rows)).toBe(rows);
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(
      hook.result.current.filterOtherTodos(rows).map((r) => r.id),
    ).toEqual(["task-a"]);
  });
});

/*
 * #3041 — the number on narrow's header filter button. Each filter that is on
 * counts: the kind (anything but すべて), hidden holidays, hidden repeats, and
 * the lens by its resolved tags. A saved group counts as the tags it expands
 * to, as Desktop's toolbar badge does (#1639), with no 1 of its own.
 */
describe("useScheduleGridFilters — how many filters are on (#3041)", () => {
  it("is 0 with nothing filtered", () => {
    const { hook } = setup();
    expect(hook.result.current.activeFilterCount).toBe(0);
  });

  it("counts the kind as one, whichever kind it is", () => {
    const { hook } = setup();
    act(() => hook.result.current.setKind("todos"));
    expect(hook.result.current.activeFilterCount).toBe(1);
    act(() => hook.result.current.setKind("events"));
    expect(hook.result.current.activeFilterCount).toBe(1);
    act(() => hook.result.current.setKind("all"));
    expect(hook.result.current.activeFilterCount).toBe(0);
  });

  it("counts hidden holidays and hidden repeats as one each", () => {
    const { hook } = setup({ holidaysHidden: true });
    expect(hook.result.current.activeFilterCount).toBe(1);
    act(() => hook.result.current.handleToggleRepeats());
    expect(hook.result.current.activeFilterCount).toBe(2);
  });

  it("counts a group as its tags, not as one more", () => {
    const { hook } = setup({
      tagGroups: [group("group-1", "tag-work", "tag-home")],
      allTags: [tag("tag-work"), tag("tag-home")],
    });
    act(() => hook.result.current.handleSelectGroup("group-1"));
    expect(hook.result.current.activeGroupId).toBe("group-1");
    expect(hook.result.current.activeFilterCount).toBe(2);
  });

  it("adds every filter together, and drops back to 0 on 「すべて表示」", () => {
    const { hook } = setup({
      holidaysHidden: true,
      allTags: [tag("tag-a"), tag("tag-b"), tag("tag-c")],
    });
    act(() => {
      hook.result.current.setKind("events");
      hook.result.current.handleToggleRepeats();
    });
    act(() => hook.result.current.handleToggleTag("tag-a"));
    act(() => hook.result.current.handleToggleTag("tag-b"));
    // kind 1 + holidays 1 + repeats 1 + 2 tags
    expect(hook.result.current.activeFilterCount).toBe(5);
    act(() => hook.result.current.showAll());
    expect(hook.result.current.activeFilterCount).toBe(0);
  });

  it("does not count a tag that was deleted mid-session", () => {
    const { hook, args } = setup({ allTags: [tag("tag-a"), tag("tag-b")] });
    act(() => hook.result.current.handleToggleTag("tag-a"));
    act(() => hook.result.current.handleToggleTag("tag-b"));
    expect(hook.result.current.activeFilterCount).toBe(2);
    hook.rerender({ ...args, allTags: [tag("tag-a")] });
    expect(hook.result.current.activeFilterCount).toBe(1);
  });
});
