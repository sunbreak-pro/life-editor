import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import type { Editor, JSONContent } from "@tiptap/core";
import { undoNoScroll } from "@tiptap/pm/history";
import { Modal } from "@life-editor/shared";
import { RichTextEditor } from "../src/notes/RichTextEditor";
import { replaceDocument } from "../src/notes/replaceDocument";

/*
 * #3148 — the box a callout's emoji opens, through the real RichTextEditor:
 * what it offers, which callout it writes to while the document changes under
 * it, and what closes it. What each edit does to the document is pinned in
 * calloutEdits.test.ts.
 *
 * jsdom has no layout, so where the box stands beside the emoji is a browser's
 * to say. Which of the box and the panel of every emoji is on top is read off
 * their z-index classes.
 */

const SAVE_DELAY_MS = 800;
const OPEN = "Choose the callout's emoji and colour";

const p = (text = ""): JSONContent =>
  text === ""
    ? { type: "paragraph" }
    : { type: "paragraph", content: [{ type: "text", text }] };
const callout = (
  attrs: Record<string, unknown>,
  ...content: JSONContent[]
): JSONContent => ({
  type: "callout",
  attrs: {
    iconName: "Lightbulb",
    color: "default",
    emoji: "💡",
    showIcon: true,
    ...attrs,
  },
  content,
});
const docOf = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content,
});

interface BodyProps {
  noteId?: string;
  editable?: boolean;
  onUpdate?: (json: string) => void;
}

function mountBody(
  content: JSONContent,
  first: BodyProps = {},
  frame: (body: React.ReactElement) => React.ReactElement = (body) => body,
) {
  const held: { editor: Editor | null } = { editor: null };
  const ui = ({
    noteId = "note-1",
    editable = true,
    onUpdate = () => {},
  }: BodyProps) =>
    frame(
      <RichTextEditor
        noteId={noteId}
        initialContent={JSON.stringify(content)}
        onUpdate={onUpdate}
        editable={editable}
        onEditorChange={(editor) => {
          held.editor = editor;
        }}
      />,
    );
  const view = render(ui(first));
  return {
    ...view,
    editor: () => {
      if (!held.editor) throw new Error("no editor");
      return held.editor;
    },
    change: (props: BodyProps) => view.rerender(ui(props)),
  };
}

/**
 * A mouse press the way the browser sends one. A `pointerdown` that was
 * prevented calls off the `mousedown` and the `mouseup`, and not the `click`.
 */
function press(target: Element) {
  if (!fireEvent.pointerDown(target)) {
    fireEvent.pointerUp(target);
    fireEvent.click(target);
    return;
  }
  if (fireEvent.mouseDown(target) && target instanceof HTMLElement) {
    // What the press does to the focus unless it is prevented.
    act(() => {
      const taker = target.closest<HTMLElement>("button, input, [tabindex]");
      if (taker) taker.focus();
      else (document.activeElement as HTMLElement | null)?.blur();
    });
  }
  fireEvent.pointerUp(target);
  fireEvent.mouseUp(target);
  fireEvent.click(target);
}

/** The focus goes back a frame after the box closes. */
const nextFrame = () =>
  act(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => done());
      }),
  );

const openBox = (nth = 0) =>
  press(screen.getAllByRole("button", { name: OPEN })[nth]);
const box = () => screen.getByRole("dialog", { name: "Callout" });
const noBox = () =>
  expect(screen.queryByRole("dialog", { name: "Callout" })).toBeNull();
const inBox = (name: string) => within(box()).getByRole("button", { name });
const panel = () => screen.queryByRole("dialog", { name: "Emoji" });
const escape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

/** Without the scroll to the caret, which needs a layout. */
const undo = (editor: Editor) =>
  act(() => void undoNoScroll(editor.state, editor.view.dispatch));

const attrsOf = (editor: Editor) =>
  (editor.getJSON().content ?? [])
    .filter((node) => node.type === "callout")
    .map((node) => [node.attrs?.emoji, node.attrs?.color]);

