// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import {
  buildTimechartCards,
  timechartGoalSubtree,
  timechartOpening,
  type Goal,
  type TodoNode,
} from "../src";
import { makeTodo } from "./helpers/nodeFixtures";

/*
 * The list of timecharts (#3004): the cards and how a chart opens. Today is
 * Wednesday 2026-12-16.
 *
 * The goals (* = listed as a chart of its own):
 *
 *   free*  no period, 2026-12-01 → 2027-03-31
 *   └ y27   2027 — its days start after free's, but it hangs under free
 *   y26*   2026
 *   ├ m12  2026-12
 *   │ └ w  week 12-13 — a week holds no goal; `under` below is not walked
 *   │   └ under  (bad data: a month under a week)
 *   └ m11  2026-11
 *   later* month 2027-02 — today is before its days
 *   gone*  deleted
 */

const TODAY = "2026-12-16";

function goal(over: Partial<Goal> & Pick<Goal, "id">): Goal {
  return {
    title: over.id,
    periodKind: "month",
    periodKey: "2026-12",
    sortOrder: 0,
    parentGoalId: null,
    manualAchievedAt: null,
    periodEndDecision: null,
    decidedAt: null,
    carriedFromGoalId: null,
    legacyKey: null,
    isDeleted: false,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    ...over,
  };
}

const GOALS: Goal[] = [
  goal({
    id: "y26",
    title: "Year",
    periodKind: "year",
    periodKey: "2026",
    hasTimechart: true,
  }),
  goal({ id: "m12", parentGoalId: "y26" }),
  goal({ id: "m11", periodKey: "2026-11", parentGoalId: "y26" }),
  goal({
    id: "w",
    periodKind: "week",
    periodKey: "2026-12-13",
    parentGoalId: "m12",
  }),
  goal({ id: "under", parentGoalId: "w" }),
  goal({
    id: "free",
    title: "Exam",
    periodKind: null,
    periodKey: null,
    startDate: "2026-12-01",
    endDate: "2027-03-31",
    hasTimechart: true,
  }),
  goal({
    id: "y27",
    periodKind: "year",
    periodKey: "2027",
    parentGoalId: "free",
  }),
  goal({ id: "later", periodKey: "2027-02", hasTimechart: true }),
  goal({ id: "gone", isDeleted: true, hasTimechart: true }),
];

function todo(id: string, done = false): TodoNode {
  return makeTodo({ id, title: id, status: done ? "DONE" : "NOT_STARTED" });
}

const TODOS: TodoNode[] = [
  todo("t1", true),
  todo("t2"),
  todo("t3", true),
  todo("t4"),
  todo("t5"),
  { ...todo("tGone", true), isDeleted: true },
];

const LINKS = [
  { goalId: "y26", todoId: "t1", isDeleted: false },
  // t1 again, under a child: one todo on y26's chart.
  { goalId: "m12", todoId: "t1", isDeleted: false },
  { goalId: "m12", todoId: "t2", isDeleted: false },
  { goalId: "w", todoId: "t3", isDeleted: false },
  // Under a goal the walk does not reach.
  { goalId: "under", todoId: "t5", isDeleted: false },
  { goalId: "m11", todoId: "t4", isDeleted: true },
  { goalId: "m11", todoId: "tGone", isDeleted: false },
  { goalId: "y27", todoId: "t4", isDeleted: false },
];

function cards() {
  return buildTimechartCards({
    goals: GOALS,
    links: LINKS,
    todos: TODOS,
    todayKey: TODAY,
    allTitle: "All goals and todos",
    untitled: "Untitled",
  });
}

describe("timechartGoalSubtree (#3004)", () => {
  it("walks every live goal under the goal, and stops at a week", () => {
    expect([...timechartGoalSubtree(GOALS, "y26")].sort()).toEqual(
      ["m11", "m12", "w", "y26"],
    );
    expect([...timechartGoalSubtree(GOALS, "free")].sort()).toEqual([
      "free",
      "y27",
    ]);
  });

  it("is empty for a goal that is gone", () => {
    expect(timechartGoalSubtree(GOALS, "gone").size).toBe(0);
    expect(timechartGoalSubtree(GOALS, "nope").size).toBe(0);
  });
});

