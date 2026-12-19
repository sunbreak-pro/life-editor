import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import {
  getTextBetween,
  getTextSerializersFromSchema,
  type JSONContent,
} from "@tiptap/core";
import { RichTextEditor } from "../src/notes/RichTextEditor";

/*
 * #3147 — a copy from the note body keeps its list markers in the plain-text
 * half of the clipboard, the half Notepad and other text-only targets read.
 *
 * Driven through the real RichTextEditor, so the `editorProps` wiring is what
 * is under test and not only the conversion. Copy is ProseMirror's own
 * `serializeForClipboard` on the selection, which is exactly what the copy
 * handler calls; no layout is involved, so jsdom is enough.
 */

const p = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const li = (text: string, ...nested: JSONContent[]): JSONContent => ({
  type: "listItem",
  content: [p(text), ...nested],
});
const ol = (start: number, ...items: JSONContent[]): JSONContent => ({
  type: "orderedList",
  attrs: { start, type: null },
  content: items,
});
const ul = (...items: JSONContent[]): JSONContent => ({
  type: "bulletList",
  content: items,
});
const todo = (checked: boolean, text: string): JSONContent => ({
  type: "taskItem",
  attrs: { checked },
  content: [p(text)],
});
const tasks = (...items: JSONContent[]): JSONContent => ({
  type: "taskList",
  content: items,
});
const doc = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content,
});

/*
 * A body that ends in a list gets an empty paragraph after it from StarterKit's
 * trailing node, and the walk writes that as a trailing "\n\n" exactly as
 * TipTap's did. Ending each body on a line of text keeps these about lists.
 */
const body = (...content: JSONContent[]): JSONContent =>
  doc(...content, p("end"));

/** The body the Issue was reported against, measured on main at f3086418. */
const REPORTED = doc(
  p("before"),
  ol(1, li("one"), li("two", ul(li("inner")))),
  tasks(todo(true, "done")),
  p("after"),
);

async function mount(content: JSONContent): Promise<Editor> {
  const { container } = render(
    <RichTextEditor
      noteId="note-1"
      initialContent={JSON.stringify(content)}
      onUpdate={() => {}}
    />,
  );
  let editor: Editor | undefined;
  await waitFor(() => {
    const dom = container.querySelector(".tiptap") as
      | (HTMLElement & { editor?: Editor })
      | null;
    editor = dom?.editor;
    expect(editor).toBeTruthy();
  });
  return editor as Editor;
}

/** Where `text` starts, plus `offset` characters into it. */
function posOf(editor: Editor, text: string, offset = 0): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text === text) found = pos;
    return found < 0;
  });
  if (found < 0) throw new Error(`no text node "${text}"`);
  return found + offset;
}

function copy(editor: Editor): { text: string; html: string } {
  const { dom, text } = editor.view.serializeForClipboard(
    editor.state.selection.content(),
  );
  return { text, html: dom.innerHTML };
}

function copyAll(editor: Editor): { text: string; html: string } {
  editor.commands.selectAll();
  return copy(editor);
}

function copyRange(editor: Editor, from: number, to: number): string {
  editor.commands.setTextSelection({ from, to });
  return copy(editor).text;
}

afterEach(() => {
  cleanup();
});

