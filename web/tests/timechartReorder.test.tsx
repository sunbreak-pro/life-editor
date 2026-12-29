import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useEffect, useRef, useState } from "react";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  i18n,
  LONG_PRESS_DELAY_MS,
  RightSidebarProvider,
  TIMECHART_KEY_COMMIT_DELAY_MS,
  ToastProvider,
  useDialogA11y,
  useRightSidebarContext,
  useUndoRedoContext,
  type DataService,
  type Goal,
  type GoalTodoLink,
  type TodoNode,
} from "@life-editor/shared";
import { TimechartTab } from "../src/schedule/TimechartTab";
import { UndoRedoHost } from "../src/UndoRedoHost";
import {
  createBumpableSync,
  makeTodo,
  openAllChart,
  stubDataService,
} from "./helpers";

/*
 * #3213 — putting the timechart's rows in an order by hand: ↑ / ↓ on a grip, a
 * mouse drag of it, a held finger on the row, the saves, the undo step and a
 * refused write. Which place a row takes and which numbers a move writes are
 * shared/tests/timechartReorder.test.ts's.
 *
 * jsdom has no layout, and a drag reads none: the row under the pointer is the
 * element the event is sent to. As drawn (today is 2026-12-16):
 *
 *   ga, gb, gc    months of 2026-12, nothing above them
 *     ga holds the week gw and the todos a1, a2, a3; gb holds b1
 *   l1, l2        todos with no goal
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
    chartOrder: null,
    isDeleted: false,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    ...over,
  };
}

const GOALS: Goal[] = [
  goal({ id: "ga", sortOrder: 0 }),
  goal({ id: "gb", sortOrder: 1 }),
  goal({ id: "gc", sortOrder: 2 }),
  goal({
    id: "gw",
    periodKind: "week",
    periodKey: "2026-12-13",
    parentGoalId: "ga",
  }),
];

const TODOS: TodoNode[] = ["a1", "a2", "a3", "b1", "l1", "l2"].map(
  (id, order) => makeTodo({ id, title: id, status: "NOT_STARTED", order }),
);

const link = (goalId: string, todoId: string): GoalTodoLink => ({
  id: `link-${todoId}`,
  goalId,
  todoId,
  chartOrder: null,
  isDeleted: false,
});

const DRAWN = [
  "g:ga",
  "g:gw",
  "g:ga:t:a1",
  "g:ga:t:a2",
  "g:ga:t:a3",
  "g:gb",
  "g:gb:t:b1",
  "g:gc",
  "head:loose",
  "loose:t:l1",
  "loose:t:l2",
];

/**
 * A service that remembers its writes, so a re-read shows them. `gate` is
 * awaited before each order is written; it refuses one by throwing.
 */
function liveDS(seed: { goals?: Goal[] } = {}) {
  let goals = (seed.goals ?? GOALS).map((g) => ({ ...g }));
  let todos = TODOS.map((t) => ({ ...t }));
  let links = [
    link("ga", "a1"),
    link("ga", "a2"),
    link("ga", "a3"),
    link("gb", "b1"),
  ];
  const service: {
    gate: (id: string) => Promise<void>;
    remote: (id: string, updates: Partial<Goal>) => void;
  } = {
    gate: async () => {},
    remote: (id, updates) => {
      goals = goals.map((g) => (g.id === id ? { ...g, ...updates } : g));
    },
  };
  const updateGoal = vi.fn(async (id: string, updates: Partial<Goal>) => {
    await service.gate(id);
    service.remote(id, updates);
    return goals.find((g) => g.id === id);
  });
  const setGoalTodoLinkOrder = vi.fn(
    async (goalId: string, todoId: string, chartOrder: number | null) => {
      await service.gate(todoId);
      links = links.map((l) =>
        l.goalId === goalId && l.todoId === todoId ? { ...l, chartOrder } : l,
      );
    },
  );
  const updateTodo = vi.fn(async (id: string, updates: Partial<TodoNode>) => {
    await service.gate(id);
    todos = todos.map((t) => (t.id === id ? { ...t, ...updates } : t));
    return todos.find((t) => t.id === id);
  });
  // A link made again is a new row, which holds no order.
  const linkGoalTodo = vi.fn(async (goalId: string, todoId: string) => {
    const row = link(goalId, todoId);
    links = [...links, row];
    return row;
  });
  const unlinkGoalTodo = vi.fn(async (goalId: string, todoId: string) => {
    links = links.filter((l) => l.goalId !== goalId || l.todoId !== todoId);
  });
  const ds = stubDataService({
    linkGoalTodo,
    unlinkGoalTodo,
    fetchGoals: vi.fn(async () => goals.map((g) => ({ ...g }))),
    fetchTodoTree: vi.fn(async () => todos.map((t) => ({ ...t }))),
    fetchGoalTodoLinks: vi.fn(async () => links.map((l) => ({ ...l }))),
    updateGoal,
    setGoalTodoLinkOrder,
    updateTodo,
  });
  return {
    ds,
    service,
    updateGoal,
    setGoalTodoLinkOrder,
    updateTodo,
    unlinkGoalTodo,
  };
}

/** Stops every order at the service, to be let through one at a time. */
function holdOrders(service: ReturnType<typeof liveDS>["service"]) {
  const held: { resolve: () => void; reject: (err: Error) => void }[] = [];
  service.gate = () =>
    new Promise<void>((resolve, reject) => held.push({ resolve, reject }));
  const arrives = () => waitFor(() => expect(held.length).toBeGreaterThan(0));
  return {
    /** How many are at the service now. */
    count: () => held.length,
    arrives,
    /** Let the oldest one through. */
    pass: async () => {
      await arrives();
      await act(async () => held.shift()?.resolve());
    },
    refuse: async () => {
      await arrives();
      await act(async () => held.shift()?.reject(new Error("offline")));
    },
    /** Let through what is here, and hold nothing from now on. */
    open: async () => {
      service.gate = async () => {};
      await act(async () => held.splice(0).forEach((one) => one.resolve()));
    },
  };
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

/** The shell's right panel, which holds the goal order and a pick's details. */
function PanelWell() {
  const { setPortalTarget } = useRightSidebarContext();
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setPortalTarget(ref.current);
    return () => setPortalTarget(null);
  }, [setPortalTarget]);
  return <aside aria-label="Side panel" ref={ref} />;
}

