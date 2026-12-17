import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { monthGridKeys, WEEK_STARTS_ON } from "@life-editor/shared";
import { CalendarTab } from "../src/schedule/CalendarTab";
import type { UseRoutineRangeFillArgs } from "../src/schedule/useRoutineRangeFill";
import { stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #3002 — the narrow month slides with the months either side showing, and
 * NONE of that may widen what the repeat fill writes. The range handed to
 * useRoutineRangeFill (and from it to `fillRoutineItemsForDateRange`, which
 * creates rows) stays the anchored month's grid, exactly as before: the
 * neighbours are drawn from rows already read, never fetched or filled.
 *
 * CalendarTab mounts through the harness at narrow width with the REAL narrow
 * layout, so the drag below is the one a finger makes. Motion is switched on
 * through the app's own setting (jsdom has no matchMedia, which reads as
 * "reduce"), and frames are run by hand.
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
vi.mock("../src/schedule/useRoutineRangeFill", () => ({
  useRoutineRangeFill: (args: UseRoutineRangeFillArgs) => {
    fillArgs.push(args);
  },
}));

/** The month grid's first and last day — the window the fill always had. */
function gridRange(key: string): string {
  const rows = monthGridKeys(key, WEEK_STARTS_ON);
  return `${rows[0]![0]}..${rows.at(-1)!.at(-1)}`;
}

const filled = () =>
  new Set(fillArgs.map((a) => `${a.rangeStart}..${a.rangeEnd}`));

let frames: FrameRequestCallback[] = [];

beforeEach(() => {
  resetHarness();
  fillArgs.length = 0;
  harness.isWide = false;
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  document.documentElement.setAttribute("data-reduce-motion", "off");
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-reduce-motion");
});

function pointer(type: string, clientX: number): Event {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY: 300,
  });
}

describe("the sliding month leaves the repeat fill's range alone (#3002)", () => {
  it("fills the anchored month's grid only, while the neighbours show and after a page", () => {
    // The harness's provider day is 2026-09-26, so the calendar opens on September.
    const { container } = render(
      <CalendarTab dataService={stubDataService()} />,
    );
    expect(filled()).toEqual(new Set([gridRange("2026-09-26")]));

    const grid = screen.getByRole("grid", { name: "scheduleScreen.calendar" });
    const cell = grid.querySelector("[data-month-cell='2026-09-15']")!;
    // jsdom measures 0, so the slide falls back to window.innerWidth.
    const width = window.innerWidth;
    fireEvent(cell, pointer("pointerdown", 600));
    fireEvent(cell, pointer("pointermove", 590));
    fireEvent(cell, pointer("pointermove", 400));

    // Both neighbouring months are on the strip now...
    expect(container.querySelectorAll("[data-month-neighbour]").length).toBe(2);
    // ...and the fill was handed nothing wider than September's grid.
    expect(filled()).toEqual(new Set([gridRange("2026-09-26")]));

    fireEvent(cell, pointer("pointermove", 600 - width * 0.5));
    fireEvent(cell, pointer("pointerup", 600 - width * 0.5));
    act(() => frames.splice(0).forEach((cb) => cb(0)));
    act(() => frames.splice(0).forEach((cb) => cb(0)));

    // One page forward: October's grid joins, and nothing else ever did.
    expect(fillArgs.at(-1)).toMatchObject({
      rangeStart: monthGridKeys("2026-10-01", WEEK_STARTS_ON)[0]![0],
    });
    expect(filled()).toEqual(
      new Set([gridRange("2026-09-26"), gridRange("2026-10-01")]),
    );
  });
});
