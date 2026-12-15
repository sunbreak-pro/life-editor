// @vitest-environment node (this suite touches no DOM)
import { describe, expect, it } from "vitest";
import {
  buildTimechartRows,
  DEFAULT_TIMECHART_FILTER,
  filterTimechartRows,
  foldTimechartRows,
  timechartFilterCount,
  timechartRange,
  type Goal,
  type TimechartFilter,
  type TimechartRow,
  type TodoNode,
} from "../src";
import { makeTodo } from "./helpers/nodeFixtures";

/*
 * The timechart's filter and folds (#3068). Today is Wednesday 2026-12-16 and
 * the range is the month scale's: 2026-11-01 up to 2027-03-01.
 *
 *   y   year 2026
 *   └ m   month 2026-12            — t-m (open) linked here
 *     └ w   week 12-13             — t-w (open, tagged "focus") linked here
 *   done  month 2026-12, marked achieved by hand
 *   loose todos: t-open (tagged "focus"), t-done (done 12-10)
 */

const TODAY = "2026-12-16";
const RANGE = timechartRange("month", TODAY);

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

function todo(
  id: string,
  status: "DONE" | "NOT_STARTED" = "NOT_STARTED",
): TodoNode {
  return makeTodo({
    id,
    title: id,
    status,
    scheduledAt: new Date(2026, 11, 10, 9, 0).toISOString(),
    isAllDay: true,
  });
}

const GOALS: Goal[] = [
  goal({ id: "y", periodKind: "year", periodKey: "2026" }),
  goal({ id: "m", parentGoalId: "y" }),
  goal({
    id: "w",
    periodKind: "week",
    periodKey: "2026-12-13",
    parentGoalId: "m",
  }),
  goal({ id: "done", sortOrder: 1, manualAchievedAt: "2026-12-01T00:00:00Z" }),
];
const TODOS = [
  todo("t-m"),
  todo("t-w"),
  todo("t-open"),
  todo("t-done", "DONE"),
];
const LINKS = [
  { goalId: "m", todoId: "t-m", isDeleted: false },
  { goalId: "w", todoId: "t-w", isDeleted: false },
];
const TAGGED = new Set(["t-w", "t-open"]);

const ROWS = buildTimechartRows({
  goals: GOALS,
  links: LINKS,
  todos: TODOS,
  todayKey: TODAY,
  range: RANGE,
  untitled: "Untitled",
});

/** Each row as "key@depth", to read the tree's shape at a glance. */
function shape(rows: readonly TimechartRow[]): string[] {
  return rows.map((row) =>
    row.kind === "looseHead" ? row.key : `${row.key}@${row.depth}`,
  );
}

function only(over: Partial<TimechartFilter>): TimechartFilter {
  return { ...DEFAULT_TIMECHART_FILTER, ...over };
}

describe("filterTimechartRows (#3068)", () => {
  it("leaves every row with no filter on", () => {
    expect(
      shape(filterTimechartRows(ROWS, DEFAULT_TIMECHART_FILTER, null)),
    ).toEqual(shape(ROWS));
    expect(shape(ROWS)).toEqual([
      "g:y@0",
      "g:m@1",
      "g:w@2",
      "g:w:t:t-w@3",
      "g:m:t:t-m@2",
      "g:done@0",
      "head:loose",
      "loose:t:t-open@0",
      "loose:t:t-done@0",
    ]);
  });

  it("moves a hidden goal's child goals up into its place, and hides its own todos", () => {
    const rows = filterTimechartRows(
      ROWS,
      only({ kinds: ["year", "week", "todo"] }),
      null,
    );
    // The month is gone with its todo; its week moves up one level.
    expect(shape(rows)).toEqual([
      "g:y@0",
      "g:w@1",
      "g:w:t:t-w@2",
      "head:loose",
      "loose:t:t-open@0",
      "loose:t:t-done@0",
    ]);
  });

  it("hides every todo when Todo is off, and the loose heading with them", () => {
    const rows = filterTimechartRows(
      ROWS,
      only({ kinds: ["year", "month", "week"] }),
      null,
    );
    expect(shape(rows)).toEqual(["g:y@0", "g:m@1", "g:w@2", "g:done@0"]);
  });

  it("hides achieved goals and done todos", () => {
    const rows = filterTimechartRows(ROWS, only({ showDone: false }), null);
    expect(shape(rows)).not.toContain("g:done@0");
    expect(shape(rows)).not.toContain("loose:t:t-done@0");
    expect(shape(rows)).toContain("loose:t:t-open@0");
  });

  it("keeps a goal with a tagged todo under it, and its ancestors", () => {
    const rows = filterTimechartRows(ROWS, only({ tagIds: ["focus"] }), TAGGED);
    expect(shape(rows)).toEqual([
      "g:y@0",
      "g:m@1",
      "g:w@2",
      "g:w:t:t-w@3",
      "head:loose",
      "loose:t:t-open@0",
    ]);
  });

  it("drops everything when the picked tag is on nothing", () => {
    expect(
      filterTimechartRows(ROWS, only({ tagIds: ["unused"] }), new Set()),
    ).toEqual([]);
  });
});

describe("foldTimechartRows (#3068)", () => {
  it("folds a goal and recomputes what still has children", () => {
    const filtered = filterTimechartRows(
      ROWS,
      only({ kinds: ["year", "month", "week"] }),
      null,
    );
    const rows = foldTimechartRows(filtered, new Set(["m"]));
    expect(shape(rows)).toEqual(["g:y@0", "g:m@1", "g:done@0"]);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const m = byKey.get("g:m");
    expect(m?.kind === "goal" && m.collapsed).toBe(true);
    // Its todos filtered away, the hand-marked goal has nothing to fold.
    const done = byKey.get("g:done");
    expect(done?.kind === "goal" && done.hasChildren).toBe(false);
  });

  it("folds the loose todos under their heading, which keeps the count", () => {
    const rows = foldTimechartRows(ROWS, new Set(["head:loose"]));
    const head = rows.at(-1);
    expect(head?.kind).toBe("looseHead");
    expect(head?.kind === "looseHead" && head.collapsed).toBe(true);
    expect(head?.kind === "looseHead" && head.count).toBe(2);
  });
});

describe("timechartFilterCount (#3068)", () => {
  it("counts each hidden kind, hidden done items and each tag", () => {
    expect(timechartFilterCount(DEFAULT_TIMECHART_FILTER)).toBe(0);
    expect(
      timechartFilterCount(
        only({ kinds: ["year", "todo"], showDone: false, tagIds: ["a", "b"] }),
      ),
      // free, month and week hidden (#3123), done hidden, two tags.
    ).toBe(6);
  });
});
