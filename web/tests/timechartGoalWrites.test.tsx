import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useEffect, useRef } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  i18n,
  RightSidebarProvider,
  ToastProvider,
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
  stubDataService,
  openAllChart,
} from "./helpers";

// The todo editor needs the Schedule section's Providers; nothing here opens
// it (timechartPanelUndo.test.tsx is the editor's).
vi.mock("../src/schedule/ItemPanelHost", () => ({
  SectionItemPanel: () => null,
}));

/*
 * #3005 — what Connect's goal tab did, now on the Schedule timechart: linking
 * todos to a goal from its panel, the goal order, a tick painted before its
 * write lands, and every goal write on the header's Undo / Redo. These are
 * the cases that went with connectGoalsTab / connectGoalsUndo, against the
 * timechart's own writes (useTimechartGoalWrites).
 *
 * Today is Wednesday 2026-12-16; the month scale shows 2026-11-01 up to
 * 2027-03-01. Only Date is faked. The service remembers its writes (soft
 * deletes too), so a re-read after an undo shows what the undo put back.
 *
 *   y1 "Run 10 km"            year 2026
 *   └ m1 "Ship the timechart" month 2026-12
 *     └ w1 "Draw the axis"    week 12-13, t-1 (done) and t-2 linked: 1/2
 *   m2 "Read one book"        month 2026-12, nothing linked
 *   t-3, t-4                  linked to no goal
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
  goal({ id: "y1", title: "Run 10 km", periodKind: "year", periodKey: "2026" }),
  goal({ id: "m1", title: "Ship the timechart", parentGoalId: "y1" }),
  goal({
    id: "w1",
    title: "Draw the axis",
    periodKind: "week",
    periodKey: "2026-12-13",
    parentGoalId: "m1",
  }),
  goal({ id: "m2", title: "Read one book", sortOrder: 1 }),
];

const TODOS: TodoNode[] = [
  makeTodo({
    id: "t-1",
    title: "Write the rows",
    status: "DONE",
    completedAt: "2026-12-14T03:00:00Z",
  }),
  makeTodo({ id: "t-2", title: "Draw the ticks", status: "NOT_STARTED" }),
  makeTodo({ id: "t-3", title: "Pick the curtains", status: "NOT_STARTED" }),
  makeTodo({
    id: "t-4",
    title: "Pick up the certificate",
    status: "NOT_STARTED",
  }),
];

const link = (goalId: string, todoId: string): GoalTodoLink => ({
  id: `link-${goalId}-${todoId}`,
  goalId,
  todoId,
  isDeleted: false,
});

const LINKS: GoalTodoLink[] = [link("w1", "t-1"), link("w1", "t-2")];

/** A service that remembers, so every re-read shows where things went. */
function liveDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  let goals = GOALS.map((g) => ({ ...g }));
  let todos = TODOS.map((n) => ({ ...n }));
  let links = LINKS.map((l) => ({ ...l }));
  const setGoal = (id: string, patch: Partial<Goal>): void => {
    goals = goals.map((g) => (g.id === id ? { ...g, ...patch } : g));
  };
  const setTodo = (id: string, patch: Partial<TodoNode>): void => {
    todos = todos.map((n) => (n.id === id ? { ...n, ...patch } : n));
  };
  const liveLink = (goalId: string, todoId: string) =>
    links.find(
      (l) => l.goalId === goalId && l.todoId === todoId && !l.isDeleted,
    );
  return stubDataService({
    fetchGoals: vi.fn(async () =>
      goals.filter((g) => !g.isDeleted).map((g) => ({ ...g })),
    ),
    fetchTodoTree: vi.fn(async () =>
      todos.filter((n) => !n.isDeleted).map((n) => ({ ...n })),
    ),
    fetchGoalTodoLinks: vi.fn(async (ids: readonly string[]) =>
      links.filter((l) => !l.isDeleted && ids.includes(l.goalId)),
    ),
    createGoal: vi.fn(async (input: Partial<Goal> & Pick<Goal, "id">) => {
      const row = goal(input);
      goals = [...goals, row];
      return row;
    }),
    updateGoal: vi.fn(async (id: string, updates: Partial<Goal>) => {
      setGoal(id, updates);
      return goals.find((g) => g.id === id);
    }),
    softDeleteGoal: vi.fn(async (id: string) =>
      setGoal(id, { isDeleted: true }),
    ),
    restoreGoal: vi.fn(async (id: string) => setGoal(id, { isDeleted: false })),
    updateTodo: vi.fn(async (id: string, updates: Partial<TodoNode>) => {
      setTodo(id, updates);
      return todos.find((n) => n.id === id);
    }),
    softDeleteTodo: vi.fn(async (id: string) =>
      setTodo(id, { isDeleted: true }),
    ),
    restoreTodo: vi.fn(async (id: string) => setTodo(id, { isDeleted: false })),
    // Idempotent, as SupabaseGoalsService's is.
    linkGoalTodo: vi.fn(async (goalId: string, todoId: string) => {
      const live = liveLink(goalId, todoId);
      if (live) return live;
      const row = link(goalId, todoId);
      links = [...links, row];
      return row;
    }),
    unlinkGoalTodo: vi.fn(async (goalId: string, todoId: string) => {
      links = links.map((l) =>
        l.goalId === goalId && l.todoId === todoId
          ? { ...l, isDeleted: true }
          : l,
      );
    }),
    setGoalTodoLinkOrder: vi.fn(
      async (goalId: string, todoId: string, chartOrder: number | null) => {
        const live = liveLink(goalId, todoId);
        links = links.map((l) => (l === live ? { ...l, chartOrder } : l));
      },
    ),
    ...over,
  });
}

