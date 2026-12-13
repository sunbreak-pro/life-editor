import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  i18n,
  TIMECHART_KEY_COMMIT_DELAY_MS,
  ToastProvider,
  useUndoRedoContext,
  type DataService,
  type Goal,
} from "@life-editor/shared";
import { TimechartTab } from "../src/schedule/TimechartTab";
import { UndoRedoHost } from "../src/UndoRedoHost";
import { createBumpableSync, makeTodo, stubDataService } from "./helpers";

/*
 * #3067 — moving a goal's bar on the Schedule timechart: the arrow keys, a
 * pointer drag, the one save per move, the undo step and a refused write.
 *
 * No layout is read anywhere: a drag is driven by the `clientX` each event
 * carries, and the track's px per day is the month scale's 7 (wide). Today is
 * Wednesday 2026-12-16, so the month scale shows 2026-11-01 to 2027-02-28.
 * Only Date is faked; the keys' pause before a save is waited out for real.
 */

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
  // No range of its own: its bar is December, from the period key.
  goal({ id: "g-dec", title: "Ship the timechart" }),
  goal({
    id: "g-own",
    title: "Own range",
    periodKind: "week",
    periodKey: "2026-12-13",
    startDate: "2026-12-14",
    endDate: "2026-12-18",
    sortOrder: 1,
  }),
];

const TODOS = [
  makeTodo({ id: "t-1", title: "Write the rows", status: "DONE" }),
  makeTodo({ id: "t-2", title: "Draw the axis", status: "NOT_STARTED" }),
];

const LINKS = [
  { id: "l-1", goalId: "g-dec", todoId: "t-1", isDeleted: false },
  { id: "l-2", goalId: "g-dec", todoId: "t-2", isDeleted: false },
];

/** A service that remembers its goal writes, so a re-read shows them. */
function liveDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  let goals = GOALS.map((g) => ({ ...g }));
  const updateGoal = vi.fn(async (id: string, updates: Partial<Goal>) => {
    goals = goals.map((g) => (g.id === id ? { ...g, ...updates } : g));
    return goals.find((g) => g.id === id);
  });
  const ds = stubDataService({
    fetchGoals: vi.fn(async () => goals.map((g) => ({ ...g }))),
    fetchTodoTree: vi.fn().mockResolvedValue(TODOS),
    fetchGoalTodoLinks: vi.fn().mockResolvedValue(LINKS),
    updateGoal,
    ...over,
  });
  return { ds, updateGoal: (over.updateGoal ?? updateGoal) as typeof updateGoal };
}

/** The header's two buttons, and what each would do next. */
function HistoryButtons() {
  const { undo, redo, canUndo, canRedo } = useUndoRedoContext();
  return (
    <>
      <button type="button" onClick={() => undo()}>
        Header undo
      </button>
      <button type="button" onClick={() => redo()}>
        Header redo
      </button>
      <output aria-label="History">
        {`${canUndo() ? "undo" : "-"} ${canRedo() ? "redo" : "-"}`}
      </output>
    </>
  );
}

function mount(ds: DataService) {
  const { wrapper: SyncWrapper, sync } = createBumpableSync();
  render(
    <ToastProvider>
      <SyncWrapper>
        <UndoRedoHost>
          <TimechartTab dataService={ds} />
          <HistoryButtons />
        </UndoRedoHost>
      </SyncWrapper>
    </ToastProvider>,
  );
  return sync;
}

/** A goal's bar, by the title inside its name. */
const bar = (title: string): HTMLElement =>
  screen.getByRole("button", { name: new RegExp(`「${title}」`) });
/** The days its name reads out, "12/1 – 12/31". */
const days = (title: string): string =>
  /(\d+\/\d+ – \d+\/\d+)/.exec(bar(title).getAttribute("aria-label") ?? "")?.[1] ??
  "";

const history = () => screen.getByLabelText("History").textContent;
const press = (el: HTMLElement, key: string, shiftKey = false) =>
  fireEvent.keyDown(el, { key, shiftKey });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// jsdom has no PointerEvent, and RTL's pointer helpers drop `button`, so a
// MouseEvent typed as the pointer event carries `clientX` and `button: 0`.
function pointer(el: Element, type: string, clientX: number): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, clientX }),
    );
  });
}