/** A panel open beside the chart, closed by Escape as every dialog is. */
function OpenPanel({ onClose }: { onClose: () => void }) {
  const ref = useDialogA11y<HTMLDivElement>({ open: true, onClose });
  return (
    <div ref={ref} role="dialog" aria-modal="true" tabIndex={-1}>
      Panel
    </div>
  );
}

/** The section, which takes the tab down while another one is shown. */
function Section({ ds }: { ds: DataService }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShown((s) => !s)}>
        Switch tab
      </button>
      {shown && <TimechartTab dataService={ds} />}
    </>
  );
}
const switchTab = () =>
  fireEvent.click(screen.getByRole("button", { name: "Switch tab" }));
async function openChart(): Promise<void> {
  await openAllChart();
  await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
}

async function mount(ds: DataService, onClosePanel?: () => void) {
  const { wrapper: SyncWrapper, sync } = createBumpableSync();
  render(
    <ToastProvider>
      <SyncWrapper>
        <UndoRedoHost>
          <RightSidebarProvider>
            <Section ds={ds} />
            <PanelWell />
          </RightSidebarProvider>
          <HistoryButtons />
          {onClosePanel && <OpenPanel onClose={onClosePanel} />}
        </UndoRedoHost>
      </SyncWrapper>
    </ToastProvider>,
  );
  await openChart();
  return sync;
}

