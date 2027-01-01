import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useEffect, useState } from "react";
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
  i18n,
  TodoTreeProvider,
  UndoRedoProvider,
  useTodoTreeContext,
  useUndoRedoContext,
  useWikiTagsUnifiedContext,
  WikiTagsUnifiedProvider,
  type DataService,
  type TodayTodoAddableRow,
  type TodoNode,
  type WikiTagAssignmentUnified,
  type WikiTagUnified,
} from "@life-editor/shared";
import { CalendarTab } from "../src/schedule/CalendarTab";
import { ScheduleFilterStateProvider } from "../src/schedule/ScheduleFilterStateContext";
import { useTodoAddDialog } from "../src/schedule/useTodoAddDialog";
import { createBumpableSync, makeTodo, stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #3254 — a todo made while tags are picked has none of them, so it is missing
 * from 「その他の Todo」 the moment it is made. The column says so and offers to
 * drop the tags.
 *
 * What decides the outcome is real: the todo tree, the tags, the undo stack,
 * the filters, the add dialog, the side column and the Japanese copy. The
 * calendar and the overlays are the harness's recorders, and the tags are
 * picked through the filter panel's own props, which CalendarTab hands over.
 */

const { load } = vi.hoisted(() => ({
  load: async (
    key: keyof typeof import("./helpers/calendarTabHarness").modules,
  ) => (await import("./helpers/calendarTabHarness")).modules[key],
}));
vi.mock("@life-editor/shared", async (orig) => {
  const actual = await orig<typeof import("@life-editor/shared")>();
  return {
    ...(await import("./helpers/calendarTabHarness")).mockShared(actual),
    useTranslation: actual.useTranslation,
    useTodoTreeContext: actual.useTodoTreeContext,
    useWikiTagsUnifiedContext: actual.useWikiTagsUnifiedContext,
    TodoAddDialog: actual.TodoAddDialog,
  };
});
vi.mock("../src/schedule/useScheduleMutations", () => load("mutations"));
vi.mock("../src/schedule/useVisibleRangeItems", () => load("range"));
vi.mock("../src/schedule/useTodoLinking", () => load("todoLinking"));
vi.mock("../src/schedule/useCreatePanelNotes", () => load("panelNotes"));
vi.mock("../src/schedule/ScheduleOverlayHost", () => load("overlays"));
vi.mock("../src/schedule/CalendarNarrowLayout", () => load("narrow"));
vi.mock("../src/schedule/CalendarDesktopLayout", () => load("desktop"));

const STAMP = "2026-09-01T00:00:00.000Z";
const WORK = "tag-work";
const HOME = "tag-home";
const CLEAR = "絞り込みを外す";
const hiddenLine = (title: string) =>
  `「${title}」は、タグの絞り込みで隠れています。`;

function tag(id: string, name: string): WikiTagUnified {
  return {
    id,
    name,
    color: null,
    icon: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    isDeleted: false,
    deletedAt: null,
  };
}

function assignment(
  id: string,
  itemId: string,
  tagId: string,
): WikiTagAssignmentUnified {
  return {
    id,
    itemId,
    tagId,
    createdAt: STAMP,
    updatedAt: STAMP,
    isDisplayColor: false,
    isDeleted: false,
    deletedAt: null,
  };
}

/** One todo tagged 仕事, and a tag 家 that nothing carries. */
function makeDS(): DataService {
  const methods = stubDataService({
    fetchTodoTree: async (): Promise<TodoNode[]> => [
      makeTodo({ id: "kept", title: "資料をまとめる", status: "NOT_STARTED" }),
    ],
    listAllWikiTagsUnified: async () => [tag(WORK, "仕事"), tag(HOME, "家")],
    listAllTagAssignments: async () => [assignment("a-kept", "kept", WORK)],
    assignTagToItem: async (id: string, itemId: string, tagId: string) =>
      assignment(id, itemId, tagId),
    readItemChangeCursor: async () => null,
    fetchTodoChanges: async () => null,
  });
  // The Providers read more than these cases have an opinion on.
  return new Proxy(methods, {
    get: (target, key) => Reflect.get(target, key) ?? (async () => []),
  });
}

interface Stores {
  tree: ReturnType<typeof useTodoTreeContext>;
  tags: ReturnType<typeof useWikiTagsUnifiedContext>;
  history: ReturnType<typeof useUndoRedoContext>;
}
let stores: Stores | null = null;

function Probe() {
  const tree = useTodoTreeContext();
  const tags = useWikiTagsUnifiedContext();
  const history = useUndoRedoContext();
  useEffect(() => {
    stores = { tree, tags, history };
  });
  return null;
}

function Schedule({ ds, pending: initial }: { ds: DataService; pending: boolean }) {
  const [pending, setPending] = useState(initial);
  return (
    <>
      {/* Stands in for the shell's shortcut while Schedule is showing. */}
      <button type="button" onClick={() => setPending(true)}>
        shortcut
      </button>
      <CalendarTab
        dataService={ds}
        pendingNewTodo={pending}
        onConsumeNewTodo={() => setPending(false)}
      />
    </>
  );
}

const { wrapper: SyncWrapper } = createBumpableSync();

function App({
  ds,
  away = false,
  pending = false,
}: {
  ds: DataService;
  /** Another section is showing: the filters stay, the Schedule does not. */
  away?: boolean;
  /** The shortcut was pressed in that other section. */
  pending?: boolean;
}) {
  return (
    <SyncWrapper>
      <UndoRedoProvider>
        <ScheduleFilterStateProvider userId="user-1">
          <WikiTagsUnifiedProvider dataService={ds}>
            <TodoTreeProvider dataService={ds}>
              <Probe />
              {!away && <Schedule ds={ds} pending={pending} />}
            </TodoTreeProvider>
          </WikiTagsUnifiedProvider>
        </ScheduleFilterStateProvider>
      </UndoRedoProvider>
    </SyncWrapper>
  );
}

async function open() {
  const ds = makeDS();
  const view = render(<App ds={ds} />);
  await waitFor(() => {
    expect(stores?.tree.nodes).toHaveLength(1);
    expect(stores?.tags.allTags).toHaveLength(2);
  });
  return { ds, rerender: view.rerender };
}

function filters() {
  const props = harness.props.overlays?.tagFilter;
  if (!props?.conditions) throw new Error("the Calendar is not on screen");
  return { panel: props.panel, conditions: props.conditions };
}
const toggleTag = (id: string) => act(() => filters().panel.onToggleTag(id));

/** Fill in and send the dialog that is open. */
function submitTodo(title: string): string {
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getByRole("textbox"), { target: { value: title } });
  fireEvent.click(dialog.getByRole("button", { name: "追加" }));
  const made = stores?.tree.nodes.find((n) => n.title === title);
  if (!made) throw new Error(`${title} was not made`);
  return made.id;
}

