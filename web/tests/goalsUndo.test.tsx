import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { UndoRedoProvider, useUndoRedoContext } from "@life-editor/shared";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";
import { GOALS_UNDO_LABELS, useGoalsUndo } from "../src/goals/useGoalsUndo";

/*
 * #2880 — the goal writes' command on the header's Undo / Redo, by itself.
 * The timechart's writes through it, screen and all, are
 * timechartGoalWrites.test.tsx's (#3005).
 */

describe("useGoalsUndo (#2880)", () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <UndoRedoProvider>{children}</UndoRedoProvider>
  );

  function setup() {
    const onSettled = vi.fn();
    const { result } = renderHook(
      () => ({ goals: useGoalsUndo(onSettled), history: useUndoRedoContext() }),
      { wrapper },
    );
    return { result, onSettled };
  }

  it("pushes nothing when nothing changed", () => {
    const { result } = setup();
    act(() => result.current.goals.record("renameGoal", []));
    expect(result.current.history.canUndo()).toBe(false);
  });

  it("runs one command's steps backwards on undo and forwards on redo, then settles", async () => {
    const { result, onSettled } = setup();
    const calls: string[] = [];
    const step = (name: string) => ({
      undo: async () => void calls.push(`undo ${name}`),
      redo: async () => void calls.push(`redo ${name}`),
    });
    act(() => result.current.goals.record("deleteGoal", [step("a"), step("b")]));
    expect(result.current.history.canUndo()).toBe(true);

    await act(async () => result.current.history.undo());
    await waitFor(() => expect(calls).toEqual(["undo b", "undo a"]));
    expect(onSettled).toHaveBeenCalledTimes(1);

    await act(async () => result.current.history.redo());
    await waitFor(() =>
      expect(calls).toEqual(["undo b", "undo a", "redo a", "redo b"]),
    );
    expect(onSettled).toHaveBeenCalledTimes(2);
  });

  it("settles and keeps the command on undo when a step throws", async () => {
    const { result, onSettled } = setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    act(() =>
      result.current.goals.record("renameGoal", [
        {
          undo: () => Promise.reject(new Error("offline")),
          redo: () => Promise.resolve(),
        },
      ]),
    );
    await act(async () => result.current.history.undo());
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(1));
    expect(result.current.history.canUndo()).toBe(true);
    expect(result.current.history.canRedo()).toBe(false);
    vi.restoreAllMocks();
  });
});

describe("GOALS_UNDO_LABELS in the catalogs (#2880)", () => {
  // The host falls back to the raw key, so a missing label would show
  // "Undid: createGoal" instead of failing anywhere else.
  const catalogs: ReadonlyArray<[string, Record<string, unknown>]> = [
    ["en", en.undoRedo.labels],
    ["ja", ja.undoRedo.labels],
  ];

  it.each(catalogs)(
    "names every label in the %s catalog",
    (_locale, labels) => {
      for (const label of GOALS_UNDO_LABELS) {
        const text = labels[label];
        expect(typeof text, label).toBe("string");
        expect((text as string).trim(), label).not.toBe("");
      }
    },
  );
});
