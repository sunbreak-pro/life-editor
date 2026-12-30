// @vitest-environment node (#1079 — this suite touches no DOM)
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  UndoRedoManager,
  MAX_HISTORY_SIZE,
  type UndoCommand,
} from "../src/utils/undoRedo/UndoRedoManager";

/*
 * UndoRedoManager (#304) — single global stack. Verifies push/undo/redo
 * ordering across "domains", redo-clear on push, the history cap, canUndo/
 * canRedo, clear, the returned command (for toasts), and listener bumps.
 */

function cmd(log: string[], name: string): UndoCommand {
  return {
    label: name,
    // Braces, not a concise body: Array.push returns the new length, and
    // UndoCommand's hooks return void | Promise<void> (#711).
    undo: () => {
      log.push(`undo:${name}`);
    },
    redo: () => {
      log.push(`redo:${name}`);
    },
  };
}

describe("UndoRedoManager", () => {
  it("undoes the globally most-recent command regardless of source", async () => {
    const log: string[] = [];
    const m = new UndoRedoManager();
    m.push(cmd(log, "todo")); // e.g. from todoTree
    m.push(cmd(log, "event")); // e.g. from schedule
    await m.undo();
    expect(log).toEqual(["undo:event"]);
    await m.undo();
    expect(log).toEqual(["undo:event", "undo:todo"]);
  });

  it("redoes in reverse-undo order", async () => {
    const log: string[] = [];
    const m = new UndoRedoManager();
    m.push(cmd(log, "a"));
    m.push(cmd(log, "b"));
    await m.undo(); // undo b
    await m.undo(); // undo a
    await m.redo(); // redo a
    await m.redo(); // redo b
    expect(log).toEqual(["undo:b", "undo:a", "redo:a", "redo:b"]);
  });

  it("clears the redo stack when a new command is pushed", async () => {
    const m = new UndoRedoManager();
    m.push(cmd([], "a"));
    await m.undo();
    expect(m.canRedo()).toBe(true);
    m.push(cmd([], "b"));
    expect(m.canRedo()).toBe(false);
  });

  it("returns the applied command so callers can label a toast", async () => {
    const m = new UndoRedoManager();
    m.push(cmd([], "renamed todo"));
    const undone = await m.undo();
    expect(undone?.command.label).toBe("renamed todo");
    expect(undone?.ok).toBe(true);
    const redone = await m.redo();
    expect(redone?.command.label).toBe("renamed todo");
  });

  it("returns null on undo/redo when the stack is empty", async () => {
    const m = new UndoRedoManager();
    expect(await m.undo()).toBeNull();
    expect(await m.redo()).toBeNull();
  });

  it("caps history at MAX_HISTORY_SIZE, dropping the oldest", async () => {
    const log: string[] = [];
    const m = new UndoRedoManager();
    for (let i = 0; i < MAX_HISTORY_SIZE + 5; i++) m.push(cmd(log, `c${i}`));
    // Undo everything retained; the 5 oldest were dropped.
    let count = 0;
    while (m.canUndo()) {
      await m.undo();
      count++;
    }
    expect(count).toBe(MAX_HISTORY_SIZE);
    expect(log[0]).toBe("undo:c54"); // newest first; c0..c4 dropped
    expect(log).not.toContain("undo:c4");
  });

  it("reports canUndo / canRedo", async () => {
    const m = new UndoRedoManager();
    expect(m.canUndo()).toBe(false);
    m.push(cmd([], "a"));
    expect(m.canUndo()).toBe(true);
    expect(m.canRedo()).toBe(false);
    await m.undo();
    expect(m.canUndo()).toBe(false);
    expect(m.canRedo()).toBe(true);
  });

  it("clear() empties both stacks", async () => {
    const m = new UndoRedoManager();
    m.push(cmd([], "a"));
    await m.undo();
    m.clear();
    expect(m.canUndo()).toBe(false);
    expect(m.canRedo()).toBe(false);
  });

  it("notifies the listener on push / undo / redo / clear", async () => {
    const m = new UndoRedoManager();
    const listener = vi.fn();
    m.setListener(listener);
    m.push(cmd([], "a"));
    await m.undo();
    await m.redo();
    m.clear();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  // #1668 — a failed undo reversed nothing, so it must not be offered as redo.
  it("keeps a throwing undo on the undo stack and reports the error", async () => {
    const m = new UndoRedoManager();
    const boom = new Error("fail");
    m.push(cmd([], "older"));
    m.push({
      label: "boom",
      undo: () => {
        throw boom;
      },
      redo: () => {},
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const outcome = await m.undo();
    spy.mockRestore();
    expect(outcome).toEqual({
      command: expect.objectContaining({ label: "boom" }),
      ok: false,
      error: boom,
    });
    expect(m.canRedo()).toBe(false);
    // Still on top: the next undo retries the same command, not "older".
    const retry = await m.undo();
    expect(retry?.command.label).toBe("boom");
  });

  it("keeps a rejecting redo on the redo stack", async () => {
    const m = new UndoRedoManager();
    m.push({
      label: "boom",
      undo: () => {},
      redo: () => Promise.reject(new Error("fail")),
    });
    await m.undo();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const outcome = await m.redo();
    spy.mockRestore();
    expect(outcome?.ok).toBe(false);
    expect(m.canUndo()).toBe(false);
    expect(m.canRedo()).toBe(true);
  });
});

/*
 * #3253 — a command that runs is on neither stack until its write is over, and
 * the history can change in the meantime: a section unmounts, a refused move
 * is taken off, the Trash screen drops everything. The write is held open by
 * hand here, so each change lands exactly there.
 */
interface HeldWrite {
  promise: Promise<void>;
  land: () => void;
  refuse: () => void;
}

function heldWrite(): HeldWrite {
  let land!: () => void;
  let refuse!: () => void;
  const promise = new Promise<void>((resolve, reject) => {
    land = resolve;
    refuse = () => reject(new Error("refused"));
  });
  return { promise, land, refuse };
}

/** The kind `expireDomain` drops. */
function snapshotCmd(name: string): UndoCommand {
  return { ...cmd([], name), expiresWithProvider: true };
}

const ENDS = [
  { end: "lands", ok: true },
  { end: "is refused", ok: false },
];

describe("UndoRedoManager — history changed while a command runs (#3253)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("offers the redo of an undo that lands after another domain expired", async () => {
    const log: string[] = [];
    const m = new UndoRedoManager();
    const write = heldWrite();
    m.push(snapshotCmd("snapshot"), "todoTree");
    m.push({ ...cmd(log, "running"), undo: () => write.promise }, "goals");

    const pending = m.undo();
    m.expireDomain("todoTree");
    expect(m.canUndo()).toBe(false);
    write.land();

    expect((await pending)?.ok).toBe(true);
    expect(m.canRedo()).toBe(true);
    await m.redo();
    expect(log).toEqual(["redo:running"]);
  });

  it("keeps a refused undo to press again after another domain expired", async () => {
    const m = new UndoRedoManager();
    const write = heldWrite();
    const undo = vi
      .fn<() => Promise<void>>()
      .mockReturnValueOnce(write.promise)
      .mockResolvedValue(undefined);
    m.push(snapshotCmd("snapshot"), "todoTree");
    m.push({ ...cmd([], "running"), undo }, "goals");

    const pending = m.undo();
    m.expireDomain("todoTree");
    write.refuse();

    expect((await pending)?.ok).toBe(false);
    expect(m.canUndo()).toBe(true);
    expect(m.canRedo()).toBe(false);
    expect((await m.undo())?.ok).toBe(true);
    expect(undo).toHaveBeenCalledTimes(2);
    expect(m.canRedo()).toBe(true);
  });

  it("offers the undo of a redo that lands after another domain expired", async () => {
    const log: string[] = [];
    const m = new UndoRedoManager();
    const write = heldWrite();
    m.push(snapshotCmd("snapshot"), "todoTree");
    m.push({ ...cmd(log, "running"), redo: () => write.promise }, "goals");
    await m.undo();

    const pending = m.redo();
    m.expireDomain("todoTree");
    expect(m.canUndo()).toBe(false);
    write.land();

    expect((await pending)?.ok).toBe(true);
    expect(m.canUndo()).toBe(true);
    await m.undo();
    expect(log).toEqual(["undo:running", "undo:running"]);
  });

  it.each(ENDS)(
    "drops a running snapshot command of the expired domain when its write $end",
    async ({ ok }) => {
      const m = new UndoRedoManager();
      const listener = vi.fn();
      const write = heldWrite();
      m.push(
        { ...snapshotCmd("running"), undo: () => write.promise },
        "todoTree",
      );
      m.setListener(listener);

      const pending = m.undo();
      // Nothing on either stack to take off: only the running one is left.
      m.expireDomain("todoTree");
      expect(listener).not.toHaveBeenCalled();
      if (ok) write.land();
      else write.refuse();

      // It did run, so it is still reported and the buttons still update.
      const outcome = await pending;
      expect(outcome?.ok).toBe(ok);
      expect(outcome?.command.label).toBe("running");
      expect(listener).toHaveBeenCalledTimes(1);
      expect(m.canUndo()).toBe(false);
      expect(m.canRedo()).toBe(false);
    },
  );

  it.each(ENDS)(
    "keeps a running by-id command of the expired domain when its write $end",
    async ({ ok }) => {
      const m = new UndoRedoManager();
      const write = heldWrite();
      m.push(snapshotCmd("snapshot"), "note");
      m.push({ ...cmd([], "running"), undo: () => write.promise }, "note");

      const pending = m.undo();
      m.expireDomain("note");
      if (ok) write.land();
      else write.refuse();

      await pending;
      expect(m.canUndo()).toBe(!ok);
      expect(m.canRedo()).toBe(ok);
    },
  );

  it("tells apart two commands that run at once", async () => {
    const m = new UndoRedoManager();
    const writes = [heldWrite(), heldWrite()];
    m.push({ ...cmd([], "by id"), undo: () => writes[0].promise }, "goals");
    m.push(
      { ...snapshotCmd("snapshot"), undo: () => writes[1].promise },
      "todoTree",
    );

    const pending = [m.undo(), m.undo()];
    m.expireDomain("todoTree");
    for (const write of writes) write.land();

    await Promise.all(pending);
    expect((await m.redo())?.command.label).toBe("by id");
    expect(m.canRedo()).toBe(false);
  });

  it.each(ENDS)(
    "does not bring back the only command, cleared as it ran, when its write $end",
    async ({ ok }) => {
      const m = new UndoRedoManager();
      const write = heldWrite();
      m.push({ ...cmd([], "running"), undo: () => write.promise });

      const pending = m.undo();
      m.clear();
      if (ok) write.land();
      else write.refuse();

      expect((await pending)?.ok).toBe(ok);
      expect(m.canUndo()).toBe(false);
      expect(m.canRedo()).toBe(false);
    },
  );

  it.each(ENDS)(
    "does not bring back a command cleared along with others when its write $end",
    async ({ ok }) => {
      const m = new UndoRedoManager();
      const write = heldWrite();
      m.push(cmd([], "older"));
      m.push({ ...cmd([], "running"), undo: () => write.promise });
      m.push(cmd([], "newer"));
      await m.undo();
      expect(m.canRedo()).toBe(true);

      const pending = m.undo();
      expect(m.canUndo()).toBe(true);
      m.clear();
      if (ok) write.land();
      else write.refuse();

      expect((await pending)?.ok).toBe(ok);
      expect(m.canUndo()).toBe(false);
      expect(m.canRedo()).toBe(false);
    },
  );

  it.each([
    {
      change: "its domain expired",
      drop: (m: UndoRedoManager) => m.expireDomain("todoTree"),
    },
    {
      change: "the history was cleared",
      drop: (m: UndoRedoManager) => m.clear(),
    },
  ])("does not bring back a running redo after $change", async ({ drop }) => {
    const m = new UndoRedoManager();
    const write = heldWrite();
    m.push(
      { ...snapshotCmd("running"), redo: () => write.promise },
      "todoTree",
    );
    await m.undo();

    const pending = m.redo();
    drop(m);
    write.land();

    expect((await pending)?.ok).toBe(true);
    expect(m.canUndo()).toBe(false);
    expect(m.canRedo()).toBe(false);
  });

  it("offers no redo of an undo that lands after a new command", async () => {
    const m = new UndoRedoManager();
    const write = heldWrite();
    m.push({ ...cmd([], "running"), undo: () => write.promise });

    const pending = m.undo();
    m.push(cmd([], "newer"));
    write.land();

    expect((await pending)?.ok).toBe(true);
    expect(m.canRedo()).toBe(false);
    expect((await m.undo())?.command.label).toBe("newer");
    expect(m.canUndo()).toBe(false);
  });

  describe("while the question is open", () => {
    /** Ask about a command of "todoTree", change the history, answer yes. */
    async function answerYesAfter(
      change: (m: UndoRedoManager) => unknown,
      direction: "undo" | "redo" = "undo",
    ): Promise<{ m: UndoRedoManager; log: string[] }> {
      const log: string[] = [];
      const m = new UndoRedoManager();
      let answerYes!: () => void;
      m.push(snapshotCmd("other"), "note");
      m.push(
        {
          ...cmd(log, "asked"),
          expiresWithProvider: true,
          confirm: { kind: "repeat", scope: "all" },
        },
        "todoTree",
      );
      // No gate yet, so this one runs straight through.
      if (direction === "redo") await m.undo();
      m.setConfirmGate(
        () =>
          new Promise<boolean>((resolve) => {
            answerYes = () => resolve(true);
          }),
      );
      log.length = 0;
      const pending = m[direction]();
      await change(m);
      answerYes();
      await pending;
      return { m, log };
    }

    it("runs nothing on a yes about a command that was cleared", async () => {
      const { m, log } = await answerYesAfter((m) => m.clear());
      expect(log).toEqual([]);
      expect(m.canUndo()).toBe(false);
      expect(m.canRedo()).toBe(false);
    });

    it("runs nothing on a yes about a command that expired", async () => {
      const { m, log } = await answerYesAfter((m) =>
        m.expireDomain("todoTree"),
      );
      expect(log).toEqual([]);
      expect(m.canUndo()).toBe(true);
      expect(m.canRedo()).toBe(false);
    });

    it("redoes nothing on a yes after a new command", async () => {
      const { m, log } = await answerYesAfter(
        (m) => m.push(cmd([], "newer")),
        "redo",
      );
      expect(log).toEqual([]);
      expect(m.canRedo()).toBe(false);
      expect((await m.undo())?.command.label).toBe("newer");
    });

    it("redoes nothing on a yes after a new command and a clear", async () => {
      const { m, log } = await answerYesAfter((m) => {
        m.push(cmd([], "newer"));
        m.clear();
      }, "redo");
      expect(log).toEqual([]);
      expect(m.canUndo()).toBe(false);
      expect(m.canRedo()).toBe(false);
    });

    it("offers the redo when a new command came and went meanwhile", async () => {
      const { m, log } = await answerYesAfter(async (m) => {
        m.push(cmd([], "newer"));
        await m.undo();
      });
      expect(log).toEqual(["undo:asked"]);
      m.setConfirmGate(null);
      expect((await m.redo())?.command.label).toBe("asked");
      expect((await m.redo())?.command.label).toBe("newer");
    });

    it("moves the command over once when another domain expired", async () => {
      const { m, log } = await answerYesAfter((m) => m.expireDomain("note"));
      expect(log).toEqual(["undo:asked"]);
      expect(m.canUndo()).toBe(false);
      expect(m.canRedo()).toBe(true);
    });
  });
});