const rowEl = (key: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-row-key="${key}"]`);
  if (!el) throw new Error(`no row ${key}`);
  return el;
};
const labelOf = (key: string): HTMLElement =>
  rowEl(key).querySelector<HTMLElement>("[data-timechart-row-label]")!;
const gripOf = (key: string): HTMLElement | null =>
  rowEl(key).querySelector<HTMLElement>("[data-timechart-grip]");
const grip = (key: string): HTMLElement => {
  const el = gripOf(key);
  if (!el) throw new Error(`no grip on ${key}`);
  return el;
};
const drawn = (): string[] =>
  [...document.querySelectorAll("[data-row-key]")].map(
    (el) => el.getAttribute("data-row-key") ?? "",
  );
/** The rows of one list, by the start of their keys. */
const drawnOf = (pattern: RegExp): string[] =>
  drawn().filter((key) => pattern.test(key));
const TOP = /^g:g[abc]$/;
/** The row the drop line is on, and its edge. */
const line = (): string | null => {
  const el = document.querySelector("[data-timechart-drop-line]");
  return el
    ? `${el.closest("[data-row-key]")?.getAttribute("data-row-key")} ${el.getAttribute("data-timechart-drop-line")}`
    : null;
};
const heldRow = (): string | null =>
  document.querySelector("[data-row-held]")?.getAttribute("data-row-key") ??
  null;

const history = () => screen.getByLabelText("History").textContent;
const headerUndo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
const headerRedo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Header redo" }));
const press = (el: HTMLElement, key: string) => fireEvent.keyDown(el, { key });
const wait = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/**
 * jsdom has no PointerEvent, so a MouseEvent typed as one carries the fields
 * the rows read. `buttons` is what a held button reports while it moves.
 */
function pointer(
  el: Element,
  type: string,
  init: MouseEventInit & { pointerType?: string } = {},
): void {
  const { pointerType = "mouse", ...rest } = init;
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: 1,
    ...rest,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: pointerType },
  });
  act(() => {
    el.dispatchEvent(event);
  });
}

/** Take a row by its grip and carry it over `overKey`, still held. */
function carry(key: string, overKey: string): void {
  pointer(grip(key), "pointerdown", { clientX: 50, clientY: 100 });
  pointer(rowEl(overKey), "pointermove", { clientX: 50, clientY: 140 });
}

function drop(key: string, overKey: string): void {
  carry(key, overKey);
  pointer(rowEl(overKey), "pointerup", { clientX: 50, clientY: 140 });
}

const touch = { pointerType: "touch" };
/** Whether the browser was kept from scrolling with this move. */
function touchMoveBlocked(el: Element): boolean {
  const event = createEvent.touchMove(el, { cancelable: true });
  fireEvent(el, event);
  return event.defaultPrevented;
}

const sidePanel = () =>
  within(screen.getByRole("complementary", { name: "Side panel" }));

function setNarrow(): void {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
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
  delete (window as Partial<Window>).matchMedia;
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the grips (#3213)", () => {
  it("names what each moves, and leaves a row with no sibling without one", async () => {
    await mount(liveDS().ds);
    expect(drawn()).toEqual(DRAWN);
    expect(grip("g:ga").getAttribute("aria-label")).toBe(
      "並べ替え: 月の目標 「ga」。上下の矢印キーで動かせます",
    );
    expect(grip("g:ga:t:a1").getAttribute("aria-label")).toBe(
      "並べ替え: Todo「a1」。上下の矢印キーで動かせます",
    );
    // The one week under ga, and gb's one todo. The kind is still said.
    expect(gripOf("g:gw")).toBeNull();
    expect(labelOf("g:gw").textContent).toContain("週");
    expect(gripOf("g:gb:t:b1")).toBeNull();
    expect(gripOf("head:loose")).toBeNull();
  });

  it("is only there in the standard order", async () => {
    await mount(liveDS().ds);
    const order = (name: "standard" | "progress" | "name") =>
      fireEvent.click(
        sidePanel().getByRole("tab", { name: i18n.t(`timechart.sort.${name}`) }),
      );
    for (const sort of ["progress", "name"] as const) {
      order(sort);
      expect(document.querySelector("[data-timechart-grip]")).toBeNull();
    }
    order("standard");
    expect(gripOf("g:ga")).not.toBeNull();
  });
});

describe("the arrow keys (#3213)", () => {
  it("moves the row at once, keeps the focus, and saves a run of presses once", async () => {
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    const el = grip("g:gc");
    el.focus();

    press(el, "ArrowUp");
    expect(drawnOf(TOP)).toEqual(["g:ga", "g:gc", "g:gb"]);
    press(el, "ArrowUp");
    // Already first: nowhere to go.
    press(el, "ArrowUp");
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    expect(document.activeElement).toBe(grip("g:gc"));
    expect(updateGoal).not.toHaveBeenCalled();
    expect(
      document.querySelector("[data-timechart-announce]")?.textContent,
    ).toBe(i18n.t("timechart.rowPlaced", { title: "gc", place: 1, total: 3 }));

    await waitFor(() => expect(history()).toBe("undo -"), { timeout: 2000 });
    expect(updateGoal.mock.calls).toEqual([["gc", { chartOrder: 0 }]]);
    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateGoal).toHaveBeenCalledTimes(1);
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    expect(document.activeElement).toBe(grip("g:gc"));

    headerUndo();
    await waitFor(() => expect(history()).toBe("- redo"));
    await waitFor(() => expect(drawn()).toEqual(DRAWN));
  });

  it("takes a goal's goals and todos along", async () => {
    await mount(liveDS().ds);
    press(grip("g:ga"), "ArrowDown");
    expect(drawn()).toEqual([
      "g:gb",
      "g:gb:t:b1",
      "g:ga",
      "g:gw",
      "g:ga:t:a1",
      "g:ga:t:a2",
      "g:ga:t:a3",
      "g:gc",
      "head:loose",
      "loose:t:l1",
      "loose:t:l2",
    ]);
  });

  it("saves when the grip loses the focus, and once when the chart goes away", async () => {
    const { ds, setGoalTodoLinkOrder, updateTodo } = liveDS();
    await mount(ds);
    press(grip("g:ga:t:a2"), "ArrowUp");
    fireEvent.blur(grip("g:ga:t:a2"));
    await waitFor(() =>
      expect(setGoalTodoLinkOrder.mock.calls).toEqual([["ga", "a2", 0]]),
    );

    press(grip("loose:t:l2"), "ArrowUp");
    expect(updateTodo).not.toHaveBeenCalled();
    cleanup();
    await waitFor(() =>
      expect(updateTodo.mock.calls).toEqual([["l2", { chartOrder: 0 }]]),
    );
    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateTodo).toHaveBeenCalledTimes(1);
  });

  it("puts the row back on Escape, and ignores the keys of an IME conversion", async () => {
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    const el = grip("g:gc");
    fireEvent.keyDown(el, { key: "ArrowUp", isComposing: true });
    expect(drawn()).toEqual(DRAWN);
    press(el, "ArrowUp");
    expect(drawn()).not.toEqual(DRAWN);
    press(el, "Escape");
    expect(drawn()).toEqual(DRAWN);
    fireEvent.blur(el);
    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("does not open the row's details on Enter or Space", async () => {
    await mount(liveDS().ds);
    for (const key of ["g:ga", "g:ga:t:a1", "loose:t:l1"]) {
      // What the browser sends for either key on a button.
      fireEvent.click(grip(key), { detail: 0 });
      expect(rowEl(key).getAttribute("data-selected")).toBeNull();
    }
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("drops the move when a re-read changes the siblings while it waits", async () => {
    const { ds, service, updateGoal } = liveDS();
    const sync = await mount(ds);
    press(grip("g:gc"), "ArrowUp");
    press(grip("g:gc"), "ArrowUp");
    // Its place, the first, is still one the shorter list has.
    service.remote("gb", { isDeleted: true });
    act(() => sync.bump("goals"));
    await waitFor(() => expect(drawnOf(TOP)).toEqual(["g:ga", "g:gc"]));
    await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
    expect(updateGoal).not.toHaveBeenCalled();
  });
});

describe("dragging a grip with the mouse (#3213)", () => {
  it("shows where the row would land and saves the drop", async () => {
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    pointer(grip("g:ga"), "pointerdown", { clientX: 50, clientY: 100 });
    // Under the threshold: still a press.
    pointer(grip("g:ga"), "pointermove", { clientX: 51, clientY: 101 });
    expect(heldRow()).toBeNull();

    // Over a todo of gb: the row lands below all of gb's.
    pointer(rowEl("g:gb:t:b1"), "pointermove", { clientX: 50, clientY: 140 });
    expect(heldRow()).toBe("g:ga");
    expect(line()).toBe("g:gb:t:b1 bottom");
    // Dimmed cell by cell: opacity on the row, or on the pinned label cell,
    // lets the band that slides under the column show over the title.
    const label = rowEl("g:ga").querySelector("[data-timechart-row-label]");
    const track = rowEl("g:ga").querySelector("[data-timechart-track]");
    expect(rowEl("g:ga").className).not.toMatch(/(^|\s)opacity-/);
    expect(label?.className).not.toMatch(/(^|\s)opacity-/);
    expect(label?.classList.contains("after:opacity-65")).toBe(true);
    expect(track?.classList.contains("opacity-35")).toBe(true);
    // Its own rows, and those of another list: no line.
    pointer(rowEl("g:ga:t:a2"), "pointermove", { clientX: 50, clientY: 120 });
    expect(line()).toBeNull();
    pointer(rowEl("loose:t:l1"), "pointermove", { clientX: 50, clientY: 300 });
    expect(line()).toBeNull();
    pointer(rowEl("g:gc"), "pointermove", { clientX: 50, clientY: 200 });
    expect(line()).toBe("g:gc bottom");
    // Nothing moves before the drop.
    expect(drawn()).toEqual(DRAWN);

    pointer(rowEl("g:gc"), "pointerup", { clientX: 50, clientY: 200 });
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);
    expect(heldRow()).toBeNull();
    expect(line()).toBeNull();
    expect(history()).toBe("undo -");
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([
        ["gb", { chartOrder: 0 }],
        ["gc", { chartOrder: 1 }],
        ["ga", { chartOrder: 2 }],
      ]),
    );
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);
  });

  it("saves a goal's todo on its link and a loose one on itself", async () => {
    const { ds, updateGoal, setGoalTodoLinkOrder, updateTodo } = liveDS();
    await mount(ds);
    carry("g:ga:t:a3", "g:ga:t:a1");
    expect(line()).toBe("g:ga:t:a1 top");
    pointer(rowEl("g:ga:t:a1"), "pointerup");
    await waitFor(() =>
      expect(drawnOf(/^g:ga:t:/)).toEqual([
        "g:ga:t:a3",
        "g:ga:t:a1",
        "g:ga:t:a2",
      ]),
    );
    await waitFor(() =>
      expect(setGoalTodoLinkOrder.mock.calls).toEqual([["ga", "a3", 0]]),
    );

    drop("loose:t:l2", "loose:t:l1");
    await waitFor(() =>
      expect(updateTodo.mock.calls).toEqual([["l2", { chartOrder: 0 }]]),
    );
    expect(drawnOf(/^loose:/)).toEqual(["loose:t:l2", "loose:t:l1"]);
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("never moves a row under another parent, or a todo among the goals", async () => {
    const { ds, updateGoal, setGoalTodoLinkOrder, updateTodo } = liveDS();
    await mount(ds);
    drop("g:ga:t:a1", "g:gb:t:b1");
    drop("g:ga:t:a1", "g:gw");
    drop("g:ga", "loose:t:l1");
    drop("loose:t:l1", "g:ga:t:a1");
    // Back where it started.
    drop("g:gb", "g:gb");
    await wait(50);
    expect(drawn()).toEqual(DRAWN);
    for (const write of [updateGoal, setGoalTodoLinkOrder, updateTodo]) {
      expect(write).not.toHaveBeenCalled();
    }
  });

  it("starts on the grip only, and not on a Ctrl + press or the right button", async () => {
    await mount(liveDS().ds);
    const from = (el: Element, init: MouseEventInit): void => {
      pointer(el, "pointerdown", { clientY: 100, ...init });
      pointer(rowEl("g:gc"), "pointermove", { clientY: 200 });
      expect(heldRow()).toBeNull();
      pointer(rowEl("g:gc"), "pointerup", { clientY: 200 });
    };
    from(labelOf("g:ga"), {});
    from(grip("g:ga"), { ctrlKey: true });
    from(grip("g:ga"), { button: 2 });
    expect(drawn()).toEqual(DRAWN);
  });

  it("saves nothing for a cancelled drag, or one whose release was lost", async () => {
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    carry("g:ga", "g:gc");
    pointer(rowEl("g:gc"), "pointercancel");
    expect(heldRow()).toBeNull();
    pointer(rowEl("g:gc"), "pointerup");

    carry("g:ga", "g:gc");
    pointer(rowEl("g:gc"), "pointermove", { buttons: 0 });
    expect(heldRow()).toBeNull();
    pointer(rowEl("g:gc"), "pointerup");
    await wait(50);
    expect(updateGoal).not.toHaveBeenCalled();
    // The next drag is taken.
    drop("g:ga", "g:gc");
    await waitFor(() => expect(updateGoal).toHaveBeenCalled());
  });

  it("puts the row back on Escape and leaves the panel beside it open", async () => {
    const onClose = vi.fn();
    const { ds, updateGoal } = liveDS();
    await mount(ds, onClose);
    carry("g:ga", "g:gc");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(heldRow()).toBeNull();
    expect(line()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    pointer(rowEl("g:gc"), "pointerup");
    await wait(50);
    expect(updateGoal).not.toHaveBeenCalled();
    // The drag is over, so the next Escape is the panel's again.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not pick the row on the click that ends a drag, and does on a press", async () => {
    await mount(liveDS().ds);
    const picked = () => rowEl("g:ga").getAttribute("data-selected");
    carry("g:ga", "g:ga:t:a1");
    pointer(grip("g:ga"), "pointerup");
    // The browser's own click after the release; `detail` counts its presses.
    fireEvent.click(grip("g:ga"), { detail: 1 });
    expect(picked()).toBeNull();

    pointer(grip("g:ga"), "pointerdown");
    pointer(grip("g:ga"), "pointerup");
    fireEvent.click(grip("g:ga"), { detail: 1 });
    expect(picked()).toBe("true");
  });

  it("lets a key's click through after a drag that sent none", async () => {
    await mount(liveDS().ds);
    drop("g:ga", "g:gc");
    // Enter on the row's fold button.
    const fold = within(labelOf("g:ga")).getByRole("button", {
      expanded: true,
    });
    fireEvent.click(fold, { detail: 0 });
    expect(drawn()).not.toContain("g:gw");
  });
});

describe("a held finger (#3213)", () => {
  it("lifts the row from anywhere on its label after the hold, and only then stops the scroll", async () => {
    setNarrow();
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    const label = labelOf("g:gc");
    pointer(label, "pointerdown", { ...touch, clientY: 200 });
    expect(touchMoveBlocked(label)).toBe(false);
    expect(heldRow()).toBeNull();
    await wait(LONG_PRESS_DELAY_MS + 50);
    expect(heldRow()).toBe("g:gc");
    expect(touchMoveBlocked(label)).toBe(true);

    pointer(labelOf("g:ga"), "pointermove", { ...touch, clientY: 40 });
    expect(line()).toBe("g:ga top");
    pointer(labelOf("g:ga"), "pointerup", { ...touch, clientY: 40 });
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    expect(touchMoveBlocked(label)).toBe(false);
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([["gc", { chartOrder: 0 }]]),
    );
  });

  it("scrolls when the finger moves before the hold is over", async () => {
    setNarrow();
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    // From the grip, too: it is no shortcut on a phone.
    pointer(grip("g:gc"), "pointerdown", { ...touch, clientY: 200 });
    pointer(labelOf("g:gb"), "pointermove", { ...touch, clientY: 180 });
    await wait(LONG_PRESS_DELAY_MS + 50);
    expect(heldRow()).toBeNull();
    expect(touchMoveBlocked(labelOf("g:gb"))).toBe(false);
    pointer(labelOf("g:ga"), "pointerup", { ...touch, clientY: 40 });
    expect(drawn()).toEqual(DRAWN);
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("keeps the kind on the badge, which has no hover to turn it into a grip", async () => {
    setNarrow();
    await mount(liveDS().ds);
    expect(grip("g:ga").textContent).toBe("月");
    expect(grip("g:ga").querySelector("svg")).toBeNull();
    expect(grip("g:ga:t:a1").querySelector("svg")).not.toBeNull();
  });
});

describe("undoing a move (#3213)", () => {
  it("writes back the numbers from before, null included, and does it again", async () => {
    const { ds, updateGoal } = liveDS({
      goals: GOALS.map((g) => (g.id === "gc" ? { ...g, chartOrder: 0 } : g)),
    });
    await mount(ds);
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    drop("g:gb", "g:gc");
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([
        ["gb", { chartOrder: 0 }],
        ["gc", { chartOrder: 1 }],
      ]),
    );

    updateGoal.mockClear();
    headerUndo();
    await waitFor(() => expect(history()).toBe("- redo"));
    expect(updateGoal.mock.calls).toEqual([
      ["gb", { chartOrder: null }],
      ["gc", { chartOrder: 0 }],
    ]);
    await waitFor(() =>
      expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]),
    );

    headerRedo();
    await waitFor(() => expect(history()).toBe("undo -"));
    await waitFor(() =>
      expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]),
    );
  });
});

describe("a todo linked or unlinked around a move (#3251)", () => {
  /**
   * Change one tick in the link dialog of ga's panel, and save. `whileSaving`
   * runs between the press and the closing of the dialog.
   */
  async function toggleLinkToGa(
    todoId: string,
    whileSaving?: () => Promise<void>,
  ): Promise<void> {
    fireEvent.click(labelOf("g:ga"));
    const open = i18n.t("goalLink.heading");
    fireEvent.click(sidePanel().getByRole("button", { name: open }));
    const dialog = within(screen.getByRole("dialog", { name: open }));
    fireEvent.click(
      dialog.getByRole("checkbox", { name: new RegExp(todoId) }),
    );
    fireEvent.click(
      dialog.getByRole("button", { name: i18n.t("connect.goals.linkSave") }),
    );
    await wait(30);
    await whileSaving?.();
    await wait(30);
    fireEvent.click(
      dialog.getByRole("button", { name: i18n.t("goalLink.cancel") }),
    );
  }
  const UNDER_GA = /^g:ga:t:/;
  const undoTo = async (rows: string[]) => {
    headerUndo();
    await waitFor(() => expect(drawnOf(UNDER_GA)).toEqual(rows));
    await wait(30);
  };
  const redoTo = async (rows: string[]) => {
    headerRedo();
    await waitFor(() => expect(drawnOf(UNDER_GA)).toEqual(rows));
    await wait(30);
  };

  it("comes back to the place it was moved to, and then to the one before", async () => {
    await mount(liveDS().ds);
    drop("g:ga:t:a3", "g:ga:t:a1");
    await wait(30);
    await toggleLinkToGa("a3");
    expect(drawnOf(UNDER_GA)).toEqual(["g:ga:t:a1", "g:ga:t:a2"]);

    await undoTo(["g:ga:t:a3", "g:ga:t:a1", "g:ga:t:a2"]);
    await undoTo(["g:ga:t:a1", "g:ga:t:a2", "g:ga:t:a3"]);
  });

  it("comes back to the place it was moved to when that was still being saved", async () => {
    const { ds, service, setGoalTodoLinkOrder, unlinkGoalTodo } = liveDS();
    await mount(ds);
    const orders = holdOrders(service);
    drop("g:ga:t:a3", "g:ga:t:a1");
    await orders.arrives();
    await toggleLinkToGa("a3", async () => {
      // The link goes after the number that is on its way to it.
      expect(unlinkGoalTodo).not.toHaveBeenCalled();
      await orders.open();
    });
    expect(drawnOf(UNDER_GA)).toEqual(["g:ga:t:a1", "g:ga:t:a2"]);

    await undoTo(["g:ga:t:a3", "g:ga:t:a1", "g:ga:t:a2"]);
    expect(setGoalTodoLinkOrder.mock.lastCall).toEqual(["ga", "a3", 0]);
    await undoTo(["g:ga:t:a1", "g:ga:t:a2", "g:ga:t:a3"]);
  });

  it("comes back to the last place that was saved when the move is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ds, service, setGoalTodoLinkOrder } = liveDS();
    await mount(ds);
    drop("g:ga:t:a2", "g:ga:t:a1");
    await wait(30);
    const orders = holdOrders(service);
    // a3 to 0, which lands, and a2 from 0 to 1, which does not.
    drop("g:ga:t:a3", "g:ga:t:a2");
    await orders.pass();
    await orders.arrives();
    await toggleLinkToGa("a2", async () => {
      await orders.refuse();
      await orders.open();
    });
    await screen.findByText(i18n.t("timechart.reorderFailed"));
    expect(drawnOf(UNDER_GA)).toEqual(["g:ga:t:a1", "g:ga:t:a3"]);

    await undoTo(["g:ga:t:a2", "g:ga:t:a1", "g:ga:t:a3"]);
    expect(setGoalTodoLinkOrder.mock.lastCall).toEqual(["ga", "a2", 0]);
  });

  it("is moved again by its own redo when the link was the thing undone", async () => {
    await mount(liveDS().ds);
    const before = ["g:ga:t:a1", "g:ga:t:a2", "g:ga:t:a3"];
    await toggleLinkToGa("l1");
    const linked = drawnOf(UNDER_GA);
    expect(linked).toHaveLength(4);
    drop("g:ga:t:l1", "g:ga:t:a1");
    const moved = ["g:ga:t:l1", ...before];
    expect(drawnOf(UNDER_GA)).toEqual(moved);
    await wait(30);

    await undoTo(linked);
    await undoTo(before);
    await redoTo(linked);
    await redoTo(moved);
  });
});

describe("undoing while something is still being written (#3213)", () => {
  /** gb put first, saved, and on the history. */
  async function withGbFirst() {
    const live = liveDS();
    const sync = await mount(live.ds);
    drop("g:gb", "g:ga");
    await waitFor(() => expect(live.updateGoal).toHaveBeenCalledTimes(1));
    await wait(30);
    live.updateGoal.mockClear();
    /** What a fresh read draws: the numbers the service was left with. */
    const stored = async () => {
      await wait(30);
      act(() => sync.bump("goals"));
      await wait(30);
      return drawnOf(TOP);
    };
    return { ...live, stored };
  }

  it("takes back the move being saved, not the one before it", async () => {
    const { service, updateGoal, stored } = await withGbFirst();
    const orders = holdOrders(service);
    drop("g:gc", "g:gb");
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
    await orders.arrives();

    headerUndo();
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:ga", "g:gc"]);
    await orders.open();
    await waitFor(() => expect(history()).toBe("undo redo"));
    expect(updateGoal.mock.calls).toEqual([
      ["gc", { chartOrder: 0 }],
      ["gb", { chartOrder: 1 }],
      ["gc", { chartOrder: null }],
      ["gb", { chartOrder: 0 }],
    ]);
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
  });

  it("counts the next move from the order an undo is putting back", async () => {
    const { service, stored } = await withGbFirst();
    const orders = holdOrders(service);
    headerUndo();
    expect(drawnOf(TOP)).toEqual(["g:ga", "g:gb", "g:gc"]);
    await orders.arrives();

    drop("g:gc", "g:ga");
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gc", "g:ga", "g:gb"]);

    headerUndo();
    expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
  });

  it("counts the next move from the order a redo is putting back", async () => {
    const { service, stored } = await withGbFirst();
    headerUndo();
    await waitFor(() => expect(history()).toBe("- redo"));
    const orders = holdOrders(service);
    headerRedo();
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:ga", "g:gc"]);
    await orders.arrives();

    drop("g:gc", "g:gb");
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gc", "g:gb", "g:ga"]);

    headerUndo();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
  });

  it.each([
    // The header's button keeps the focus where it is, so the grip never
    // hears a blur.
    ["the header's button", headerUndo],
    [
      "Ctrl + Z on the grip",
      () => {
        const onKey = (e: KeyboardEvent) => {
          if (e.key === "z" && e.ctrlKey) headerUndo();
        };
        window.addEventListener("keydown", onKey);
        fireEvent.keyDown(grip("g:gc"), { key: "z", ctrlKey: true });
        window.removeEventListener("keydown", onKey);
      },
    ],
  ])(
    "takes back the arrow keys' move before their pause is over: %s",
    async (_, undo) => {
      const { stored } = await withGbFirst();
      press(grip("g:gc"), "ArrowUp");
      expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);
      undo();
      expect(drawnOf(TOP)).toEqual(["g:gb", "g:ga", "g:gc"]);
      await waitFor(() => expect(history()).toBe("undo redo"));
      await wait(TIMECHART_KEY_COMMIT_DELAY_MS + 100);
      expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
      // The move before it is still there to take back.
      headerUndo();
      expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
    },
  );

  it("puts the arrow keys' move on the history at the press of a dead undo button", async () => {
    const { ds, updateGoal } = liveDS();
    await mount(ds);
    press(grip("g:gc"), "ArrowUp");
    expect(history()).toBe("- -");
    pointer(screen.getByLabelText("History"), "pointerdown");
    expect(history()).toBe("undo -");
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([
        ["ga", { chartOrder: 0 }],
        ["gc", { chartOrder: 1 }],
      ]),
    );
  });

  it("writes nothing for the undo of a refused move, and keeps the one before", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { service, updateGoal, stored } = await withGbFirst();
    const orders = holdOrders(service);
    drop("g:gc", "g:gb");
    await orders.arrives();
    headerUndo();
    await orders.refuse();
    await screen.findByText(i18n.t("timechart.reorderFailed"));
    await orders.open();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    expect(updateGoal.mock.calls).toEqual([["gc", { chartOrder: 0 }]]);
    // The refused move is on neither side of the history.
    await waitFor(() => expect(history()).toBe("undo -"));

    headerUndo();
    expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
    expect(history()).toBe("- redo");
  });

  it("still takes back the move before when both undos were asked for early", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { service, updateGoal, stored } = await withGbFirst();
    const orders = holdOrders(service);
    drop("g:gc", "g:gb");
    await orders.arrives();
    headerUndo();
    headerUndo();
    expect(drawnOf(TOP)).toEqual(["g:ga", "g:gb", "g:gc"]);
    // On top of both, so it does not hang on the refused one.
    drop("g:ga", "g:gb");
    await orders.refuse();
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:ga", "g:gc"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    expect(updateGoal.mock.calls).toEqual([
      ["gc", { chartOrder: 0 }],
      ["gb", { chartOrder: null }],
      ["gb", { chartOrder: 0 }],
      ["ga", { chartOrder: 1 }],
    ]);
  });

  it("makes again the move an undo is still taking back", async () => {
    const { service, stored } = await withGbFirst();
    drop("g:gc", "g:gb");
    await wait(30);
    headerUndo();
    await waitFor(() => expect(history()).toBe("undo redo"));
    const orders = holdOrders(service);
    headerUndo();
    expect(drawnOf(TOP)).toEqual(["g:ga", "g:gb", "g:gc"]);
    // The history still offers the later move alone, whose place is gone.
    headerRedo();
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:ga", "g:gc"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    headerRedo();
    expect(await stored()).toEqual(["g:gc", "g:gb", "g:ga"]);
    headerUndo();
    headerUndo();
    expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
  });

  it("keeps both moves to take back when two undos are refused together", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { service, stored } = await withGbFirst();
    drop("g:gc", "g:gb");
    await wait(30);
    const orders = holdOrders(service);
    headerUndo();
    headerUndo();
    expect(drawnOf(TOP)).toEqual(["g:ga", "g:gb", "g:gc"]);
    await orders.refuse();
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gc", "g:gb", "g:ga"]);
    headerUndo();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    headerUndo();
    expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
  });

  /** Three moves saved, the last two of them taken back. */
  async function withTwoToRedo() {
    const live = await withGbFirst();
    drop("g:gc", "g:gb");
    drop("g:ga", "g:gc");
    expect(await live.stored()).toEqual(["g:ga", "g:gc", "g:gb"]);
    headerUndo();
    headerUndo();
    expect(await live.stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    return live;
  }
  /** Every move is where the history says it is, one press each. */
  async function walksTheHistory(stored: () => Promise<string[]>) {
    headerUndo();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    headerUndo();
    expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
    expect(history()).toBe("- redo");
    headerRedo();
    expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
    headerRedo();
    expect(await stored()).toEqual(["g:gc", "g:gb", "g:ga"]);
    headerRedo();
    expect(await stored()).toEqual(["g:ga", "g:gc", "g:gb"]);
    expect(history()).toBe("undo -");
  }

  it("writes the last of a redo, an undo and a redo pressed during one save", async () => {
    const { service, stored } = await withTwoToRedo();
    const orders = holdOrders(service);
    headerRedo();
    await orders.arrives();
    headerUndo();
    headerRedo();
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gc", "g:gb", "g:ga"]);
    await walksTheHistory(stored);
  });

  it("still writes that last redo when the first one is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { service, stored } = await withTwoToRedo();
    const orders = holdOrders(service);
    headerRedo();
    await orders.arrives();
    headerUndo();
    headerRedo();
    await orders.refuse();
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
    await orders.open();
    expect(await stored()).toEqual(["g:gc", "g:gb", "g:ga"]);
    await walksTheHistory(stored);
  });

  it("offers no undo of a refused move while it is still being put back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ds, service } = liveDS();
    await mount(ds);
    const orders = holdOrders(service);
    drop("g:ga", "g:gc");
    drop("g:gc", "g:gb");
    expect(history()).toBe("undo -");
    await orders.pass();
    await orders.refuse();
    // Its one landed number is on its way back.
    await orders.arrives();
    expect(history()).toBe("- -");
    await orders.open();
  });

  it.each([
    ["the refused one alone", 0, 0],
    ["another one waiting behind it", 1, 0],
    ["the one behind it taken back before", 1, 1],
    ["both taken back before", 1, 2],
  ])(
    "can redo the move before, taken back while a refused one is put back: %s",
    async (_, behind, undone) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { service, stored } = await withGbFirst();
      const orders = holdOrders(service);
      drop("g:gb", "g:gc");
      if (behind > 0) drop("g:gc", "g:ga");
      for (let i = 0; i < undone; i += 1) headerUndo();
      await orders.pass();
      await orders.refuse();
      expect(drawnOf(TOP)).toEqual(["g:gb", "g:ga", "g:gc"]);
      await orders.arrives();

      headerUndo();
      expect(drawnOf(TOP)).toEqual(["g:ga", "g:gb", "g:gc"]);
      await orders.open();
      expect(await stored()).toEqual(["g:ga", "g:gb", "g:gc"]);
      await waitFor(() => expect(history()).toBe("- redo"));
      headerRedo();
      expect(await stored()).toEqual(["g:gb", "g:ga", "g:gc"]);
      expect(history()).toBe("undo -");
    },
  );

  it("leaves nothing to redo after a move made during an undo", async () => {
    const { service, stored } = await withTwoToRedo();
    const orders = holdOrders(service);
    headerUndo();
    await orders.arrives();
    drop("g:gc", "g:ga");
    await orders.open();
    expect(await stored()).toEqual(["g:gc", "g:ga", "g:gb"]);
    expect(history()).toBe("undo -");
  });

  it("puts the order back when an undo is refused, and can take it back again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ds, service, updateGoal } = liveDS();
    await mount(ds);
    drop("g:ga", "g:gc");
    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(3));
    await wait(30);
    updateGoal.mockClear();

    const orders = holdOrders(service);
    headerUndo();
    expect(drawn()).toEqual(DRAWN);
    await orders.pass();
    // Counted from the order the undo did not bring back.
    drop("g:gc", "g:ga");
    await orders.refuse();
    await screen.findByText(
      i18n.t("undoRedo.undoFailed", {
        label: i18n.t("undoRedo.labels.reorderTimechart"),
      }),
    );
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);
    await orders.open();
    await wait(30);
    expect(updateGoal.mock.calls).toEqual([
      ["gb", { chartOrder: null }],
      ["gc", { chartOrder: null }],
      ["gb", { chartOrder: 0 }],
    ]);
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);

    await waitFor(() => expect(history()).toBe("undo -"));
    headerUndo();
    await waitFor(() => expect(history()).toBe("- redo"));
    expect(drawn()).toEqual(DRAWN);
  });
});

describe("leaving the tab while an order is being saved (#3213)", () => {
  it("draws that order on the way back, and saves the next move after it", async () => {
    const { ds, service, updateGoal } = liveDS();
    const sync = await mount(ds);
    const orders = holdOrders(service);
    drop("g:ga", "g:gc");
    // One of its three numbers is in; the read on the way back finds it so.
    await orders.pass();
    switchTab();
    switchTab();
    await openChart();
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);

    drop("g:gc", "g:gb");
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
    await wait(30);
    expect(orders.count()).toBe(1);
    await orders.open();
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([
        ["gb", { chartOrder: 0 }],
        ["gc", { chartOrder: 1 }],
        ["ga", { chartOrder: 2 }],
        ["gc", { chartOrder: 0 }],
        ["gb", { chartOrder: 1 }],
      ]),
    );
    act(() => sync.bump("goals"));
    await wait(30);
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:gb", "g:ga"]);
  });

  it("puts the order back on the new chart when that save is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ds, service } = liveDS();
    await mount(ds);
    const orders = holdOrders(service);
    drop("g:ga", "g:gc");
    await orders.pass();
    switchTab();
    switchTab();
    await openChart();
    await orders.refuse();
    expect(drawn()).toEqual(DRAWN);
    await screen.findByText(i18n.t("timechart.reorderFailed"));
    await orders.open();
    await wait(30);
    expect(drawn()).toEqual(DRAWN);
  });

  it("draws the undo of a move made before leaving at once", async () => {
    const { ds, service, updateGoal } = liveDS();
    await mount(ds);
    drop("g:gc", "g:ga");
    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    switchTab();
    switchTab();
    await openChart();
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    const orders = holdOrders(service);
    headerUndo();
    expect(drawn()).toEqual(DRAWN);
    await orders.open();
    await waitFor(() => expect(history()).toBe("- redo"));
    expect(drawn()).toEqual(DRAWN);
  });

  it("keeps the skeleton when the first read is overtaken by the end of a save", async () => {
    const { ds, service } = liveDS();
    await mount(ds);
    const orders = holdOrders(service);
    drop("g:gc", "g:ga");
    await orders.arrives();
    switchTab();
    const reads: (() => void)[] = [];
    const fetchGoals = vi.mocked(ds.fetchGoals);
    const read = fetchGoals.getMockImplementation()!;
    fetchGoals.mockImplementation(async () => {
      await new Promise<void>((resolve) => reads.push(resolve));
      return read();
    });
    switchTab();
    await waitFor(() => expect(reads).toHaveLength(1));
    // In one task, so the save's own re-read has not replaced this one yet.
    await act(async () => {
      await orders.open();
      reads.shift()?.();
      await new Promise((resolve) => setTimeout(resolve));
    });
    await waitFor(() => expect(reads).toHaveLength(1));
    // The list of charts, which would say there is nothing in any of them.
    expect(
      screen.getByLabelText(i18n.t("timechart.charts.loading")),
    ).toBeTruthy();
    await act(async () => reads.shift()?.());
    await openChart();
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
  });
});

describe("the saves (#3213)", () => {
  /** Holds every order until it is let go. */
  function heldService() {
    const live = liveDS();
    let release = (): void => {};
    const open = new Promise<void>((resolve) => {
      release = resolve;
    });
    live.service.gate = () => open;
    return { ...live, release: () => act(async () => release()) };
  }

  it("keeps the new order over a re-read while it is being saved", async () => {
    const { ds, release } = heldService();
    const sync = await mount(ds);
    drop("g:gc", "g:ga");
    act(() => sync.bump("goals"));
    await wait(30);
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    await release();
    await wait(30);
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
  });

  it("starts the next save after the one before it", async () => {
    const { ds, updateGoal, release } = heldService();
    await mount(ds);
    drop("g:gc", "g:ga");
    drop("g:gb", "g:gc");
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);
    await wait(30);
    expect(updateGoal.mock.calls).toEqual([["gc", { chartOrder: 0 }]]);
    await release();
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([
        ["gc", { chartOrder: 0 }],
        ["gb", { chartOrder: 0 }],
        ["gc", { chartOrder: 1 }],
      ]),
    );
    await waitFor(() =>
      expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]),
    );
  });

  it("says a refused save, puts the order back, and undoes what had landed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ds, service, updateGoal } = liveDS();
    service.gate = async (id) => {
      if (id === "gc") throw new Error("offline");
    };
    await mount(ds);
    // Writes gb, then gc, which is refused; ga is never tried.
    drop("g:ga", "g:gc");
    expect(drawnOf(TOP)).toEqual(["g:gb", "g:gc", "g:ga"]);
    await screen.findByText(i18n.t("timechart.reorderFailed"));
    await waitFor(() => expect(drawn()).toEqual(DRAWN));
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([
        ["gb", { chartOrder: 0 }],
        ["gc", { chartOrder: 1 }],
        ["gb", { chartOrder: null }],
      ]),
    );
    await waitFor(() => expect(history()).toBe("- -"));
    // Once the service answers again, so does the chart.
    service.gate = async () => {};
    updateGoal.mockClear();
    drop("g:gc", "g:ga");
    await waitFor(() =>
      expect(updateGoal.mock.calls).toEqual([["gc", { chartOrder: 0 }]]),
    );
    await wait(30);
    expect(drawnOf(TOP)).toEqual(["g:gc", "g:ga", "g:gb"]);
    expect(history()).toBe("undo -");
  });

  it("drops the moves that waited behind a refused one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { ds, service, updateGoal, updateTodo } = liveDS();
    let refuse = (): void => {};
    service.gate = () =>
      new Promise<void>((_, reject) => {
        refuse = () => reject(new Error("offline"));
      });
    await mount(ds);
    drop("g:gc", "g:ga");
    drop("loose:t:l2", "loose:t:l1");
    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    await act(async () => refuse());
    await screen.findByText(i18n.t("timechart.reorderFailed"));
    await waitFor(() => expect(drawn()).toEqual(DRAWN));
    await wait(50);
    expect(updateTodo).not.toHaveBeenCalled();
    await waitFor(() => expect(history()).toBe("- -"));
  });
});