function makeByShortcut(title: string): string {
  fireEvent.click(screen.getByRole("button", { name: "shortcut" }));
  return submitTodo(title);
}

/** The row of 「その他の Todo」 with this title, or null. */
const row = (title: string) =>
  screen.queryAllByText(title).find((el) => el.closest("li")) ?? null;

function expectNoNotice() {
  expect(screen.queryByText(/タグの絞り込みで隠れています/)).toBeNull();
  expect(screen.queryByRole("button", { name: CLEAR })).toBeNull();
}

let previousLanguage = "en";
beforeAll(async () => {
  previousLanguage = i18n.language;
  await i18n.changeLanguage("ja");
});
afterAll(async () => {
  await i18n.changeLanguage(previousLanguage);
});
beforeEach(() => {
  localStorage.clear();
  resetHarness();
  stores = null;
});

describe("a todo made under a tag filter (#3254)", () => {
  it("is named as hidden when the shortcut makes it", async () => {
    await open();
    toggleTag(WORK);

    makeByShortcut("牛乳を買う");

    expect(row("資料をまとめる")).not.toBeNull();
    expect(row("牛乳を買う")).toBeNull();
    const line = screen.getByText(hiddenLine("牛乳を買う"));
    // Announced: the region was there before the sentence was.
    expect(line.closest('[role="status"]')).not.toBeNull();
    screen.getByRole("button", { name: CLEAR });
  });

  it("is named as hidden when the heading's button makes it, over an empty list", async () => {
    await open();
    toggleTag(HOME);
    fireEvent.click(screen.getByRole("tab", { name: "Todo" }));

    fireEvent.click(screen.getByRole("button", { name: "＋ Todo" }));
    submitTodo("牛乳を買う");

    screen.getByText("その他の Todo はありません");
    screen.getByText(hiddenLine("牛乳を買う"));
  });

  it("is named as hidden when the shortcut came from another section", async () => {
    // The filters outlive the Schedule (#3210), so it opens already filtered.
    const { ds, rerender } = await open();
    toggleTag(WORK);
    rerender(<App ds={ds} away />);
    expect(screen.queryByRole("tab", { name: "Todo" })).toBeNull();

    rerender(<App ds={ds} pending />);
    submitTodo("牛乳を買う");

    screen.getByText(hiddenLine("牛乳を買う"));
  });

  it("comes into the list when the button drops the tags, and only the tags", async () => {
    await open();
    toggleTag(WORK);
    act(() => filters().conditions.onToggleRepeats());
    act(() => filters().conditions.onToggleHolidays());
    makeByShortcut("牛乳を買う");

    fireEvent.click(screen.getByRole("button", { name: CLEAR }));

    expect(row("牛乳を買う")).not.toBeNull();
    expectNoNotice();
    expect(filters().panel.selectedTagIds).toEqual([]);
    expect(filters().conditions).toMatchObject({
      kind: { value: "todos" },
      repeatsShown: false,
      holidaysShown: false,
    });
  });

  it("is the only one named when another was made before it", async () => {
    await open();
    toggleTag(WORK);
    makeByShortcut("牛乳を買う");
    makeByShortcut("郵便局へ行く");

    screen.getByText(hiddenLine("郵便局へ行く"));
    expect(screen.queryByText(hiddenLine("牛乳を買う"))).toBeNull();
    expect(screen.getAllByRole("button", { name: CLEAR })).toHaveLength(1);
  });
});

