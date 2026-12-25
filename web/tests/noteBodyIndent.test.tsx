import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { render, act } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { RichTextEditor } from "../src/notes/RichTextEditor";
import {
  INDENT_MAX,
  withoutDefaultIndent,
} from "../src/notes/indentExtension";

/*
 * #3164 — Tab in the Notes body indents the caret's line instead of moving
 * focus out of the body.
 *
 * The REAL editor is driven: keys are dispatched on the editor's DOM, which is
 * where ProseMirror listens, and a handled key is one ProseMirror cancelled —
 * the browser's own Tab (focus to the next control) only runs when it is not.
 * jsdom has no layout, so where an indented line is drawn is pinned as the
 * stylesheet's text, and the alignment with list text is a real-browser check.
 */

const text = (s: string) => ({ type: "text", text: s });
const p = (s?: string, indent?: number) => ({
  type: "paragraph",
  ...(indent !== undefined ? { attrs: { indent } } : {}),
  ...(s !== undefined ? { content: [text(s)] } : {}),
});
const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content });

function mount(
  content: string | undefined,
  extra: { indentLines?: boolean; currentLineHint?: string } = {
    indentLines: true,
  },
) {
  const ref: { current: Editor | null } = { current: null };
  const reader: { current: (() => string | null) | null } = { current: null };
  const utils = render(
    <RichTextEditor
      noteId="note-1"
      initialContent={content}
      onUpdate={() => {}}
      contentReaderRef={reader}
      onEditorChange={(e) => {
        ref.current = e;
      }}
      {...extra}
    />,
  );
  const editor = ref.current;
  if (!editor) throw new Error("editor did not mount");
  const body = () => {
    const read = reader.current?.();
    if (!read) throw new Error("no body to read");
    return JSON.parse(read) as { content: Array<Record<string, unknown>> };
  };
  return { ...utils, editor, body };
}

/** Dispatch a keydown on the editor; true when it was handled (cancelled). */
function press(editor: Editor, key: string, init: KeyboardEventInit = {}) {
  let handled = false;
  act(() => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    editor.view.dom.dispatchEvent(event);
    handled = event.defaultPrevented;
  });
  return handled;
}

function caretAt(editor: Editor, pos: number) {
  act(() => {
    editor.commands.setTextSelection(pos);
  });
}

/** Position just inside the n-th (0-based) node of `type`, in document order. */
function insideNth(editor: Editor, type: string, n = 0): number {
  let seen = 0;
  let found = -1;
  editor.state.doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (found >= 0) return false;
    if (node.type.name === type) {
      if (seen === n) {
        found = pos + 1;
        return false;
      }
      seen += 1;
    }
    return true;
  });
  if (found < 0) throw new Error(`no ${type} #${n}`);
  return found;
}

/** The `indent` of each top-level block, in order. */
function indents(editor: Editor): unknown[] {
  const out: unknown[] = [];
  editor.state.doc.forEach((node) => out.push(node.attrs.indent));
  return out;
}