/** The shell's right panel. */
function PanelWell() {
  const { setPortalTarget } = useRightSidebarContext();
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setPortalTarget(ref.current);
    return () => setPortalTarget(null);
  }, [setPortalTarget]);
  return <aside aria-label="Side panel" ref={ref} />;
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

async function mount(ds: DataService) {
  const { wrapper: SyncWrapper, sync } = createBumpableSync();
  render(
    <ToastProvider>
      <SyncWrapper>
        <UndoRedoHost>
          <RightSidebarProvider>
            <TimechartTab dataService={ds} />
            <PanelWell />
          </RightSidebarProvider>
          <HistoryButtons />
        </UndoRedoHost>
      </SyncWrapper>
    </ToastProvider>,
  );
  await openAllChart();
  await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
  const panel = () =>
    within(screen.getByRole("complementary", { name: "Side panel" }));
  return { panel, sync };
}

function setNarrow(): void {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

/** Picks a goal from its title in the label column (or its line, narrow). */
function pick(goalId: string): void {
  const label = document.querySelector(
    `[data-row-key="g:${goalId}"] [data-timechart-row-label]`,
  ) as HTMLElement | null;
  if (!label) throw new Error(`no row for ${goalId}`);
  fireEvent.click(label);
}

const hasRow = (goalId: string): boolean =>
  document.querySelector(`[data-row-key="g:${goalId}"]`) !== null;

/** The goal titles down the chart, in order. */
const goalOrder = (): string[] =>
  Array.from(document.querySelectorAll('[data-row-key^="g:"]'))
    .filter((el) => /^g:[^:]+$/.test(el.getAttribute("data-row-key") ?? ""))
    .map((el) => el.getAttribute("data-row-key")!.slice(2));

/** A goal's bar name, which carries its progress. */
const barName = (title: string): string =>
  screen
    .getByRole("button", { name: new RegExp(`"${title}"`) })
    .getAttribute("aria-label") ?? "";

const history = () => screen.getByLabelText("History").textContent;
const undo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
const redo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Header redo" }));

function openLinkDialog(panel: ReturnType<typeof within>) {
  fireEvent.click(panel.getByRole("button", { name: "Link todos" }));
  return within(screen.getByRole("dialog", { name: "Link todos" }));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
  localStorage.clear();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as Partial<Window>).matchMedia;
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("「Todo をつなぐ」 from a goal's panel (#3005)", () => {
  it("links a todo in a centred dialog, leaving the panel as it was", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    const dialogEl = () => screen.getByRole("dialog", { name: "Link todos" });
    const dialog = openLinkDialog(panel());

    // Not in the right panel, which keeps the goal's details behind it.
    expect(
      screen
        .getByRole("complementary", { name: "Side panel" })
        .contains(dialogEl()),
    ).toBe(false);
    panel().getByRole("textbox", { name: "Goal title" });
    expect(dialog.queryByRole("textbox", { name: "Goal title" })).toBeNull();
    // The dialog's title says "Link todos" once; the goal is its subtitle.
    expect(dialog.getAllByText("Link todos")).toHaveLength(1);
    dialog.getByRole("region", { name: "Read one book" });

    // Narrowed by the search, then picked from the list.
    fireEvent.change(dialog.getByRole("textbox", { name: "Search todos" }), {
      target: { value: "certificate" },
    });
    expect(
      within(dialog.getByRole("list", { name: "Todos to link" }))
        .getAllByRole("checkbox")
        .map((row) => row.textContent),
    ).toEqual([expect.stringContaining("Pick up the certificate")]);
    fireEvent.click(
      dialog.getByRole("checkbox", { name: /Pick up the certificate/ }),
    );
    // "Link" here; the shared "Save" stays the morning paper's.
    expect(dialog.queryByRole("button", { name: "Save" })).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() =>
      expect(ds.linkGoalTodo).toHaveBeenCalledWith("m2", "t-4"),
    );
    expect(ds.unlinkGoalTodo).not.toHaveBeenCalled();

    // The draft dropped and the link stayed: it reads from the patched links.
    await waitFor(() =>
      expect(
        (dialog.getByRole("button", { name: "Link" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    expect(
      dialog
        .getByRole("checkbox", { name: /Pick up the certificate/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await waitFor(() =>
      within(panel().getByRole("region", { name: "Linked todos" })).getByText(
        "Pick up the certificate",
      ),
    );

    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Link todos" })).toBeNull();
    panel().getByRole("textbox", { name: "Goal title" });
  });

  it("keeps what a link save patched in over a read older than the save", async () => {
    const saved = [link("m2", "t-3"), link("m2", "t-4")];
    let releaseStale: () => void = () => undefined;
    let releaseFresh: () => void = () => undefined;
    let finishSecondLink: () => void = () => undefined;
    const fetchGoalTodoLinks = vi
      .fn()
      .mockResolvedValueOnce(LINKS)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseStale = () => resolve(LINKS);
          }),
      )
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            releaseFresh = () => resolve([...LINKS, ...saved]);
          }),
      );
    const linkGoalTodo = vi
      .fn()
      .mockResolvedValueOnce(saved[0])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSecondLink = () => resolve(saved[1]);
          }),
      );
    const { panel, sync } = await mount(
      liveDS({ fetchGoalTodoLinks, linkGoalTodo }),
    );
    pick("m2");
    const dialog = openLinkDialog(panel());
    const checked = (name: RegExp) =>
      dialog.getByRole("checkbox", { name }).getAttribute("aria-checked");
    fireEvent.click(dialog.getByRole("checkbox", { name: /Pick the curtains/ }));
    fireEvent.click(
      dialog.getByRole("checkbox", { name: /Pick up the certificate/ }),
    );

    // A Realtime echo starts a read, which is still out when the first link
    // lands, and comes back with neither link while the save is under way.
    act(() => sync.bump("goals"));
    await waitFor(() => expect(fetchGoalTodoLinks).toHaveBeenCalledTimes(2));
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => expect(linkGoalTodo).toHaveBeenCalledTimes(2));
    await act(async () => releaseStale());

    // The save ends and its draft goes. The re-read is still out, so the ticks
    // can only come from the links the save patched in.
    await act(async () => finishSecondLink());
    await waitFor(() => expect(fetchGoalTodoLinks).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(
        (dialog.getByRole("button", { name: "Link" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    expect(checked(/Pick the curtains/)).toBe("true");
    expect(checked(/Pick up the certificate/)).toBe("true");

    await act(async () => releaseFresh());
    expect(checked(/Pick the curtains/)).toBe("true");
    expect(checked(/Pick up the certificate/)).toBe("true");
  });

  it("keeps a later link over a read that started during the save", async () => {
    const saved = [link("w1", "t-3"), link("w1", "t-4")];
    let finishSecondLink: () => void = () => undefined;
    let finishUnlink: () => void = () => undefined;
    let releaseStale: () => void = () => undefined;
    const fetchGoalTodoLinks = vi
      .fn()
      .mockResolvedValueOnce(LINKS)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            releaseStale = () => resolve([...LINKS, saved[0]]);
          }),
      )
      .mockResolvedValue([LINKS[0], ...saved]);
    const linkGoalTodo = vi
      .fn()
      .mockResolvedValueOnce(saved[0])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSecondLink = () => resolve(saved[1]);
          }),
      );
    const unlinkGoalTodo = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishUnlink = resolve;
        }),
    );
    const { panel, sync } = await mount(
      liveDS({ fetchGoalTodoLinks, linkGoalTodo, unlinkGoalTodo }),
    );
    pick("w1");
    const dialog = openLinkDialog(panel());
    for (const name of [
      /Pick the curtains/,
      /Pick up the certificate/,
      /Draw the ticks/,
    ]) {
      fireEvent.click(dialog.getByRole("checkbox", { name }));
    }
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => expect(linkGoalTodo).toHaveBeenCalledTimes(2));

    // The first link's echo starts a read; it comes back after the second
    // link has landed, without it, while the unlink is still being written.
    act(() => sync.bump("goals"));
    await waitFor(() => expect(fetchGoalTodoLinks).toHaveBeenCalledTimes(2));
    await act(async () => finishSecondLink());
    await waitFor(() => expect(unlinkGoalTodo).toHaveBeenCalledTimes(1));
    const linked = () =>
      within(panel().getByRole("region", { name: "Linked todos" }));
    linked().getByText("Pick up the certificate");
    await act(async () => releaseStale());
    linked().getByText("Pick up the certificate");

    await act(async () => finishUnlink());
    await waitFor(() =>
      expect(linked().queryByText("Draw the ticks")).toBeNull(),
    );
    linked().getByText("Pick up the certificate");
  });

  it("takes a todo off from the same screen", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("w1");
    const dialog = openLinkDialog(panel());
    fireEvent.click(dialog.getByRole("checkbox", { name: /Draw the ticks/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() =>
      expect(ds.unlinkGoalTodo).toHaveBeenCalledWith("w1", "t-2"),
    );
    expect(ds.linkGoalTodo).not.toHaveBeenCalled();
  });

  it("says a failed link on the screen and keeps the picks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { panel } = await mount(
      liveDS({ linkGoalTodo: vi.fn().mockRejectedValue(new Error("offline")) }),
    );
    pick("m2");
    const dialog = openLinkDialog(panel());
    const row = () =>
      dialog.getByRole("checkbox", { name: /Pick up the certificate/ });
    fireEvent.click(row());
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => dialog.getByRole("alert"));
    expect(row().getAttribute("aria-checked")).toBe("true");
    expect(history()).toBe("- -");
  });

  it("closes on Esc and drops the unsaved picks", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    const row = (dialog: ReturnType<typeof openLinkDialog>) =>
      dialog.getByRole("checkbox", { name: /Pick up the certificate/ });
    const first = openLinkDialog(panel());
    fireEvent.click(row(first));
    expect(row(first).getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Link todos" })).toBeNull();
    panel().getByRole("textbox", { name: "Goal title" });
    expect(ds.linkGoalTodo).not.toHaveBeenCalled();
    // Opened again, it starts from what is saved.
    expect(row(openLinkDialog(panel())).getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("closes on a press outside it, and not on one inside", async () => {
    const { panel } = await mount(liveDS());
    pick("m2");
    openLinkDialog(panel());
    const dialog = screen.getByRole("dialog", { name: "Link todos" });
    fireEvent.mouseDown(dialog);
    screen.getByRole("dialog", { name: "Link todos" });
    // The backdrop is the dialog's own frame.
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog", { name: "Link todos" })).toBeNull();
    panel().getByRole("textbox", { name: "Goal title" });
  });

  it("closes when another goal is picked", async () => {
    const { panel } = await mount(liveDS());
    pick("m2");
    openLinkDialog(panel());
    pick("w1");
    expect(screen.queryByRole("dialog", { name: "Link todos" })).toBeNull();
  });

  it("opens over the sheet on a phone, which keeps the goal under it", async () => {
    setNarrow();
    await mount(liveDS());
    pick("m2");
    const sheetDialog = screen.getByRole("dialog", { name: "Goal details" });
    const sheet = within(sheetDialog);
    fireEvent.click(sheet.getByRole("button", { name: "Link todos" }));
    const dialog = screen.getByRole("dialog", { name: "Link todos" });
    expect(sheetDialog.contains(dialog)).toBe(false);
    within(dialog).getByRole("button", { name: "Link" });
    sheet.getByRole("textbox", { name: "Goal title" });

    // Esc belongs to the dialog on top: the sheet stays open under it.
    fireEvent.keyDown(document.activeElement ?? document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Link todos" })).toBeNull();
    screen.getByRole("dialog", { name: "Goal details" });
  });
});

describe("the goal order (#3005)", () => {
  it("starts on the standard order and sorts by name and by progress", async () => {
    const { panel } = await mount(liveDS());
    expect(goalOrder()).toEqual(["y1", "m1", "w1", "m2"]);
    const order = within(panel().getByRole("region", { name: "Sort" }));
    expect(
      order.getByRole("tab", { name: "Standard" }).getAttribute("aria-selected"),
    ).toBe("true");

    fireEvent.click(order.getByRole("tab", { name: "Name" }));
    // "Read one book" before "Run 10 km" at the top; the children keep theirs.
    expect(goalOrder()).toEqual(["m2", "y1", "m1", "w1"]);

    fireEvent.click(order.getByRole("tab", { name: "Progress" }));
    // The year counts its month (not achieved): 0/1, as "Read one book" has
    // nothing linked; a tie keeps the standard order.
    expect(goalOrder()).toEqual(["y1", "m1", "w1", "m2"]);
  });

  it("is not counted as a filter on the filter button", async () => {
    const { panel } = await mount(liveDS());
    const order = within(panel().getByRole("region", { name: "Sort" }));
    fireEvent.click(order.getByRole("tab", { name: "Name" }));
    screen.getByRole("button", { name: i18n.t("timechart.filter.open") });
    expect(document.querySelector("[data-filter-count]")).toBeNull();
  });
});

describe("a todo's tick in the goal's panel (#3005)", () => {
  it("paints the tick and the goal's progress before the write lands", async () => {
    let finishWrite: () => void = () => undefined;
    const ds = liveDS({
      updateTodo: vi.fn(
        () =>
          new Promise((resolve) => {
            finishWrite = () => resolve(TODOS[1]);
          }),
      ),
    });
    const { panel, sync } = await mount(ds);
    expect(barName("Draw the axis")).toContain("1/2");
    pick("w1");
    fireEvent.click(
      panel().getByRole("button", { name: "Mark as done: Draw the ticks" }),
    );
    panel().getByRole("button", { name: "Mark as not done: Draw the ticks" });
    expect(barName("Draw the axis")).toContain("2/2");
    expect(ds.updateTodo).toHaveBeenCalledWith(
      "t-2",
      expect.objectContaining({ status: "DONE" }),
    );

    // The write's own Realtime echo: a read that still sees the old status.
    act(() => sync.bump("todos"));
    await waitFor(() => expect(ds.fetchTodoTree).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    panel().getByRole("button", { name: "Mark as not done: Draw the ticks" });
    expect(barName("Draw the axis")).toContain("2/2");

    await act(async () => finishWrite());
    await waitFor(() => expect(ds.fetchTodoTree).toHaveBeenCalledTimes(3));
  });
});

describe("the timechart's goal writes on the header's Undo / Redo (#3005)", () => {
  it("takes back a tick, with the stamp it had", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("w1");
    fireEvent.click(
      panel().getByRole("button", { name: "Mark as not done: Write the rows" }),
    );
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(ds.updateTodo).toHaveBeenCalledWith("t-1", {
      status: "NOT_STARTED",
      completedAt: undefined,
    });

    undo();
    await waitFor(() =>
      expect(ds.updateTodo).toHaveBeenLastCalledWith("t-1", {
        status: "DONE",
        completedAt: "2026-12-14T03:00:00Z",
      }),
    );
    await waitFor(() =>
      panel().getByRole("button", { name: "Mark as not done: Write the rows" }),
    );

    redo();
    await waitFor(() =>
      expect(ds.updateTodo).toHaveBeenLastCalledWith("t-1", {
        status: "NOT_STARTED",
        completedAt: undefined,
      }),
    );
    await waitFor(() =>
      panel().getByRole("button", { name: "Mark as done: Write the rows" }),
    );
  });

  it("takes back the todos linked in the dialog, in one undo", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    const dialog = openLinkDialog(panel());
    fireEvent.click(dialog.getByRole("checkbox", { name: /Pick the curtains/ }));
    fireEvent.click(
      dialog.getByRole("checkbox", { name: /Pick up the certificate/ }),
    );
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => expect(ds.linkGoalTodo).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(history()).toBe("undo -"));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    const linked = () =>
      within(panel().getByRole("region", { name: "Linked todos" }))
        .getByRole("heading")
        .textContent?.replace(/\s+/g, " ");

    undo();
    await waitFor(() => expect(ds.unlinkGoalTodo).toHaveBeenCalledTimes(2));
    expect(ds.unlinkGoalTodo).toHaveBeenCalledWith("m2", "t-3");
    expect(ds.unlinkGoalTodo).toHaveBeenCalledWith("m2", "t-4");
    await waitFor(() => expect(linked()).toBe("Linked todos 0"));
    expect(history()).toBe("- redo");

    redo();
    await waitFor(() => expect(ds.linkGoalTodo).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(linked()).toBe("Linked todos 2"));
  });

  it("puts a link save stopped part-way on the history, as far as it got", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ds = liveDS();
    const linkOne = ds.linkGoalTodo;
    Object.assign(ds, {
      linkGoalTodo: vi.fn(async (goalId: string, todoId: string) => {
        if (todoId === "t-4") throw new Error("offline");
        return linkOne(goalId, todoId);
      }),
    });
    const { panel } = await mount(ds);
    pick("m2");
    const dialog = openLinkDialog(panel());
    fireEvent.click(dialog.getByRole("checkbox", { name: /Pick the curtains/ }));
    fireEvent.click(
      dialog.getByRole("checkbox", { name: /Pick up the certificate/ }),
    );
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => dialog.getByRole("alert"));
    await waitFor(() => expect(history()).toBe("undo -"));

    undo();
    // Only the first link landed, so only it is taken off.
    await waitFor(() =>
      expect(ds.unlinkGoalTodo).toHaveBeenCalledWith("m2", "t-3"),
    );
    expect(ds.unlinkGoalTodo).toHaveBeenCalledTimes(1);
  });

  it("takes back a rename from the panel's title", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    const field = panel().getByRole("textbox", { name: "Goal title" });
    fireEvent.change(field, { target: { value: "Read two books" } });
    fireEvent.blur(field);
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(ds.updateGoal).toHaveBeenCalledWith("m2", {
      title: "Read two books",
    });

    undo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", {
        title: "Read one book",
      }),
    );
    await waitFor(() => expect(barName("Read one book")).not.toBe(""));
    redo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", {
        title: "Read two books",
      }),
    );
  });

  it("takes back the goal above changed in the panel's select", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m1");
    fireEvent.change(panel().getByRole("combobox", { name: "Goal above" }), {
      target: { value: "" },
    });
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenCalledWith("m1", { parentGoalId: null }),
    );
    await waitFor(() => expect(history()).toBe("undo -"));

    undo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m1", {
        parentGoalId: "y1",
      }),
    );
    redo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m1", {
        parentGoalId: null,
      }),
    );
  });

  it("takes back the achieved mark, and puts back the same stamp", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    fireEvent.click(panel().getByRole("button", { name: "Mark as achieved" }));
    await waitFor(() => expect(history()).toBe("undo -"));
    const stamp = vi.mocked(ds.updateGoal).mock.calls[0]?.[1];
    expect(stamp?.manualAchievedAt).toEqual(expect.any(String));
    await waitFor(() =>
      panel().getByRole("button", { name: "Remove the achieved mark" }),
    );

    undo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", {
        manualAchievedAt: null,
      }),
    );
    await waitFor(() =>
      panel().getByRole("button", { name: "Mark as achieved" }),
    );
    redo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", stamp),
    );
  });

  it("takes back a new goal and puts it back", async () => {
    const ds = liveDS();
    await mount(ds);
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("timechart.add.button") }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: i18n.t("timechart.add.goal") }),
    );
    const input = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.goal") }),
    ).getByRole("textbox", { name: i18n.t("timechart.add.goal") });
    fireEvent.change(input, { target: { value: "Sleep by 23:00" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(history()).toBe("undo -"));
    const id = vi.mocked(ds.createGoal).mock.calls[0]?.[0].id ?? "";
    await waitFor(() => expect(hasRow(id)).toBe(true));

    undo();
    await waitFor(() => expect(ds.softDeleteGoal).toHaveBeenCalledWith(id));
    await waitFor(() => expect(hasRow(id)).toBe(false));
    redo();
    await waitFor(() => expect(ds.restoreGoal).toHaveBeenCalledWith(id));
    await waitFor(() => expect(hasRow(id)).toBe(true));
  });

  it("says an undo failed and leaves the command where it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ds = liveDS({
      unlinkGoalTodo: vi.fn().mockRejectedValue(new Error("offline")),
    });
    const { panel } = await mount(ds);
    pick("m2");
    const dialog = openLinkDialog(panel());
    fireEvent.click(dialog.getByRole("checkbox", { name: /Pick the curtains/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => expect(history()).toBe("undo -"));

    undo();
    await waitFor(() => screen.getByText(/^Couldn't undo/));
    expect(history()).toBe("undo -");
  });

  it("pushes nothing for a goal that was not created", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ds = liveDS({
      createGoal: vi.fn().mockRejectedValue(new Error("offline")),
    });
    await mount(ds);
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("timechart.add.button") }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: i18n.t("timechart.add.goal") }),
    );
    const input = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.goal") }),
    ).getByRole("textbox", { name: i18n.t("timechart.add.goal") });
    fireEvent.change(input, { target: { value: "Sleep by 23:00" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(ds.createGoal).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(history()).toBe("- -");
  });
});

