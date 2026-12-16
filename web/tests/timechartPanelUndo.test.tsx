import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useState } from "react";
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
  RoutineProvider,
  ScheduleItemsProvider,
  TagGroupProvider,
  ToastProvider,
  TodoTreeProvider,
  UndoRedoProvider,
  useTodoTreeContext,
  useUndoRedoContext,
  WikiTagsUnifiedProvider,
  type DataService,
  type Goal,
  type GoalTodoLink,
  type TodoNode,
} from "@life-editor/shared";
import { ItemPanelHost } from "../src/schedule/ItemPanelHost";
import { TimechartTab } from "../src/schedule/TimechartTab";
import {
  createBumpableSync,
  makeTodo,
  stubDataService,
  openAllChart,
} from "./helpers";

/*
 * #3079 — the todo editor the timechart opens must not cost the Schedule its
 * undo history. The app-wide ItemPanelHost mounts a second Schedule stack and
 * expires the undo domains for the whole app when it shuts, so the tab draws
 * the panel against the section's own Providers instead.
 *
 * Everything that decides the outcome is real: the five section Providers,
 * the undo stack, the app-wide host beside them (as AppProviders mounts it)
 * and the panel. The calendar is a stand-in that makes the one write a chip
 * move makes, through the section's TodoTree Provider.
 *
 * Today is Wednesday 2026-12-16, so the ◆ on 2026-12-20 is on the chart.
 */

const ORIGINAL_AT = new Date(2026, 11, 20, 9, 0).toISOString();
const MOVED_AT = new Date(2026, 11, 22, 9, 0).toISOString();

const GOALS: Goal[] = [
  {
    id: "g-dec",
    title: "Ship the timechart",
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
  },
];

const LINKS: GoalTodoLink[] = [
  { id: "l-1", goalId: "g-dec", todoId: "t-1", isDeleted: false },
];

/** A service that keeps its todo writes, so a re-read and an undo show. */
function storeDS() {
  const store = {
    todos: [
      makeTodo({
        id: "t-1",
        title: "Write the rows",
        status: "NOT_STARTED",
        scheduledAt: ORIGINAL_AT,
        isAllDay: true,
      }),
    ] as TodoNode[],
  };
  const syncTodoTree = vi.fn(async (changed: TodoNode[]) => {
    store.todos = store.todos.map(
      (t) => changed.find((c) => c.id === t.id) ?? t,
    );
  });
  const fetchGoals = vi.fn(async () => GOALS.map((g) => ({ ...g })));
  // The section's Providers read a good deal these cases have no opinion on;
  // an empty answer is the honest one for all of it.
  const ds = new Proxy(
    stubDataService({
      fetchGoals,
      fetchTodoTree: vi.fn(async () => store.todos.map((t) => ({ ...t }))),
      fetchDeletedTodos: vi.fn(async () => []),
      fetchGoalTodoLinks: vi.fn(async () => [...LINKS]),
      syncTodoTree,
      // No change cursor: every mount reads in full, rather than as a delta
      // whose shape an empty answer does not have.
      readItemChangeCursor: vi.fn(async () => null),
      fetchTodoChanges: vi.fn(async () => null),
    }),
    { get: (target, key) => Reflect.get(target, key) ?? (async () => []) },
  );
  return { ds, store, syncTodoTree, fetchGoals };
}

/** The calendar's chip move: one undoable write through the section's tree. */
function CalendarStandIn() {
  const { nodes, updateNode } = useTodoTreeContext();
  return (
    <button
      type="button"
      disabled={!nodes.some((n) => n.id === "t-1")}
      onClick={() =>
        updateNode(
          "t-1",
          { scheduledAt: MOVED_AT },
          { undoLabel: "todoTreeChange" },
        )
      }
    >
      Move on the calendar
    </button>
  );
}

/** The header's undo: what Ctrl+Z would reach. */
function UndoProbe() {
  const { canUndoLatest, undoLatest } = useUndoRedoContext();
  return (
    <>
      <output aria-label="Can undo">{canUndoLatest() ? "yes" : "no"}</output>
      <button type="button" onClick={undoLatest}>
        Undo
      </button>
    </>
  );
}

type NavTarget = { id: string; role: string; date?: string };

