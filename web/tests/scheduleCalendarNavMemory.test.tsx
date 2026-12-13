import { describe, it, expect, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import type { DataService } from "@life-editor/shared";
import { ScheduleScreen } from "../src/schedule/ScheduleScreen";
import {
  createCalendarNavMemory,
  useCalendarNav,
  type CalendarNavMemory,
} from "../src/schedule/useCalendarNav";

/*
 * #3081 — the Calendar keeps its place across a look at the Timechart.
 *
 * The two tabs unmount each other, so the month the calendar was on has to be
 * held by something that outlives them. CalendarTab needs the whole Provider
 * chain to render, so a probe stands in for it here and runs the REAL
 * `useCalendarNav` with the memory ScheduleScreen hands down: what is pinned is
 * the host's wiring (one memory, stable across the switch, gone with the
 * section) and the hook's use of it. No coordinate is read.
 */

vi.mock("../src/schedule/CalendarTab", async () => {
  const nav = await import("../src/schedule/useCalendarNav");
  return {
    CalendarTab: ({ navMemory }: { navMemory?: CalendarNavMemory }) => {
      const { anchorDate, view, step, setView } = nav.useCalendarNav(
        true,
        undefined,
        navMemory,
      );
      return (
        <div data-testid="calendar-probe">
          <output data-testid="anchor">{anchorDate}</output>
          <output data-testid="view">{view}</output>
          <button type="button" onClick={() => step(1)}>
            next
          </button>
          <button type="button" onClick={() => setView("month")}>
            month
          </button>
          <button type="button" onClick={() => setView("week")}>
            week
          </button>
        </div>
      );
    },
  };
});
vi.mock("../src/schedule/TimechartTab", () => ({
  TimechartTab: () => <div data-testid="timechart-probe" />,
}));
vi.mock("../src/schedule/RoutineScheduleSync", () => ({
  RoutineScheduleSync: () => null,
}));

const DS = {} as DataService;

function shown(): { anchor: string; view: string } {
  return {
    anchor: screen.getByTestId("anchor").textContent ?? "",
    view: screen.getByTestId("view").textContent ?? "",
  };
}

describe("Schedule keeps the calendar's place across its tabs (#3081)", () => {
  it("comes back to the month and the view it left", () => {
    const { rerender } = render(<ScheduleScreen dataService={DS} />);
    const opened = shown();

    fireEvent.click(screen.getByRole("button", { name: "month" }));
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    const left = shown();
    expect(left.view).toBe("month");
    expect(left.anchor.slice(0, 7)).not.toBe(opened.anchor.slice(0, 7));

    rerender(<ScheduleScreen dataService={DS} tab="timechart" />);
    // Unmounted, not hidden — the state really is gone from the tab.
    expect(screen.queryByTestId("calendar-probe")).toBeNull();
    screen.getByTestId("timechart-probe");

    rerender(<ScheduleScreen dataService={DS} tab="calendar" />);
    expect(shown()).toEqual(left);
  });

  it("keeps a view that differs from the saved opening view", () => {
    const { rerender } = render(<ScheduleScreen dataService={DS} />);
    const opening = shown().view;
    const other = opening === "week" ? "month" : "week";

    fireEvent.click(screen.getByRole("button", { name: other }));
    rerender(<ScheduleScreen dataService={DS} tab="timechart" />);
    rerender(<ScheduleScreen dataService={DS} tab="calendar" />);

    expect(shown().view).toBe(other);
  });

  it("opens on today again once the section itself was left", () => {
    const first = render(<ScheduleScreen dataService={DS} />);
    const today = shown().anchor;
    fireEvent.click(screen.getByRole("button", { name: "month" }));
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    expect(shown().anchor).not.toBe(today);
    first.unmount();

    render(<ScheduleScreen dataService={DS} />);
    expect(shown().anchor).toBe(today);
  });
});

describe("useCalendarNav — the remembered place (#3081)", () => {
  it("starts from what the memory holds", () => {
    const memory = createCalendarNavMemory();
    memory.remember({ anchorDate: "2031-03-14", view: "month" });

    const { result } = renderHook(() =>
      useCalendarNav(true, "2031-01-05", memory),
    );

    expect(result.current.anchorDate).toBe("2031-03-14");
    expect(result.current.view).toBe("month");
  });

  it("reports each move, so an unmount at any moment loses nothing", () => {
    const memory = createCalendarNavMemory();
    const { result } = renderHook(() =>
      useCalendarNav(true, "2031-01-05", memory),
    );

    act(() => result.current.setAnchorDate("2031-02-20"));
    act(() => result.current.setView("month"));

    expect(memory.read()).toEqual({ anchorDate: "2031-02-20", view: "month" });
  });

  it("an intent that moves the anchor after the mount wins over the memory", () => {
    const memory = createCalendarNavMemory();
    memory.remember({ anchorDate: "2031-03-14", view: "month" });
    const { result } = renderHook(() =>
      useCalendarNav(true, "2031-01-05", memory),
    );

    // What CalendarTab's pending-intent effects do once mounted.
    act(() => result.current.setAnchorDate("2031-06-01"));

    expect(result.current.anchorDate).toBe("2031-06-01");
    expect(memory.read()?.anchorDate).toBe("2031-06-01");
  });

  it("remembers a calendar left on today as today, not as that date", () => {
    const memory = createCalendarNavMemory();
    const first = renderHook(() => useCalendarNav(true, "2031-01-05", memory));
    expect(memory.read()?.anchorDate).toBeNull();
    first.unmount();

    // The tab stayed away past midnight.
    const { result } = renderHook(() =>
      useCalendarNav(true, "2031-01-06", memory),
    );
    expect(result.current.anchorDate).toBe("2031-01-06");
  });

  it("behaves as before for a caller with no memory", () => {
    const { result } = renderHook(() => useCalendarNav(true, "2031-01-05"));
    expect(result.current.anchorDate).toBe("2031-01-05");
  });
});