describe("deleting a goal from its panel (#3005)", () => {
  function confirmButton() {
    return within(screen.getByRole("dialog", { name: "Delete goal" })).getByRole(
      "button",
      { name: /^Delete \(\d+ items?\)$/ },
    );
  }

  it("deletes the goal with what goes along, and one undo brings it all back", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m1");
    fireEvent.click(panel().getByRole("button", { name: "Delete goal" }));
    const dialog = within(screen.getByRole("dialog", { name: "Delete goal" }));
    dialog.getByRole("checkbox", { name: "Week: Draw the axis" });
    fireEvent.click(confirmButton());
    await waitFor(() => expect(ds.softDeleteGoal).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(hasRow("m1")).toBe(false));
    expect(hasRow("w1")).toBe(false);
    expect(
      vi.mocked(ds.softDeleteTodo).mock.calls.map(([id]) => id).sort(),
    ).toEqual(["t-1", "t-2"]);
    // The panel let go of the goal that went.
    panel().getByRole("region", { name: i18n.t("timechart.filter.heading") });
    expect(history()).toBe("undo -");

    undo();
    await waitFor(() => expect(ds.restoreGoal).toHaveBeenCalledTimes(2));
    // Backwards: the goal asked about went last, so it comes back first.
    expect(vi.mocked(ds.restoreGoal).mock.calls.map(([id]) => id)).toEqual([
      "m1",
      "w1",
    ]);
    await waitFor(() => expect(hasRow("w1")).toBe(true));
    expect(history()).toBe("- redo");

    redo();
    await waitFor(() => expect(ds.softDeleteGoal).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(hasRow("m1")).toBe(false));
  });

  it("keeps an unticked goal, detached, and hangs it back on undo", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m1");
    fireEvent.click(panel().getByRole("button", { name: "Delete goal" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Delete goal" })).getByRole(
        "checkbox",
        { name: "Week: Draw the axis" },
      ),
    );
    fireEvent.click(confirmButton());
    await waitFor(() => expect(ds.softDeleteGoal).toHaveBeenCalledWith("m1"));
    expect(ds.softDeleteGoal).not.toHaveBeenCalledWith("w1");
    expect(ds.updateGoal).toHaveBeenCalledWith("w1", { parentGoalId: null });
    await waitFor(() => expect(hasRow("m1")).toBe(false));
    expect(hasRow("w1")).toBe(true);

    undo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("w1", {
        parentGoalId: "m1",
      }),
    );
    // The month is back before the week is hung under it again.
    expect(
      vi.mocked(ds.restoreGoal).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(ds.updateGoal).mock.invocationCallOrder[1] ?? 0,
    );
  });

  it("writes nothing when cancelled, and keeps the goal picked", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m1");
    fireEvent.click(panel().getByRole("button", { name: "Delete goal" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Delete goal" })).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );
    expect(screen.queryByRole("dialog", { name: "Delete goal" })).toBeNull();
    expect(ds.softDeleteGoal).not.toHaveBeenCalled();
    expect(ds.softDeleteTodo).not.toHaveBeenCalled();
    panel().getByRole("textbox", { name: "Goal title" });
    expect(history()).toBe("- -");
  });

  it("says nothing was deleted when the first write fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const offline = vi.fn().mockRejectedValue(new Error("offline"));
    const { panel } = await mount(
      liveDS({
        unlinkGoalTodo: offline,
        softDeleteTodo: offline,
        softDeleteGoal: offline,
      }),
    );
    pick("m1");
    fireEvent.click(panel().getByRole("button", { name: "Delete goal" }));
    fireEvent.click(confirmButton());
    await waitFor(() =>
      screen.getByText(
        i18n.t("connect.goals.deleteDialog.failedNothingDeleted"),
      ),
    );
    expect(offline).toHaveBeenCalledTimes(1);
    expect(hasRow("m1")).toBe(true);
    expect(history()).toBe("- -");
  });

  it("stops at a failed write, says so, and puts what landed on the history", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ds = liveDS();
    const deleteOne = ds.softDeleteGoal;
    Object.assign(ds, {
      softDeleteGoal: vi.fn(async (id: string) => {
        if (id === "w1") throw new Error("offline");
        return deleteOne(id);
      }),
    });
    const { panel } = await mount(ds);
    pick("m1");
    fireEvent.click(panel().getByRole("button", { name: "Delete goal" }));
    fireEvent.click(confirmButton());
    await waitFor(() =>
      screen.getByText(i18n.t("connect.goals.deleteDialog.failed")),
    );
    // The goal asked about is the last write: it is still on the chart.
    expect(hasRow("m1")).toBe(true);
    await waitFor(() => expect(history()).toBe("undo -"));

    undo();
    // Only the two todos landed before the failure, so only they come back.
    await waitFor(() => expect(ds.restoreTodo).toHaveBeenCalledTimes(2));
    expect(ds.restoreGoal).not.toHaveBeenCalled();
  });
});

