// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import {
  buildTimechartRows,
  moveTimechartRow,
  planTimechartOrder,
  timechartDropIndex,
  timechartDropLine,
  timechartRange,
  timechartRowMove,
  timechartSiblings,
  type Goal,
  type TimechartLink,
  type TimechartOrderWrite,
  type TimechartRow,
  type TimechartRowMove,
  type TodoNode,
} from "../src";
import { makeTodo } from "./helpers/nodeFixtures";

/*
 * Moving the timechart's rows by hand (#3213). Today is 2026-12-16. As drawn:
 *
 *   y1    2026
 *   ├ mA  2026-12
 *   │ ├ wA  week 12-13
 *   │ ├ a1  todo of mA, 12-01
 *   │ ├ a2  todo of mA, 12-02
 *   │ └ a3  todo of mA, undated
 *   ├ mB  2026-12
 *   │ └ b1  todo of mB
 *   └ mC  2026-12
 *   y2    2026
 *   Todos with no goal
 *   ├ l1  12-05
 *   └ l2  undated
 *
 * Nothing is arranged, so each list stands in its standard order.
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

function todo(id: string, day: number | null): TodoNode {
  return makeTodo({
    id,
    title: id,
    status: "NOT_STARTED",
    scheduledAt:
      day === null ? undefined : new Date(2026, 11, day, 9, 0).toISOString(),
    isAllDay: day === null ? undefined : true,
  });
}

interface Sources {
  goals: Goal[];
  links: TimechartLink[];
  todos: TodoNode[];
}

const year = (id: string, sortOrder: number): Goal =>
  goal({ id, periodKind: "year", periodKey: "2026", sortOrder });

const SOURCES: Sources = {
  goals: [
    year("y1", 0),
    year("y2", 1),
    goal({ id: "mA", parentGoalId: "y1", sortOrder: 0 }),
    goal({ id: "mB", parentGoalId: "y1", sortOrder: 1 }),
    goal({ id: "mC", parentGoalId: "y1", sortOrder: 2 }),
    goal({
      id: "wA",
      periodKind: "week",
      periodKey: "2026-12-13",
      parentGoalId: "mA",
    }),
  ],
  links: [
    { goalId: "mA", todoId: "a1", isDeleted: false },
    { goalId: "mA", todoId: "a2", isDeleted: false },
    { goalId: "mA", todoId: "a3", isDeleted: false },
    { goalId: "mB", todoId: "b1", isDeleted: false },
  ],
  todos: [
    todo("a1", 1),
    todo("a2", 2),
    todo("a3", null),
    todo("b1", 3),
    todo("l1", 5),
    todo("l2", null),
  ],
};

function rowsOf(sources: Sources): TimechartRow[] {
  return buildTimechartRows({
    ...sources,
    todayKey: TODAY,
    range: timechartRange("month", TODAY),
    untitled: "Untitled",
  });
}

const keysOf = (rows: readonly TimechartRow[]): string[] =>
  rows.map((r) => r.key);

const ROWS = rowsOf(SOURCES);

function moveOf(
  rows: readonly TimechartRow[],
  key: string,
  to: number,
): TimechartRowMove {
  const move = timechartRowMove(rows, key, to);
  if (!move) throw new Error(`${key} does not move to ${to}`);
  return move;
}

/** What the host saves: the numbers of a plan put into the sources. */
function applied(
  sources: Sources,
  move: TimechartRowMove,
  writes: readonly TimechartOrderWrite[],
): Sources {
  const next = new Map(writes.map((w) => [w.id, w.after]));
  const { group } = move;
  const inList = <T extends { id: string; chartOrder?: number | null }>(
    list: T[],
  ): T[] =>
    list.map((n) => (next.has(n.id) ? { ...n, chartOrder: next.get(n.id) } : n));
  if (group.kind === "goals") {
    return { ...sources, goals: inList(sources.goals) };
  }
  if (group.kind === "looseTodos") {
    return { ...sources, todos: inList(sources.todos) };
  }
  return {
    ...sources,
    links: sources.links.map((l) =>
      l.goalId === group.goalId && next.has(l.todoId)
        ? { ...l, chartOrder: next.get(l.todoId) }
        : l,
    ),
  };
}

it("is laid out as the header says", () => {
  expect(keysOf(ROWS)).toEqual([
    "g:y1",
    "g:mA",
    "g:wA",
    "g:mA:t:a1",
    "g:mA:t:a2",
    "g:mA:t:a3",
    "g:mB",
    "g:mB:t:b1",
    "g:mC",
    "g:y2",
    "head:loose",
    "loose:t:l1",
    "loose:t:l2",
  ]);
});

