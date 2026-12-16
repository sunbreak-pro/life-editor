import { describe, expect, it } from "vitest";
import {
  buildGoalTreeModel,
  goalParentOptions,
  goalPeriodBounds,
  type Goal,
} from "@life-editor/shared";

/*
 * The goal tree model (#2108), which the morning paper's goals panel reads:
 * which goals are drawn where, and which goals a goal may hang under. The goal
 * order the Connect tab sorted by (#2225) is the timechart's now
 * (buildTimechartRows.test.ts). Today is Wednesday 2026-09-30, so the week is
 * 9/27 – 10/3 (Sunday start — D-20260816-briefing-1) and straddles two months.
 */

const TODAY = "2026-09-30";

function goal(over: Partial<Goal> & Pick<Goal, "id">): Goal {
  return {
    title: over.id,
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
    ...over,
  };
}

const build = (goals: Goal[]) =>
  buildGoalTreeModel({
    goals,
    links: [],
    todos: [],
    todayKey: TODAY,
    untitled: "Untitled",
  });

describe("buildGoalTreeModel (#2108)", () => {
  it("lists an unconnected goal in the group even when it hangs under a parent", () => {
    const model = build([
      goal({ id: "m", periodKind: "month", periodKey: "2026-09" }),
      goal({ id: "w", parentGoalId: "m" }),
    ]);
    const m = model.byId.get("m");
    expect(m?.children.map((n) => n.goal.id)).toEqual(["w"]);
    expect(model.unconnected.map((n) => n.goal.id)).toEqual(["w"]);
    // The month has a child, so it is connected and a root.
    expect(model.roots.map((n) => n.goal.id)).toEqual(["m"]);
  });

  it("draws a past-period parent so this week's goal stays under it", () => {
    const model = build([
      goal({ id: "aug", periodKind: "month", periodKey: "2026-08" }),
      goal({ id: "w", parentGoalId: "aug" }),
    ]);
    expect(model.roots.map((n) => n.goal.id)).toEqual(["aug"]);
    expect(model.byId.get("aug")?.children.map((n) => n.goal.id)).toEqual([
      "w",
    ]);
    // Only the current periods count toward the add limit.
    expect(model.periodCounts).toEqual({ year: 0, month: 0, week: 1 });
  });

  it("survives a parent cycle in bad data", () => {
    const model = build([
      goal({
        id: "a",
        periodKind: "month",
        periodKey: "2026-09",
        parentGoalId: "b",
      }),
      goal({
        id: "b",
        periodKind: "month",
        periodKey: "2026-09",
        parentGoalId: "a",
      }),
    ]);
    expect(model.byId.size).toBe(2);
  });
});

describe("buildGoalTreeModel — a week straight under a year (#2399)", () => {
  const model = buildGoalTreeModel({
    goals: [
      goal({ id: "y", periodKind: "year", periodKey: "2026" }),
      goal({ id: "w", parentGoalId: "y" }),
      goal({
        id: "m",
        periodKind: "month",
        periodKey: "2026-09",
        parentGoalId: "y",
      }),
    ],
    links: [{ goalId: "w", todoId: "t", isDeleted: false }],
    todos: [{ id: "t", title: "t", status: "DONE" }],
    todayKey: TODAY,
    untitled: "Untitled",
  });

  it("draws it as the year's child, after the months", () => {
    expect(model.roots.map((n) => n.goal.id)).toEqual(["y"]);
    expect(model.byId.get("y")?.children.map((n) => n.goal.id)).toEqual([
      "m",
      "w",
    ]);
  });

  it("counts it toward the year's progress with no month between", () => {
    expect(model.byId.get("y")?.achievement.children).toEqual({
      achieved: 1,
      total: 2,
    });
    expect(model.byId.get("w")?.achievement.achieved).toBe(true);
  });
});

