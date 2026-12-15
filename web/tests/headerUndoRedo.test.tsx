import { describe, it, expect } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { useEffect, useReducer } from "react";
import {
  UndoRedoProvider,
  useUndoRedoContext,
  type UndoRedoContextValue,
} from "@life-editor/shared";
import { HeaderUndoRedo } from "../src/HeaderUndoRedo";

/*
 * #1035 — the control the narrow section header now carries on every section.
 *
 * It was already the wide header's control (#304); what is new is that a phone
 * reaches it without going through the bottom bar's "More" sheet. The half
 * worth pinning here is the DoD's "stack が空のときは disabled": the buttons
 * read canUndo()/canRedo() off the single global stack, so an untouched
 * session must show both dead rather than offering an action that no-ops.
 *
 * No jest-dom in web/: `disabled` is read off the element directly.
 */

function Pusher() {
  const { push } = useUndoRedoContext();
  return (
    <button
      type="button"
      onClick={() =>
        push("todoTree", {
          label: "todoTreeChange",
          undo: () => {},
          redo: () => {},
        })
      }
    >
      push
    </button>
  );
}

function renderHeader() {
  render(
    <UndoRedoProvider>
      <HeaderUndoRedo />
      <Pusher />
    </UndoRedoProvider>,
  );
}

const disabled = (name: string) =>
  (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;

describe("HeaderUndoRedo", () => {
  it("renders both directions", () => {
    renderHeader();
    screen.getByRole("button", { name: "Undo" });
    screen.getByRole("button", { name: "Redo" });
  });

  it("disables both while the history is empty", () => {
    renderHeader();
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);
  });

  it("enables undo once a command lands on the stack", () => {
    renderHeader();
    fireEvent.click(screen.getByRole("button", { name: "push" }));
    expect(disabled("Undo")).toBe(false);
    // Nothing has been reversed yet, so there is still nothing to redo.
    expect(disabled("Redo")).toBe(true);
  });
});

/*
 * #3093 — the narrow band passes `hideWhenEmpty`: the pair appears only while
 * either direction has something to run. Driven through the real provider and
 * manager, because focus has to survive the manager's own timing — see the
 * mid-write test below.
 */

/** Handle on the provider, plus a way to re-render the pair from outside. */
interface Rig {
  ctx: UndoRedoContextValue;
  bump: () => void;
}

function Probe({
  onContext,
}: {
  onContext: (ctx: UndoRedoContextValue) => void;
}) {
  const ctx = useUndoRedoContext();
  useEffect(() => onContext(ctx), [ctx, onContext]);
  return null;
}

function NarrowPair({ onBump }: { onBump: (bump: () => void) => void }) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onBump(bump), [bump, onBump]);
  return (
    <div data-testid="band">
      <HeaderUndoRedo hideWhenEmpty />
    </div>
  );
}

function renderNarrow(): Rig {
  const rig: Partial<Rig> = {};
  render(
    <UndoRedoProvider>
      <NarrowPair
        onBump={(bump) => {
          rig.bump = bump;
        }}
      />
      <Probe
        onContext={(ctx) => {
          rig.ctx = ctx;
        }}
      />
    </UndoRedoProvider>,
  );
  return rig as Rig;
}

const query = (name: string) => screen.queryByRole("button", { name });
/** The pair's own box, where focus waits while neither button is drawn. */
const pairGroup = () =>
  screen.getByTestId("band").firstElementChild as HTMLElement;

function pushCommand(rig: Rig, undo: () => void | Promise<void> = () => {}) {
  act(() => {
    rig.ctx.push("todoTree", { label: "todoTreeChange", undo, redo: () => {} });
  });
}

/** Let the manager's awaited write and the provider's re-render settle. */
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("HeaderUndoRedo hideWhenEmpty (#3093)", () => {
  it("draws neither button before anything has been done", () => {
    renderNarrow();
    expect(query("Undo")).toBeNull();
    expect(query("Redo")).toBeNull();
  });

  it("shows both after a change and keeps both once it is undone", async () => {
    const rig = renderNarrow();
    pushCommand(rig);
    expect(disabled("Undo")).toBe(false);
    expect(disabled("Redo")).toBe(true);

    fireEvent.click(query("Undo")!);
    await settle();

    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(false);
  });

  it("does not redo when the same place is pressed twice", async () => {
    const rig = renderNarrow();
    let undone = 0;
    let redone = 0;
    act(() => {
      rig.ctx.push("todoTree", {
        label: "todoTreeChange",
        undo: () => void undone++,
        redo: () => void redone++,
      });
    });

    for (let press = 0; press < 2; press++) {
      fireEvent.click(pairGroup().firstElementChild!);
      await settle();
    }

    expect([undone, redone]).toEqual([1, 0]);
  });

  it("parks keyboard focus on the pair once the last step is undone", async () => {
    const rig = renderNarrow();
    pushCommand(rig);
    const undo = query("Undo")!;
    undo.focus();

    fireEvent.click(undo);
    await settle();

    expect(document.activeElement).toBe(pairGroup());
  });

  it("keeps focus off <body> through the manager's mid-write gap", async () => {
    // The manager pops the command, awaits this write, and only then pushes
    // it to the redo stack — a re-render in between sees no history at all.
    let finish!: () => void;
    const write = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const rig = renderNarrow();
    pushCommand(rig, () => write);
    query("Undo")!.focus();

    fireEvent.click(query("Undo")!);
    act(() => rig.bump());

    expect(query("Undo")).toBeNull();
    expect(query("Redo")).toBeNull();
    expect(document.activeElement).toBe(pairGroup());

    finish();
    await settle();

    expect(disabled("Redo")).toBe(false);
    expect(document.activeElement).toBe(pairGroup());
  });

  it("leaves focus on the pair's place when the whole history is cleared", () => {
    const rig = renderNarrow();
    pushCommand(rig);
    query("Undo")!.focus();

    act(() => rig.ctx.clear());

    expect(query("Undo")).toBeNull();
    expect(document.activeElement).toBe(pairGroup());
    expect(document.activeElement).not.toBe(document.body);
  });
});
