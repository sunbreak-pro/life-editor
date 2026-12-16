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
  ItemPanelProvider,
  RightSidebarProvider,
  ToastProvider,
  useItemPanelContext,
  useRightSidebarContext,
  type DataService,
  type Goal,
  type GoalTodoLink,
  type TodoNode,
} from "@life-editor/shared";
import { TimechartTab } from "../src/schedule/TimechartTab";
import {
  createBumpableSync,
  makeTodo,
  stubDataService,
  openAllChart,
} from "./helpers";

// The panel needs the Schedule section's Providers, which these cases leave
// out; what they pin is the request the ◆ makes. The panel itself, against
// real Providers, is timechartPanelUndo.test.tsx's.
vi.mock("../src/schedule/ItemPanelHost", async () => {
  const { useItemPanelContext } = await import("@life-editor/shared");
  function SectionItemPanel() {
    const { request } = useItemPanelContext();
    return (
      <output aria-label="Editor request">
        {request?.mode === "edit" ? JSON.stringify(request.target) : ""}
      </output>
    );
  }
  return { SectionItemPanel };
});

/*
 * #3068 — the timechart's side: picking a row, the goal's details in the right
 * panel (a bottom sheet on a phone), its date fields, the legend and filter
 * when nothing is picked, and 「追加」.
 *
 * Today is Wednesday 2026-12-16; the month scale shows 2026-11-01 up to
 * 2027-03-01. Only Date is faked.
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

const TODOS: TodoNode[] = [
  makeTodo({
    id: "t-1",
    title: "Write the rows",
    status: "NOT_STARTED",
    scheduledAt: new Date(2026, 11, 20, 9, 0).toISOString(),
    isAllDay: true,
  }),
  makeTodo({ id: "t-2", title: "Think it over", status: "NOT_STARTED" }),
];

const LINKS: GoalTodoLink[] = [
  { id: "l-1", goalId: "g-dec", todoId: "t-1", isDeleted: false },
];

/** A service that remembers its writes, so a re-read shows them. */
function liveDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  let goals = GOALS.map((g) => ({ ...g }));
  let todos = [...TODOS];
  let links = [...LINKS];
  const updateGoal = vi.fn(async (id: string, updates: Partial<Goal>) => {
    goals = goals.map((g) => (g.id === id ? { ...g, ...updates } : g));
    return goals.find((g) => g.id === id);
  });
  const createGoal = vi.fn(async (input: Partial<Goal> & { id: string }) => {
    const made = goal({ ...input });
    goals = [...goals, made];
    return made;
  });
  const createTodo = vi.fn(async (node: TodoNode) => {
    todos = [...todos, node];
    return node;
  });
  const linkGoalTodo = vi.fn(async (goalId: string, todoId: string) => {
    const link = { id: `l-${todoId}`, goalId, todoId, isDeleted: false };
    links = [...links, link];
    return link;
  });
  const ds = stubDataService({
    fetchGoals: vi.fn(async () => goals.map((g) => ({ ...g }))),
    fetchTodoTree: vi.fn(async () => [...todos]),
    fetchGoalTodoLinks: vi.fn(async () => [...links]),
    updateGoal,
    createGoal,
    createTodo,
    linkGoalTodo,
    ...over,
  });
  return { ds, updateGoal, createGoal, createTodo, linkGoalTodo };
}

/** The shell's right panel, as the Connect tests stand it in. */
function PanelWell() {
  const { setPortalTarget } = useRightSidebarContext();
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setPortalTarget(ref.current);
    return () => setPortalTarget(null);
  }, [setPortalTarget]);
  return <aside aria-label="Side panel" ref={ref} />;
}

/** The app's request slot, which the tab must leave alone (#3079). */
function AppPanelProbe() {
  const { request } = useItemPanelContext();
  return (
    <output aria-label="App editor request">
      {request ? JSON.stringify(request) : ""}
    </output>
  );
}