describe("buildTimechartCards (#3004)", () => {
  it("lists the listed live goals by their first day", () => {
    expect(cards().goals.map((c) => c.goalId)).toEqual([
      "y26",
      "free",
      "later",
    ]);
  });

  it("counts the goals and the todos under a goal, each todo once", () => {
    const year = cards().goals[0];
    expect(year).toMatchObject({
      title: "Year",
      kind: "year",
      start: "2026-01-01",
      end: "2026-12-31",
      goalCount: 4,
      // t1 (twice), t2, t3; not t5 under the week's bad child, nor a deleted
      // link or a deleted todo.
      todoCount: 3,
      todoDone: 2,
    });
    expect(cards().goals[1]).toMatchObject({
      kind: "free",
      goalCount: 2,
      todoCount: 1,
      todoDone: 0,
    });
  });

  it("places today in the days, or nowhere when it is outside them", () => {
    const [year, free, later] = cards().goals;
    // 12-16 is day 350 of 365: its middle.
    expect(year?.todayPct).toBeCloseTo((349.5 / 365) * 100, 10);
    // 12-16 is day 16 of the 121 from 12-01 to 03-31.
    expect(free?.todayPct).toBeCloseTo((15.5 / 121) * 100, 10);
    expect(later?.todayPct).toBeNull();
  });

  it("gives the 'all' card every live goal's days and every live todo", () => {
    expect(cards().all).toMatchObject({
      goalId: null,
      title: "All goals and todos",
      kind: null,
      start: "2026-01-01",
      end: "2027-12-31",
      goalCount: 8,
      todoCount: 5,
      todoDone: 2,
    });
  });

  it("gives an 'all' card with no days when there is no goal", () => {
    const empty = buildTimechartCards({
      goals: [],
      links: [],
      todos: [],
      todayKey: TODAY,
      allTitle: "All",
      untitled: "Untitled",
    });
    expect(empty.all).toMatchObject({
      start: null,
      end: null,
      goalCount: 0,
      todoCount: 0,
      todayPct: null,
    });
    expect(empty.goals).toEqual([]);
  });

  it("names an untitled goal with the fallback", () => {
    const list = buildTimechartCards({
      goals: [goal({ id: "x", title: "", hasTimechart: true })],
      links: [],
      todos: [],
      todayKey: TODAY,
      allTitle: "All",
      untitled: "Untitled",
    });
    expect(list.goals[0]?.title).toBe("Untitled");
  });
});

describe("timechartOpening (#3004)", () => {
  const free = (start: string, end: string): Goal =>
    goal({
      id: "f",
      periodKind: null,
      periodKey: null,
      startDate: start,
      endDate: end,
    });

  it("opens 'all' on the month around today", () => {
    expect(timechartOpening(null, TODAY)).toEqual({
      scale: "month",
      anchorKey: null,
    });
  });

  it("picks the scale by the goal's length", () => {
    // From the first day to the last: 121 days apart is past 120.
    expect(timechartOpening(free("2026-12-01", "2027-04-01"), TODAY).scale).toBe(
      "year",
    );
    expect(timechartOpening(free("2026-12-01", "2027-03-31"), TODAY).scale).toBe(
      "month",
    );
    // 36 days apart is past 35; 35 is not.
    expect(timechartOpening(free("2026-12-01", "2027-01-06"), TODAY).scale).toBe(
      "month",
    );
    expect(timechartOpening(free("2026-12-01", "2027-01-05"), TODAY).scale).toBe(
      "week",
    );
    expect(
      timechartOpening(goal({ id: "y", periodKind: "year", periodKey: "2026" }), TODAY)
        .scale,
    ).toBe("year");
    expect(
      timechartOpening(
        goal({ id: "wk", periodKind: "week", periodKey: "2026-12-13" }),
        TODAY,
      ).scale,
    ).toBe("week");
  });

  it("follows today when the goal holds it, and starts on its first day when not", () => {
    expect(timechartOpening(free("2026-12-16", "2026-12-20"), TODAY).anchorKey)
      .toBeNull();
    expect(timechartOpening(free("2026-12-10", "2026-12-16"), TODAY).anchorKey)
      .toBeNull();
    expect(timechartOpening(free("2027-02-01", "2027-02-10"), TODAY).anchorKey)
      .toBe("2027-02-01");
    expect(timechartOpening(free("2026-01-01", "2026-01-31"), TODAY).anchorKey)
      .toBe("2026-01-01");
  });
});
