// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, it, expect } from "vitest";
import {
  GOAL_PARENT_KINDS,
  GOAL_TODO_LINK_COLUMNS,
  GOALS_PAYLOAD_COLUMNS,
  assertGoalParentKind,
  goalCreateToRows,
  goalUpdatesToPatches,
  rowToGoalTodoLink,
  rowsToGoal,
  type GoalsPayloadRow,
  type ItemsMetaGoalRow,
} from "../src/services/goalMapper";
import { goalParentOptions } from "../src/components/goalTree/buildGoalTreeModel";
import type { Goal, GoalKind } from "../src/types/goal";

/*
 * goalMapper (#2103) — the 2-row split of a goal (0034) and the two rules the
 * DB leaves to the app: the period key's real shape (a week is a Sunday) and
 * the parent order year → month → week. The DB-Q2 bump is asserted on the
 * payload-only patches, which are the ones that would otherwise skip it.
 */

const NOW = "2026-10-06T09:00:00.000Z";

const meta: ItemsMetaGoalRow = {
  id: "goal-1",
  user_id: "u1",
  role: "goal",
  title: "Run 3 times a week",
  is_deleted: false,
  deleted_at: null,
  created_at: "2026-10-04T00:00:00.000Z",
  updated_at: "2026-10-05T00:00:00.000Z",
};

const payload: GoalsPayloadRow = {
  item_id: "goal-1",
  user_id: "u1",
  period_kind: "week",
  period_key: "2026-10-04",
  sort_order: 2,
  parent_goal_id: "goal-m",
  manual_achieved_at: null,
  period_end_decision: "carried",
  decided_at: "2026-10-10T20:00:00.000Z",
  carried_from_goal_id: "goal-0",
  legacy_key: "week:2026-10-04:0",
};

describe("rowsToGoal", () => {
  it("joins the two rows into one Goal", () => {
    expect(rowsToGoal(meta, payload)).toEqual({
      id: "goal-1",
      title: "Run 3 times a week",
      periodKind: "week",
      periodKey: "2026-10-04",
      sortOrder: 2,
      parentGoalId: "goal-m",
      manualAchievedAt: null,
      periodEndDecision: "carried",
      decidedAt: "2026-10-10T20:00:00.000Z",
      carriedFromGoalId: "goal-0",
      legacyKey: "week:2026-10-04:0",
      // A row read before 0044 has neither column (#2366).
      startDate: null,
      endDate: null,
      // And none of 0047's either (#3123).
      hasTimechart: false,
      // Nor 0048's (#3213): never arranged on the timechart.
      chartOrder: null,
      isDeleted: false,
      createdAt: "2026-10-04T00:00:00.000Z",
      updatedAt: "2026-10-05T00:00:00.000Z",
    });
  });

  it("refuses a pair that is not the same goal", () => {
    expect(() => rowsToGoal(meta, { ...payload, item_id: "goal-2" })).toThrow(
      /row mismatch/,
    );
    expect(() =>
      rowsToGoal({ ...meta, role: "task" as "goal" }, payload),
    ).toThrow(/expected "goal"/);
  });
});

describe("goalCreateToRows", () => {
  it("builds a role=goal meta row and an empty-state payload", () => {
    const { meta: m, payload: p } = goalCreateToRows(
      {
        id: "goal-9",
        title: "Ship goals",
        periodKind: "month",
        periodKey: "2026-10",
      },
      "u1",
    );
    expect(m).toEqual({
      id: "goal-9",
      user_id: "u1",
      role: "goal",
      title: "Ship goals",
      is_deleted: false,
      deleted_at: null,
    });
    expect(p).toMatchObject({
      item_id: "goal-9",
      period_kind: "month",
      period_key: "2026-10",
      sort_order: 0,
      parent_goal_id: null,
      manual_achieved_at: null,
      period_end_decision: null,
      decided_at: null,
    });
  });

  it.each([
    ["week", "2026-10-05"], // a Monday
    ["week", "2026-02-31"],
    ["month", "2026-13"],
    ["year", "26"],
  ] as const)("rejects a %s key %s", (kind, key) => {
    expect(() =>
      goalCreateToRows(
        { id: "g", title: "t", periodKind: kind, periodKey: key },
        "u1",
      ),
    ).toThrow(/period key/);
  });
});