/*
 * #3251 — a link made again is a new row, so the place its todo was given by
 * hand (#3213) is written after it. t-2 is put first under w1, and t-1 was
 * never arranged.
 */
describe("the place of a todo whose link is put back (#3251)", () => {
  async function arrangedDS() {
    const ds = liveDS();
    await ds.setGoalTodoLinkOrder("w1", "t-2", 0);
    vi.mocked(ds.setGoalTodoLinkOrder).mockClear();
    return ds;
  }
  const todoRows = (): (string | null)[] =>
    Array.from(document.querySelectorAll('[data-row-key^="g:w1:t:"]')).map(
      (el) => el.getAttribute("data-row-key"),
    );
  const ARRANGED = ["g:w1:t:t-2", "g:w1:t:t-1"];

  /** Take one of w1's todos off it in the link dialog. */
  async function unlink(ds: DataService, name: RegExp): Promise<void> {
    const { panel } = await mount(ds);
    pick("w1");
    const dialog = openLinkDialog(panel());
    fireEvent.click(dialog.getByRole("checkbox", { name }));
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => expect(history()).toBe("undo -"));
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(todoRows()).toHaveLength(1));
  }

  it("writes the number from before the unlink, every time it is undone", async () => {
    const ds = await arrangedDS();
    await unlink(ds, /Draw the ticks/);

    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
    expect(vi.mocked(ds.setGoalTodoLinkOrder).mock.calls).toEqual([
      ["w1", "t-2", 0],
    ]);
    // The number has no row to go on until the link is back.
    expect(
      vi.mocked(ds.linkGoalTodo).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(ds.setGoalTodoLinkOrder).mock.invocationCallOrder[0] ?? 0,
    );

    redo();
    await waitFor(() => expect(todoRows()).toEqual(["g:w1:t:t-1"]));
    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
  });

  it("writes no number for a todo that was never arranged", async () => {
    const ds = await arrangedDS();
    await unlink(ds, /Write the rows/);
    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
    expect(ds.linkGoalTodo).toHaveBeenCalledWith("w1", "t-1");
    expect(ds.setGoalTodoLinkOrder).not.toHaveBeenCalled();
  });

  it("can be pressed again when only the link came back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ds = await arrangedDS();
    await unlink(ds, /Draw the ticks/);
    vi.mocked(ds.setGoalTodoLinkOrder).mockRejectedValueOnce(
      new Error("offline"),
    );

    undo();
    await waitFor(() => screen.getByText(/^Couldn't undo/));
    expect(history()).toBe("undo -");
    await waitFor(() => expect(todoRows()).toEqual([...ARRANGED].reverse()));

    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
    await waitFor(() => expect(history()).toBe("- redo"));
  });

  it("takes the number before the unlink, whose own echo drops the link", async () => {
    const ds = await arrangedDS();
    const { panel, sync } = await mount(ds);
    const unlinkOne = ds.unlinkGoalTodo;
    let answer: () => void = () => undefined;
    Object.assign(ds, {
      unlinkGoalTodo: vi.fn(async (goalId: string, todoId: string) => {
        await unlinkOne(goalId, todoId);
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
      }),
    });
    pick("w1");
    const dialog = openLinkDialog(panel());
    fireEvent.click(dialog.getByRole("checkbox", { name: /Draw the ticks/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Link" }));
    await waitFor(() => expect(ds.unlinkGoalTodo).toHaveBeenCalledTimes(1));
    act(() => sync.bump("goals"));
    await waitFor(() => expect(todoRows()).toEqual(["g:w1:t:t-1"]));
    await act(async () => answer());
    await waitFor(() => expect(history()).toBe("undo -"));

    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
  });

  /** Delete w1 in its dialog and keep both of its todos. */
  function deleteW1KeepingTodos(panel: ReturnType<typeof within>): void {
    pick("w1");
    fireEvent.click(panel.getByRole("button", { name: "Delete goal" }));
    const dialog = within(screen.getByRole("dialog", { name: "Delete goal" }));
    for (const name of ["Todo: Write the rows", "Todo: Draw the ticks"]) {
      fireEvent.click(dialog.getByRole("checkbox", { name }));
    }
    fireEvent.click(dialog.getByRole("button", { name: "Delete (1 item)" }));
  }

  it("goes for the todos kept when their goal is deleted, too", async () => {
    const ds = await arrangedDS();
    const { panel } = await mount(ds);
    deleteW1KeepingTodos(panel());
    await waitFor(() => expect(hasRow("w1")).toBe(false));
    expect(ds.unlinkGoalTodo).toHaveBeenCalledTimes(2);

    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
    expect(ds.linkGoalTodo).toHaveBeenCalledTimes(2);
    // t-1 had no number, so t-2's is the only one written.
    expect(vi.mocked(ds.setGoalTodoLinkOrder).mock.calls).toEqual([
      ["w1", "t-2", 0],
    ]);
  });

  it("goes for a goal deleted while the move under it is being saved", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    const saveOne = ds.setGoalTodoLinkOrder;
    let letThrough: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letThrough = resolve;
    });
    Object.assign(ds, {
      setGoalTodoLinkOrder: vi.fn(
        async (goalId: string, todoId: string, order: number | null) => {
          await held;
          await saveOne(goalId, todoId, order);
        },
      ),
    });
    expect(todoRows()).toEqual([...ARRANGED].reverse());
    const grip = document.querySelector<HTMLElement>(
      '[data-row-key="g:w1:t:t-2"] [data-timechart-grip]',
    )!;
    fireEvent.keyDown(grip, { key: "ArrowUp" });
    fireEvent.blur(grip);
    await waitFor(() =>
      expect(ds.setGoalTodoLinkOrder).toHaveBeenCalledTimes(1),
    );
    expect(todoRows()).toEqual(ARRANGED);

    deleteW1KeepingTodos(panel());
    await act(async () => letThrough());
    await waitFor(() => expect(hasRow("w1")).toBe(false));

    undo();
    await waitFor(() => expect(todoRows()).toEqual(ARRANGED));
  });
});

