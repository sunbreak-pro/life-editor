// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import type { Goal } from "../src/types/goal";
import {
  goalParentOptions,
  compareGoals,
} from "../src/components/goalTree/buildGoalTreeModel";
import {
  goalKindChoices,
  goalPeriodChange,
} from "../src/components/goalTree/goalPeriodChange";
import { buildTimechartRows } from "../src/components/timechart/buildTimechartRows";
import {
  filterTimechartRows,
  DEFAULT_TIMECHART_FILTER,
} from "../src/components/timechart/timechartFilter";
import { newGoalSortOrder } from "../src/components/timechart/timechartGoals";
import { timechartRange } from "../src/components/timechart/timechartScale";
import { goalsForTodoPicker } from "../src/components/briefing/goalLinkPreview";
import {
  buildMorningGoals,
  carryPlan,
  goalMarkTitles,
  periodEndQueue,
} from "../src/components/briefing/morningGoals";
import { goalsMovedToday } from "../src/components/briefing/eveningDay";
import { goal, sampleState } from "./fixtures/goalLinkState";
import { makeTodo } from "./helpers/nodeFixtures";

/*
 * #3123 — a goal with no period: both period columns null, its days its own.
 * The cases below hold the rules the plan sets for it:
 *   - it is drawn on the timechart over its days, above the years, and the
 *     filter shows or hides it as its own kind;
 *   - it has no goal above it, and is offered as the goal above to any year,
 *     month or week whose days meet its own;
 *   - a kind change is one update with every field it moves, and the undo is
 *     the same fields as they were;
 *   - the papers' this year / month / week, the day's moved goals and the
 *     period-end review never list it, and nothing there throws on it;
 *   - the todo-side picker offers it while its days hold today.
 */

const TODAY = "2026-09-30"; // the goalLinkState sample day, a Wednesday

function free(
  id: string,
  startDate: string,
  endDate: string,
  over: Partial<Goal> = {},
): Goal {
  return {
    ...goal(id, id, "year", "2026"),
    periodKind: null,
    periodKey: null,
    startDate,
    endDate,
    ...over,
  };
}

describe("on the timechart", () => {
  const range = timechartRange("month", TODAY);
  const goals = [
    free("f-swim", "2026-09-10", "2026-10-20"),
    goal("y-run", "Run", "year", "2026", "f-swim"),
    goal("m-run", "Run monthly", "month", "2026-09", "y-run"),
  ];

  it("draws a bar over its own days, above the year it holds", () => {
    const rows = buildTimechartRows({
      goals,
      links: [],
      todos: [],
      todayKey: TODAY,
      range,
      untitled: "Untitled",
    });
    const goalRows = rows.filter((r) => r.kind === "goal");
    expect(goalRows.map((r) => [r.goal.id, r.depth])).toEqual([
      ["f-swim", 0],
      ["y-run", 1],
      ["m-run", 2],
    ]);
    expect(goalRows[0]).toMatchObject({
      start: "2026-09-10",
      end: "2026-10-20",
      ownRange: true,
      state: "now",
    });
  });

  it("is its own kind in the filter: hiding it lifts what it holds", () => {
    const rows = buildTimechartRows({
      goals,
      links: [],
      todos: [],
      todayKey: TODAY,
      range,
      untitled: "Untitled",
    });
    const kinds = DEFAULT_TIMECHART_FILTER.kinds.filter((k) => k !== "free");
    const shown = filterTimechartRows(
      rows,
      { ...DEFAULT_TIMECHART_FILTER, kinds },
      null,
    ).filter((r) => r.kind === "goal");
    expect(shown.map((r) => [r.goal.id, r.depth])).toEqual([
      ["y-run", 0],
      ["m-run", 1],
    ]);
  });

  it("sorts before the year, longest first", () => {
    expect(
      [goals[2]!, goals[1]!, goals[0]!].sort(compareGoals).map((g) => g.id),
    ).toEqual(["f-swim", "y-run", "m-run"]);
  });

  it("puts a new one last among the goals with no period", () => {
    expect(newGoalSortOrder(goals, null, null)).toBe(1);
  });
});

describe("the goal above", () => {
  const week = goal("w", "Week", "week", "2026-09-27");
  const month = goal("m", "Month", "month", "2026-09");
  const meets = free("f-meets", "2026-09-29", "2026-10-03");
  const before = free("f-before", "2026-08-01", "2026-08-31");

  it("offers a goal with no period whose days meet the goal's", () => {
    expect(goalParentOptions([meets, before], week).map((g) => g.id)).toEqual([
      "f-meets",
    ]);
    expect(
      goalParentOptions([meets, before, month], month).map((g) => g.id),
    ).toEqual(["f-meets"]);
  });

  it("offers nothing to a goal with no period", () => {
    expect(goalParentOptions([month, week, meets], before)).toEqual([]);
  });
});