describe("plain-text copy keeps list markers (#3147)", () => {
  it("writes the reported body exactly as the Issue specifies", async () => {
    const editor = await mount(REPORTED);

    expect(copyAll(editor).text).toBe(
      "before\n\n1. one\n2. two\n   - inner\n\n- [x] done\n\nafter",
    );
  });

  it("writes an unchecked todo with an empty box", async () => {
    const editor = await mount(
      body(tasks(todo(false, "open"), todo(true, "closed"))),
    );

    expect(copyAll(editor).text).toBe("- [ ] open\n- [x] closed\n\nend");
  });

  it("numbers from the item the selection starts in", async () => {
    const editor = await mount(
      doc(ol(1, li("alpha"), li("bravo"), li("charlie"), li("delta"))),
    );

    expect(
      copyRange(editor, posOf(editor, "charlie"), posOf(editor, "delta", 5)),
    ).toBe("3. charlie\n4. delta");
  });

  it("follows a start other than 1", async () => {
    const editor = await mount(body(ol(5, li("alpha"), li("bravo"))));

    expect(copyAll(editor).text).toBe("5. alpha\n6. bravo\n\nend");
    expect(
      copyRange(editor, posOf(editor, "alpha", 5), posOf(editor, "bravo", 5)),
    ).toBe("6. bravo");
  });

  it("indents three levels by each parent marker's width", async () => {
    const editor = await mount(
      body(
        ol(
          1,
          li("top", ul(li("mid", ol(1, li("deep"))), li("mid2"))),
          li("top2"),
        ),
      ),
    );

    expect(copyAll(editor).text).toBe(
      "1. top\n   - mid\n     1. deep\n   - mid2\n2. top2\n\nend",
    );
  });

  it("keeps the on-screen depth when the selection starts deep inside", async () => {
    const editor = await mount(
      doc(
        ol(
          1,
          li("top", ul(li("mid", ol(1, li("deep"))), li("mid2"))),
          li("top2"),
        ),
      ),
    );

    expect(
      copyRange(editor, posOf(editor, "deep"), posOf(editor, "top2", 4)),
    ).toBe("     1. deep\n   - mid2\n2. top2");
  });

  it("indents under a two-digit number by four", async () => {
    const editor = await mount(body(ol(10, li("ten", ul(li("under"))))));

    expect(copyAll(editor).text).toBe("10. ten\n    - under\n\nend");
  });

  it("gives no marker to an item the drag only touches at a line edge", async () => {
    const editor = await mount(
      doc(ol(1, li("alpha"), li("bravo"), li("charlie"))),
    );

    // From the end of "alpha" to the start of "charlie": only bravo is in it.
    expect(
      copyRange(editor, posOf(editor, "alpha", 5), posOf(editor, "charlie")),
    ).toBe("2. bravo");
  });

  it("adds no marker to text inside one item", async () => {
    const editor = await mount(REPORTED);

    expect(
      copyRange(editor, posOf(editor, "two", 1), posOf(editor, "two", 3)),
    ).toBe("wo");
    expect(
      copyRange(editor, posOf(editor, "inner"), posOf(editor, "inner", 5)),
    ).toBe("inner");
    expect(
      copyRange(editor, posOf(editor, "done"), posOf(editor, "done", 4)),
    ).toBe("done");
  });

  it("writes [[links]], attachments and link cards as before", async () => {
    const editor = await mount(
      doc(
        {
          type: "paragraph",
          content: [
            { type: "text", text: "see " },
            {
              type: "itemLink",
              attrs: { targetId: "note-2", label: "Other note", role: "note" },
            },
            { type: "text", text: " here" },
          ],
        },
        {
          type: "attachment",
          attrs: {
            path: "uid/a.pdf",
            name: "report.pdf",
            mime: "application/pdf",
            size: 10,
          },
        },
        { type: "linkCard", attrs: { href: "https://example.com/" } },
        p("end"),
      ),
    );
    editor.commands.selectAll();
    const { from, to } = editor.state.selection;
    const before = getTextBetween(
      editor.state.doc,
      { from, to },
      { textSerializers: getTextSerializersFromSchema(editor.schema) },
    );

    const { text } = copy(editor);

    // `before` is TipTap's own serializer, the one this replaced.
    expect(text).toBe(before);
    expect(text).toBe(
      "see [[Other note]] here\n\n[report.pdf]\n\nhttps://example.com/\n\nend",
    );
  });

  it("writes a [[link]] inside a list item behind the marker", async () => {
    const editor = await mount(
      body(
        ul({
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "see " },
                {
                  type: "itemLink",
                  attrs: {
                    targetId: "note-2",
                    label: "Other note",
                    role: "note",
                  },
                },
              ],
            },
          ],
        }),
      ),
    );

    expect(copyAll(editor).text).toBe("- see [[Other note]]\n\nend");
  });

  it("leaves the HTML half untouched and pastes back as a list", async () => {
    const editor = await mount(REPORTED);
    const ours = copyAll(editor);

    // The same copy with TipTap's serializer back in charge.
    editor.view.setProps({ clipboardTextSerializer: undefined });
    const theirs = copyAll(editor);

    expect(theirs.text).toBe(
      "before\n\n\n\n\n\none\n\n\n\ntwo\n\n\n\n\n\ninner\n\n\n\n\n\ndone\n\nafter",
    );
    expect(ours.html).toBe(theirs.html);
    expect(ours.html).toContain("<ol");

    cleanup();
    const target = await mount(doc({ type: "paragraph" }));
    // jsdom has no ClipboardEvent, which pasteHTML would build by default.
    target.view.pasteHTML(ours.html, new Event("paste") as ClipboardEvent);

    expect(target.getJSON()).toEqual(REPORTED);
  });
});
