// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import {
  buildTimechartRows,
  timechartRange,
  type Goal,
  type TimechartGoalRow,
  type TimechartRow,
  type TimechartTodoRow,
  type TodoNode,
} from "../src";
import { makeTodo } from "./helpers/nodeFixtures";

/*
 * The timechart's rows (#3003). Today is Wednesday 2026-12-16 and the range is
 * the month scale's: 2026-11-01 up to 2027-03-01.
 *
 * The goals:
 *
 *   y1   2026                 — now (holds today, not achieved)
 *   ├ m11  2026-11            — late (ended, its week is not achieved)
 *   │ └ wLate  week 11-29     — late (unconnected)
 *   └ m1   2026-12            — now, 2 of 3 (w-done achieved, t1 done, t2 open)
 *     └ wDone  week 12-06     — done (its one todo is done)
 *   own  month 2026-12, own range 12-20 → 2027-01-10 — future
 *   wNext week 2027-01-03     — future, no parent
 *   m10  2026-10 under y1     — outside the range: no row
 *   far  2025, own todo t8    — outside the range: no row
 *   gone deleted              — no row
 */

const TODAY = "2026-12-16";
const RANGE = timechartRange("month", TODAY);

function goal(over: Partial<Goal> & Pick<Goal, "id">): Goal {
  return {
    title: over.id,
    periodKind: "week",
    periodKey: "2026-12-13",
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

/** A todo scheduled on a LOCAL day (any time zone gives back the same key). */
function todo(
  id: string,
  day: [number, number, number] | null,
  status: "DONE" | "NOT_STARTED" = "NOT_STARTED",
  order = 0,
): TodoNode {
  return makeTodo({
    id,
    title: id,
    status,
    order,
    scheduledAt: day
      ? new Date(day[0], day[1] - 1, day[2], 9, 0).toISOString()
      : undefined,
    isAllDay: day ? true : undefined,
  });
}

const GOALS: Goal[] = [
  goal({ id: "y1", periodKind: "year", periodKey: "2026" }),
  goal({
    id: "m11",
    periodKind: "month",
    periodKey: "2026-11",
    parentGoalId: "y1",
  }),
  goal({
    id: "m10",
    periodKind: "month",
    periodKey: "2026-10",
    parentGoalId: "y1",
  }),
  goal({ id: "wLate", periodKey: "2026-11-29", parentGoalId: "m11" }),
  goal({
    id: "m1",
    periodKind: "month",
    periodKey: "2026-12",
    parentGoalId: "y1",
  }),
  goal({ id: "wDone", periodKey: "2026-12-06", parentGoalId: "m1" }),
  goal({
    id: "own",
    periodKind: "month",
    periodKey: "2026-12",
    startDate: "2026-12-20",
    endDate: "2027-01-10",
  }),
  goal({ id: "wNext", periodKey: "2027-01-03" }),
  goal({ id: "far", periodKind: "year", periodKey: "2025" }),
  goal({ id: "gone", periodKind: "month", periodKey: "2026-12", isDeleted: true }),
];

const TODOS: TodoNode[] = [
  todo("t1", [2026, 12, 10], "DONE", 0),
  todo("t2", [2026, 12, 1], "NOT_STARTED", 1),
  todo("t3", [2026, 12, 8], "DONE", 2),
  todo("t4", null, "NOT_STARTED", 3),
  todo("t5", [2027, 1, 5], "NOT_STARTED", 4),
  // Done long ago and linked to nothing: not listed.
  todo("t6", [2025, 1, 1], "DONE", 5),
  // Done inside the range: listed.
  todo("t7", [2026, 12, 2], "DONE", 6),
  todo("t8", [2025, 6, 1], "NOT_STARTED", 7),
  // Open but undated and done: an undated done todo has no day in the range.
  todo("t9", null, "DONE", 8),
];

const LINKS = [
  { goalId: "m1", todoId: "t1", isDeleted: false },
  { goalId: "m1", todoId: "t2", isDeleted: false },
  { goalId: "wDone", todoId: "t3", isDeleted: false },
  { goalId: "far", todoId: "t8", isDeleted: false },
  // A deleted link does not hold t4 to m1.
  { goalId: "m1", todoId: "t4", isDeleted: true },
];

function build(collapsed?: ReadonlySet<string>): TimechartRow[] {
  return buildTimechartRows({
    goals: GOALS,
    links: LINKS,
    todos: TODOS,
    todayKey: TODAY,
    range: RANGE,
    collapsed,
    untitled: "Untitled",
  });
}

function goalRow(rows: TimechartRow[], id: string): TimechartGoalRow {
  const row = rows.find((r) => r.kind === "goal" && r.goal.id === id);
  if (!row || row.kind !== "goal") throw new Error(`no row for ${id}`);
  return row;
}

function todoRow(rows: TimechartRow[], key: string): TimechartTodoRow {
  const row = rows.find((r) => r.key === key);
  if (!row || row.kind !== "todo") throw new Error(`no row ${key}`);
  return row;
}

describe("buildTimechartRows", () => {
  it("lays out the goal tree, each goal's todos, then the loose todos", () => {
    expect(build().map((r) => [r.key, "depth" in r ? r.depth : null])).toEqual(
      [
        ["g:y1", 0],
        ["g:m11", 1],
        ["g:wLate", 2],
        ["g:m1", 1],
        ["g:wDone", 2],
        ["g:wDone:t:t3", 3],
        // A goal's todos by day.
        ["g:m1:t:t2", 2],
        ["g:m1:t:t1", 2],
        // Roots: year → month → week, then by start day.
        ["g:own", 0],
        ["g:wNext", 0],
        ["head:loose", null],
        // Open and linked only to a goal outside the range.
        ["loose:t:t8", 0],
        ["loose:t:t7", 0],
        ["loose:t:t5", 0],
        // Undated last.
        ["loose:t:t4", 0],
      ],
    );
  });

  it("gives each bar one of the four states", () => {
    const rows = build();
    expect(goalRow(rows, "y1").state).toBe("now");
    expect(goalRow(rows, "m1").state).toBe("now");
    expect(goalRow(rows, "m11").state).toBe("late");
    expect(goalRow(rows, "wLate").state).toBe("late");
    expect(goalRow(rows, "wDone").state).toBe("done");
    expect(goalRow(rows, "own").state).toBe("future");
    expect(goalRow(rows, "wNext").state).toBe("future");
  });

  it("counts progress as Connect does: child goals and direct todos", () => {
    expect(goalRow(build(), "m1").progress).toEqual({ done: 2, total: 3 });
    expect(goalRow(build(), "wLate").progress).toEqual({ done: 0, total: 0 });
  });

  it("uses a goal's own start and end when it has them", () => {
    expect(goalRow(build(), "own")).toMatchObject({
      start: "2026-12-20",
      end: "2027-01-10",
      ownRange: true,
    });
    expect(goalRow(build(), "m1")).toMatchObject({
      start: "2026-12-01",
      end: "2026-12-31",
      ownRange: false,
    });
    expect(goalRow(build(), "wDone")).toMatchObject({
      start: "2026-12-06",
      end: "2026-12-12",
    });
  });

  it("marks each todo by its day and status", () => {
    const rows = build();
    expect(todoRow(rows, "g:m1:t:t1")).toMatchObject({
      date: "2026-12-10",
      state: "done",
    });
    expect(todoRow(rows, "g:m1:t:t2")).toMatchObject({
      date: "2026-12-01",
      state: "late",
    });
    expect(todoRow(rows, "loose:t:t5")).toMatchObject({
      date: "2027-01-05",
      state: "scheduled",
      goalId: null,
    });
    expect(todoRow(rows, "loose:t:t4")).toMatchObject({
      date: null,
      state: "undated",
    });
  });

  it("draws no row for a goal outside the range, or a deleted one", () => {
    const ids = build()
      .filter((r) => r.kind === "goal")
      .map((r) => (r as TimechartGoalRow).goal.id);
    expect(ids).not.toContain("m10");
    expect(ids).not.toContain("far");
    expect(ids).not.toContain("gone");
  });

  it("keeps an out-of-range parent so its child is drawn under it", () => {
    const rows = buildTimechartRows({
      goals: [
        goal({ id: "y25", periodKind: "year", periodKey: "2025" }),
        goal({
          id: "own",
          periodKind: "month",
          periodKey: "2025-12",
          parentGoalId: "y25",
          startDate: "2025-12-01",
          endDate: "2026-11-15",
        }),
      ],
      links: [],
      todos: [],
      todayKey: TODAY,
      range: RANGE,
      untitled: "Untitled",
    });
    expect(rows.map((r) => r.key)).toEqual(["g:y25", "g:own"]);
    expect(goalRow(rows, "own").depth).toBe(1);
  });

  it("lists as loose the todos linked to no goal that is drawn", () => {
    const keys = build().map((r) => r.key);
    // t8 is linked only to a goal outside the range. It is open, so it must
    // be on a row somewhere: the loose list, as in the Connect tree.
    expect(keys.filter((k) => k.startsWith("loose:"))).toEqual([
      "loose:t:t8",
      "loose:t:t7",
      "loose:t:t5",
      "loose:t:t4",
    ]);
  });

  it("leaves out the loose heading when nothing is loose", () => {
    const rows = buildTimechartRows({
      goals: GOALS,
      links: LINKS,
      todos: TODOS.filter((t) => ["t1", "t2", "t3"].includes(t.id)),
      todayKey: TODAY,
      range: RANGE,
      untitled: "Untitled",
    });
    expect(rows.some((r) => r.kind === "looseHead")).toBe(false);
  });

  it("folds a collapsed goal's children away and says it has some", () => {
    const rows = build(new Set(["m1"]));
    expect(goalRow(rows, "m1")).toMatchObject({
      collapsed: true,
      hasChildren: true,
    });
    expect(rows.map((r) => r.key)).not.toContain("g:wDone");
    expect(rows.map((r) => r.key)).not.toContain("g:m1:t:t1");
    expect(goalRow(rows, "wLate").hasChildren).toBe(false);
  });

  it("gives an untitled goal or todo the fallback title", () => {
    const rows = buildTimechartRows({
      goals: [goal({ id: "g", title: "" })],
      links: [{ goalId: "g", todoId: "t", isDeleted: false }],
      todos: [makeTodo({ id: "t", title: "" })],
      todayKey: TODAY,
      range: RANGE,
      untitled: "Untitled",
    });
    expect(rows.map((r) => ("title" in r ? r.title : null))).toEqual([
      "Untitled",
      "Untitled",
    ]);
  });
});

describe("buildTimechartRows — the order given by hand (#3213)", () => {
  const keys = (
    over: Partial<Parameters<typeof buildTimechartRows>[0]> = {},
  ): string[] =>
    buildTimechartRows({
      goals: GOALS,
      links: LINKS,
      todos: TODOS,
      todayKey: TODAY,
      range: RANGE,
      untitled: "Untitled",
      ...over,
    }).map((r) => r.key);
  const arranged = <T extends { id: string }>(
    list: readonly T[],
    orders: Record<string, number>,
  ): T[] =>
    list.map((n) => (n.id in orders ? { ...n, chartOrder: orders[n.id] } : n));

  it("draws today's order when every number is null", () => {
    const nulled = <T extends object>(list: readonly T[]): T[] =>
      list.map((n) => ({ ...n, chartOrder: null }));
    expect(
      keys({
        goals: nulled(GOALS),
        links: nulled(LINKS),
        todos: nulled(TODOS),
      }),
    ).toEqual(keys());
  });

  it("puts it before the kind and the days, with the unarranged rows after", () => {
    // wNext (a week) over the year; own was never arranged.
    const goals = arranged(GOALS, { wNext: 0, y1: 1, m1: 0 });
    expect(keys({ goals })).toEqual([
      "g:wNext",
      "g:y1",
      "g:m1",
      "g:wDone",
      "g:wDone:t:t3",
      "g:m1:t:t2",
      "g:m1:t:t1",
      "g:m11",
      "g:wLate",
      "g:own",
      ...keys().slice(keys().indexOf("head:loose")),
    ]);
  });

  it("reads a goal's todos from their links and the loose ones from themselves", () => {
    const rows = keys({
      links: LINKS.map((l) => ({
        ...l,
        chartOrder: l.todoId === "t1" ? 0 : null,
      })),
      // t2's own number is for the loose list; under its goal it says nothing.
      todos: arranged(TODOS, { t2: 0, t4: 0 }),
    });
    expect(rows.filter((k) => k.startsWith("g:m1:t:"))).toEqual([
      "g:m1:t:t1",
      "g:m1:t:t2",
    ]);
    expect(rows.slice(rows.indexOf("head:loose") + 1)).toEqual([
      "loose:t:t4",
      "loose:t:t8",
      "loose:t:t7",
      "loose:t:t5",
    ]);
  });

  it("names the goal a row is drawn under", () => {
    const rows = build();
    expect(goalRow(rows, "y1").parentId).toBeNull();
    expect(goalRow(rows, "wDone").parentId).toBe("m1");
    // A week holds no goals, so one under it is drawn at the top.
    const orphan = buildTimechartRows({
      goals: [
        goal({ id: "week" }),
        goal({ id: "w", parentGoalId: "week" }),
      ],
      links: [],
      todos: [],
      todayKey: TODAY,
      range: RANGE,
      untitled: "Untitled",
    });
    expect(goalRow(orphan, "w").parentId).toBeNull();
  });
});

/*
 * The goal order (#3005). Under the year, four December goals in this
 * standard order: "Goal 10" half done (1/2), "Goal 9" achieved (1/1), "Goal b"
 * not started (0/1) and "Goal a" with nothing linked. Two years sit at the
 * top, "Zeta" before "Alpha" by their own order.
 */
describe("buildTimechartRows — the goal order (#3005)", () => {
  const sortGoals: Goal[] = [
    goal({ id: "zeta", title: "Zeta", periodKind: "year", periodKey: "2026" }),
    goal({
      id: "alpha",
      title: "Alpha",
      periodKind: "year",
      periodKey: "2026",
      sortOrder: 1,
    }),
    ...["Goal 10", "Goal 9", "Goal b", "Goal a"].map((title, i) =>
      goal({
        id: `m${i}`,
        title,
        periodKind: "month",
        periodKey: "2026-12",
        parentGoalId: "zeta",
        sortOrder: i,
      }),
    ),
  ];
  const sortTodos = [
    todo("a1", null, "DONE"),
    todo("a2", null),
    todo("b1", null, "DONE"),
    todo("c1", null),
  ];
  const sortLinks = [
    { goalId: "m0", todoId: "a1", isDeleted: false },
    { goalId: "m0", todoId: "a2", isDeleted: false },
    { goalId: "m1", todoId: "b1", isDeleted: false },
    { goalId: "m2", todoId: "c1", isDeleted: false },
  ];
  const order = (sort?: "standard" | "progress" | "name"): string[] =>
    buildTimechartRows({
      goals: sortGoals,
      links: sortLinks,
      todos: sortTodos,
      todayKey: TODAY,
      range: RANGE,
      sort,
      untitled: "Untitled",
    })
      .filter((r): r is TimechartGoalRow => r.kind === "goal")
      .map((r) => r.title);

  it("keeps the standard order when no sort is asked for", () => {
    expect(order()).toEqual([
      "Zeta",
      "Goal 10",
      "Goal 9",
      "Goal b",
      "Goal a",
      "Alpha",
    ]);
    expect(order("standard")).toEqual(order());
  });

  it("puts the furthest along first and a goal with nothing linked last", () => {
    // Zeta counts its months (one of four achieved); Alpha has nothing.
    expect(order("progress")).toEqual([
      "Zeta",
      "Goal 9",
      "Goal 10",
      "Goal b",
      "Goal a",
      "Alpha",
    ]);
  });

  it("sorts by name with the numbers read as numbers, at every level", () => {
    expect(order("name")).toEqual([
      "Alpha",
      "Zeta",
      "Goal 9",
      "Goal 10",
      "Goal a",
      "Goal b",
    ]);
  });

  it("lets the asked sort win over the order given by hand (#3213)", () => {
    const byHand = buildTimechartRows({
      goals: sortGoals.map((g) =>
        g.id === "m3" ? { ...g, chartOrder: 0 } : g,
      ),
      links: sortLinks,
      todos: sortTodos,
      todayKey: TODAY,
      range: RANGE,
      sort: "name",
      untitled: "Untitled",
    });
    expect(
      byHand.flatMap((r) => (r.kind === "goal" ? [r.title] : [])),
    ).toEqual(order("name"));
  });

  it("keeps the standard order between goals the sort cannot tell apart", () => {
    const tied = buildTimechartRows({
      goals: [
        goal({
          id: "p",
          title: "Same",
          periodKind: "month",
          periodKey: "2026-12",
          sortOrder: 1,
        }),
        goal({
          id: "q",
          title: "Same",
          periodKind: "month",
          periodKey: "2026-12",
          sortOrder: 0,
        }),
      ],
      links: [],
      todos: [],
      todayKey: TODAY,
      range: RANGE,
      sort: "name",
      untitled: "Untitled",
    });
    expect(
      tied.flatMap((r) => (r.kind === "goal" ? [r.goal.id] : [])),
    ).toEqual(["q", "p"]);
  });
});

describe("buildTimechartRows — a goal's own chart (#3004)", () => {
  function buildRoot(rootGoalId: string, range = RANGE): TimechartRow[] {
    return buildTimechartRows({
      goals: GOALS,
      links: LINKS,
      todos: TODOS,
      todayKey: TODAY,
      range,
      rootGoalId,
      untitled: "Untitled",
    });
  }

  it("draws the goal and everything under it, whatever the range, and nothing loose", () => {
    expect(buildRoot("y1").map((r) => [r.key, "depth" in r ? r.depth : null]))
      .toEqual([
        ["g:y1", 0],
        // October is outside the month range, and still drawn: it is y1's.
        ["g:m10", 1],
        ["g:m11", 1],
        ["g:wLate", 2],
        ["g:m1", 1],
        ["g:wDone", 2],
        ["g:wDone:t:t3", 3],
        ["g:m1:t:t2", 2],
        ["g:m1:t:t1", 2],
      ]);
  });

  it("puts a goal that has a goal above at the top of its own chart", () => {
    expect(buildRoot("m1").map((r) => r.key)).toEqual([
      "g:m1",
      "g:wDone",
      "g:wDone:t:t3",
      "g:m1:t:t2",
      "g:m1:t:t1",
    ]);
  });

  it("draws a goal outside the range with its own todos", () => {
    const rows = buildRoot("far");
    expect(rows.map((r) => r.key)).toEqual(["g:far", "g:far:t:t8"]);
  });

  it("draws nothing for a goal that is gone", () => {
    expect(buildRoot("gone")).toEqual([]);
    expect(buildRoot("nope")).toEqual([]);
  });
});
