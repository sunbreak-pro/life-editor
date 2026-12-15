import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { UndoRedoButtons } from "../src/components";

/*
 * #2216 — the undo / redo pair always draws its border, and a disabled
 * button keeps it. Only the glyph's colour steps down: the old `opacity-40`
 * faded the border with everything else, so a pair with no history looked
 * absent rather than idle. jsdom has no stylesheet, so the contract is held
 * at the class level (rules/frontend.md §テスト環境の制約).
 */

function renderPair(canUndo: boolean, canRedo: boolean) {
  render(
    <UndoRedoButtons
      canUndo={canUndo}
      canRedo={canRedo}
      onUndo={() => {}}
      onRedo={() => {}}
      undoLabel="Undo"
      redoLabel="Redo"
    />,
  );
  return {
    undo: screen.getByRole("button", { name: "Undo" }),
    redo: screen.getByRole("button", { name: "Redo" }),
  };
}

describe("UndoRedoButtons border (#2216)", () => {
  it("draws the strong border on both buttons while enabled", () => {
    const { undo, redo } = renderPair(true, true);
    for (const btn of [undo, redo]) {
      expect(btn).not.toBeDisabled();
      expect(btn.classList.contains("border")).toBe(true);
      expect(btn.classList.contains("border-lumen-border-strong")).toBe(true);
    }
  });

  it("keeps the border when disabled and dims only the colour", () => {
    const { undo, redo } = renderPair(false, false);
    for (const btn of [undo, redo]) {
      expect(btn).toBeDisabled();
      expect(btn.classList.contains("border")).toBe(true);
      expect(btn.classList.contains("border-lumen-border-strong")).toBe(true);
      expect(btn.classList.contains("disabled:text-lumen-text-tertiary")).toBe(
        true,
      );
      // Fading the whole box would take the border down with it.
      expect(btn.className).not.toContain("opacity-");
    }
  });
});

/*
 * #3093 — the phone's band draws only the directions with something to run,
 * and a keyboard user whose button leaves must not be dropped onto <body>.
 * jsdom moves focus to <body> when the focused node is removed, just as a
 * browser does, so "not on body" here is the real failure being guarded.
 */
function Pair({
  canUndo,
  canRedo,
  hideUnavailable = true,
}: {
  canUndo: boolean;
  canRedo: boolean;
  hideUnavailable?: boolean;
}) {
  return (
    <UndoRedoButtons
      canUndo={canUndo}
      canRedo={canRedo}
      onUndo={() => {}}
      onRedo={() => {}}
      undoLabel="Undo"
      redoLabel="Redo"
      hideUnavailable={hideUnavailable}
      className="pair"
    />
  );
}

const button = (name: string) => screen.queryByRole("button", { name });
const group = (container: HTMLElement) =>
  container.querySelector(".pair") as HTMLElement;

describe("UndoRedoButtons hideUnavailable (#3093)", () => {
  it("draws neither button while there is no history", () => {
    render(<Pair canUndo={false} canRedo={false} />);
    expect(button("Undo")).toBeNull();
    expect(button("Redo")).toBeNull();
  });

  it("draws only the direction that can run", () => {
    const { rerender } = render(<Pair canUndo canRedo={false} />);
    expect(button("Undo")).not.toBeNull();
    expect(button("Undo")).not.toBeDisabled();
    expect(button("Redo")).toBeNull();

    rerender(<Pair canUndo={false} canRedo />);
    expect(button("Undo")).toBeNull();
    expect(button("Redo")).not.toBeNull();
  });

  it("keeps the disabled pair when the prop is off (the wide header)", () => {
    render(<Pair canUndo={false} canRedo={false} hideUnavailable={false} />);
    expect(button("Undo")).toBeDisabled();
    expect(button("Redo")).toBeDisabled();
  });

  it("is not a Tab stop of its own", () => {
    const { container } = render(<Pair canUndo canRedo />);
    expect(group(container).tabIndex).toBe(-1);
  });

  it("moves focus from a vanished Undo to the Redo that replaced it", () => {
    const { rerender } = render(<Pair canUndo canRedo={false} />);
    button("Undo")!.focus();

    rerender(<Pair canUndo={false} canRedo />);

    expect(document.activeElement).toBe(button("Redo"));
  });

  it("moves focus from a vanished Redo to Undo", () => {
    const { rerender } = render(<Pair canUndo={false} canRedo />);
    button("Redo")!.focus();

    rerender(<Pair canUndo canRedo={false} />);

    expect(document.activeElement).toBe(button("Undo"));
  });

  it("holds focus on the group while both are gone, then hands it to the first that returns", () => {
    // The manager's mid-write gap: the command has left one stack and not
    // yet reached the other.
    const { container, rerender } = render(<Pair canUndo canRedo={false} />);
    button("Undo")!.focus();

    rerender(<Pair canUndo={false} canRedo={false} />);
    expect(document.activeElement).toBe(group(container));

    rerender(<Pair canUndo={false} canRedo />);
    expect(document.activeElement).toBe(button("Redo"));
  });

  it("leaves focus on the group when the whole history is cleared", () => {
    const { container, rerender } = render(<Pair canUndo canRedo />);
    button("Redo")!.focus();

    rerender(<Pair canUndo={false} canRedo={false} />);
    expect(document.activeElement).toBe(group(container));
    expect(document.activeElement).not.toBe(document.body);

    // Re-rendering with nothing to offer does not shake it loose.
    rerender(<Pair canUndo={false} canRedo={false} />);
    expect(document.activeElement).toBe(group(container));
  });

  it("does not take focus from elsewhere, e.g. the editor a mouse press kept", () => {
    const { rerender } = render(
      <>
        <input aria-label="editor" />
        <Pair canUndo canRedo={false} />
      </>,
    );
    const editor = screen.getByRole("textbox", { name: "editor" });
    editor.focus();
    // keepFocus: the press does not move focus off the editor.
    fireEvent.mouseDown(button("Undo")!);
    fireEvent.click(button("Undo")!);

    rerender(
      <>
        <input aria-label="editor" />
        <Pair canUndo={false} canRedo />
      </>,
    );

    expect(document.activeElement).toBe(editor);
  });

  it("drops the wait once focus has gone somewhere on purpose", () => {
    const { rerender } = render(
      <>
        <input aria-label="editor" />
        <Pair canUndo canRedo={false} />
      </>,
    );
    button("Undo")!.focus();
    rerender(
      <>
        <input aria-label="editor" />
        <Pair canUndo={false} canRedo={false} />
      </>,
    );
    const editor = screen.getByRole("textbox", { name: "editor" });
    editor.focus();

    rerender(
      <>
        <input aria-label="editor" />
        <Pair canUndo={false} canRedo />
      </>,
    );

    expect(document.activeElement).toBe(editor);
  });
});