describe("changing a goal's kind", () => {
  const year = goal("y", "Year", "year", "2026");
  const month = goal("m", "Month", "month", "2026-09", "y");
  const week = goal("w", "Week", "week", "2026-09-27", "m");

  it("to no period: the days it covers now become its own, and the goal above goes", () => {
    const change = goalPeriodChange(month, [year, month, week], "free");
    expect(change).toEqual({
      before: {
        periodKind: "month",
        periodKey: "2026-09",
        startDate: null,
        endDate: null,
        parentGoalId: "y",
      },
      after: {
        periodKind: null,
        periodKey: null,
        startDate: "2026-09-01",
        endDate: "2026-09-30",
        parentGoalId: null,
      },
    });
  });

  it("to a period: the one holding its first day, its own days cleared", () => {
    const f = free("f", "2026-09-29", "2026-11-03");
    expect(goalPeriodChange(f, [f], "week")?.after).toEqual({
      periodKind: "week",
      periodKey: "2026-09-27",
      startDate: null,
      endDate: null,
      parentGoalId: null,
    });
    expect(goalPeriodChange(f, [f], "month")?.after.periodKey).toBe("2026-09");
  });

  it("keeps a goal above that may still hold it, drops one that may not", () => {
    const own = { ...week, startDate: "2026-09-28", endDate: "2026-10-02" };
    // A week turned into a month: the month above cannot hold a month.
    expect(goalPeriodChange(own, [year, month, own], "month")?.after).toEqual({
      periodKind: "month",
      periodKey: "2026-09",
      startDate: null,
      endDate: null,
      parentGoalId: null,
    });
    const underYear = { ...own, parentGoalId: "y" };
    expect(
      goalPeriodChange(underYear, [year, underYear], "month")?.after
        .parentGoalId,
    ).toBe("y");
    // A goal with no period above stays only while its days meet the new period.
    // September's first week (08-30 – 09-05) misses it; the year meets it.
    const swim = free("f", "2026-09-20", "2026-09-25");
    const underSwim = goal("m2", "Month", "month", "2026-09", "f");
    expect(
      goalPeriodChange(underSwim, [swim, underSwim], "year")?.after
        .parentGoalId,
    ).toBe("f");
    expect(
      goalPeriodChange(underSwim, [swim, underSwim], "week")?.after,
    ).toMatchObject({ periodKey: "2026-08-30", parentGoalId: null });
  });

  it("does not offer a kind a child goal could not sit under", () => {
    const choices = goalKindChoices(year, [year, month, week]);
    expect(choices.map((c) => [c.kind, c.current, c.blockedBy])).toEqual([
      ["free", false, null],
      ["year", true, null],
      ["month", false, "month"],
      ["week", false, "month"],
    ]);
    expect(goalPeriodChange(year, [year, month, week], "week")).toBeNull();
    // The goal's own kind changes nothing.
    expect(goalPeriodChange(year, [year, month, week], "year")).toBeNull();
    // A deleted child is not in the way.
    expect(
      goalKindChoices(month, [year, month, { ...week, isDeleted: true }]).find(
        (c) => c.kind === "week",
      )?.blockedBy,
    ).toBeNull();
  });
});

describe("the papers", () => {
  const swim = free("f-swim", "2026-09-01", "2026-10-31");
  const ended = free("f-ended", "2026-08-01", "2026-08-31");
  const state = () => {
    const s = sampleState();
    return {
      ...s,
      goals: [...s.goals, swim, ended],
      links: [
        ...s.links,
        { goalId: "f-swim", todoId: "t-free", isDeleted: false },
        { goalId: "f-ended", todoId: "t-freedone", isDeleted: false },
      ],
    };
  };

  it("leaves it off this year, month and week", () => {
    const goals = buildMorningGoals(state(), TODAY);
    const ids = [...goals.year, ...goals.month, ...goals.week].map((g) => g.id);
    expect(ids).not.toContain("f-swim");
    expect(ids).not.toContain("f-ended");
    expect(ids.length).toBeGreaterThan(0);
  });

  it("never asks about it at period end, even after its last day", () => {
    const ids = periodEndQueue(state(), TODAY).map((i) => i.goal.id);
    expect(ids).toEqual(["w-old"]);
  });

  it("refuses to carry it over", () => {
    expect(() => carryPlan(state(), swim, TODAY)).toThrow(/no period/);
  });

  it("still marks a todo linked to it, after the periods", () => {
    expect(goalMarkTitles(state(), "t-free")).toEqual(["f-swim"]);
  });

  it("is not a goal the day moved", () => {
    const at = new Date(2026, 8, 30, 10, 0).toISOString();
    const todos = [
      makeTodo({ id: "t-free", status: "DONE", completedAt: at }),
      makeTodo({ id: "t-run1", status: "DONE", completedAt: at }),
    ];
    const moves = goalsMovedToday({
      goals: state().goals,
      links: state().links,
      todos,
      dateKey: TODAY,
      dayStartHour: 0,
    });
    expect(moves.map((m) => m.goalId)).not.toContain("f-swim");
  });
});

describe("the todo-side picker", () => {
  it("offers one whose days hold today, after the periods", () => {
    const swim = free("f-swim", "2026-09-01", "2026-10-31");
    const later = free("f-later", "2026-10-01", "2026-10-31");
    const picked = goalsForTodoPicker(
      [...sampleState().goals, swim, later],
      TODAY,
      [],
    );
    expect(picked.map((g) => g.id).at(-1)).toBe("f-swim");
    expect(picked.map((g) => g.id)).not.toContain("f-later");
    // An old link keeps one that no longer holds today on offer.
    expect(
      goalsForTodoPicker([later], TODAY, ["f-later"]).map((g) => g.id),
    ).toEqual(["f-later"]);
  });
});