describe("timechartSiblings", () => {
  it("keeps the four lists apart: a goal's goals from its todos, too", () => {
    const siblings = timechartSiblings(ROWS);
    expect(siblings.get("g:y1")).toEqual(["g:y1", "g:y2"]);
    expect(siblings.get("g:mB")).toEqual(["g:mA", "g:mB", "g:mC"]);
    expect(siblings.get("g:wA")).toEqual(["g:wA"]);
    expect(siblings.get("g:mA:t:a2")).toEqual([
      "g:mA:t:a1",
      "g:mA:t:a2",
      "g:mA:t:a3",
    ]);
    expect(siblings.get("loose:t:l1")).toEqual(["loose:t:l1", "loose:t:l2"]);
    expect(siblings.has("head:loose")).toBe(false);
  });
});

describe("timechartDropIndex", () => {
  it("takes the place of the sibling the row is over, or is under", () => {
    expect(timechartDropIndex(ROWS, "g:mC", "g:mA")).toBe(0);
    // Over a todo of mA: mC still takes mA's place.
    expect(timechartDropIndex(ROWS, "g:mC", "g:mA:t:a2")).toBe(0);
    expect(timechartDropIndex(ROWS, "g:mA", "g:mB:t:b1")).toBe(1);
    expect(timechartDropIndex(ROWS, "g:mA:t:a1", "g:mA:t:a3")).toBe(2);
  });

  it("goes nowhere over its own rows, another parent's, or the heading", () => {
    expect(timechartDropIndex(ROWS, "g:mA", "g:mA")).toBeNull();
    expect(timechartDropIndex(ROWS, "g:mA", "g:mA:t:a1")).toBeNull();
    // Another goal's todo, the goal itself, and a goal beside the todos.
    expect(timechartDropIndex(ROWS, "g:mA:t:a1", "g:mB:t:b1")).toBeNull();
    expect(timechartDropIndex(ROWS, "g:mA:t:a1", "g:mA")).toBeNull();
    expect(timechartDropIndex(ROWS, "g:mA:t:a1", "g:wA")).toBeNull();
    // A child goal over its parent, and over a goal at the top.
    expect(timechartDropIndex(ROWS, "g:mA", "g:y1")).toBeNull();
    expect(timechartDropIndex(ROWS, "g:mA", "g:y2")).toBeNull();
    // The loose list is not under the last goal at the top.
    expect(timechartDropIndex(ROWS, "g:y1", "loose:t:l1")).toBeNull();
    expect(timechartDropIndex(ROWS, "loose:t:l1", "g:mA:t:a1")).toBeNull();
    expect(timechartDropIndex(ROWS, "g:y1", "head:loose")).toBeNull();
    expect(timechartDropIndex(ROWS, "head:loose", "g:y1")).toBeNull();
  });
});

describe("timechartDropLine", () => {
  it("is above the row going up, and below all that hangs under it going down", () => {
    expect(timechartDropLine(ROWS, "g:mC", 0)).toEqual({
      rowKey: "g:mA",
      edge: "top",
    });
    expect(timechartDropLine(ROWS, "g:mA", 1)).toEqual({
      rowKey: "g:mB:t:b1",
      edge: "bottom",
    });
    expect(timechartDropLine(ROWS, "g:y2", 0)).toEqual({
      rowKey: "g:y1",
      edge: "top",
    });
  });

  it("is nowhere for a move that moves nothing", () => {
    expect(timechartDropLine(ROWS, "g:mA", 0)).toBeNull();
    expect(timechartDropLine(ROWS, "g:mA", 3)).toBeNull();
  });
});

describe("moveTimechartRow", () => {
  it("carries a goal's goals and todos with it", () => {
    expect(keysOf(moveTimechartRow(ROWS, "g:mA", 1))).toEqual([
      "g:y1",
      "g:mB",
      "g:mB:t:b1",
      "g:mA",
      "g:wA",
      "g:mA:t:a1",
      "g:mA:t:a2",
      "g:mA:t:a3",
      "g:mC",
      "g:y2",
      "head:loose",
      "loose:t:l1",
      "loose:t:l2",
    ]);
    expect(keysOf(moveTimechartRow(ROWS, "g:y2", 0)).slice(0, 3)).toEqual([
      "g:y2",
      "g:y1",
      "g:mA",
    ]);
  });

  it("leaves the rows alone for a place outside the list", () => {
    expect(moveTimechartRow(ROWS, "g:mC", 3)).toBe(ROWS);
    expect(moveTimechartRow(ROWS, "g:mA", -1)).toBe(ROWS);
    expect(moveTimechartRow(ROWS, "g:nobody", 0)).toBe(ROWS);
  });
});

