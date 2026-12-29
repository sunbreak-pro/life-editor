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
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  CARD_BTN_TAP,
  DEFAULT_TIMECHART_FILTER,
  i18n,
  ICON_TAP_NARROW,
  RightSidebarProvider,
  TimechartFilterPanel,
  TimechartView,
  ToastProvider,
  useRightSidebarContext,
  useUndoRedoContext,
  WRAP_BTN_TAP,
  type DataService,
  type Goal,
  type GoalTodoLink,
  type TodoNode,
} from "@life-editor/shared";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";
import { TimechartTab } from "../src/schedule/TimechartTab";
import { useTimechartLabels } from "../src/schedule/useTimechartLabels";
import { UndoRedoHost } from "../src/UndoRedoHost";
import { createBumpableSync, makeTodo, stubDataService } from "./helpers";

// The todo editor needs the Schedule section's Providers; nothing here opens
// it.
vi.mock("../src/schedule/ItemPanelHost", () => ({
  SectionItemPanel: () => null,
}));

/*
 * #3004 — the Timechart tab opens on a list of charts: "all", and one per
 * goal listed with `hasTimechart`. A goal's chart is that goal and what is
 * under it. It opens from its card, its row and its details; 「← 一覧」 goes
 * back; the title row lists or unlists it; 「タイムチャートを作る」 lists a
 * goal or makes a new one listed. Each write is one undo, and a read that
 * lands while a mark is being written does not put the old mark back.
 *
 * Today is Wednesday 2026-12-16. Only Date is faked. The service remembers
 * its writes, so a re-read shows where things went.
 *
 *   y1 "Run 10 km"            year 2026, listed
 *   └ m1 "Ship the timechart" month 2026-12
 *     └ w1 "Draw the axis"    week 12-13, t-1 (done) and t-2 linked
 *   m2 "Read one book"        month 2026-12, not listed
 *   t-3                       linked to no goal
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
    hasTimechart: false,
    isDeleted: false,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    ...over,
  };
}

const GOALS: Goal[] = [
  goal({
    id: "y1",
    title: "Run 10 km",
    periodKind: "year",
    periodKey: "2026",
    hasTimechart: true,
  }),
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
  makeTodo({ id: "t-1", title: "Write the rows", status: "DONE" }),
  makeTodo({ id: "t-2", title: "Draw the ticks", status: "NOT_STARTED" }),
  makeTodo({ id: "t-3", title: "Pick the curtains", status: "NOT_STARTED" }),
];

const link = (goalId: string, todoId: string): GoalTodoLink => ({
  id: `link-${goalId}-${todoId}`,
  goalId,
  todoId,
  isDeleted: false,
});

/** A service that remembers, so every re-read shows where things went. */
function liveDS(
  over: Partial<Record<keyof DataService, unknown>> = {},
  start: { goals?: Goal[] } = {},
) {
  let goals = (start.goals ?? GOALS).map((g) => ({ ...g }));
  let todos = TODOS.map((n) => ({ ...n }));
  let links = [link("w1", "t-1"), link("w1", "t-2")];
  const setGoal = (id: string, patch: Partial<Goal>): void => {
    goals = goals.map((g) => (g.id === id ? { ...g, ...patch } : g));
  };
  const ds = stubDataService({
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
    createTodo: vi.fn(async (node: TodoNode) => {
      todos = [...todos, node];
      return node;
    }),
    softDeleteTodo: vi.fn(async (id: string) => {
      todos = todos.map((n) => (n.id === id ? { ...n, isDeleted: true } : n));
    }),
    linkGoalTodo: vi.fn(async (goalId: string, todoId: string) => {
      const row = link(goalId, todoId);
      links = [...links, row];
      return row;
    }),
    unlinkGoalTodo: vi.fn(async () => {}),
    ...over,
  });
  return { ds, setGoal };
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

function HistoryButtons() {
  const { undo, canUndo } = useUndoRedoContext();
  return (
    <>
      <button type="button" onClick={() => undo()}>
        Header undo
      </button>
      <output aria-label="History">{canUndo() ? "undo" : "-"}</output>
    </>
  );
}

function mount(ds: DataService) {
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

const card = (title: string) =>
  screen.findByRole("button", { name: `Open the timechart: ${title}` });
const queryCard = (title: string) =>
  screen.queryByRole("button", { name: `Open the timechart: ${title}` });
const listHeading = () =>
  screen.queryByRole("heading", { name: "Timecharts", level: 2 });
const chartRows = () =>
  screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
const back = () =>
  screen.getByRole("button", { name: "Charts, back to the list" });
const rowKeys = (): string[] =>
  Array.from(document.querySelectorAll("[data-row-key]")).map(
    (el) => el.getAttribute("data-row-key") ?? "",
  );
const undo = () =>
  fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
const history = () => screen.getByLabelText("History").textContent;

/** jest-dom is not set up in web/, so the classes are read off the element. */
function expectClasses(el: Element, classes: string): void {
  expect((el.getAttribute("class") ?? "").split(/\s+/)).toEqual(
    expect.arrayContaining(classes.split(" ")),
  );
}

/** What is left at the older 2.75rem, or at the older 40px width, by name. */
function olderSizes(root: ParentNode = document): string[] {
  return [...root.querySelectorAll("button, input, select")]
    .filter((el) =>
      /(^|\s)(max-md:)?((min-)?h-11|size-11|w-10)(\s|$)/.test(
        el.getAttribute("class") ?? "",
      ),
    )
    .map((el) => el.getAttribute("aria-label") ?? el.textContent ?? "");
}

/**
 * Reads from here on never land, so what the screen shows is the write's own
 * outcome and not a re-read that would put the server's value back anyway.
 */
function holdReads(ds: DataService): void {
  vi.mocked(ds.fetchGoals).mockImplementation(() => new Promise(() => {}));
}

/** A promise the test settles. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function pick(goalId: string): void {
  const label = document.querySelector(
    `[data-row-key="g:${goalId}"] [data-timechart-row-label]`,
  ) as HTMLElement | null;
  if (!label) throw new Error(`no row for ${goalId}`);
  fireEvent.click(label);
}

async function openCreate() {
  fireEvent.click(
    (await screen.findAllByRole("button", { name: "New timechart" }))[0]!,
  );
  return within(screen.getByRole("dialog", { name: "New timechart" }));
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

describe("the list of charts (#3004)", () => {
  it("opens on the list: 'all', then each listed goal with its numbers", async () => {
    const { ds } = liveDS();
    mount(ds);
    const all = await card("All goals and todos");
    expect(listHeading()).not.toBeNull();
    expect(all.textContent).toContain("Goals 4 · Todos 3");
    expect(all.textContent).toContain("1/3 todos done");

    const year = await card("Run 10 km");
    // Its chart holds y1, m1 and w1, and the two todos under w1.
    expect(year.textContent).toContain("Goals 3 · Todos 2");
    expect(year.textContent).toContain("1/2 todos done");
    expect(year.textContent).toContain("1/1/2026 – 12/31/2026");
    expect(
      (year.querySelector("[data-card-fill]") as HTMLElement).style.width,
    ).toBe("50%");
    expect(year.querySelector("[data-card-today]")).not.toBeNull();
    // Not listed: no card.
    expect(queryCard("Read one book")).toBeNull();
    // No chart yet.
    expect(
      screen.queryByRole("list", { name: i18n.t("timechart.chartLabel") }),
    ).toBeNull();
  });

  it("opens a goal's card on its own chart, and 「← 一覧」 goes back", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("Run 10 km"));

    await chartRows();
    screen.getByRole("heading", { name: "Run 10 km", level: 2 });
    // The goal and what is under it; nothing loose, no other goal.
    // Undated todos keep the list order.
    expect(rowKeys()).toEqual([
      "g:y1",
      "g:m1",
      "g:w1",
      "g:w1:t:t-1",
      "g:w1:t:t-2",
    ]);
    // A year opens on the year scale.
    expect(
      screen
        .getByRole("tab", { name: i18n.t("timechart.scales.year") })
        .getAttribute("aria-selected"),
    ).toBe("true");

    fireEvent.click(back());
    await card("Run 10 km");
    expect(listHeading()).not.toBeNull();
  });

  it("opens 'all' as the chart of every goal and todo", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    expect(rowKeys()).toContain("g:m2");
    expect(rowKeys()).toContain("head:loose");
    // "All" is always listed: no list button.
    expect(screen.queryByRole("button", { name: "Remove from the list" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add to the list" })).toBeNull();
  });

  it("draws 「← 一覧」 36px with 15px words wide", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    expect(back().className).toContain("h-[36px]");
    expect(back().className).toContain("text-[15px]");
    expect(back().className).toContain("font-semibold");
    expect(back().className).toContain("hover:bg-lumen-accent");
  });

  it("keeps a goal's title row on one line on Desktop", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Open the timechart of “Read one book”",
      }),
    );
    await screen.findByRole("button", { name: "Add to the list" });
    expect(
      document.querySelector<HTMLElement>("[data-timechart-heading]")!.dataset
        .twoLines,
    ).toBeUndefined();
  });

  it("draws 「← 一覧」 at the one control height on a phone (#3215)", async () => {
    setNarrow();
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    expectClasses(back(), CARD_BTN_TAP);
    expect(back().className).not.toContain("h-11");
  });

  // jsdom has no layout, so this pins the structure that keeps the name from
  // being squeezed to nothing between the two buttons, not its width.
  it("gives a goal's name its own line on a phone, but not on the chart of all goals", async () => {
    setNarrow();
    const { ds } = liveDS();
    mount(ds);
    const heading = () =>
      document.querySelector<HTMLElement>("[data-timechart-heading]")!;
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    expect(heading().dataset.twoLines).toBeUndefined();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Open the timechart of “Read one book”",
      }),
    );
    await waitFor(() => expect(heading().dataset.twoLines).toBe("true"));
    expect(heading().className).toContain("flex-wrap");
    expect(
      screen.getByRole("heading", { name: "Read one book", level: 2 })
        .parentElement!.className,
    ).toContain("basis-full");
  });
});

const filterLabels = {
  legendHeading: "Legend",
  legend: { now: "n", future: "f", late: "l", done: "d", mark: "m" },
  sortHeading: "Sort",
  sorts: { standard: "Standard", progress: "Progress", name: "Name" },
  filterHeading: "Show",
  kinds: { free: "Free", year: "Year", month: "Month", week: "Week", todo: "Todo" },
  showDone: "Done items",
  tagsHeading: "Tags",
  tagsHint: "Hint",
  tagsLoading: "Loading",
  noTags: "No tags",
  clearTags: "Clear tags",
  reset: "Show everything",
  unavailable: "Unavailable",
};

/*
 * #3215 — on a phone every one-line control is one height. jsdom has no layout,
 * so what is pinned is the shared class behind the height.
 */
describe("a phone's one control height (#3215)", () => {
  async function openNarrowChart(
    over: Partial<Record<keyof DataService, unknown>> = {},
  ) {
    setNarrow();
    const { ds } = liveDS(over);
    const { panel } = mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    return { panel };
  }
  const button = (name: string) => screen.getByRole("button", { name });

  it("levels the toolbar", async () => {
    await openNarrowChart();
    expectClasses(button("Today"), CARD_BTN_TAP);
    for (const name of ["Previous", "Next", "Filter the view"]) {
      expectClasses(button(name), ICON_TAP_NARROW);
    }
    expectClasses(button("Add"), WRAP_BTN_TAP);
  });

  it("squares a row's icons, and keeps the room of the ones it leaves out", async () => {
    await openNarrowChart();
    const row = (key: string) =>
      document.querySelector<HTMLElement>(`[data-row-key="${key}"]`)!;
    expectClasses(
      within(row("g:y1")).getByRole("button", { name: "Run 10 km" }),
      ICON_TAP_NARROW,
    );
    expectClasses(
      within(row("g:y1")).getByRole("button", {
        name: "Open the timechart of “Run 10 km”",
      }),
      ICON_TAP_NARROW,
    );
    // A goal with nothing under it has no fold button, but its kind starts
    // where the others' do.
    const blank = row("g:m2").querySelector(
      "[data-timechart-row-label] > [aria-hidden]",
    )!;
    expectClasses(blank, "max-md:w-lumen-control-narrow");
    // The goal's kind is its grip, and a todo has a grip of its own.
    expectClasses(
      row("g:m2").querySelector("button[data-timechart-grip]")!,
      CARD_BTN_TAP,
    );
    expectClasses(
      row("g:w1:t:t-1").querySelector("button[data-timechart-grip]")!,
      ICON_TAP_NARROW,
    );
  });

  it("squares a todo's ◆ in a track that does not cut it, and keeps the tag a mark", async () => {
    const dated = TODOS.map((n) =>
      n.id === "t-1"
        ? { ...n, scheduledAt: new Date(2026, 11, 10, 9, 0).toISOString() }
        : n,
    );
    await openNarrowChart({ fetchTodoTree: vi.fn(async () => dated) });
    const track = (key: string) =>
      document.querySelector<HTMLElement>(
        `[data-row-key="${key}"] [data-timechart-track]`,
      )!;

    expectClasses(
      track("g:w1:t:t-1").querySelector("[data-mark-state]")!,
      ICON_TAP_NARROW,
    );
    // The track clips what is drawn in it.
    expectClasses(track("g:w1:t:t-1"), "overflow-hidden h-lumen-control-narrow");

    // 「日付なし」 stands where a ◆ would and is drawn like one, not levelled.
    const tag = track("g:w1:t:t-2").querySelector("[data-timechart-undated]")!;
    expectClasses(tag, "h-[1.375rem]");
    expect(tag.className).not.toContain("max-md:");
  });

  it("sizes a skeleton row by the same number as the track", () => {
    const labels = renderHook(() => useTimechartLabels()).result.current.chart;
    render(
      <TimechartView
        goals={[]}
        links={[]}
        todos={[]}
        todayKey="2026-12-16"
        narrow
        isLoading
        loadFailed={false}
        onRetry={() => {}}
        labels={labels}
        onMoveGoal={async () => {}}
      />,
    );
    const row = document.querySelector("[data-timechart-skeleton-track]")!
      .parentElement!;
    expect(row.className).toContain("var(--spacing-lumen-control-narrow)");
  });

  it("leaves only the folding row of loose todos at 2.75rem", async () => {
    await openNarrowChart();
    const left = olderSizes(
      document.querySelector("[data-timechart-heading]")!.parentElement!,
    );
    expect(left).toHaveLength(1);
    expect(left[0]).toContain("Todos linked to no goal");
  });

  it("levels the box that takes a new goal, dates included", async () => {
    await openNarrowChart();
    fireEvent.click(button("Add"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Set a goal" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Timeframe" }), {
      target: { value: "free" },
    });
    const box = document.querySelector<HTMLElement>("[data-timechart-add-box]")!;
    for (const field of box.querySelectorAll("input, select")) {
      expectClasses(field, CARD_BTN_TAP);
    }
    expect(box.querySelectorAll("input")).toHaveLength(3);
    expectClasses(
      within(box).getByRole("button", { name: "Cancel" }),
      ICON_TAP_NARROW,
    );
    expect(olderSizes(box)).toEqual([]);
  });

  it("levels the dialog that makes a chart", async () => {
    setNarrow();
    const { ds } = liveDS();
    mount(ds);
    await card("All goals and todos");
    const dialog = await openCreate();
    for (const field of [
      dialog.getByRole("combobox", { name: "Goal to chart" }),
      dialog.getByRole("textbox", { name: "Name" }),
      dialog.getByLabelText("From"),
      dialog.getByLabelText("To"),
    ]) {
      expectClasses(field, CARD_BTN_TAP);
    }
    expect(olderSizes()).toEqual([]);
  });

  it("levels the filter panel's words and tags, and keeps its rows", async () => {
    await openNarrowChart();
    render(
      <TimechartFilterPanel
        filter={{ ...DEFAULT_TIMECHART_FILTER, tagIds: ["tag-1"] }}
        onChange={() => {}}
        sort="standard"
        onSortChange={() => {}}
        tags={[{ id: "tag-1", name: "Errands" }]}
        labels={filterLabels}
      />,
    );
    expectClasses(button("Show everything"), CARD_BTN_TAP);
    expectClasses(button("Clear tags"), CARD_BTN_TAP);
    // A tag's name can be any length, so its chip grows with a second line.
    expectClasses(button("Errands"), WRAP_BTN_TAP);
    expect(
      screen
        .getByRole("checkbox", { name: "Done items" })
        .closest("label")!
        .className.split(/\s+/),
    ).toContain("max-md:min-h-11");
  });
});

describe("the filter panel while its tags load (#3255)", () => {
  it("draws the tags' bars in a color the right panel is not", () => {
    render(
      <TimechartFilterPanel
        filter={DEFAULT_TIMECHART_FILTER}
        onChange={() => {}}
        sort="standard"
        onSortChange={() => {}}
        tags={[]}
        tagsLoading
        labels={filterLabels}
      />,
    );
    const bars = screen
      .getByRole("status", { name: "Loading" })
      .querySelectorAll(".animate-pulse");
    expect(bars).toHaveLength(3);
    for (const bar of bars) {
      expect(bar.className.split(/\s+/)).toContain("bg-lumen-hover");
      expect(bar.className).not.toContain("bg-lumen-bg-secondary");
    }
  });
});

describe("opening a goal's chart from its row and its details (#3004)", () => {
  it("opens from the row's button without listing the goal", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Open the timechart of “Read one book”",
      }),
    );

    await waitFor(() => expect(rowKeys()).toEqual(["g:m2"]));
    screen.getByRole("heading", { name: "Read one book", level: 2 });
    // Opened, not listed: the title row offers to list it.
    screen.getByRole("button", { name: "Add to the list" });
    expect(ds.updateGoal).not.toHaveBeenCalled();
    // December is 30 days from its first to its last: the week scale.
    expect(
      screen
        .getByRole("tab", { name: i18n.t("timechart.scales.week") })
        .getAttribute("aria-selected"),
    ).toBe("true");

    fireEvent.click(back());
    await card("All goals and todos");
    expect(queryCard("Read one book")).toBeNull();
  });

  it("opens from the goal's details", async () => {
    const { ds } = liveDS();
    const { panel } = mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    pick("m1");
    fireEvent.click(panel().getByRole("button", { name: "Open as a timechart" }));

    await waitFor(() =>
      expect(rowKeys()).toEqual(["g:m1", "g:w1", "g:w1:t:t-1", "g:w1:t:t-2"]),
    );
    expect(ds.updateGoal).not.toHaveBeenCalled();
    // The chart's own goal has no row button to open itself again.
    expect(
      screen.queryByRole("button", {
        name: "Open the timechart of “Ship the timechart”",
      }),
    ).toBeNull();
    screen.getByRole("button", { name: "Open the timechart of “Draw the axis”" });
  });

  it("goes back to the list when the open goal is deleted elsewhere", async () => {
    const { ds, setGoal } = liveDS();
    const { sync } = mount(ds);
    fireEvent.click(await card("Run 10 km"));
    await chartRows();

    setGoal("y1", { isDeleted: true });
    act(() => sync.bump("goals"));

    await waitFor(() => expect(listHeading()).not.toBeNull());
    expect(queryCard("Run 10 km")).toBeNull();
  });
});