/** jsdom has no matchMedia, and useMediaQuery falls back to wide without it. */
function setNarrow() {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, "matchMedia");
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("the box a callout's emoji opens (#3148)", () => {
  it("offers the emoji, the colours and the two ways out, in that order", () => {
    mountBody(docOf(callout({ color: "green" }, p("a")), p("b")));
    openBox();
    expect(
      within(box())
        .getAllByRole("button")
        .map(
          (button) => button.getAttribute("aria-label") ?? button.textContent,
        ),
    ).toEqual([
      ..."💡|✅|📌|⚠️|❗|📝|🔥|⭐|🎯|💬|📎|🗓️|❄️|🏠".split("|"),
      "Show more",
      "No emoji",
      "Grey",
      "Blue",
      "Green",
      "Yellow",
      "Red",
      "Purple",
      "Remove the box only",
      "Delete with its contents",
    ]);
    const inUse = within(box())
      .getAllByRole("button", { pressed: true })
      .map((button) => button.getAttribute("aria-label"));
    expect(inUse).toEqual(["💡", "Green"]);
  });

  it("takes the focus without writing anything, and moves no caret", () => {
    const { editor } = mountBody(docOf(callout({}, p("a")), p("b")));
    const before = editor().getJSON();
    const { selection } = editor().state;
    openBox();
    expect(box().contains(document.activeElement)).toBe(true);
    expect(editor().getJSON()).toEqual(before);
    expect(editor().state.selection.eq(selection)).toBe(true);
  });

  it("paints every circle in a colour of its own", () => {
    mountBody(docOf(callout({}, p("a")), p("b")));
    openBox();
    const paints = ["Grey", "Blue", "Green", "Yellow", "Red", "Purple"].map(
      (name) =>
        inBox(name).querySelector<HTMLElement>("[data-swatch-dot]")?.style
          .backgroundColor,
    );
    expect(paints).toEqual([
      // Not --color-text-primary, which is a black or a white circle.
      "var(--color-text-tertiary)",
      "var(--color-info)",
      "var(--color-success)",
      "var(--color-warning)",
      "var(--color-danger)",
      "var(--color-lumen-callout-purple)",
    ]);
  });

  it("leaves no colour chosen for one it does not know", () => {
    const { editor } = mountBody(
      docOf(callout({ color: "chartreuse", emoji: null }, p("a")), p("b")),
    );
    openBox();
    expect(
      within(box())
        .getAllByRole("button", { pressed: true })
        .map((button) => button.textContent),
    ).toEqual(["No emoji"]);
    press(inBox("Grey"));
    expect(attrsOf(editor())).toEqual([[null, "default"]]);
  });
});

describe("the rows of the box (#3148)", () => {
  // jsdom reads no stylesheet. This is the selector tokens.css centres by.
  it.each(["Show more", "Remove the box only", "Delete with its contents"])(
    "%s is not taken for an icon-only button",
    (name) => {
      mountBody(docOf(callout({}, p("a"))));
      openBox();
      const icon = inBox(name).querySelector("svg.lucide");
      expect(icon?.matches(":only-child")).toBe(false);
    },
  );
});

describe("what is picked in it (#3148)", () => {
  it("is kept by a save, and the box stays open for the next pick", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const first = mountBody(docOf(callout({}, p("a")), p("b")), { onUpdate });
    openBox();
    press(inBox("🔥"));
    press(inBox("Purple"));
    expect(inBox("🔥").getAttribute("aria-pressed")).toBe("true");
    expect(inBox("💡").getAttribute("aria-pressed")).toBe("false");
    expect(inBox("Purple").getAttribute("aria-pressed")).toBe("true");

    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(onUpdate.mock.calls[0][0] as string);
    first.unmount();
    const { editor, container } = mountBody(saved as JSONContent);
    expect(attrsOf(editor())).toEqual([["🔥", "purple"]]);
    expect(
      container.querySelector(".note-callout")?.getAttribute("data-color"),
    ).toBe("purple");
    expect(screen.getByRole("button", { name: OPEN }).textContent).toBe("🔥");
  });

  it("is one Undo per pick", () => {
    const { editor } = mountBody(docOf(callout({}, p("a")), p("b")));
    openBox();
    press(inBox("🔥"));
    press(inBox("Red"));
    undo(editor());
    expect(attrsOf(editor())).toEqual([["🔥", "default"]]);
    // The box follows the document, not the last press.
    expect(inBox("Grey").getAttribute("aria-pressed")).toBe("true");
    undo(editor());
    expect(attrsOf(editor())).toEqual([["💡", "default"]]);
  });

  it("can be no emoji, and an emoji again", () => {
    const { editor } = mountBody(docOf(callout({}, p("a")), p("b")));
    openBox();
    press(inBox("No emoji"));
    expect(attrsOf(editor())).toEqual([[null, "default"]]);
    expect(screen.getByRole("button", { name: OPEN }).textContent).toBe("＋");
    press(inBox("✅"));
    expect(attrsOf(editor())).toEqual([["✅", "default"]]);
  });

  it("takes only the box away, in one Undo", async () => {
    const before = docOf(p("x"), callout({}, p("a"), p("c")), p("b"));
    const { editor } = mountBody(before);
    openBox();
    press(inBox("Remove the box only"));
    expect(editor().getText({ blockSeparator: "|" })).toBe("x|a|c|b");
    expect(attrsOf(editor())).toEqual([]);
    noBox();
    await nextFrame();
    expect(document.activeElement).toBe(editor().view.dom);
    undo(editor());
    expect(editor().getJSON().content?.[1]).toMatchObject(before.content![1]);
  });

  it("takes it away with its contents, in one Undo", async () => {
    // The last block of the body: TipTap appends an empty line in its place,
    // as a second transaction.
    const before = docOf(p("x"), callout({}, p("a"), p("c")));
    const { editor } = mountBody(before);
    openBox();
    press(inBox("Delete with its contents"));
    expect(editor().getText({ blockSeparator: "|" })).not.toMatch(/a|c/);
    expect(attrsOf(editor())).toEqual([]);
    noBox();
    await nextFrame();
    expect(document.activeElement).toBe(editor().view.dom);
    undo(editor());
    expect(editor().getJSON().content?.[1]).toMatchObject(before.content![1]);
  });
});

