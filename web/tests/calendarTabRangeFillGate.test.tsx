import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { RoutineNode } from "@life-editor/shared";
import { CalendarTab } from "../src/schedule/CalendarTab";
import type { UseRoutineRangeFillArgs } from "../src/schedule/useRoutineRangeFill";
import { stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #2951 — CalendarTab hands the range fill the routine context's
 * `routinesConfirmed`, so the fill waits for the server's list. The fill's own
 * behaviour is in useRoutineRangeFill.test.tsx and, end to end with the real
 * Provider, in routineGenerationGate.test.tsx; this pins the wire between them.
 */

const { load, fillArgs } = vi.hoisted(() => ({
  load: async (
    key: keyof typeof import("./helpers/calendarTabHarness").modules,
  ) => (await import("./helpers/calendarTabHarness")).modules[key],
  fillArgs: [] as UseRoutineRangeFillArgs[],
}));
vi.mock("@life-editor/shared", async (orig) =>
  (await import("./helpers/calendarTabHarness")).mockShared(
    await orig<object>(),
  ),
);
vi.mock("../src/schedule/useScheduleMutations", () => load("mutations"));
vi.mock("../src/schedule/useVisibleRangeItems", () => load("range"));
vi.mock("../src/schedule/useTodoLinking", () => load("todoLinking"));
vi.mock("../src/schedule/useCreatePanelNotes", () => load("panelNotes"));
vi.mock("../src/schedule/ScheduleOverlayHost", () => load("overlays"));
vi.mock("../src/schedule/ScheduleSidebar", () => load("sidebar"));
vi.mock("../src/schedule/CalendarNarrowLayout", () => load("narrow"));
vi.mock("../src/schedule/CalendarDesktopLayout", () => load("desktop"));
vi.mock("../src/schedule/useRoutineRangeFill", () => ({
  useRoutineRangeFill: (args: UseRoutineRangeFillArgs) => {
    fillArgs.push(args);
  },
}));

const ROUTINE = { id: "routine-a", title: "A" } as RoutineNode;

beforeEach(() => {
  resetHarness();
  fillArgs.length = 0;
});

describe("CalendarTab wires the routine confirmation into the range fill (#2951)", () => {
  it.each([false, true])(
    "passes routinesConfirmed = %s through as `confirmed`",
    (confirmed) => {
      Object.assign(harness.routine, {
        routines: [ROUTINE],
        routinesConfirmed: confirmed,
      });
      render(<CalendarTab dataService={stubDataService()} />);

      const last = fillArgs.at(-1);
      expect(last?.confirmed).toBe(confirmed);
      expect(last?.routines).toEqual([ROUTINE]);
    },
  );
});