describe("a goal's own date range (#2366)", () => {
  it("reads the 0044 columns", () => {
    const goal = rowsToGoal(meta, {
      ...payload,
      start_date: "2026-10-04",
      end_date: "2026-10-20",
    });
    expect(goal).toMatchObject({
      startDate: "2026-10-04",
      endDate: "2026-10-20",
    });
  });

  it("writes the range only when one is given", () => {
    const base = {
      id: "g",
      title: "t",
      periodKind: "week" as const,
      periodKey: "2026-10-04",
    };
    expect(goalCreateToRows(base, "u1").payload).not.toHaveProperty(
      "start_date",
    );
    expect(
      goalCreateToRows(
        { ...base, startDate: "2026-10-04", endDate: "2026-10-20" },
        "u1",
      ).payload,
    ).toMatchObject({ start_date: "2026-10-04", end_date: "2026-10-20" });
  });

  it("refuses half a range and one that runs backwards", () => {
    const base = {
      id: "g",
      title: "t",
      periodKind: "week" as const,
      periodKey: "2026-10-04",
    };
    expect(() =>
      goalCreateToRows({ ...base, startDate: "2026-10-04" }, "u1"),
    ).toThrow(/both a start and an end/);
    expect(() =>
      goalCreateToRows(
        { ...base, startDate: "2026-10-20", endDate: "2026-10-04" },
        "u1",
      ),
    ).toThrow(/before it starts/);
  });

  it("moves the range as a pair and still bumps the meta row", () => {
    const { metaPatch, payloadPatch } = goalUpdatesToPatches(
      { startDate: "2026-10-04", endDate: "2026-10-20" },
      "2026-10-05T00:00:00.000Z",
    );
    expect(metaPatch).toEqual({ updated_at: "2026-10-05T00:00:00.000Z" });
    expect(payloadPatch).toEqual({
      start_date: "2026-10-04",
      end_date: "2026-10-20",
    });
    expect(
      goalUpdatesToPatches({ startDate: null, endDate: null }, "x")
        .payloadPatch,
    ).toEqual({ start_date: null, end_date: null });
  });
});

describe("goalUpdatesToPatches", () => {
  it("bumps items_meta.updated_at on a payload-only patch (DB-Q2)", () => {
    const { metaPatch, payloadPatch } = goalUpdatesToPatches(
      { sortOrder: 1 },
      NOW,
    );
    expect(metaPatch).toEqual({ updated_at: NOW });
    expect(payloadPatch).toEqual({ sort_order: 1 });
  });

  it("puts the title on items_meta, not on the payload", () => {
    const { metaPatch, payloadPatch } = goalUpdatesToPatches(
      { title: "New" },
      NOW,
    );
    expect(metaPatch).toEqual({ updated_at: NOW, title: "New" });
    expect(payloadPatch).toEqual({});
  });

  it("stamps decided_at with the decision and clears it with it", () => {
    expect(
      goalUpdatesToPatches({ periodEndDecision: "achieved" }, NOW).payloadPatch,
    ).toEqual({ period_end_decision: "achieved", decided_at: NOW });
    expect(
      goalUpdatesToPatches({ periodEndDecision: null }, NOW).payloadPatch,
    ).toEqual({ period_end_decision: null, decided_at: null });
  });

  it("writes an explicit null for a cleared parent / hand mark", () => {
    expect(
      goalUpdatesToPatches({ parentGoalId: null, manualAchievedAt: null }, NOW)
        .payloadPatch,
    ).toEqual({ parent_goal_id: null, manual_achieved_at: null });
  });

  it("treats an undefined value as not mentioned, not as a clear", () => {
    expect(
      goalUpdatesToPatches(
        {
          parentGoalId: undefined,
          manualAchievedAt: undefined,
          periodEndDecision: undefined,
        },
        NOW,
      ),
    ).toEqual({ metaPatch: { updated_at: NOW }, payloadPatch: {} });
  });
});

