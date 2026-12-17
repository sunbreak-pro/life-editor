import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useShellNavigation } from "../src/hooks/useShellNavigation";

/*
 * #1153 — the three ways the shell asks for a todo, now that Schedule has no
 * Todo tab to switch to.
 *
 * Each used to be a tab set: `applyDestination` put `scheduleTab` on "todo"
 * and the Kanban read it on mount. The tray that replaced the board is a
 * SIDEBAR tab the Schedule section owns, and shell state cannot address a
 * right-hand drawer — so what used to be a destination is an intent the
 * section consumes. That swap is the whole surface under test here: a
 * destination that quietly lost its second half looks identical from
 * everywhere else (the section is right, the todo is simply never shown).
 *
 * Pinned at the hook. MainScreen needs the entire Provider chain to render,
 * and what breaks here is which flag is raised, not what it draws.
 */

beforeEach(() => {
  localStorage.clear();
});

describe("shell todo intents (#1153)", () => {
  it("lands nav:tasks on Schedule AND asks for the tray", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.handleNavigate("nav:tasks"));

    expect(result.current.section).toBe("schedule");
    // Without the flag this binding is indistinguishable from nav:schedule —
    // both would open the calendar and the user's "go to my todos" would land
    // somewhere else entirely.
    expect(result.current.pendingTodoTray).toBe(true);
  });

  it("leaves nav:schedule on the calendar", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.handleNavigate("nav:schedule"));

    expect(result.current.section).toBe("schedule");
    expect(result.current.pendingTodoTray).toBe(false);
  });

  it("consumes the tray intent once", () => {
    // A flag left standing re-opens the drawer every time the user comes back
    // to Schedule by any other route.
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.handleNavigate("nav:tasks"));
    act(() => result.current.consumeTodoTray());

    expect(result.current.pendingTodoTray).toBe(false);
  });

  it("sends global:new-task to Schedule with the create intent", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.handleNewTodo());

    expect(result.current.section).toBe("schedule");
    expect(result.current.pendingNewTodo).toBe(true);
  });

  it("drops the tray and new-todo flags when the user leaves Schedule (#3048)", () => {
    // Consumed on CalendarTab's mount today, so they rarely stand — but one
    // that did would open the drawer or the add dialog on the next visit.
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.handleNavigate("nav:tasks"));
    act(() => result.current.handleNewTodo());
    expect(result.current.pendingTodoTray).toBe(true);
    expect(result.current.pendingNewTodo).toBe(true);

    act(() => result.current.navigateTo({ section: "connect" }));

    expect(result.current.pendingTodoTray).toBe(false);
    expect(result.current.pendingNewTodo).toBe(false);
  });

  it("lands a '[[' task link on Schedule with the todo stashed", () => {
    // #370 / #507. The destination lost its tab, so the todo id is the only
    // thing left saying WHICH todo to open — the section alone would drop the
    // click on the floor.
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.navigateToItem({ id: "task-7", role: "task" }));

    expect(result.current.section).toBe("schedule");
    expect(result.current.pendingTodoSelect).toBe("task-7");
  });

  it("still lands a '[[' event link on Schedule", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.navigateToItem({ id: "si-3", role: "event" }));

    expect(result.current.section).toBe("schedule");
    expect(result.current.pendingTodoSelect).toBe(null);
  });
});

describe("nav:tags (#1849)", () => {
  // It sat on an explicit null after the Tags tab was retired (#310), so
  // Ctrl/⌘+5 did nothing. Connect is where tags are read and edited now.
  it("lands on Connect", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.handleNavigate("nav:tags"));

    expect(result.current.section).toBe("connect");
    expect(result.current.pendingTodoTray).toBe(false);
  });
});