describe("planTimechartOrder", () => {
  it("draws, once saved, exactly what the move showed", () => {
    // Every move of every row, from the unarranged chart and from one that
    // was arranged by the move before it.
    let sources = SOURCES;
    let moves = 0;
    for (const { key } of ROWS) {
      const count = timechartSiblings(ROWS).get(key)?.length ?? 0;
      for (let to = 0; to < count; to += 1) {
        const rows = rowsOf(sources);
        const move = timechartRowMove(rows, key, to);
        if (!move) continue;
        const shown = keysOf(moveTimechartRow(rows, key, to));
        sources = applied(sources, move, planTimechartOrder(move, sources));
        expect(keysOf(rowsOf(sources))).toEqual(shown);
        moves += 1;
      }
    }
    expect(moves).toBeGreaterThan(15);
  });

  it("numbers down to the moved row and leaves the rest unarranged", () => {
    const move = moveOf(ROWS, "g:mA:t:a2", 0);
    expect(move).toEqual({
      group: { kind: "goalTodos", goalId: "mA" },
      id: "a2",
      order: ["a2", "a1", "a3"],
    });
    expect(planTimechartOrder(move, SOURCES)).toEqual([
      { id: "a2", before: null, after: 0 },
    ]);
  });

  it("names the number each row held, and skips the rows that keep theirs", () => {
    const sources: Sources = {
      ...SOURCES,
      goals: SOURCES.goals.map((g) =>
        g.id === "mC"
          ? { ...g, chartOrder: 0 }
          : g.id === "mA"
            ? { ...g, chartOrder: 1 }
            : g,
      ),
    };
    // Drawn mC, mA, mB.
    const move = moveOf(rowsOf(sources), "g:mB", 1);
    expect(move.group).toEqual({ kind: "goals", parentGoalId: "y1" });
    expect(planTimechartOrder(move, sources)).toEqual([
      { id: "mB", before: null, after: 1 },
      { id: "mA", before: 1, after: 2 },
    ]);
  });

  it("keeps an arranged row that is not drawn in its place", () => {
    const sources: Sources = {
      ...SOURCES,
      goals: SOURCES.goals.map((g) => {
        const at = ["mA", "mB", "mC"].indexOf(g.id);
        return at === -1 ? g : { ...g, chartOrder: at };
      }),
    };
    // mB is filtered away: the rows show mA and mC, and mC goes up.
    const rows = rowsOf(sources).filter((r) => !r.key.startsWith("g:mB"));
    const saved = applied(
      sources,
      moveOf(rows, "g:mC", 0),
      planTimechartOrder(moveOf(rows, "g:mC", 0), sources),
    );
    expect(
      keysOf(rowsOf(saved)).filter((k) => /^g:m[ABC]$/.test(k)),
    ).toEqual(["g:mC", "g:mA", "g:mB"]);
  });

  it("does not write a hidden row that was never arranged", () => {
    const rows = ROWS.filter((r) => !r.key.startsWith("g:mB"));
    const writes = planTimechartOrder(moveOf(rows, "g:mA", 1), SOURCES);
    expect(writes.map((w) => w.id)).toEqual(["mC", "mA"]);
  });

  it("does not count a todo some goal holds among the loose ones", () => {
    const sources: Sources = {
      ...SOURCES,
      todos: SOURCES.todos.map((t) =>
        t.id === "a1" ? { ...t, chartOrder: 0 } : t,
      ),
    };
    const move = moveOf(rowsOf(sources), "loose:t:l2", 0);
    expect(move.group).toEqual({ kind: "looseTodos" });
    expect(planTimechartOrder(move, sources)).toEqual([
      { id: "l2", before: null, after: 0 },
    ]);
  });

  it("writes nothing for a row that left the list meanwhile", () => {
    expect(
      planTimechartOrder(
        { group: { kind: "looseTodos" }, id: "l9", order: ["l1", "l2"] },
        SOURCES,
      ),
    ).toEqual([]);
  });
});