describe("assertGoalParentKind (#2399)", () => {
  it("allows a parent of any longer period, a week straight under a year too", () => {
    expect(() => assertGoalParentKind("t", "week", "month")).not.toThrow();
    expect(() => assertGoalParentKind("t", "week", "year")).not.toThrow();
    expect(() => assertGoalParentKind("t", "month", "year")).not.toThrow();
  });

  it("refuses a month or a year under a week, and the same period", () => {
    expect(() => assertGoalParentKind("t", "month", "week")).toThrow(
      /expected year/,
    );
    // A year's only possible parent is a goal with no period (#3123).
    expect(() => assertGoalParentKind("t", "year", "week")).toThrow(
      /expected free/,
    );
    expect(() => assertGoalParentKind("t", "year", "month")).toThrow(
      /expected free/,
    );
    expect(() => assertGoalParentKind("t", "year", "year")).toThrow(
      /expected free/,
    );
    expect(() => assertGoalParentKind("t", "month", "month")).toThrow(
      /expected year/,
    );
    expect(() => assertGoalParentKind("t", "week", "week")).toThrow(
      /expected month or year or free/,
    );
  });

  it("lets a goal with no period hold all three, and gives it no parent (#3123)", () => {
    for (const child of ["year", "month", "week"] as const) {
      expect(() => assertGoalParentKind("t", child, null)).not.toThrow();
    }
    for (const parent of ["year", "month", "week", null] as const) {
      expect(() => assertGoalParentKind("t", null, parent)).toThrow(
        /has no parent/,
      );
    }
  });

  it("agrees with what the tree offers, for every pair of kinds", () => {
    const KEYS = { year: "2026", month: "2026-10", week: "2026-10-04" };
    const kinds: readonly GoalKind[] = ["free", "year", "month", "week"];
    // A goal with no period over October, which every other one meets.
    const asGoal = (id: string, kind: GoalKind): Goal => ({
      id,
      title: id,
      periodKind: kind === "free" ? null : kind,
      periodKey: kind === "free" ? null : KEYS[kind],
      ...(kind === "free"
        ? { startDate: "2026-10-01", endDate: "2026-10-31" }
        : {}),
      sortOrder: 0,
      parentGoalId: null,
      manualAchievedAt: null,
      periodEndDecision: null,
      decidedAt: null,
      carriedFromGoalId: null,
      legacyKey: null,
      isDeleted: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
    for (const child of kinds) {
      for (const parent of kinds) {
        const allowed = GOAL_PARENT_KINDS[child].includes(parent);
        const offered = goalParentOptions(
          [asGoal("parent", parent)],
          asGoal("child", child),
        );
        expect(offered.length > 0).toBe(allowed);
      }
    }
  });
});

describe("a goal with no period (#3123, 0047)", () => {
  const free = {
    id: "goal-f",
    title: "Learn to swim",
    periodKind: null,
    periodKey: null,
    startDate: "2026-11-01",
    endDate: "2026-12-15",
  };

  it("reads the null pair and the timechart mark", () => {
    const goal = rowsToGoal(meta, {
      ...payload,
      period_kind: null,
      period_key: null,
      parent_goal_id: null,
      start_date: "2026-11-01",
      end_date: "2026-12-15",
      has_timechart: true,
    });
    expect(goal).toMatchObject({
      periodKind: null,
      periodKey: null,
      startDate: "2026-11-01",
      endDate: "2026-12-15",
      hasTimechart: true,
    });
    expect(GOALS_PAYLOAD_COLUMNS).toContain("has_timechart");
  });

  it("writes a goal with no period, with its days and the mark", () => {
    expect(
      goalCreateToRows({ ...free, hasTimechart: true }, "u1").payload,
    ).toMatchObject({
      period_kind: null,
      period_key: null,
      parent_goal_id: null,
      start_date: "2026-11-01",
      end_date: "2026-12-15",
      has_timechart: true,
    });
    expect(goalCreateToRows(free, "u1").payload.has_timechart).toBe(false);
  });

  it("refuses one without its days, with a parent, or with half a pair", () => {
    expect(() =>
      goalCreateToRows({ ...free, startDate: null, endDate: null }, "u1"),
    ).toThrow(/needs its first and last day/);
    expect(() =>
      goalCreateToRows({ ...free, parentGoalId: "goal-y" }, "u1"),
    ).toThrow(/no goal above it/);
    expect(() =>
      goalCreateToRows({ ...free, periodKind: "month" }, "u1"),
    ).toThrow(/together or not at all/);
    expect(() =>
      goalCreateToRows({ ...free, periodKey: "2026-11" }, "u1"),
    ).toThrow(/together or not at all/);
  });

  it("writes a kind change as ONE patch: kind, key, days and parent", () => {
    const toFree = goalUpdatesToPatches(
      {
        periodKind: null,
        periodKey: null,
        startDate: "2026-10-01",
        endDate: "2026-10-31",
        parentGoalId: null,
      },
      NOW,
    );
    expect(toFree.metaPatch).toEqual({ updated_at: NOW });
    expect(toFree.payloadPatch).toEqual({
      period_kind: null,
      period_key: null,
      start_date: "2026-10-01",
      end_date: "2026-10-31",
      parent_goal_id: null,
    });
    const toMonth = goalUpdatesToPatches(
      {
        periodKind: "month",
        periodKey: "2026-10",
        startDate: null,
        endDate: null,
        parentGoalId: "goal-y",
      },
      NOW,
    );
    expect(toMonth.payloadPatch).toEqual({
      period_kind: "month",
      period_key: "2026-10",
      start_date: null,
      end_date: null,
      parent_goal_id: "goal-y",
    });
  });

  it("takes the parent off in the same patch when it is not mentioned", () => {
    expect(
      goalUpdatesToPatches(
        {
          periodKind: null,
          periodKey: null,
          startDate: "2026-10-01",
          endDate: "2026-10-31",
        },
        NOW,
      ).payloadPatch,
    ).toMatchObject({ parent_goal_id: null });
  });

  it("refuses a kind change without its days, with a parent, or half a pair", () => {
    expect(() =>
      goalUpdatesToPatches({ periodKind: null, periodKey: null }, NOW),
    ).toThrow(/needs its first and last day/);
    expect(() =>
      goalUpdatesToPatches(
        {
          periodKind: null,
          periodKey: null,
          startDate: "2026-10-01",
          endDate: "2026-10-31",
          parentGoalId: "goal-y",
        },
        NOW,
      ),
    ).toThrow(/no goal above it/);
    expect(() => goalUpdatesToPatches({ periodKind: "month" }, NOW)).toThrow(
      /change together/,
    );
    expect(() =>
      goalUpdatesToPatches({ periodKind: "week", periodKey: "2026-10-05" }, NOW),
    ).toThrow(/period key/);
  });

  it("writes the timechart mark on its own", () => {
    expect(
      goalUpdatesToPatches({ hasTimechart: true }, NOW).payloadPatch,
    ).toEqual({ has_timechart: true });
  });
});

describe("a goal's place on the timechart (#3213, 0048)", () => {
  it("reads the number, 0 included", () => {
    expect(rowsToGoal(meta, { ...payload, chart_order: 0 }).chartOrder).toBe(0);
    expect(GOALS_PAYLOAD_COLUMNS.split(", ")).toContain("chart_order");
  });

  it("writes it on its own, clears it with null, and still bumps the meta row", () => {
    expect(goalUpdatesToPatches({ chartOrder: 3 }, NOW)).toEqual({
      metaPatch: { updated_at: NOW },
      payloadPatch: { chart_order: 3 },
    });
    expect(
      goalUpdatesToPatches({ chartOrder: null }, NOW).payloadPatch,
    ).toEqual({ chart_order: null });
    expect(
      goalUpdatesToPatches({ chartOrder: undefined }, NOW).payloadPatch,
    ).toEqual({});
  });

  it("leaves a new goal unarranged", () => {
    const { payload: created } = goalCreateToRows(
      { id: "goal-c", title: "t", periodKind: "month", periodKey: "2026-10" },
      "u1",
    );
    expect(created).not.toHaveProperty("chart_order");
  });

  it("reads and carries a link's own number", () => {
    const row = {
      id: "l1",
      user_id: "u1",
      goal_id: "goal-1",
      todo_id: "task-1",
      is_deleted: false,
      deleted_at: null,
      created_at: NOW,
      updated_at: NOW,
    };
    expect(rowToGoalTodoLink({ ...row, chart_order: 2 }).chartOrder).toBe(2);
    expect(rowToGoalTodoLink(row).chartOrder).toBeNull();
    expect(GOAL_TODO_LINK_COLUMNS.split(", ")).toContain("chart_order");
  });
});