describe("the Settings repeat list's show-next (#3040)", () => {
  // Settings sits outside every Schedule Provider, so the jump is an intent
  // the Schedule consumes — a section switch alone would open the calendar
  // with no repeat shown.
  it("lands on Schedule with the repeat to reveal", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("settings"));

    act(() => result.current.showRepeatNext("routine-9"));

    expect(result.current.section).toBe("schedule");
    expect(result.current.pendingRepeatReveal).toBe("routine-9");
  });

  it("consumes the intent once", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.showRepeatNext("routine-9"));
    act(() => result.current.consumeRepeatReveal());

    expect(result.current.pendingRepeatReveal).toBe(null);
  });

  it("raises nothing when the move is refused", async () => {
    // A refused navigation that still set the intent would jump the user to
    // this repeat on their next visit to Schedule.
    const { result } = renderHook(() =>
      useShellNavigation({ confirmLeave: () => Promise.resolve(false) }),
    );
    const before = result.current.section;

    await act(async () => result.current.showRepeatNext("routine-9"));

    expect(result.current.section).toBe(before);
    expect(result.current.pendingRepeatReveal).toBe(null);
  });

  it("drops an unconsumed intent when the user leaves for another section (#3048)", () => {
    // The Schedule waits on a routine list that has not answered; a jump left
    // standing would fire on the user's next visit, long after the press.
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.showRepeatNext("routine-9"));

    act(() => result.current.setSection("settings"));
    expect(result.current.pendingRepeatReveal).toBe(null);

    act(() => result.current.setSection("schedule"));
    expect(result.current.pendingRepeatReveal).toBe(null);
  });

  it("drops it on a destination move too (#3048)", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.showRepeatNext("routine-9"));

    act(() =>
      result.current.navigateTo({ section: "materials", tab: "notes" }),
    );

    expect(result.current.pendingRepeatReveal).toBe(null);
  });

  it("keeps it while the user stays on Schedule", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.showRepeatNext("routine-9"));

    act(() => result.current.navigateTo({ section: "schedule" }));

    expect(result.current.pendingRepeatReveal).toBe("routine-9");
  });

  it("drops an unconsumed intent when the user moves to the Timechart tab (#3140)", () => {
    // Only CalendarTab reads the jump. Left standing on the Timechart, it
    // would fire on the user's next visit to the Calendar, long after the
    // press.
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.showRepeatNext("routine-9"));

    act(() => result.current.setScheduleTab("timechart"));
    expect(result.current.pendingRepeatReveal).toBe(null);

    act(() => result.current.setScheduleTab("calendar"));
    expect(result.current.pendingRepeatReveal).toBe(null);
  });

  it("drops it when the goals open the Timechart (#3140)", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.showRepeatNext("routine-9"));

    act(() => result.current.openGoalsTimechart());

    expect(result.current.scheduleTab).toBe("timechart");
    expect(result.current.pendingRepeatReveal).toBe(null);
  });

  it("lands on the Calendar with the jump when the Timechart was last open (#3140)", () => {
    // The press switches the tab and raises the jump in one batch. Were the
    // Timechart seen beside the fresh jump, the drop above would eat it.
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("schedule"));
    act(() => result.current.setScheduleTab("timechart"));
    act(() => result.current.setSection("settings"));

    act(() => result.current.showRepeatNext("routine-9"));

    expect(result.current.section).toBe("schedule");
    expect(result.current.scheduleTab).toBe("calendar");
    expect(result.current.pendingRepeatReveal).toBe("routine-9");
  });

  it("keeps the jump through a leave guard that answers later (#3140)", async () => {
    // The guard runs the move in a promise callback, a different batching
    // path from the plain call above.
    const { result } = renderHook(() =>
      useShellNavigation({ confirmLeave: () => Promise.resolve(true) }),
    );
    await act(async () => result.current.setSection("schedule"));
    act(() => result.current.setScheduleTab("timechart"));
    await act(async () => result.current.setSection("settings"));

    await act(async () => result.current.showRepeatNext("routine-9"));

    expect(result.current.scheduleTab).toBe("calendar");
    expect(result.current.pendingRepeatReveal).toBe("routine-9");
  });

  it("leaves the todos and new-todo flags standing on the Timechart", () => {
    // #3140 narrows only the repeat jump. These two keep the section-only
    // rule from #3048.
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.handleNavigate("nav:tasks"));
    act(() => result.current.handleNewTodo());

    act(() => result.current.setScheduleTab("timechart"));

    expect(result.current.pendingTodoTray).toBe(true);
    expect(result.current.pendingNewTodo).toBe(true);
  });

  it("drops a pending intent on going back", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("settings"));
    act(() => result.current.showRepeatNext("routine-9"));

    act(() => result.current.goBack());

    expect(result.current.section).toBe("settings");
    expect(result.current.pendingRepeatReveal).toBe(null);
  });
});