async function mount(ds: DataService) {
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <ToastProvider>
      <SyncWrapper>
        <ItemPanelProvider>
          <RightSidebarProvider>
            <TimechartTab dataService={ds} />
            <PanelWell />
          </RightSidebarProvider>
          <AppPanelProbe />
        </ItemPanelProvider>
      </SyncWrapper>
    </ToastProvider>,
  );
  await openAllChart();
  await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
  return within(screen.getByRole("complementary", { name: "Side panel" }));
}

function setNarrow(): void {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

/** A goal's bar, by the title inside its name. */
const bar = (title: string): HTMLElement =>
  screen.getByRole("button", { name: new RegExp(`「${title}」 \\d`) });

// jsdom has no PointerEvent; a MouseEvent typed as one carries clientX.
function pointer(el: Element, type: string, clientX: number): void {
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX }));
  });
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

describe("picking a row (#3068)", () => {
  it("shows the legend and the filter while nothing is picked", async () => {
    const panel = await mount(liveDS().ds);
    panel.getByRole("region", {
      name: i18n.t("timechart.filter.legendHeading"),
    });
    panel.getByRole("checkbox", {
      name: i18n.t("timechart.filter.kinds.todo"),
    });
    // The panel starts shut (the shell hides it), so the chart keeps its own
    // line of the legend; once the panel is open the chart drops it.
    const inChart = () =>
      screen
        .getByRole("region", { name: i18n.t("timechart.scrollLabel") })
        .parentElement?.querySelectorAll("[data-timechart-legend]").length;
    expect(inChart()).toBe(1);
    fireEvent.click(bar("Ship the timechart"));
    fireEvent.click(
      panel.getByRole("button", { name: i18n.t("timechart.panel.back") }),
    );
    expect(inChart()).toBe(0);
    expect(
      panel.getByRole("region", {
        name: i18n.t("timechart.filter.legendHeading"),
      }),
    ).toBeTruthy();
  });

  it("puts a pressed goal's details in the right panel, and goes back", async () => {
    const panel = await mount(liveDS().ds);
    fireEvent.click(bar("Ship the timechart"));

    expect(
      (
        panel.getByRole("textbox", {
          name: i18n.t("connect.goals.titleLabel"),
        }) as HTMLInputElement
      ).value,
    ).toBe("Ship the timechart");
    expect(bar("Ship the timechart").getAttribute("aria-pressed")).toBe("true");
    const row = document.querySelector('[data-row-key="g:g-dec"]');
    expect(row?.getAttribute("data-selected")).toBe("true");

    fireEvent.click(
      panel.getByRole("button", { name: i18n.t("timechart.panel.back") }),
    );
    panel.getByRole("region", { name: i18n.t("timechart.filter.heading") });
    expect(bar("Ship the timechart").getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("lets go when the same bar is pressed again", async () => {
    const panel = await mount(liveDS().ds);
    fireEvent.click(bar("Ship the timechart"));
    fireEvent.click(bar("Ship the timechart"));
    panel.getByRole("region", { name: i18n.t("timechart.filter.heading") });
  });

  it("picks a goal from its title in the label column", async () => {
    const panel = await mount(liveDS().ds);
    const label = document.querySelector(
      '[data-row-key="g:g-own"] [data-timechart-row-label]',
    ) as HTMLElement;
    fireEvent.click(label);
    expect(
      (
        panel.getByRole("textbox", {
          name: i18n.t("connect.goals.titleLabel"),
        }) as HTMLInputElement
      ).value,
    ).toBe("Own range");
  });

  it("does not pick a bar on the click that follows a drag", async () => {
    const panel = await mount(liveDS().ds);
    const el = bar("Ship the timechart");
    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 130);
    pointer(el, "pointerup", 130);
    // The browser's click after the release.
    fireEvent.click(el);
    panel.getByRole("region", { name: i18n.t("timechart.filter.heading") });

    // The next press is a press again.
    await waitFor(() =>
      expect(bar("Ship the timechart").getAttribute("aria-busy")).toBeNull(),
    );
    fireEvent.click(bar("Ship the timechart"));
    panel.getByRole("textbox", { name: i18n.t("connect.goals.titleLabel") });
  });

  it("does not pick a bar on the release of a drag dropped with Escape", async () => {
    const panel = await mount(liveDS().ds);
    const el = bar("Ship the timechart");
    pointer(el, "pointerdown", 100);
    pointer(el, "pointermove", 130);
    fireEvent.keyDown(el, { key: "Escape" });
    pointer(el, "pointerup", 130);
    fireEvent.click(el);
    panel.getByRole("region", { name: i18n.t("timechart.filter.heading") });
    expect(bar("Ship the timechart").getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("opens the todo editor when a ◆ is pressed", async () => {
    await mount(liveDS().ds);
    fireEvent.click(
      screen.getByRole("button", { name: /^Todo「Write the rows」/ }),
    );
    expect(
      screen.getByRole("status", { name: "Editor request" }).textContent,
    ).toBe(JSON.stringify({ role: "task", id: "t-1" }));
    // The app-wide host would mount a second Schedule stack (#3079).
    expect(
      screen.getByRole("status", { name: "App editor request" }).textContent,
    ).toBe("");
  });

  it("puts the details in a bottom sheet on a phone", async () => {
    setNarrow();
    const panel = await mount(liveDS().ds);
    fireEvent.click(bar("Ship the timechart"));
    const sheet = screen.getByRole("dialog", {
      name: i18n.t("connect.goals.sheetTitle"),
    });
    expect(
      (
        within(sheet).getByRole("textbox", {
          name: i18n.t("connect.goals.titleLabel"),
        }) as HTMLInputElement
      ).value,
    ).toBe("Ship the timechart");
    // The drawer keeps the filter.
    panel.getByRole("region", { name: i18n.t("timechart.filter.heading") });
    // Narrow, the bar carries no title after it: the row's line has it.
    expect(document.querySelector("[data-bar-tail]")).toBeNull();
  });
});

describe("the goal's days (#3068)", () => {
  it("saves both days as one pair once the focus leaves them", async () => {
    const { ds, updateGoal } = liveDS();
    const panel = await mount(ds);
    fireEvent.click(bar("Ship the timechart"));
    const start = panel.getByLabelText(i18n.t("connect.goals.startDate"));
    const end = panel.getByLabelText(i18n.t("connect.goals.endDate"));
    // A goal with no days of its own shows its period's.
    expect((start as HTMLInputElement).value).toBe("2026-12-01");
    expect((end as HTMLInputElement).value).toBe("2026-12-31");

    fireEvent.change(start, { target: { value: "2026-12-05" } });
    fireEvent.change(end, { target: { value: "2026-12-20" } });
    fireEvent.blur(end);

    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    expect(updateGoal).toHaveBeenCalledWith("g-dec", {
      startDate: "2026-12-05",
      endDate: "2026-12-20",
    });
  });

  it("does not save one day alone, nor an end before the start", async () => {
    const { ds, updateGoal } = liveDS();
    const panel = await mount(ds);
    fireEvent.click(bar("Ship the timechart"));
    const start = panel.getByLabelText(i18n.t("connect.goals.startDate"));
    const end = panel.getByLabelText(i18n.t("connect.goals.endDate"));

    fireEvent.change(end, { target: { value: "" } });
    fireEvent.blur(end);
    panel.getByText(i18n.t("timechart.range.incomplete"));

    fireEvent.change(start, { target: { value: "2026-12-20" } });
    fireEvent.change(end, { target: { value: "2026-12-10" } });
    fireEvent.blur(end);
    panel.getByText(i18n.t("timechart.range.reversed"));
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("saves once when Enter is followed by the focus leaving", async () => {
    const { ds, updateGoal } = liveDS();
    const panel = await mount(ds);
    fireEvent.click(bar("Ship the timechart"));
    const start = panel.getByLabelText(i18n.t("connect.goals.startDate"));
    const end = panel.getByLabelText(i18n.t("connect.goals.endDate"));
    fireEvent.change(start, { target: { value: "2026-12-05" } });
    fireEvent.change(end, { target: { value: "2026-12-20" } });
    fireEvent.keyDown(end, { key: "Enter" });
    fireEvent.blur(end);

    await waitFor(() => expect(updateGoal).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(updateGoal).toHaveBeenCalledTimes(1);
  });

  it("shows the period's days again when a goal without its own has both cleared", async () => {
    const { ds, updateGoal } = liveDS();
    const panel = await mount(ds);
    fireEvent.click(bar("Ship the timechart"));
    const start = panel.getByLabelText(i18n.t("connect.goals.startDate"));
    const end = panel.getByLabelText(i18n.t("connect.goals.endDate"));
    fireEvent.change(start, { target: { value: "" } });
    fireEvent.change(end, { target: { value: "" } });
    fireEvent.blur(end);

    expect((start as HTMLInputElement).value).toBe("2026-12-01");
    expect((end as HTMLInputElement).value).toBe("2026-12-31");
    expect(updateGoal).not.toHaveBeenCalled();
  });

  it("goes back to the period's days when both are cleared", async () => {
    const { ds, updateGoal } = liveDS();
    const panel = await mount(ds);
    fireEvent.click(bar("Own range"));
    const start = panel.getByLabelText(i18n.t("connect.goals.startDate"));
    const end = panel.getByLabelText(i18n.t("connect.goals.endDate"));
    fireEvent.change(start, { target: { value: "" } });
    fireEvent.change(end, { target: { value: "" } });
    fireEvent.blur(end);
    await waitFor(() =>
      expect(updateGoal).toHaveBeenCalledWith("g-own", {
        startDate: null,
        endDate: null,
      }),
    );
  });
});

describe("the filter (#3068)", () => {
  it("hides the todos when Todo is unticked, and lights the filter button", async () => {
    const panel = await mount(liveDS().ds);
    expect(document.querySelectorAll('[data-row-kind="todo"]')).toHaveLength(
      2,
    );
    fireEvent.click(
      panel.getByRole("checkbox", {
        name: i18n.t("timechart.filter.kinds.todo"),
      }),
    );
    expect(document.querySelectorAll('[data-row-kind="todo"]')).toHaveLength(
      0,
    );
    screen.getByRole("button", {
      name: i18n.t("timechart.filter.openActive", { count: 1 }),
    });
  });

  it("lets a picked row go when the filter hides it", async () => {
    const panel = await mount(liveDS().ds);
    fireEvent.click(bar("Own range"));
    panel.getByRole("textbox", { name: i18n.t("connect.goals.titleLabel") });
    // Back to the filter (the button), then hide the week goals.
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("timechart.filter.open") }),
    );
    fireEvent.click(
      panel.getByRole("checkbox", {
        name: i18n.t("timechart.filter.kinds.week"),
      }),
    );
    expect(document.querySelector('[data-row-key="g:g-own"]')).toBeNull();
  });

  it("folds the todos linked to no goal under their heading", async () => {
    await mount(liveDS().ds);
    const head = screen.getByRole("button", {
      name: new RegExp(i18n.t("timechart.looseHeading")),
      expanded: true,
    });
    fireEvent.click(head);
    expect(document.querySelector('[data-row-key="loose:t:t-2"]')).toBeNull();
  });
});

describe("「追加」 (#3068)", () => {
  async function openAdd(kind: "goal" | "todo"): Promise<void> {
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("timechart.add.button") }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", {
        name: i18n.t(kind === "goal" ? "timechart.add.goal" : "timechart.add.todo"),
      }),
    );
  }

  it("adds a goal in this week and picks it", async () => {
    const { ds, createGoal } = liveDS();
    const panel = await mount(ds);
    await openAdd("goal");
    const box = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.goal") }),
    );
    const input = box.getByRole("textbox", {
      name: i18n.t("timechart.add.goal"),
    });
    // An empty title adds nothing.
    expect(
      box.getByRole("button", { name: i18n.t("timechart.add.submit") }),
    ).toHaveProperty("disabled", true);
    fireEvent.change(input, { target: { value: "Read two books" } });
    // Enter while converting is the IME's, not ours.
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    expect(createGoal).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(createGoal).toHaveBeenCalledTimes(1));
    expect(createGoal.mock.calls[0]?.[0]).toMatchObject({
      title: "Read two books",
      periodKind: "week",
      periodKey: "2026-12-13",
      parentGoalId: null,
    });
    await waitFor(() =>
      expect(
        (
          panel.getByRole("textbox", {
            name: i18n.t("connect.goals.titleLabel"),
          }) as HTMLInputElement
        ).value,
      ).toBe("Read two books"),
    );
    expect(screen.queryByRole("group", { name: i18n.t("timechart.add.goal") }))
      .toBeNull();
  });

  it("keeps a goal added while another goal is picked", async () => {
    const { ds, createGoal } = liveDS();
    const panel = await mount(ds);
    fireEvent.click(bar("Ship the timechart"));
    await openAdd("goal");
    const box = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.goal") }),
    );
    fireEvent.change(
      box.getByRole("textbox", { name: i18n.t("timechart.add.goal") }),
      { target: { value: "Draw the bars" } },
    );
    fireEvent.click(
      box.getByRole("button", { name: i18n.t("timechart.add.submit") }),
    );

    await waitFor(() => expect(createGoal).toHaveBeenCalledTimes(1));
    // The pick moves to the new goal, and the re-read does not let it go.
    await waitFor(() =>
      expect(
        (
          panel.getByRole("textbox", {
            name: i18n.t("connect.goals.titleLabel"),
          }) as HTMLInputElement
        ).value,
      ).toBe("Draw the bars"),
    );
    expect(bar("Draw the bars").getAttribute("aria-pressed")).toBe("true");
  });

  it("lets a todo go that was added while the filter hides todos", async () => {
    const { ds, createTodo } = liveDS();
    const panel = await mount(ds);
    const todoKind = (): HTMLElement =>
      panel.getByRole("checkbox", {
        name: i18n.t("timechart.filter.kinds.todo"),
      });
    fireEvent.click(todoKind());
    await openAdd("todo");
    const box = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.todo") }),
    );
    fireEvent.change(
      box.getByRole("textbox", { name: i18n.t("timechart.add.todo") }),
      { target: { value: "Hidden for now" } },
    );
    fireEvent.click(
      box.getByRole("button", { name: i18n.t("timechart.add.submit") }),
    );
    await waitFor(() => expect(createTodo).toHaveBeenCalledTimes(1));
    const made = createTodo.mock.calls[0]?.[0] as TodoNode;
    // Let the re-read land while the row is still filtered out.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    fireEvent.click(todoKind());
    const key = `[data-row-key="loose:t:${made.id}"]`;
    await waitFor(() => expect(document.querySelector(key)).not.toBeNull());
    expect(document.querySelector(key)?.getAttribute("data-selected")).not.toBe(
      "true",
    );
  });

  it("adds a todo under the picked goal, with its day", async () => {
    const { ds, createTodo, linkGoalTodo } = liveDS();
    await mount(ds);
    fireEvent.click(bar("Ship the timechart"));
    await openAdd("todo");
    const box = within(
      screen.getByRole("group", { name: i18n.t("timechart.add.todo") }),
    );
    box.getByText(
      i18n.t("timechart.add.todoUnder", { title: "Ship the timechart" }),
    );
    fireEvent.change(
      box.getByRole("textbox", { name: i18n.t("timechart.add.todo") }),
      { target: { value: "Draw the legend" } },
    );
    fireEvent.change(box.getByLabelText(i18n.t("timechart.add.dateLabel")), {
      target: { value: "2026-12-22" },
    });
    fireEvent.click(
      box.getByRole("button", { name: i18n.t("timechart.add.submit") }),
    );

    await waitFor(() => expect(linkGoalTodo).toHaveBeenCalledTimes(1));
    const made = createTodo.mock.calls[0]?.[0] as TodoNode;
    expect(made.title).toBe("Draw the legend");
    expect(made.isAllDay).toBe(true);
    expect(linkGoalTodo).toHaveBeenCalledWith("g-dec", made.id);
    // The new row is marked once the re-read draws it.
    await waitFor(() =>
      expect(
        document
          .querySelector(`[data-row-key="g:g-dec:t:${made.id}"]`)
          ?.getAttribute("data-selected"),
      ).toBe("true"),
    );
  });
});