async function ready(): Promise<void> {
  await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
  localStorage.clear();
  await i18n.changeLanguage("ja");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("moving a bar with the keyboard (#3067)", () => {
  it("saves three → presses once, as the pair of days, after the keys rest", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");
    expect(days("Ship the timechart")).toBe("12/1 – 12/31");

    press(el, "ArrowRight");
    press(el, "ArrowRight");
    press(el, "ArrowRight");
    // Drawn at once, not saved yet.
    expect(days("Ship the timechart")).toBe("12/4 – 1/3");
    expect(updateGoal).not.toHaveBeenCalled();

    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1), {
      timeout: 2000,
    });
    expect(updateGoal).toHaveBeenCalledWith("g-dec", {
      startDate: "2026-12-04",
      endDate: "2027-01-03",
    });
    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateGoal).toHaveBeenCalledTimes(1);
    // The re-read keeps it where it went.
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(days("Ship the timechart")).toBe("12/4 – 1/3");
  });

  it("moves only the end with Shift, never before the start, and saves on blur", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");

    for (let i = 0; i < 40; i++) press(el, "ArrowLeft", true);
    expect(days("Ship the timechart")).toBe("12/1 – 12/1");
    fireEvent.blur(el);

    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    expect(updateGoal).toHaveBeenCalledWith("g-dec", {
      startDate: "2026-12-01",
      endDate: "2026-12-01",
    });
  });

  it("lengthens by the end with Shift + →", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Own range");
    press(el, "ArrowRight", true);
    press(el, "ArrowRight", true);
    fireEvent.blur(el);
    await waitFor(() =>
      expect(updateGoal).toHaveBeenCalledWith("g-own", {
        startDate: "2026-12-14",
        endDate: "2026-12-20",
      }),
    );
  });

  it("puts the bar back on Escape and saves nothing", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");

    press(el, "ArrowRight");
    press(el, "ArrowRight");
    expect(days("Ship the timechart")).toBe("12/3 – 1/2");
    press(el, "Escape");
    expect(days("Ship the timechart")).toBe("12/1 – 12/31");
    fireEvent.blur(el);

    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateGoal).not.toHaveBeenCalled();
    expect(history()).toBe("- -");
  });

  it("saves the keys' move once when the chart goes away before they rest", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();

    press(bar("Ship the timechart"), "ArrowRight");
    press(bar("Ship the timechart"), "ArrowRight");
    expect(updateGoal).not.toHaveBeenCalled();
    // The tab closing, or the parent folding, takes the bar off the screen.
    cleanup();

    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    expect(updateGoal).toHaveBeenCalledWith("g-dec", {
      startDate: "2026-12-03",
      endDate: "2027-01-02",
    });
    // The pause that was running does not save it a second time.
    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateGoal).toHaveBeenCalledTimes(1);
  });

  it("ignores the keys of an IME conversion", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");
    fireEvent.keyDown(el, { key: "ArrowRight", keyCode: 229 });
    fireEvent.keyDown(el, { key: "ArrowRight", isComposing: true });
    expect(days("Ship the timechart")).toBe("12/1 – 12/31");
    fireEvent.blur(el);
    await wait(50);
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("takes no second move while the first is saving", async () => {
    const updateGoal = vi.fn(() => new Promise<Goal>(() => {}));
    const { ds } = liveDS({ updateGoal });
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");
    press(el, "ArrowRight");
    fireEvent.blur(el);
    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));

    expect(days("Ship the timechart")).toBe("12/2 – 1/1");
    expect(bar("Ship the timechart").getAttribute("aria-busy")).toBe("true");
    press(bar("Ship the timechart"), "ArrowRight");
    expect(days("Ship the timechart")).toBe("12/2 – 1/1");
    pointer(bar("Ship the timechart"), "pointerdown", 100);
    pointer(bar("Ship the timechart"), "pointermove", 130);
    expect(days("Ship the timechart")).toBe("12/2 – 1/1");
  });
});

describe("undoing a move (#3067)", () => {
  it("takes a goal with no range back to no range, and redoes the move", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");
    press(el, "ArrowLeft");
    fireEvent.blur(el);
    await waitFor(() => expect(history()).toBe("undo -"));

    fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
    await waitFor(() => expect(history()).toBe("- redo"));
    expect(updateGoal).toHaveBeenLastCalledWith("g-dec", {
      startDate: null,
      endDate: null,
    });
    await waitFor(() =>
      expect(days("Ship the timechart")).toBe("12/1 – 12/31"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Header redo" }));
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(updateGoal).toHaveBeenLastCalledWith("g-dec", {
      startDate: "2026-11-30",
      endDate: "2026-12-30",
    });
    await waitFor(() =>
      expect(days("Ship the timechart")).toBe("11/30 – 12/30"),
    );
  });

  it("takes a goal with its own range back to that range", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Own range");
    press(el, "ArrowRight");
    fireEvent.blur(el);
    await waitFor(() => expect(history()).toBe("undo -"));

    fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
    await waitFor(() => expect(history()).toBe("- redo"));
    expect(updateGoal).toHaveBeenLastCalledWith("g-own", {
      startDate: "2026-12-14",
      endDate: "2026-12-18",
    });
  });
});

describe("a refused save (#3067)", () => {
  it("puts the bar back and says the goal was not saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const updateGoal = vi.fn().mockRejectedValue(new Error("offline"));
    const { ds } = liveDS({ updateGoal });
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");
    press(el, "ArrowRight");
    press(el, "ArrowRight");
    fireEvent.blur(el);

    await screen.findByText(i18n.t("connect.goals.writeFailed"));
    await waitFor(() =>
      expect(days("Ship the timechart")).toBe("12/1 – 12/31"),
    );
    expect(updateGoal).toHaveBeenCalledTimes(1);
    // Nothing landed, so there is nothing to undo.
    expect(history()).toBe("- -");
    expect(bar("Ship the timechart").getAttribute("aria-busy")).toBeNull();
  });
});

