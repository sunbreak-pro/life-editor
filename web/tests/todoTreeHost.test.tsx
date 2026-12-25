import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import {
  ToastProvider,
  i18n,
  useTodoTreeContext,
  type DataService,
  type TodoNode,
} from "@life-editor/shared";
import { createBumpableSync, makeTodo, stubDataService } from "./helpers";
import { TodoTreeHost } from "../src/schedule/TodoTreeHost";

/*
 * #3227 — the web side of the refused-todo-save notice. The shared suite
 * (shared/tests/todoSaveNotice.test.tsx) pins the streak; this pins that the
 * host hands the provider the translated copy, so the toast the user sees is
 * the sentence and not a key or nothing.
 *
 * The real ToastProvider and TodoTreeProvider are mounted, and the DataService
 * rejects `syncTodoTree` the way a dropped connection does.
 */

const SAVE_FAILED_JA =
  "Todo を保存できませんでした。変更は画面に残っていますが、まだ保存されていません。次に Todo を変えると、もう一度保存を試みます。";

const { wrapper: SyncWrapper } = createBumpableSync();

let previousLanguage = "en";
beforeAll(async () => {
  previousLanguage = i18n.language;
  await i18n.changeLanguage("ja");
});
afterAll(async () => {
  await i18n.changeLanguage(previousLanguage);
});

let errors: ReturnType<typeof vi.spyOn>;
let warns: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  // logServiceError reports every refusal; the console stays quiet here.
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  warns = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  errors.mockRestore();
  warns.mockRestore();
});

type Tree = ReturnType<typeof useTodoTreeContext>;

function refusingService(): {
  ds: DataService;
  syncTodoTree: ReturnType<typeof vi.fn>;
} {
  const syncTodoTree = vi.fn<(nodes: TodoNode[]) => Promise<void>>(async () => {
    throw new TypeError("Failed to fetch");
  });
  const ds = stubDataService({
    fetchTodoTree: async () => [makeTodo({ id: "kept", title: "kept" })],
    syncTodoTree,
    softDeleteTodo: async () => {},
  });
  return { ds, syncTodoTree };
}

function Probe({ onTree }: { onTree: (tree: Tree) => void }) {
  onTree(useTodoTreeContext());
  return null;
}

async function add(tree: () => Tree, title: string): Promise<void> {
  const onSaved = vi.fn();
  act(() => {
    tree().addNode("task", null, title, { onSaved });
  });
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
}

describe("TodoTreeHost (#3227)", () => {
  it("raises the translated toast once for refused saves", async () => {
    const { ds, syncTodoTree } = refusingService();
    let tree: Tree | null = null;
    render(
      <SyncWrapper>
        <ToastProvider>
          <TodoTreeHost dataService={ds}>
            <Probe onTree={(t) => (tree = t)} />
          </TodoTreeHost>
        </ToastProvider>
      </SyncWrapper>,
    );
    await waitFor(() => expect(tree?.nodes).toHaveLength(1));

    await add(() => tree!, "first");
    expect(await screen.findAllByText(SAVE_FAILED_JA)).toHaveLength(1);

    // A connection that stays down does not stack a toast per action.
    await add(() => tree!, "second");
    expect(syncTodoTree).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(SAVE_FAILED_JA)).toHaveLength(1);
  });

  it("raises one toast when the Schedule's tree and the item panel's are both mounted", async () => {
    // The Schedule section and the app-wide item panel each mount their own
    // tree (sectionDescriptors.tsx, ItemPanelHost.tsx). A write goes through
    // one of them, so its refusal is told once, not once per mounted tree.
    const { ds, syncTodoTree } = refusingService();
    let section: Tree | null = null;
    let panel: Tree | null = null;
    render(
      <SyncWrapper>
        <ToastProvider>
          <TodoTreeHost dataService={ds} persistSelection>
            <Probe onTree={(t) => (section = t)} />
          </TodoTreeHost>
          <TodoTreeHost dataService={ds}>
            <Probe onTree={(t) => (panel = t)} />
          </TodoTreeHost>
        </ToastProvider>
      </SyncWrapper>,
    );
    await waitFor(() => expect(section?.nodes).toHaveLength(1));
    await waitFor(() => expect(panel?.nodes).toHaveLength(1));

    await add(() => panel!, "from the panel");

    expect(syncTodoTree).toHaveBeenCalledTimes(1);
    expect(await screen.findAllByText(SAVE_FAILED_JA)).toHaveLength(1);
  });
});