describe("Note body — Tab indents the line (#3164)", () => {
  it("raises the caret's paragraph one step and keeps the key in the body", () => {
    const { editor } = mount(doc(p("alpha"), p("beta")));
    // Mid-line: the whole line moves, wherever the caret is.
    caretAt(editor, insideNth(editor, "paragraph", 1) + 2);

    expect(press(editor, "Tab")).toBe(true);
    expect(indents(editor)).toEqual([0, 1]);
    expect(editor.state.doc.child(1).textContent).toBe("beta");

    expect(press(editor, "Tab")).toBe(true);
    expect(indents(editor)).toEqual([0, 2]);
  });

  it("draws the step as data-indent on the line", () => {
    const { editor, container } = mount(doc(p("alpha")));
    caretAt(editor, 2);
    press(editor, "Tab");
    // Queried each time: a changed attribute redraws the line's element.
    const line = () => container.querySelector(".ProseMirror > p");
    expect(line()?.getAttribute("data-indent")).toBe("1");

    press(editor, "Tab", { shiftKey: true });
    expect(line()?.hasAttribute("data-indent")).toBe(false);
  });

  it("indents a heading the same way", () => {
    const { editor } = mount(
      doc({ type: "heading", attrs: { level: 2 }, content: [text("Title")] }),
    );
    caretAt(editor, 2);
    expect(press(editor, "Tab")).toBe(true);
    expect(editor.state.doc.child(0).attrs).toMatchObject({
      level: 2,
      indent: 1,
    });
  });

  it("indents every line a selection touches", () => {
    const { editor } = mount(doc(p("alpha"), p("beta"), p("gamma")));
    act(() => {
      editor.commands.setTextSelection({
        from: insideNth(editor, "paragraph", 0) + 1,
        to: insideNth(editor, "paragraph", 1) + 1,
      });
    });
    expect(press(editor, "Tab")).toBe(true);
    expect(indents(editor)).toEqual([1, 1, 0]);
  });

  it(`stops at ${INDENT_MAX} steps and still keeps the key`, () => {
    const { editor } = mount(doc(p("alpha")));
    caretAt(editor, 2);
    for (let i = 0; i < INDENT_MAX + 2; i++) {
      expect(press(editor, "Tab")).toBe(true);
    }
    expect(indents(editor)).toEqual([INDENT_MAX]);
  });

  it("treats a stored step past the cap as the cap", () => {
    const { editor, container } = mount(doc(p("alpha", 9)));
    expect(
      container.querySelector(".ProseMirror > p")?.getAttribute("data-indent"),
    ).toBe(String(INDENT_MAX));
    caretAt(editor, 2);
    press(editor, "Tab", { shiftKey: true });
    expect(indents(editor)).toEqual([INDENT_MAX - 1]);
  });

  it("lowers one step with Shift+Tab, and stays at none", () => {
    const { editor } = mount(doc(p("alpha", 2)));
    caretAt(editor, 3);

    expect(press(editor, "Tab", { shiftKey: true })).toBe(true);
    expect(indents(editor)).toEqual([1]);
    expect(press(editor, "Tab", { shiftKey: true })).toBe(true);
    expect(indents(editor)).toEqual([0]);
    // At none the key is still the body's, so focus does not jump backwards.
    expect(press(editor, "Tab", { shiftKey: true })).toBe(true);
    expect(indents(editor)).toEqual([0]);
  });

  it("lowers one step with Backspace at the start of the line, text untouched", () => {
    const { editor } = mount(doc(p("alpha"), p("beta", 2)));
    const start = insideNth(editor, "paragraph", 1);
    caretAt(editor, start);

    expect(press(editor, "Backspace")).toBe(true);
    expect(indents(editor)).toEqual([0, 1]);
    expect(press(editor, "Backspace")).toBe(true);
    expect(indents(editor)).toEqual([0, 0]);
    expect(editor.state.doc.childCount).toBe(2);
    expect(editor.state.doc.child(1).textContent).toBe("beta");

    // With no step left, Backspace is the ordinary one again: it joins the
    // line onto the one above.
    press(editor, "Backspace");
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.child(0).textContent).toBe("alphabeta");
  });

  it("leaves Backspace inside the text alone", () => {
    const { editor } = mount(doc(p("beta", 2)));
    caretAt(editor, 3);
    press(editor, "Backspace");
    expect(indents(editor)).toEqual([2]);
  });

  it("does nothing while an IME composition is open", () => {
    const { editor } = mount(doc(p("alpha", 1)));
    caretAt(editor, 2);
    expect(press(editor, "Tab", { isComposing: true })).toBe(false);
    expect(press(editor, "Tab", { shiftKey: true, isComposing: true })).toBe(
      false,
    );
    expect(press(editor, "Backspace", { isComposing: true })).toBe(false);
    expect(indents(editor)).toEqual([1]);
  });

  it("leaves Tab with a modifier alone", () => {
    const { editor } = mount(doc(p("alpha")));
    caretAt(editor, 2);
    expect(press(editor, "Tab", { ctrlKey: true })).toBe(false);
    expect(press(editor, "Tab", { altKey: true })).toBe(false);
    expect(indents(editor)).toEqual([0]);
  });
});

describe("Note body — lists and tables keep their Tab (#3164)", () => {
  const items = (type: string, item: string, ...labels: string[]) => ({
    type,
    content: labels.map((label) => ({
      type: item,
      ...(item === "taskItem" ? { attrs: { checked: false } } : {}),
      content: [p(label)],
    })),
  });

  it.each([
    ["bulletList", "listItem"],
    ["orderedList", "listItem"],
    ["taskList", "taskItem"],
  ])("nests a %s item one level deeper, and Shift+Tab lifts it", (list, item) => {
    const { editor } = mount(doc(items(list, item, "one", "two")));
    caretAt(editor, insideNth(editor, "paragraph", 1) + 1);

    expect(press(editor, "Tab")).toBe(true);
    const outer = editor.state.doc.child(0);
    expect(outer.type.name).toBe(list);
    expect(outer.childCount).toBe(1);
    // "two" now sits in a list inside "one"'s item.
    const nested = outer.child(0).child(1);
    expect(nested.type.name).toBe(list);
    expect(nested.textContent).toBe("two");
    // The paragraph inside the item took no step of its own.
    let stepped = false;
    editor.state.doc.descendants((node) => {
      if (node.type.name === "paragraph" && node.attrs.indent !== 0) {
        stepped = true;
      }
    });
    expect(stepped).toBe(false);

    expect(press(editor, "Tab", { shiftKey: true })).toBe(true);
    expect(editor.state.doc.child(0).childCount).toBe(2);
  });

  it("moves to the next cell in a table, and Shift+Tab back", () => {
    const cell = (type: string, label: string) => ({
      type,
      content: [p(label)],
    });
    const { editor } = mount(
      doc({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [cell("tableHeader", "a"), cell("tableHeader", "b")],
          },
          {
            type: "tableRow",
            content: [cell("tableCell", "c"), cell("tableCell", "d")],
          },
        ],
      }),
    );
    caretAt(editor, insideNth(editor, "paragraph", 0) + 1);
    const cellText = () => editor.state.selection.$from.parent.textContent;
    expect(cellText()).toBe("a");

    expect(press(editor, "Tab")).toBe(true);
    expect(cellText()).toBe("b");
    expect(press(editor, "Tab", { shiftKey: true })).toBe(true);
    expect(cellText()).toBe("a");

    let stepped = false;
    editor.state.doc.descendants((node) => {
      if (node.type.name === "paragraph" && node.attrs.indent !== 0) {
        stepped = true;
      }
    });
    expect(stepped).toBe(false);
  });
});