describe("moving a bar with a pointer (#3067)", () => {
  it("drags the whole period by the days travelled, with the old place shown", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");

    pointer(el, "pointerdown", 100);
    // Under the threshold: still a press.
    pointer(el, "pointermove", 102);
    expect(document.querySelector("[data-bar-ghost]")).toBeNull();
    // Two days at 7px a day.
    pointer(el, "pointermove", 114);
    expect(days("Ship the timechart")).toBe("12/3 – 1/2");
    expect(document.querySelector("[data-bar-ghost]")).not.toBeNull();
    expect(updateGoal).not.toHaveBeenCalled();

    pointer(el, "pointerup", 114);
    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    expect(updateGoal).toHaveBeenCalledWith("g-dec", {
      startDate: "2026-12-03",
      endDate: "2027-01-02",
    });
    await waitFor(() =>
      expect(document.querySelector("[data-bar-ghost]")).toBeNull(),
    );
  });

  it("moves only the end when its grip is dragged", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const grip = bar("Own range").querySelector('[data-edge="end"]');
    expect(grip).not.toBeNull();

    pointer(grip!, "pointerdown", 300);
    pointer(grip!, "pointermove", 279);
    pointer(grip!, "pointerup", 279);
    await waitFor(() =>
      expect(updateGoal).toHaveBeenCalledWith("g-own", {
        startDate: "2026-12-14",
        endDate: "2026-12-15",
      }),
    );
  });

  it("moves only the start when its grip is dragged, never past the end", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const grip = bar("Own range").querySelector('[data-edge="start"]');
    pointer(grip!, "pointerdown", 300);
    pointer(grip!, "pointermove", 600);
    pointer(grip!, "pointerup", 600);
    await waitFor(() =>
      expect(updateGoal).toHaveBeenCalledWith("g-own", {
        startDate: "2026-12-18",
        endDate: "2026-12-18",
      }),
    );
  });

  it("saves nothing for a press, a cancelled drag, or a drag back to the start", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");

    pointer(el, "pointerdown", 100);
    pointer(el, "pointerup", 102);

    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 150);
    pointer(el, "pointercancel", 150);
    expect(days("Ship the timechart")).toBe("12/1 – 12/31");

    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 150);
    pointer(el, "pointermove", 101);
    pointer(el, "pointerup", 101);

    await wait(50);
    expect(updateGoal).not.toHaveBeenCalled();
    expect(history()).toBe("- -");
  });

  it("puts the bar back and takes the next drag when the release never comes", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");

    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 150);
    expect(days("Ship the timechart")).not.toBe("12/1 – 12/31");
    // The browser took the pointer (a menu, a dialog): no pointerup follows.
    pointer(el, "lostpointercapture", 150);
    expect(days("Ship the timechart")).toBe("12/1 – 12/31");
    expect(document.querySelector("[data-bar-ghost]")).toBeNull();
    expect(updateGoal).not.toHaveBeenCalled();

    // The bar is not left refusing every later press.
    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 114);
    pointer(el, "pointerup", 114);
    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    expect(updateGoal).toHaveBeenCalledWith("g-dec", {
      startDate: "2026-12-03",
      endDate: "2027-01-02",
    });
  });

  it("starts no drag on a Ctrl + press, the context menu on macOS", async () => {
    const { ds, updateGoal } = liveDS();
    mount(ds);
    await ready();
    const el = bar("Ship the timechart");

    act(() => {
      el.dispatchEvent(
        new MouseEvent("pointerdown", {
          bubbles: true,
          button: 0,
          ctrlKey: true,
          clientX: 100,
        }),
      );
    });
    pointer(el, "pointermove", 150);
    pointer(el, "pointerup", 150);

    await wait(50);
    expect(days("Ship the timechart")).toBe("12/1 – 12/31");
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("offers no grip on an end cut off by the track", async () => {
    const { ds } = liveDS();
    mount(ds);
    await ready();
    fireEvent.click(
      screen.getByRole("tab", { name: i18n.t("timechart.scales.week") }),
    );
    // Five weeks from Sunday 12-06: December's start is off the track.
    const el = bar("Ship the timechart");
    expect(el.getAttribute("data-clipped-start")).toBe("true");
    expect(el.querySelector('[data-edge="start"]')).toBeNull();
    expect(el.querySelector('[data-edge="end"]')).not.toBeNull();
  });

  it("keeps the bar where it went when Sync reads again", async () => {
    const { ds, updateGoal } = liveDS();
    const sync = mount(ds);
    await ready();
    const el = bar("Ship the timechart");
    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 135);
    pointer(el, "pointerup", 135);
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(updateGoal).toHaveBeenCalledTimes(1);

    act(() => sync.bump("goals"));
    await wait(20);
    expect(days("Ship the timechart")).toBe("12/6 – 1/5");
  });
});
