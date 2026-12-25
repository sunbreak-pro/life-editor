import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useTodoSaveNotice } from "../src/hooks/useTodoSaveNotice";
import {
  createNoopUndoRedo,
  type UndoRedoLike,
} from "../src/hooks/useTodoTreeHistory";
import { useTodoTreeContext } from "../src/hooks/useTodoTreeContext";
import { TodoTreeProvider } from "../src/context/TodoTreeContext";
import { ToastContext } from "../src/context/ToastContext";
import { SyncContext } from "../src/context/SyncContextValue";
import { uniformDomainVersions } from "../src/context/syncDomains";
import type { UndoCommand } from "../src/utils/undoRedo/UndoRedoManager";
import type { TodoNode } from "../src/types/todoTree";
import { stubDataService } from "./helpers/dataServiceStub";

/*
 * #3227 — a todo write the network refused said nothing on screen. The row
 * stayed, so the change looked saved until a reload took it away.
 *
 * The first block pins the streak at the hook; the second drives it through
 * TodoTreeProvider against a DataService whose `syncTodoTree` rejects, which
 * is the path the Issue reproduced (add a todo with the connection down).
 */

const MESSAGE = "Could not save your todos.";

const showToast = vi.fn();

function toastWrapper({ children }: { children: ReactNode }) {
  return createElement(ToastContext.Provider, { value: { showToast } }, children);
}

beforeEach(() => {
  showToast.mockClear();
});

describe("useTodoSaveNotice (#3227)", () => {
  it("speaks once while the saves keep being refused", () => {
    const { result } = renderHook(() => useTodoSaveNotice(MESSAGE), {
      wrapper: toastWrapper,
    });

    result.current(false);
    result.current(false);
    result.current(false);

    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("danger", MESSAGE, {
      durationMs: 8000,
    });
  });

  it("speaks again after a save landed", () => {
    const { result } = renderHook(() => useTodoSaveNotice(MESSAGE), {
      wrapper: toastWrapper,
    });

    result.current(false);
    result.current(true);
    result.current(false);

    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it("says nothing for a save that landed", () => {
    const { result } = renderHook(() => useTodoSaveNotice(MESSAGE), {
      wrapper: toastWrapper,
    });

    result.current(true);

    expect(showToast).not.toHaveBeenCalled();
  });

  it("does not throw without a ToastProvider", () => {
    const { result } = renderHook(() => useTodoSaveNotice(MESSAGE));

    expect(() => result.current(false)).not.toThrow();
  });

  it("raises nothing when the host gave no copy", () => {
    const { result } = renderHook(() => useTodoSaveNotice(), {
      wrapper: toastWrapper,
    });

    result.current(false);

    expect(showToast).not.toHaveBeenCalled();
  });
});

function todo(id: string): TodoNode {
  return {
    id,
    type: "task",
    title: id,
    parentId: null,
    order: 0,
    status: "NOT_STARTED",
    createdAt: "2026-12-25T00:00:00.000Z",
  };
}

function syncProvider(children: ReactNode) {
  return createElement(
    SyncContext.Provider,
    {
      value: {
        syncVersion: 0,
        domainVersions: uniformDomainVersions(0),
        triggerSync: async () => {},
      },
    },
    children,
  );
}

describe("TodoTreeProvider — a refused tree write raises the toast (#3227)", () => {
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

  function setup(opts: { withToast: boolean }) {
    const syncTodoTree = vi.fn<(nodes: TodoNode[]) => Promise<void>>(
      async () => {
        throw new TypeError("Failed to fetch");
      },
    );
    const ds = stubDataService({
      fetchTodoTree: async () => [todo("kept")],
      syncTodoTree,
      softDeleteTodo: async () => {},
    });
    const commands: UndoCommand[] = [];
    const undoRedo: UndoRedoLike = {
      ...createNoopUndoRedo(),
      push: (_domain, command) => {
        commands.push(command);
      },
    };
    function wrapper({ children }: { children: ReactNode }) {
      const tree = (
        <TodoTreeProvider
          dataService={ds}
          undoRedo={undoRedo}
          saveFailedMessage={MESSAGE}
        >
          {children}
        </TodoTreeProvider>
      );
      const synced = syncProvider(tree);
      return opts.withToast
        ? createElement(ToastContext.Provider, { value: { showToast } }, synced)
        : synced;
    }
    const view = renderHook(() => useTodoTreeContext(), { wrapper });
    return { ...view, syncTodoTree, commands };
  }

  async function add(
    result: { current: ReturnType<typeof useTodoTreeContext> },
    title: string,
  ): Promise<void> {
    const onSaved = vi.fn();
    act(() => {
      result.current.addNode("task", null, title, { onSaved });
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  }

  it("toasts once for a refused add, and not again while it keeps failing", async () => {
    const { result, syncTodoTree } = setup({ withToast: true });
    await waitFor(() => expect(result.current.nodes).toHaveLength(1));

    await add(result, "first");
    expect(syncTodoTree).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("danger", MESSAGE, {
      durationMs: 8000,
    });

    await add(result, "second");
    expect(syncTodoTree).toHaveBeenCalledTimes(2);
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it("toasts again for a refusal after a save landed", async () => {
    const { result, syncTodoTree } = setup({ withToast: true });
    await waitFor(() => expect(result.current.nodes).toHaveLength(1));

    await add(result, "first");
    expect(showToast).toHaveBeenCalledTimes(1);

    syncTodoTree.mockImplementation(async () => {});
    await add(result, "second");
    expect(showToast).toHaveBeenCalledTimes(1);

    syncTodoTree.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await add(result, "third");
    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it("leaves a refused undo to the undo manager", async () => {
    const { result, syncTodoTree, commands } = setup({ withToast: true });
    await waitFor(() => expect(result.current.nodes).toHaveLength(1));

    // The add lands; only its undo is refused.
    syncTodoTree.mockImplementation(async () => {});
    await add(result, "added");
    expect(commands).toHaveLength(1);

    syncTodoTree.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await act(async () => {
      await expect(commands[0]!.undo()).rejects.toThrow("Failed to fetch");
    });
    await act(async () => {
      await expect(commands[0]!.redo()).rejects.toThrow("Failed to fetch");
    });

    expect(syncTodoTree.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("does not throw on a refused write without a ToastProvider", async () => {
    const { result, syncTodoTree } = setup({ withToast: false });
    await waitFor(() => expect(result.current.nodes).toHaveLength(1));

    await add(result, "first");

    expect(syncTodoTree).toHaveBeenCalledTimes(1);
    // The row stays on screen, as before; only the toast is missing.
    expect(result.current.nodes.map((n) => n.title)).toContain("first");
  });
});