describe("the panel of every emoji, opened from the box (#3148)", () => {
  function openPanel(content = docOf(callout({}, p("a")), p("b"))) {
    const view = mountBody(content);
    openBox();
    press(inBox("Show more"));
    const dialog = panel();
    if (!dialog) throw new Error("no panel");
    return { ...view, dialog };
  }

  it("offers emoji only, in words that fit a callout", () => {
    const { dialog } = openPanel();
    expect(within(dialog).queryByRole("tab")).toBeNull();
    expect(within(dialog).queryByText(/icon/i)).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Close the emoji list" }),
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "No emoji" }),
    ).toBeTruthy();
  });

  it("writes the pick, and a press in it does not close the box", () => {
    const { editor, dialog } = openPanel();
    press(within(dialog).getAllByRole("option", { name: "🎉" })[0]);
    expect(attrsOf(editor())).toEqual([["🎉", "default"]]);
    expect(panel()).toBeNull();
    press(inBox("Blue"));
    expect(attrsOf(editor())).toEqual([["🎉", "blue"]]);
  });

  it("closes alone on a press beside it", () => {
    const { dialog } = openPanel();
    const backdrop = dialog.parentElement;
    if (!backdrop) throw new Error("no backdrop");
    press(backdrop);
    expect(panel()).toBeNull();
    expect(box()).toBeTruthy();
  });

  it("is drawn over the box", () => {
    const { dialog } = openPanel();
    const layer = (el: Element | null): number =>
      Number(/(?:^|\s)z-(\d+)/.exec(el?.className ?? "")?.[1]);
    expect(layer(box())).toBeLessThan(layer(dialog.parentElement));
  });

  it("gives up one Escape at a time", async () => {
    const { editor } = openPanel();
    escape();
    expect(panel()).toBeNull();
    expect(box()).toBeTruthy();
    escape();
    noBox();
    await nextFrame();
    expect(document.activeElement).toBe(editor().view.dom);
  });

  it("goes with the callout it was opened for", () => {
    const { editor } = openPanel();
    act(() => void editor().commands.setContent(docOf(p("new"))));
    expect(panel()).toBeNull();
    noBox();
  });
});

describe("a document that changes while the box is open (#3148)", () => {
  const A = callout({ emoji: "✅" }, p("a"));
  const B = callout({ emoji: "📌" }, p("b"));

  it("writes to the same callout after others went in above it", () => {
    const { editor } = mountBody(docOf(A, B, p("after")));
    openBox();
    act(() => {
      // Same size, so it now starts where the pressed one did.
      editor().commands.insertContentAt(0, callout({ emoji: "💬" }, p("n")));
      editor().commands.insertContentAt(0, p("line"));
    });
    press(inBox("🔥"));
    press(inBox("Red"));
    expect(attrsOf(editor())).toEqual([
      ["💬", "default"],
      ["🔥", "red"],
      ["📌", "default"],
    ]);
  });

  it("closes without writing when the callout goes and another takes its place", () => {
    const { editor } = mountBody(docOf(A, B, p("after")));
    openBox();
    const blue = inBox("Blue");
    act(() => {
      replaceDocument(editor(), JSON.stringify(docOf(B, p("after"))));
      // A press that was already under way, before the box is off the screen.
      fireEvent.click(blue);
    });
    noBox();
    expect(attrsOf(editor())).toEqual([["📌", "default"]]);
  });

  it("closes when another device's version replaces the callout", () => {
    const { editor } = mountBody(docOf(A, B, p("after")));
    openBox();
    const theirs = callout({ emoji: "🎯", color: "red" }, p("theirs"));
    act(() => {
      replaceDocument(editor(), JSON.stringify(docOf(theirs, B, p("after"))));
    });
    noBox();
    expect(attrsOf(editor())[0]).toEqual(["🎯", "red"]);
  });

  it("stays open when only its neighbours change", () => {
    const { editor } = mountBody(docOf(p("x"), A, B, p("after")));
    openBox();
    act(() => {
      replaceDocument(
        editor(),
        JSON.stringify(docOf(p("longer"), A, B, p("after"))),
      );
    });
    press(inBox("Green"));
    expect(attrsOf(editor())).toEqual([
      ["✅", "green"],
      ["📌", "default"],
    ]);
  });
});