describe("Note body — the step survives a save and a reopen (#3164)", () => {
  it("keeps the step through the saved JSON, and leaves unindented lines as they were", () => {
    const first = mount(doc(p("alpha"), p("beta")));
    caretAt(first.editor, insideNth(first.editor, "paragraph", 1));
    press(first.editor, "Tab");
    press(first.editor, "Tab");

    const saved = first.body();
    // An unindented line is saved without attrs, exactly as before #3164.
    expect(saved.content[0]).toEqual(p("alpha"));
    expect(saved.content[1]).toEqual(p("beta", 2));
    first.unmount();

    const reopened = mount(JSON.stringify(saved));
    expect(indents(reopened.editor)).toEqual([0, 2]);
    expect(
      reopened.container
        .querySelectorAll(".ProseMirror > p")[1]
        ?.getAttribute("data-indent"),
    ).toBe("2");
  });

  it("round-trips through getJSON and setContent", () => {
    const { editor } = mount(doc(p("alpha", 3)));
    const json = editor.getJSON();
    act(() => {
      editor.commands.setContent(p("other"));
    });
    expect(indents(editor)).toEqual([0]);
    act(() => {
      editor.commands.setContent(json);
    });
    expect(indents(editor)).toEqual([3]);
  });

  it("drops only the default step from the saved JSON", () => {
    expect(
      withoutDefaultIndent({
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 1, indent: 0 }, content: [] },
          { type: "paragraph", attrs: { indent: 0 } },
          { type: "paragraph", attrs: { indent: 4 } },
          {
            type: "bulletList",
            content: [
              {
                type: "listItem",
                content: [{ type: "paragraph", attrs: { indent: 0 } }],
              },
            ],
          },
        ],
      }),
    ).toEqual({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [] },
        { type: "paragraph" },
        { type: "paragraph", attrs: { indent: 4 } },
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [{ type: "paragraph" }] },
          ],
        },
      ],
    });
  });
});

describe("Note body — the line hint on an indented line (#3164 with #3169)", () => {
  it("puts the hint on the indented empty line the caret is on", () => {
    const hint = "/ to insert a block";
    const { editor, container } = mount(doc(p("alpha"), p(undefined, 2)), {
      indentLines: true,
      currentLineHint: hint,
    });
    caretAt(editor, insideNth(editor, "paragraph", 1));
    const line = container.querySelectorAll(".ProseMirror > p")[1];
    expect(line?.getAttribute("data-indent")).toBe("2");
    expect(line?.getAttribute("data-placeholder")).toBe(hint);
  });
});

describe("Other bodies keep the Tab they had (#3164)", () => {
  it("does not take Tab, and has no indent in its schema", () => {
    const { editor } = mount(doc(p("alpha")), {});
    caretAt(editor, 2);
    expect(press(editor, "Tab")).toBe(false);
    expect(editor.schema.nodes.paragraph.spec.attrs?.indent).toBeUndefined();
    expect(editor.state.doc.child(0).attrs.indent).toBeUndefined();
  });
});

/*
 * jsdom has no layout, so the stylesheet is read as text: one step is the
 * list indent (the same custom property), drawn as a margin so the caret-line
 * hint, laid over its paragraph from the padding box, moves with the text.
 */
describe("Note body — how an indented line is drawn (#3164)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const indexCss = readFileSync(resolve(here, "../src/index.css"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");

  /** The declarations of the rule whose selector list ends in `lastSelector`. */
  function rule(lastSelector: string): string {
    const at = indexCss.indexOf(`${lastSelector} {`);
    expect(at, lastSelector).toBeGreaterThanOrEqual(0);
    return indexCss.slice(at, indexCss.indexOf("}", at));
  }

  it("takes one step from the list indent", () => {
    // The step is derived from the todo row (#3163), so a literal length here
    // would let the two drift apart again.
    expect(rule(".note-editor .ProseMirror")).toMatch(
      /--note-indent-step:\s*calc\(\s*var\(--note-task-inset\)/,
    );
    expect(rule(".note-editor .ProseMirror ol")).toContain(
      "padding-left: var(--note-indent-step)",
    );
  });

  it.each(Array.from({ length: INDENT_MAX }, (_, i) => i + 1))(
    "draws step %i as a margin of that many steps",
    (step) => {
      const body = rule(`.note-editor .ProseMirror [data-indent="${step}"]`);
      expect(body).toContain(
        `margin-inline-start: calc(var(--note-indent-step) * ${step})`,
      );
      expect(body).not.toContain("padding");
    },
  );

  it("has no step past the cap", () => {
    expect(indexCss).not.toContain(`[data-indent="${INDENT_MAX + 1}"]`);
  });
});