/*
 * #3123 — a goal's kind (none / year / month / week) picked on its panel, and
 * a goal with no period added from the box. Each is ONE write holding every
 * field it moves, since 0047's CHECKs see the row after every UPDATE, and its
 * undo is one write back.
 */
describe("a goal's kind (#3123)", () => {
  const kindSelect = (panel: ReturnType<typeof within>) =>
    panel.getByRole("combobox", {
      name: i18n.t("connect.goals.kindField.heading"),
    }) as HTMLSelectElement;

  it("turns a month into a goal with no period in one write, and back in one undo", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    fireEvent.change(kindSelect(panel()), { target: { value: "free" } });
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(ds.updateGoal).toHaveBeenCalledTimes(1);
    expect(ds.updateGoal).toHaveBeenCalledWith("m2", {
      periodKind: null,
      periodKey: null,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      parentGoalId: null,
    });
    // Its bar keeps the month's days, now its own, and says what it is.
    await waitFor(() =>
      expect(barName("Read one book")).toContain(
        i18n.t("timechart.kindNames.free"),
      ),
    );

    undo();
    await waitFor(() => expect(ds.updateGoal).toHaveBeenCalledTimes(2));
    expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", {
      periodKind: "month",
      periodKey: "2026-12",
      startDate: null,
      endDate: null,
      parentGoalId: null,
    });
    redo();
    await waitFor(() => expect(ds.updateGoal).toHaveBeenCalledTimes(3));
    expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", {
      periodKind: null,
      periodKey: null,
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      parentGoalId: null,
    });
  });

  it("drops a goal above that cannot hold the new kind, in the same write", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m1");
    fireEvent.change(kindSelect(panel()), { target: { value: "year" } });
    await waitFor(() => expect(history()).toBe("undo -"));
    expect(ds.updateGoal).toHaveBeenCalledTimes(1);
    // A year cannot sit under the year it was in.
    expect(ds.updateGoal).toHaveBeenCalledWith("m1", {
      periodKind: "year",
      periodKey: "2026",
      startDate: null,
      endDate: null,
      parentGoalId: null,
    });
    undo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m1", {
        periodKind: "month",
        periodKey: "2026-12",
        startDate: null,
        endDate: null,
        parentGoalId: "y1",
      }),
    );
  });

  it("offers no kind its child goals could not sit under, and says why", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("y1");
    const select = kindSelect(panel());
    const disabled = Array.from(select.options)
      .filter((o) => o.disabled)
      .map((o) => o.value);
    expect(disabled).toEqual(["month", "week"]);
    panel().getByText(
      i18n.t("connect.goals.kindField.blocked", {
        child: i18n.t("connect.goals.kinds.month"),
        kinds: [
          i18n.t("connect.goals.kinds.month"),
          i18n.t("connect.goals.kinds.week"),
        ].join(i18n.t("connect.goals.kindField.separator")),
      }),
    );
    fireEvent.change(select, { target: { value: "week" } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(ds.updateGoal).not.toHaveBeenCalled();
  });

  it("keeps both days of a goal with no period: clearing them saves nothing", async () => {
    const ds = liveDS();
    const { panel } = await mount(ds);
    pick("m2");
    fireEvent.change(kindSelect(panel()), { target: { value: "free" } });
    await waitFor(() => expect(ds.updateGoal).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      panel().getByText(i18n.t("timechart.range.freeNote")),
    );
    const start = panel().getByLabelText(i18n.t("connect.goals.startDate"));
    const end = panel().getByLabelText(i18n.t("connect.goals.endDate"));
    fireEvent.change(start, { target: { value: "" } });
    fireEvent.change(end, { target: { value: "" } });
    fireEvent.blur(end);
    panel().getByText(i18n.t("timechart.range.freeCleared"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(ds.updateGoal).toHaveBeenCalledTimes(1);
  });
});

describe("「期間を決める」 in the add box (#3123)", () => {
  function openGoalBox() {
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("timechart.add.button") }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: i18n.t("timechart.add.goal") }),
    );
    const box = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.goal") }),
    );
    fireEvent.change(
      box.getByRole("combobox", { name: i18n.t("timechart.add.periodLabel") }),
      { target: { value: "free" } },
    );
    return box;
  }

  it("adds a goal with no period from today for 30 days, with no goal above", async () => {
    const ds = liveDS();
    await mount(ds);
    const box = openGoalBox();
    expect(
      (box.getByLabelText(i18n.t("timechart.add.startLabel")) as HTMLInputElement)
        .value,
    ).toBe("2026-12-16");
    expect(
      (box.getByLabelText(i18n.t("timechart.add.endLabel")) as HTMLInputElement)
        .value,
    ).toBe("2027-01-15");
    // A goal with no period takes no goal above it, so none is offered.
    expect(
      box.queryByRole("combobox", { name: i18n.t("timechart.add.parentLabel") }),
    ).toBeNull();
    const input = box.getByRole("textbox", { name: i18n.t("timechart.add.goal") });
    fireEvent.change(input, { target: { value: "Learn to swim" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(ds.createGoal).toHaveBeenCalledTimes(1));
    const id = vi.mocked(ds.createGoal).mock.calls[0]?.[0].id ?? "";
    expect(ds.createGoal).toHaveBeenCalledWith({
      id,
      title: "Learn to swim",
      periodKind: null,
      periodKey: null,
      sortOrder: 0,
      parentGoalId: null,
      startDate: "2026-12-16",
      endDate: "2027-01-15",
    });
    // Drawn as a bar over its own days, above the year.
    await waitFor(() => expect(hasRow(id)).toBe(true));
    expect(goalOrder()[0]).toBe(id);
  });

  it("does not add one whose last day is before its first", async () => {
    const ds = liveDS();
    await mount(ds);
    const box = openGoalBox();
    fireEvent.change(box.getByLabelText(i18n.t("timechart.add.endLabel")), {
      target: { value: "2026-12-01" },
    });
    box.getByText(i18n.t("timechart.add.reversed"));
    const input = box.getByRole("textbox", { name: i18n.t("timechart.add.goal") });
    fireEvent.change(input, { target: { value: "Backwards" } });
    expect(
      (
        box.getByRole("button", {
          name: i18n.t("timechart.add.submit"),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(ds.createGoal).not.toHaveBeenCalled();
  });
});