describe("what closes the box (#3148)", () => {
  const TWO = docOf(
    callout({ emoji: "✅" }, p("a")),
    callout({ emoji: "📌" }, p("b")),
    p("after"),
  );

  it("is Escape or a press outside, and the focus goes back to the text", async () => {
    const { editor } = mountBody(TWO);
    for (const close of [escape, () => press(document.body)]) {
      openBox();
      close();
      noBox();
      await nextFrame();
      expect(document.activeElement).toBe(editor().view.dom);
      act(() => editor().view.dom.blur());
    }
  });

  it("leaves the focus where the press outside put it", async () => {
    mountBody(TWO, {}, (body) => (
      <>
        <button type="button">Elsewhere</button>
        {body}
      </>
    ));
    openBox();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    press(elsewhere);
    noBox();
    await nextFrame();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("is a second press on the same emoji, and another's opens its own", () => {
    const { editor } = mountBody(TWO);
    openBox();
    openBox();
    noBox();
    openBox(0);
    openBox(1);
    expect(inBox("📌").getAttribute("aria-pressed")).toBe("true");
    press(inBox("Blue"));
    expect(attrsOf(editor())).toEqual([
      ["✅", "default"],
      ["📌", "blue"],
    ]);
  });

  it("starts afresh when the keyboard goes straight to another callout", () => {
    const { editor } = mountBody(TWO);
    openBox(0);
    // A keyboard's click: no press outside comes before it.
    fireEvent.click(screen.getAllByRole("button", { name: OPEN })[1]);
    fireEvent.click(inBox("Blue"));
    expect(attrsOf(editor())).toEqual([
      ["✅", "default"],
      ["📌", "blue"],
    ]);
  });

  it("is a lock, which also takes the button away", () => {
    const { change } = mountBody(TWO);
    openBox();
    change({ editable: false });
    noBox();
    expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
    change({ editable: true });
    noBox();
  });

  it("is another note", () => {
    const { change } = mountBody(TWO);
    openBox();
    change({ noteId: "note-2" });
    noBox();
    change({ noteId: "note-1" });
    noBox();
  });
});

describe("a body inside a dialog (#3148)", () => {
  it("keeps the dialog open on the box's Escape, and the box inside it", () => {
    const onClose = vi.fn();
    mountBody(docOf(callout({}, p("a")), p("b")), {}, (body) => (
      <Modal open onClose={onClose} title="Template">
        {body}
      </Modal>
    ));
    openBox();
    // Inside, or the dialog would cover it and its Tab trap would refuse it.
    expect(
      screen.getByRole("dialog", { name: "Template" }).contains(box()),
    ).toBe(true);
    press(inBox("Red"));
    expect(box()).toBeTruthy();
    escape();
    noBox();
    expect(onClose).not.toHaveBeenCalled();
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes only the box on a press beside the dialog", () => {
    const onClose = vi.fn();
    mountBody(docOf(callout({}, p("a"))), {}, (body) => (
      <Modal open onClose={onClose} title="Template">
        {body}
      </Modal>
    ));
    const backdrop = screen.getByRole("dialog", { name: "Template" })
      .parentElement as HTMLElement;
    openBox();
    press(backdrop);
    noBox();
    expect(onClose).not.toHaveBeenCalled();
    // With no box open the press is the dialog's again.
    press(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("the box on a phone (#3148)", () => {
  it("is a sheet that stays open after a pick", () => {
    setNarrow();
    const { editor } = mountBody(docOf(callout({}, p("a")), p("b")));
    openBox();
    expect(box().getAttribute("aria-modal")).toBe("true");
    expect(within(box()).getByRole("heading").textContent).toBe("Callout");
    press(inBox("🏠"));
    press(inBox("Yellow"));
    expect(attrsOf(editor())).toEqual([["🏠", "yellow"]]);

    press(inBox("Show more"));
    const sheet = panel();
    if (!sheet) throw new Error("no panel");
    press(within(sheet).getAllByRole("option", { name: "🎉" })[0]);
    expect(panel()).toBeNull();
    expect(attrsOf(editor())).toEqual([["🎉", "yellow"]]);

    press(inBox("Show more"));
    escape();
    expect(panel()).toBeNull();
    press(inBox("Close the callout's settings"));
    noBox();
  });

  it("goes back to the text when it closes", async () => {
    setNarrow();
    const { editor } = mountBody(docOf(callout({}, p("a")), p("b")));
    openBox();
    escape();
    noBox();
    await nextFrame();
    expect(document.activeElement).toBe(editor().view.dom);
  });
});