describe("no notice when the filter did not hide the new todo (#3254)", () => {
  it("stays quiet with no tags picked, also once some are", async () => {
    await open();
    makeByShortcut("牛乳を買う");
    expect(row("牛乳を買う")).not.toBeNull();
    expectNoNotice();

    // Hidden now, but by a choice made after the todo was seen in the list.
    toggleTag(WORK);
    expect(row("牛乳を買う")).toBeNull();
    expectNoNotice();
  });

  it("stays quiet under the other filters", async () => {
    await open();
    act(() => filters().conditions.onToggleRepeats());
    act(() => filters().conditions.onToggleHolidays());
    makeByShortcut("牛乳を買う");
    expect(row("牛乳を買う")).not.toBeNull();
    expectNoNotice();
  });
});

/*
 * Each ending is followed by what would hide the todo again, because a notice
 * that is only not drawn for the moment passes the first half.
 */
describe("the notice ends, and does not come back (#3254)", () => {
  async function hiddenTodo(): Promise<string> {
    await open();
    toggleTag(WORK);
    const id = makeByShortcut("牛乳を買う");
    screen.getByText(hiddenLine("牛乳を買う"));
    return id;
  }

  it("when the tags are dropped somewhere else", async () => {
    await hiddenTodo();
    toggleTag(WORK);
    expect(row("牛乳を買う")).not.toBeNull();
    expectNoNotice();

    toggleTag(WORK);
    expect(row("牛乳を買う")).toBeNull();
    expectNoNotice();
  });

  it("when the todo gets a picked tag", async () => {
    const id = await hiddenTodo();
    await act(async () => {
      await stores?.tags.assignTagToItem(id, WORK);
    });
    expect(row("牛乳を買う")).not.toBeNull();
    expectNoNotice();

    await act(async () => stores?.history.undo());
    await waitFor(() => expect(row("牛乳を買う")).toBeNull());
    expectNoNotice();
  });

  it("when the picked tags come to include one the todo has", async () => {
    const id = await hiddenTodo();
    await act(async () => {
      await stores?.tags.assignTagToItem(id, HOME);
    });
    // Tagged, but not with a picked tag: still hidden, still said.
    screen.getByText(hiddenLine("牛乳を買う"));

    toggleTag(HOME);
    expect(row("牛乳を買う")).not.toBeNull();
    expectNoNotice();

    toggleTag(HOME);
    expect(row("牛乳を買う")).toBeNull();
    expectNoNotice();
  });

  it.each<[string, (tree: Stores["tree"], id: string) => void]>([
    ["completed", (tree, id) => tree.setTodoStatus(id, "DONE")],
    ["deleted", (tree, id) => tree.softDelete(id)],
    [
      "moved to today",
      (tree, id) =>
        tree.updateNode(
          id,
          { scheduledAt: new Date(2026, 8, 26, 9).toISOString() },
          { undoLabel: "todoAddToToday" },
        ),
    ],
  ])("when the todo is %s", async (_name, leave) => {
    const id = await hiddenTodo();
    act(() => leave(stores!.tree, id));
    expectNoNotice();

    await act(async () => stores?.history.undo());
    const back = stores?.tree.nodes.find((n) => n.id === id);
    expect(back).toMatchObject({ status: "NOT_STARTED" });
    expect(back?.scheduledAt).toBeUndefined();
    expectNoNotice();
  });
});