describe("listing and unlisting from the title row (#3004)", () => {
  it("takes the goal off the list in one write, and undo puts it back", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("Run 10 km"));
    await chartRows();
    fireEvent.click(screen.getByRole("button", { name: "Remove from the list" }));

    await screen.findByRole("button", { name: "Add to the list" });
    expect(ds.updateGoal).toHaveBeenCalledTimes(1);
    expect(ds.updateGoal).toHaveBeenCalledWith("y1", { hasTimechart: false });

    // Still on its chart; back on the list, the card is gone.
    fireEvent.click(back());
    await card("All goals and todos");
    expect(queryCard("Run 10 km")).toBeNull();

    undo();
    await card("Run 10 km");
    expect(ds.updateGoal).toHaveBeenLastCalledWith("y1", { hasTimechart: true });
  });

  it("lists a goal opened from its row", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Open the timechart of “Read one book”",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add to the list" }));

    await screen.findByRole("button", { name: "Remove from the list" });
    expect(ds.updateGoal).toHaveBeenCalledWith("m2", { hasTimechart: true });
    fireEvent.click(back());
    await card("Read one book");
  });

  it("keeps the new mark when a read begun mid-write lands with the old one", async () => {
    let land: () => void = () => {};
    const { ds, setGoal } = liveDS({
      updateGoal: vi.fn(
        (id: string, updates: Partial<Goal>) =>
          new Promise((resolve) => {
            land = () => {
              setGoal(id, updates);
              resolve(undefined);
            };
          }),
      ),
    });
    const { sync } = mount(ds);
    fireEvent.click(await card("Run 10 km"));
    await chartRows();
    fireEvent.click(screen.getByRole("button", { name: "Remove from the list" }));
    // Painted at once: back on the list, the card is already gone.
    fireEvent.click(back());
    await card("All goals and todos");
    expect(queryCard("Run 10 km")).toBeNull();

    // A read while the write is on its way: the server still says listed.
    const reads = vi.mocked(ds.fetchGoals).mock.calls.length;
    act(() => sync.bump("goals"));
    await waitFor(() =>
      expect(vi.mocked(ds.fetchGoals).mock.calls.length).toBe(reads + 1),
    );
    await act(async () => {});
    expect(queryCard("Run 10 km")).toBeNull();

    await act(async () => land());
    await waitFor(() =>
      expect(vi.mocked(ds.fetchGoals).mock.calls.length).toBeGreaterThan(
        reads + 1,
      ),
    );
    expect(queryCard("Run 10 km")).toBeNull();
  });
});

