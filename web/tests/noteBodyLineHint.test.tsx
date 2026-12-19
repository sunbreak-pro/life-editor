import { describe, it, expect } from "vitest";
import { render, act } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { RichTextEditor } from "../src/notes/RichTextEditor";

/*
 * #3169 — the Notes body's input hint sits on the empty line the caret is on,
 * not in a fixed line under the body.
 *
 * The REAL editor is driven (no stub): the hint is a Placeholder decoration,
 * so what is pinned here is which paragraph carries `data-placeholder` as the
 * selection moves. Where it is drawn is index.css's business, and jsdom has no
 * layout to check that with. The selection is moved with setTextSelection, a
 * plain transaction, rather than a click — jsdom cannot map a click to a
 * document position (#475).
 */

const HINT = "/ to insert a block, [[ to link, select text to format";

const text = (s: string) => ({ type: "text", text: s });
const p = (s?: string) =>
  s === undefined
    ? { type: "paragraph" }
    : { type: "paragraph", content: [text(s)] };
const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content });

function mount(
  content: string | undefined,
  extra: { currentLineHint?: string; placeholder?: string; editable?: boolean },
) {
  const ref: { current: Editor | null } = { current: null };
  const utils = render(
    <RichTextEditor
      noteId="note-1"
      initialContent={content}
      onUpdate={() => {}}
      onEditorChange={(e) => {
        ref.current = e;
      }}
      {...extra}
    />,
  );
  const editor = ref.current;
  if (!editor) throw new Error("editor did not mount");
  return { ...utils, editor };
}

/** Put the caret in the first empty paragraph whose parent passes `inParent`. */
function caretIntoEmptyParagraph(
  editor: Editor,
  inParent: (parent: ProseMirrorNode | null) => boolean,
) {
  let target = -1;
  editor.state.doc.descendants((node, pos, parent) => {
    if (target >= 0) return false;
    if (
      node.type.name === "paragraph" &&
      node.content.size === 0 &&
      inParent(parent)
    ) {
      target = pos + 1;
      return false;
    }
    return true;
  });
  if (target < 0) throw new Error("no empty paragraph there");
  act(() => {
    editor.commands.setTextSelection(target);
  });
}

function caretAt(editor: Editor, pos: number) {
  act(() => {
    editor.commands.setTextSelection(pos);
  });
}

/** Every element that would draw a hint, with the text it would draw. */
function drawn(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>(".ProseMirror [data-placeholder]"),
  )
    .filter((el) => el.getAttribute("data-placeholder") !== "")
    .map((el) => ({
      tag: el.tagName.toLowerCase(),
      text: el.textContent,
      hint: el.getAttribute("data-placeholder"),
    }));
}

describe("RichTextEditor — the current-line hint (#3169)", () => {
  it("marks the body so the hint's own style applies", () => {
    const { container } = mount(undefined, { currentLineHint: HINT });
    expect(
      container
        .querySelector(".note-editor")!
        .classList.contains("note-editor--line-hint"),
    ).toBe(true);
  });

  it("shows it on the first line of an empty body, in place of the placeholder", () => {
    const { container } = mount(undefined, {
      currentLineHint: HINT,
      placeholder: "Write your note…",
    });
    expect(drawn(container)).toEqual([{ tag: "p", text: "", hint: HINT }]);
  });

  it("follows the caret onto an empty paragraph and leaves it again", () => {
    const { container, editor } = mount(doc(p("alpha"), p(), p("beta")), {
      currentLineHint: HINT,
    });

    // The caret starts in "alpha": not empty, so no hint anywhere.
    expect(drawn(container)).toEqual([]);

    caretIntoEmptyParagraph(editor, (parent) => parent?.type.name === "doc");
    const hinted = drawn(container);
    expect(hinted).toEqual([{ tag: "p", text: "", hint: HINT }]);
    const paragraphs = container.querySelectorAll(".ProseMirror > p");
    expect(paragraphs[1].getAttribute("data-placeholder")).toBe(HINT);

    caretAt(editor, 2);
    expect(drawn(container)).toEqual([]);
  });

  it("puts nothing on an empty paragraph the caret is not on", () => {
    const { container } = mount(doc(p("alpha"), p(), p(), p("beta")), {
      currentLineHint: HINT,
    });
    expect(drawn(container)).toEqual([]);
  });

  it("does not show it in an empty list item", () => {
    const { container, editor } = mount(
      doc(p("alpha"), {
        type: "bulletList",
        content: [{ type: "listItem", content: [p()] }],
      }),
      { currentLineHint: HINT },
    );

    caretIntoEmptyParagraph(
      editor,
      (parent) => parent?.type.name === "listItem",
    );
    expect(editor.state.selection.$anchor.parent.type.name).toBe("paragraph");
    expect(editor.state.selection.$anchor.node(-1).type.name).toBe("listItem");
    expect(drawn(container)).toEqual([]);
  });

  it("does not show it in an empty table cell", () => {
    const cell = { type: "tableCell", content: [p()] };
    const { container, editor } = mount(
      doc(p("alpha"), {
        type: "table",
        content: [{ type: "tableRow", content: [cell, cell] }],
      }),
      { currentLineHint: HINT },
    );

    caretIntoEmptyParagraph(
      editor,
      (parent) => parent?.type.name === "tableCell",
    );
    expect(editor.state.selection.$anchor.node(-1).type.name).toBe("tableCell");
    expect(drawn(container)).toEqual([]);
  });

  it("does not show it on an empty heading (paragraphs only)", () => {
    const { container, editor } = mount(
      doc(p("alpha"), { type: "heading", attrs: { level: 2 } }),
      { currentLineHint: HINT },
    );

    // Inside the empty heading: after "alpha"'s paragraph (0..7) it opens at 7.
    caretAt(editor, 8);
    expect(editor.state.selection.$anchor.parent.type.name).toBe("heading");
    expect(drawn(container)).toEqual([]);
  });

  it("does not show it on a locked (read-only) body", () => {
    const { container, editor } = mount(doc(p("alpha"), p()), {
      currentLineHint: HINT,
      editable: false,
    });
    expect(drawn(container)).toEqual([]);

    caretIntoEmptyParagraph(editor, (parent) => parent?.type.name === "doc");
    expect(drawn(container)).toEqual([]);
  });

  it("does not show it on an empty locked body either", () => {
    const { container } = mount(undefined, {
      currentLineHint: HINT,
      editable: false,
    });
    expect(drawn(container)).toEqual([]);
  });
});

/*
 * Daily, the template editor, Briefing and the todo body pass no hint and must
 * keep the empty-doc placeholder they had before #3169.
 */
describe("RichTextEditor — without the hint (every host but Notes)", () => {
  it("keeps the given placeholder on an empty body and no hint class", () => {
    const { container } = mount(undefined, { placeholder: "Today…" });
    expect(drawn(container)).toEqual([{ tag: "p", text: "", hint: "Today…" }]);
    expect(
      container
        .querySelector(".note-editor")!
        .classList.contains("note-editor--line-hint"),
    ).toBe(false);
  });

  it("falls back to the translated note placeholder when given none", () => {
    const { container } = mount(undefined, {});
    expect(drawn(container)).toEqual([
      { tag: "p", text: "", hint: "Write your note…" },
    ]);
  });
});