/*
 * The real tree puts the row in the list in the render that follows the create.
 * These cases hold it back, which is the one thing the mounted ones cannot do.
 */
describe("a row that reaches the list late (#3254)", () => {
  const MILK: TodayTodoAddableRow = { id: "task-new", title: "牛乳を買う" };
  const NOT_YET = { tagFiltered: true, otherTodos: [], shownOtherTodos: [] };
  const HIDDEN = { ...NOT_YET, otherTodos: [MILK] };

  function makeIt(initialProps: {
    tagFiltered: boolean;
    otherTodos: TodayTodoAddableRow[];
    shownOtherTodos: TodayTodoAddableRow[];
  }) {
    const view = renderHook(
      (props: typeof initialProps) =>
        useTodoAddDialog({
          pendingNewTodo: false,
          addNode: () => ({ id: MILK.id }),
          setTodoDetailId: () => {},
          ...props,
        }),
      { initialProps },
    );
    const dialog = view.result.current.todoAddDialog.props as {
      onSubmit: (input: { title: string }) => void;
    };
    act(() => dialog.onSubmit({ title: MILK.title }));
    return view;
  }

  it("is waited for, then named by the title it has now", () => {
    const { result, rerender } = makeIt(NOT_YET);
    expect(result.current.hiddenNewTodoTitle).toBeNull();

    rerender(HIDDEN);
    expect(result.current.hiddenNewTodoTitle).toBe("牛乳を買う");

    // Renamed in the detail that opens straight after the create.
    rerender({ ...NOT_YET, otherTodos: [{ ...MILK, title: "豆乳を買う" }] });
    expect(result.current.hiddenNewTodoTitle).toBe("豆乳を買う");
  });

  it("is not named when no tags were picked as it was made", () => {
    const { result, rerender } = makeIt({ ...NOT_YET, tagFiltered: false });
    rerender(HIDDEN);
    expect(result.current.hiddenNewTodoTitle).toBeNull();
  });
});