describe("「タイムチャートを作る」 (#3004)", () => {
  it("lists an existing goal, opens its chart, and undo unlists it", async () => {
    const { ds } = liveDS();
    mount(ds);
    const dialog = await openCreate();
    // Only the goals not listed yet are offered.
    const select = dialog.getByRole("combobox", { name: "Goal to chart" });
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      "None (make a new goal)",
      // Same kind and first day: by name.
      "Month: Read one book",
      "Month: Ship the timechart",
      "Week: Draw the axis",
    ]);
    fireEvent.change(select, { target: { value: "m2" } });
    // A picked goal is listed as it is: no name, no kind, no dates.
    expect(dialog.queryByRole("textbox", { name: "Name" })).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(rowKeys()).toEqual(["g:m2"]));
    expect(screen.queryByRole("dialog", { name: "New timechart" })).toBeNull();
    expect(ds.updateGoal).toHaveBeenCalledTimes(1);
    expect(ds.updateGoal).toHaveBeenCalledWith("m2", { hasTimechart: true });
    expect(ds.createGoal).not.toHaveBeenCalled();

    undo();
    await waitFor(() =>
      expect(ds.updateGoal).toHaveBeenLastCalledWith("m2", {
        hasTimechart: false,
      }),
    );
  });

  it("makes a new goal with its own days, listed in the same write, and keeps it after a re-read", async () => {
    const { ds } = liveDS();
    const { sync } = mount(ds);
    const dialog = await openCreate();
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), {
      target: { value: "Pass the exam" },
    });
    // No kind: today and 30 days on.
    expect(
      (dialog.getByLabelText("From") as HTMLInputElement).value,
    ).toBe("2026-12-16");
    expect((dialog.getByLabelText("To") as HTMLInputElement).value).toBe(
      "2027-01-15",
    );
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    // Its chart opens with its goal, before the re-read brings it.
    await screen.findByRole("heading", { name: "Pass the exam", level: 2 });
    expect(ds.createGoal).toHaveBeenCalledTimes(1);
    expect(ds.createGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Pass the exam",
        periodKind: null,
        periodKey: null,
        parentGoalId: null,
        startDate: "2026-12-16",
        endDate: "2027-01-15",
        hasTimechart: true,
      }),
    );
    expect(ds.updateGoal).not.toHaveBeenCalled();
    screen.getByRole("button", { name: "Remove from the list" });

    fireEvent.click(back());
    await card("Pass the exam");
    act(() => sync.bump("goals"));
    await waitFor(() =>
      expect(vi.mocked(ds.fetchGoals).mock.calls.length).toBeGreaterThan(2),
    );
    await card("Pass the exam");
  });

  it("makes a year goal in the year holding today, with no days of its own", async () => {
    const { ds } = liveDS();
    mount(ds);
    const dialog = await openCreate();
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), {
      target: { value: "Read 20 books" },
    });
    fireEvent.change(dialog.getByRole("combobox", { name: /Timeframe/ }), {
      target: { value: "year" },
    });
    expect(dialog.queryByLabelText("From")).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await screen.findByRole("heading", { name: "Read 20 books", level: 2 });
    const input = vi.mocked(ds.createGoal).mock.calls[0]?.[0];
    expect(input).toMatchObject({
      periodKind: "year",
      periodKey: "2026",
      hasTimechart: true,
    });
    expect(input).not.toHaveProperty("startDate");
  });

  it("takes the new goal back on undo, and the tab goes back to the list", async () => {
    const { ds } = liveDS();
    mount(ds);
    const dialog = await openCreate();
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), {
      target: { value: "Pass the exam" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    await screen.findByRole("heading", { name: "Pass the exam", level: 2 });
    const id = vi.mocked(ds.createGoal).mock.calls[0]?.[0].id;

    undo();
    await waitFor(() => expect(ds.softDeleteGoal).toHaveBeenCalledWith(id));
    await waitFor(() => expect(listHeading()).not.toBeNull());
    expect(queryCard("Pass the exam")).toBeNull();
  });

  it("refuses a last day before the first", async () => {
    const { ds } = liveDS();
    mount(ds);
    const dialog = await openCreate();
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), {
      target: { value: "Backwards" },
    });
    fireEvent.change(dialog.getByLabelText("To"), {
      target: { value: "2026-12-01" },
    });
    expect(
      (dialog.getByRole("button", { name: "Create" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    dialog.getByText(i18n.t("timechart.charts.dialog.reversed"));
  });
});

describe("a refused write (#3004)", () => {
  it("puts 「一覧から外す」 back, says so, and records no undo when unlisting is refused", async () => {
    const { ds } = liveDS({
      updateGoal: vi.fn().mockRejectedValue(new Error("offline")),
    });
    mount(ds);
    fireEvent.click(await card("Run 10 km"));
    await chartRows();
    holdReads(ds);
    fireEvent.click(screen.getByRole("button", { name: "Remove from the list" }));

    await screen.findByText(i18n.t("connect.goals.writeFailed"));
    const button = await screen.findByRole("button", {
      name: "Remove from the list",
    });
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBeNull());
    expect(screen.queryByRole("button", { name: "Add to the list" })).toBeNull();
    expect(history()).toBe("-");

    // Still listed on the list behind it.
    fireEvent.click(back());
    await card("Run 10 km");
  });

  it("keeps the dialog and the picked goal, and opens nothing, when listing a goal is refused", async () => {
    const { ds } = liveDS({
      updateGoal: vi.fn().mockRejectedValue(new Error("offline")),
    });
    mount(ds);
    const dialog = await openCreate();
    holdReads(ds);
    const select = dialog.getByRole("combobox", {
      name: "Goal to chart",
    }) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "m2" } });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await screen.findByText(i18n.t("connect.goals.writeFailed"));
    await waitFor(() =>
      expect(
        (dialog.getByRole("button", { name: "Create" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    screen.getByRole("dialog", { name: "New timechart" });
    expect(select.value).toBe("m2");
    // Not listed, and no chart: the list is still behind the dialog.
    expect(queryCard("Read one book")).toBeNull();
    expect(listHeading()).not.toBeNull();
    expect(rowKeys()).toEqual([]);
    expect(history()).toBe("-");
  });

  it("keeps the dialog and what was typed, and opens nothing, when a new goal is refused", async () => {
    const { ds } = liveDS({
      createGoal: vi.fn().mockRejectedValue(new Error("offline")),
    });
    mount(ds);
    const dialog = await openCreate();
    holdReads(ds);
    fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), {
      target: { value: "Pass the exam" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));

    await screen.findByText(i18n.t("connect.goals.writeFailed"));
    await waitFor(() =>
      expect(
        (dialog.getByRole("button", { name: "Create" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    screen.getByRole("dialog", { name: "New timechart" });
    expect(
      (dialog.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value,
    ).toBe("Pass the exam");
    expect(
      screen.queryByRole("heading", { name: "Pass the exam", level: 2 }),
    ).toBeNull();
    expect(queryCard("Pass the exam")).toBeNull();
    expect(listHeading()).not.toBeNull();
    expect(history()).toBe("-");
  });
});

describe("the dialog while it saves (#3004)", () => {
  async function startListing(ds: DataService) {
    const dialog = await openCreate();
    fireEvent.change(dialog.getByRole("combobox", { name: "Goal to chart" }), {
      target: { value: "m2" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(ds.updateGoal).toHaveBeenCalledTimes(1));
    return dialog;
  }

  it("does not close on Escape, the backdrop or 「キャンセル」, and opens the chart once the save lands", async () => {
    const save = deferred();
    const { ds, setGoal } = liveDS({
      updateGoal: vi.fn(async (id: string, updates: Partial<Goal>) => {
        await save.promise;
        setGoal(id, updates);
      }),
    });
    mount(ds);
    const dialog = await startListing(ds);
    const dialogEl = screen.getByRole("dialog", { name: "New timechart" });

    const cancel = dialog.getByRole("button", {
      name: "Cancel",
    }) as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    fireEvent.click(cancel);
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.mouseDown(dialogEl.parentElement as HTMLElement);
    screen.getByRole("dialog", { name: "New timechart" });

    await act(async () => save.resolve());
    await screen.findByRole("heading", { name: "Read one book", level: 2 });
    expect(screen.queryByRole("dialog", { name: "New timechart" })).toBeNull();
  });

  it("does not close from the sheet's close button on a phone while it saves", async () => {
    setNarrow();
    const save = deferred();
    const { ds, setGoal } = liveDS({
      updateGoal: vi.fn(async (id: string, updates: Partial<Goal>) => {
        await save.promise;
        setGoal(id, updates);
      }),
    });
    mount(ds);
    const dialog = await startListing(ds);
    fireEvent.click(dialog.getByRole("button", { name: i18n.t("common.close") }));
    screen.getByRole("dialog", { name: "New timechart" });

    await act(async () => save.resolve());
    await screen.findByRole("heading", { name: "Read one book", level: 2 });
  });

  it("closes on 「キャンセル」 when nothing is saving", async () => {
    const { ds } = liveDS();
    mount(ds);
    const dialog = await openCreate();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "New timechart" })).toBeNull();
    expect(ds.updateGoal).not.toHaveBeenCalled();
  });
});

describe("adding on a goal's chart (#3004)", () => {
  it("links a new todo to the chart's goal, so it stays on the chart", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("Run 10 km"));
    await chartRows();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Add a todo" }));
    const box = within(document.querySelector("[data-timechart-add-box]") as HTMLElement);
    box.getByText("Todo → Run 10 km");
    fireEvent.change(box.getByRole("textbox", { name: "Add a todo" }), {
      target: { value: "Buy shoes" },
    });
    fireEvent.click(box.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(ds.linkGoalTodo).toHaveBeenCalledTimes(1));
    const todoId = vi.mocked(ds.createTodo).mock.calls[0]?.[0].id;
    expect(ds.linkGoalTodo).toHaveBeenCalledWith("y1", todoId);
    await waitFor(() => expect(rowKeys()).toContain(`g:y1:t:${todoId}`));
  });

  it("hangs a new goal under a goal of the chart, never at the top", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("Run 10 km"));
    await chartRows();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Set a goal" }));
    const box = within(document.querySelector("[data-timechart-add-box]") as HTMLElement);
    // Only the kinds that can hang under a goal here: not a year (a year
    // holds no year), not 「期間を決める」 (it holds none). No "No goal
    // above"; m2 is not on this chart.
    expect(
      within(box.getByRole("combobox", { name: "Timeframe" }))
        .getAllByRole("option")
        .map((o) => (o as HTMLOptionElement).value),
    ).toEqual(["month", "week"]);
    const parent = box.getByRole("combobox", { name: "Goal above" });
    expect(
      within(parent)
        .getAllByRole("option")
        .map((o) => (o as HTMLOptionElement).value),
    ).toEqual(["y1"]);
    fireEvent.change(box.getByRole("textbox", { name: "Set a goal" }), {
      target: { value: "Run 5 km" },
    });
    fireEvent.click(box.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(ds.createGoal).toHaveBeenCalledTimes(1));
    expect(ds.createGoal).toHaveBeenCalledWith(
      expect.objectContaining({ periodKind: "month", parentGoalId: "y1" }),
    );
  });

  it("offers no goal on the chart of a week, which holds none", async () => {
    const { ds } = liveDS();
    mount(ds);
    fireEvent.click(await card("All goals and todos"));
    await chartRows();
    fireEvent.click(
      screen.getByRole("button", { name: "Open the timechart of “Draw the axis”" }),
    );
    await waitFor(() => expect(rowKeys()[0]).toBe("g:w1"));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByRole("menuitem", { name: "Add a todo" });
    expect(screen.queryByRole("menuitem", { name: "Set a goal" })).toBeNull();
  });
});

describe("the list's four states (#3004)", () => {
  it("shows card skeletons while the first read is on its way", () => {
    const { ds } = liveDS({ fetchGoals: () => new Promise(() => {}) });
    mount(ds);
    const status = screen.getByRole("status", {
      name: "Loading the timecharts",
    });
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(
      status.querySelectorAll("[data-timechart-card-skeleton]").length,
    ).toBeGreaterThan(0);
  });

  it("offers a retry when nothing arrived, and reads again on it", async () => {
    const { ds } = liveDS({
      fetchGoals: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(GOALS),
    });
    mount(ds);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(i18n.t("timechart.loadFailed"));
    fireEvent.click(screen.getByRole("button", { name: i18n.t("common.retry") }));
    await card("Run 10 km");
  });

  it("with no goal, shows 'all' with no days and the dashed card", async () => {
    const { ds } = liveDS({}, { goals: [] });
    mount(ds);
    const all = await card("All goals and todos");
    expect(all.textContent).toContain("No goals yet");
    screen.getByText(i18n.t("timechart.charts.goalsEmpty"));
    expect(document.querySelector("[data-timechart-create-card]")).not.toBeNull();
  });
});

describe("the catalogs (#3004)", () => {
  it("has every chart key and the two undo labels in both languages", () => {
    const keys = (o: object, at = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        v !== null && typeof v === "object"
          ? keys(v as object, `${at}${k}.`)
          : [`${at}${k}`],
      );
    expect(keys(ja.timechart.charts).sort()).toEqual(
      keys(en.timechart.charts).sort(),
    );
    for (const catalog of [en, ja]) {
      expect(catalog.undoRedo.labels.listGoalChart).toBeTruthy();
      expect(catalog.undoRedo.labels.unlistGoalChart).toBeTruthy();
    }
  });
});
