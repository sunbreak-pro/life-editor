import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { UndoRedoButtons } from "../src/components";
import { ICON_TAP_NARROW } from "../src/components/styleTokens";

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

describe("UndoRedoButtons on a phone (#3215)", () => {
  it("keeps the two apart there, and at the old 2px on Desktop", () => {
    const { undo } = renderPair(true, true);
    const pair = undo.parentElement;
    expect(pair).toHaveClass("gap-0.5", "max-md:gap-1.5");
    expect(pair).not.toHaveClass("max-md:gap-0");
  });

  it("draws both as the one-line control's square, over the 2rem Desktop box", () => {
    const { undo, redo } = renderPair(true, true);
    for (const btn of [undo, redo]) {
      expect(btn).toHaveClass("size-8", ...ICON_TAP_NARROW.split(" "));
    }
  });
});

/*
 * #3093 — the phone's band draws the pair only while either direction has
 * something to run, and both together: a direction that came and went on its
 * own put Redo under the thumb that had just pressed Undo. A keyboard user
 * whose button leaves or goes dead must not be dropped onto <body>. jsdom
 * moves focus to <body> when the focused node is removed, just as a browser
 * does, so "not on body" here is the real failure being guarded.
 */
function Pair({
  canUndo,
  canRedo,
  hideWhenEmpty = true,
}: {
  canUndo: boolean;
  canRedo: boolean;
  hideWhenEmpty?: boolean;
}) {
  return (
    <UndoRedoButtons
      canUndo={canUndo}
      canRedo={canRedo}
      onUndo={() => {}}
      onRedo={() => {}}
      undoLabel="Undo"
      redoLabel="Redo"
      hideWhenEmpty={hideWhenEmpty}
      className="pair"
    />
  );
}

const button = (name: string) => screen.queryByRole("button", { name });
const group = (container: HTMLElement) =>
  container.querySelector(".pair") as HTMLElement;

describe("UndoRedoButtons hideWhenEmpty (#3093)", () => {
  it("draws neither button while there is no history", () => {
    render(<Pair canUndo={false} canRedo={false} />);
    expect(button("Undo")).toBeNull();
    expect(button("Redo")).toBeNull();
  });

  it.each([
    { canUndo: true, canRedo: false },
    { canUndo: false, canRedo: true },
    { canUndo: true, canRedo: true },
  ])("draws both, in order, with $canUndo / $canRedo", (flags) => {
    const { container } = render(<Pair {...flags} />);
    expect(
      [...group(container).children].map((el) => el.getAttribute("aria-label")),
    ).toEqual(["Undo", "Redo"]);
    expect((button("Undo") as HTMLButtonElement).disabled).toBe(!flags.canUndo);
    expect((button("Redo") as HTMLButtonElement).disabled).toBe(!flags.canRedo);
  });

  it("keeps the same Undo in place when the last step is undone", () => {
    const { rerender } = render(<Pair canUndo canRedo={false} />);
    const undo = button("Undo");

    rerender(<Pair canUndo={false} canRedo />);

    expect(button("Undo")).toBe(undo);
    expect(undo).toBeDisabled();
  });

  it("keeps the disabled pair when the prop is off (the wide header)", () => {
    render(<Pair canUndo={false} canRedo={false} hideWhenEmpty={false} />);
    expect(button("Undo")).toBeDisabled();
    expect(button("Redo")).toBeDisabled();
  });

  it("is not a Tab stop of its own", () => {
    const { container } = render(<Pair canUndo canRedo />);
    expect(group(container).tabIndex).toBe(-1);
  });

  it("parks focus on the group, not on Redo, when the pressed Undo goes dead", () => {
    const { container, rerender } = render(<Pair canUndo canRedo={false} />);
    button("Undo")!.focus();

    rerender(<Pair canUndo={false} canRedo />);

    expect(document.activeElement).toBe(group(container));
  });

  it("leaves focus on Undo while it can still run", () => {
    const { rerender } = render(<Pair canUndo canRedo={false} />);
    button("Undo")!.focus();

    rerender(<Pair canUndo canRedo />);

    expect(document.activeElement).toBe(button("Undo"));
  });

  it("parks focus on the group when the whole pair leaves", () => {
    const { container, rerender } = render(<Pair canUndo canRedo />);
    button("Redo")!.focus();

    rerender(<Pair canUndo={false} canRedo={false} />);

    expect(document.activeElement).toBe(group(container));
  });

  it("does not move focus in the wide header", () => {
    const { rerender } = render(
      <Pair canUndo canRedo={false} hideWhenEmpty={false} />,
    );
    const undo = button("Undo")!;
    undo.focus();

    rerender(<Pair canUndo={false} canRedo hideWhenEmpty={false} />);

    expect(document.activeElement).toBe(undo);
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
        <Pair canUndo={false} canRedo={false} />
      </>,
    );

    expect(document.activeElement).toBe(editor);
  });
});