describe("goalParentOptions (#2108, #2399)", () => {
  it("offers both months to a week that straddles them", () => {
    const sep = goal({ id: "sep", periodKind: "month", periodKey: "2026-09" });
    const oct = goal({ id: "oct", periodKind: "month", periodKey: "2026-10" });
    const nov = goal({ id: "nov", periodKind: "month", periodKey: "2026-11" });
    const week = goal({ id: "w" });
    expect(
      goalParentOptions([sep, oct, nov, week], week).map((g) => g.id),
    ).toEqual(["oct", "sep"].sort());
  });

  it("offers a week the years that hold it too, longest first", () => {
    const year = goal({ id: "y", periodKind: "year", periodKey: "2026" });
    const last = goal({ id: "y0", periodKind: "year", periodKey: "2025" });
    const sep = goal({ id: "sep", periodKind: "month", periodKey: "2026-09" });
    const other = goal({ id: "w2" });
    const week = goal({ id: "w" });
    expect(
      goalParentOptions([sep, other, last, year, week], week).map((g) => g.id),
    ).toEqual(["y", "sep"]);
  });

  it("offers both years to a week across New Year", () => {
    const y26 = goal({ id: "y26", periodKind: "year", periodKey: "2026" });
    const y27 = goal({ id: "y27", periodKind: "year", periodKey: "2027" });
    const week = goal({ id: "w", periodKey: "2026-12-27" });
    expect(goalParentOptions([y26, y27], week).map((g) => g.id)).toEqual([
      "y26",
      "y27",
    ]);
  });

  it("offers a month no week", () => {
    const week = goal({ id: "w" });
    const month = goal({ id: "m", periodKind: "month", periodKey: "2026-09" });
    expect(goalParentOptions([week], month)).toEqual([]);
  });

  it("offers a month its year, and a year nothing", () => {
    const year = goal({ id: "y", periodKind: "year", periodKey: "2026" });
    const last = goal({ id: "y0", periodKind: "year", periodKey: "2025" });
    const month = goal({ id: "m", periodKind: "month", periodKey: "2026-09" });
    expect(
      goalParentOptions([year, last, month], month).map((g) => g.id),
    ).toEqual(["y"]);
    expect(goalParentOptions([year, last, month], year)).toEqual([]);
  });
});

describe("a goal's own date range (#2366)", () => {
  it("keeps a goal on the tree past its period while its range holds", () => {
    const model = build([
      // Last week's goal, set to run to 10/5.
      goal({
        id: "ranged",
        periodKey: "2026-09-20",
        startDate: "2026-09-20",
        endDate: "2026-10-05",
      }),
      // Last week's goal with the week's own range: gone, as before.
      goal({ id: "plain", periodKey: "2026-09-20" }),
      // A range that ended yesterday.
      goal({
        id: "ended",
        periodKey: "2026-09-20",
        startDate: "2026-09-20",
        endDate: "2026-09-29",
      }),
    ]);
    expect([...model.byId.keys()]).toEqual(["ranged"]);
    // The count orders new goals; a carried-in range is not this week's.
    expect(model.periodCounts.week).toBe(0);
  });

  it("still shows a goal of the current period whose range starts later", () => {
    const model = build([
      goal({ id: "later", startDate: "2026-10-10", endDate: "2026-10-20" }),
    ]);
    expect(model.byId.has("later")).toBe(true);
  });

  it("gives each period's own first and last day", () => {
    expect(goalPeriodBounds("week", "2026-09-27")).toEqual({
      start: "2026-09-27",
      end: "2026-10-03",
    });
    expect(goalPeriodBounds("month", "2026-02")).toEqual({
      start: "2026-02-01",
      end: "2026-02-28",
    });
    expect(goalPeriodBounds("month", "2028-02").end).toBe("2028-02-29");
    expect(goalPeriodBounds("year", "2026")).toEqual({
      start: "2026-01-01",
      end: "2026-12-31",
    });
  });
});