/** The Schedule section as sectionDescriptors mounts it, tabs and all. */
function Section({
  ds,
  onNavigate,
}: {
  ds: DataService;
  onNavigate: (target: NavTarget) => void;
}) {
  const [tab, setTab] = useState<"calendar" | "timechart">("calendar");
  return (
    <TodoTreeProvider dataService={ds} persistSelection>
      <WikiTagsUnifiedProvider dataService={ds}>
        <TagGroupProvider dataService={ds}>
          <RoutineProvider dataService={ds}>
            <ScheduleItemsProvider dataService={ds}>
              <button type="button" onClick={() => setTab("timechart")}>
                Show the timechart
              </button>
              {tab === "timechart" ? (
                <TimechartTab
                  dataService={ds}
                  onNavigateToItem={(target) => {
                    // The shell switches to the Calendar for an intent.
                    setTab("calendar");
                    onNavigate(target);
                  }}
                />
              ) : (
                <CalendarStandIn />
              )}
            </ScheduleItemsProvider>
          </RoutineProvider>
        </TagGroupProvider>
      </WikiTagsUnifiedProvider>
    </TodoTreeProvider>
  );
}

function mount(ds: DataService, onNavigate = vi.fn()) {
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <ToastProvider>
      <SyncWrapper>
        <UndoRedoProvider>
          <RightSidebarProvider>
            <ItemPanelProvider>
              <Section ds={ds} onNavigate={onNavigate} />
              <ItemPanelHost dataService={ds} />
            </ItemPanelProvider>
          </RightSidebarProvider>
          <UndoProbe />
        </UndoRedoProvider>
      </SyncWrapper>
    </ToastProvider>,
  );
  return onNavigate;
}

const canUndo = (): string | null =>
  screen.getByRole("status", { name: "Can undo" }).textContent;

async function moveOnTheCalendar(
  syncTodoTree: ReturnType<typeof vi.fn>,
): Promise<void> {
  const move = screen.getByRole("button", { name: "Move on the calendar" });
  await waitFor(() => expect(move).toHaveProperty("disabled", false));
  fireEvent.click(move);
  await waitFor(() => expect(syncTodoTree).toHaveBeenCalledTimes(1));
  expect(canUndo()).toBe("yes");
}

async function openTheTodoFromTheChart(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole("button", { name: "Show the timechart" }));
  await openAllChart();
  fireEvent.click(
    await screen.findByRole("button", { name: /^Todo「Write the rows」/ }),
  );
  const editor = await screen.findByRole("dialog");
  // The dialog listens for its keys from an effect.
  await act(async () => {});
  return editor;
}

async function cancel(editor: HTMLElement): Promise<void> {
  fireEvent.click(
    within(editor).getByRole("button", { name: i18n.t("common.cancel") }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const t1 = (store: { todos: TodoNode[] }): TodoNode | undefined =>
  store.todos.find((t) => t.id === "t-1");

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

describe("the timechart's todo editor keeps the Schedule's undo (#3079)", () => {
  it("leaves a calendar edit undoable after the editor opens and shuts", async () => {
    const { ds, store, syncTodoTree } = storeDS();
    mount(ds);
    await moveOnTheCalendar(syncTodoTree);
    expect(t1(store)?.scheduledAt).toBe(MOVED_AT);

    await cancel(await openTheTodoFromTheChart());

    expect(canUndo()).toBe("yes");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(t1(store)?.scheduledAt).toBe(ORIGINAL_AT));
  });

  it("keeps an edit made in the editor undoable once it shuts, and re-reads the chart", async () => {
    const { ds, store, syncTodoTree, fetchGoals } = storeDS();
    mount(ds);
    const editor = await openTheTodoFromTheChart();
    const panel = within(editor);

    fireEvent.change(panel.getByLabelText(i18n.t("todoDetail.titleLabel")), {
      target: { value: "Write the bars" },
    });
    fireEvent.click(
      panel.getByRole("button", { name: i18n.t("todoDetail.save") }),
    );
    await waitFor(() => expect(t1(store)?.title).toBe("Write the bars"));
    const readsBefore = fetchGoals.mock.calls.length;

    await cancel(editor);
    await waitFor(() =>
      expect(fetchGoals.mock.calls.length).toBeGreaterThan(readsBefore),
    );
    await screen.findByRole("button", { name: /^Todo「Write the bars」/ });

    expect(canUndo()).toBe("yes");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(t1(store)?.title).toBe("Write the rows"));
    expect(syncTodoTree).toHaveBeenCalledTimes(2);
  });

  it("goes to the calendar from the editor, unmounting the tab, without losing the history", async () => {
    const { ds, syncTodoTree } = storeDS();
    const errors = vi.spyOn(console, "error");
    const onNavigate = mount(ds);
    await moveOnTheCalendar(syncTodoTree);
    const editor = await openTheTodoFromTheChart();

    fireEvent.click(
      within(editor).getByRole("button", {
        name: i18n.t("scheduleScreen.openInSchedule"),
      }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onNavigate).toHaveBeenCalledWith({
      id: "t-1",
      role: "task",
      date: "2026-12-22",
    });
    screen.getByRole("button", { name: "Move on the calendar" });
    expect(canUndo()).toBe("yes");
    expect(errors).not.toHaveBeenCalled();
  });
});
