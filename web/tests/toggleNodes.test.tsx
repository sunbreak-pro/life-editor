import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act, waitFor, fireEvent } from "@testing-library/react";
import type { Editor } from "@tiptap/core";
import { undoDepth } from "@tiptap/pm/history";
import { RichTextEditor } from "../src/notes/RichTextEditor";

/*
 * #3059 — a note the MCP server wrote with a toggle must OPEN, and must survive
 * being saved.
 *
 * Third of the family after #1521 (callout) and #1579 (table):
 * `enableContentCheck: true` rejects a document containing a node the schema
 * does not know, RichTextEditor only logs that, the editor comes up empty, and
 * the 800ms autosave writes the empty document back over the real body.
 *
 * The documents below are written out by hand in the shapes the MCP server
 * emits (web does not import mcp-server):
 *
 *  - `tiptapJsonBuilder.toggleList(summary, ...content)` →
 *    toggleList { attrs: { open: true } } > toggleSummary (text, or `[]` when
 *    the summary is empty) + toggleContent (the blocks, or one bare
 *    `{ type: "paragraph" }` when there are none).
 *  - `markdownToTiptap` builds `<details>` through that same builder: the
 *    summary defaults to "Details", and the inside is parsed as a markdown
 *    document, so lists and other blocks land in toggleContent.
 *
 * Driven through the real RichTextEditor like tableNodes / calloutNode. The
 * open / close control is a button with its own click listener — no
 * coordinates — so jsdom's missing layout (#475) is not in the way.
 */

type Json = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: Json[];
  text?: string;
};

const text = (t: string): Json => ({ type: "text", text: t });
const paragraph = (t?: string): Json =>
  t ? { type: "paragraph", content: [text(t)] } : { type: "paragraph" };

/** tiptapJsonBuilder.toggleList(), spelled out. */
function toggle(summary: string, content: Json[], open = true): Json {
  return {
    type: "toggleList",
    attrs: { open },
    content: [
      {
        type: "toggleSummary",
        content: summary ? [text(summary)] : [],
      },
      {
        type: "toggleContent",
        content: content.length > 0 ? content : [paragraph()],
      },
    ],
  };
}

function doc(...content: Json[]): string {
  return JSON.stringify({ type: "doc", content });
}

const SCHEMA_ERROR = "[web RichTextEditor] TipTap content schema error";

function expectNoSchemaError(warn: ReturnType<typeof vi.spyOn>) {
  expect(warn).not.toHaveBeenCalledWith(
    SCHEMA_ERROR,
    expect.anything(),
    expect.anything(),
  );
}

/** Every node of a type, anywhere in a saved document. */
function nodesOfType(node: Json, type: string): Json[] {
  const here = node.type === type ? [node] : [];
  return [
    ...here,
    ...(node.content ?? []).flatMap((c) => nodesOfType(c, type)),
  ];
}

/** Render with a handle on the TipTap instance. */
function renderEditor(
  content: string,
  onUpdate: (json: string) => void,
  editable = true,
) {
  const handle: { editor: Editor | null } = { editor: null };
  const view = render(
    <RichTextEditor
      noteId="note-1"
      initialContent={content}
      onUpdate={onUpdate}
      editable={editable}
      onEditorChange={(e) => {
        handle.editor = e;
      }}
    />,
  );
  return { ...view, handle };
}

/** Position of the first node of a type in the live document. */
function posOf(editor: Editor, type: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.type.name === type) found = pos;
    return found === -1;
  });
  if (found === -1) throw new Error(`no ${type} in the document`);
  return found;
}

function pressEnter(editor: Editor, init: KeyboardEventInit = {}) {
  act(() => {
    editor.view.dom.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });
}

function pressSwitch(container: HTMLElement, index = 0) {
  const button = container.querySelectorAll<HTMLButtonElement>(
    "[data-toggle-list-switch]",
  )[index];
  if (!button) throw new Error("no toggle switch drawn");
  act(() => {
    fireEvent.mouseDown(button);
    fireEvent.click(button);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("toggle nodes (#3059)", () => {
  it("opens a builder-shaped toggle with its summary and content instead of discarding the document", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = renderEditor(
      doc(
        paragraph("before"),
        toggle("Weekly plan", [paragraph("Write the report")]),
        paragraph("after"),
      ),
      () => {},
    );

    await waitFor(() =>
      expect(container.querySelector(".note-toggle")).toBeTruthy(),
    );

    // The toggle's text AND the paragraphs around it — a schema rejection
    // takes the whole document, not just the node it choked on.
    expect(container.textContent).toContain("Weekly plan");
    expect(container.textContent).toContain("Write the report");
    expect(container.textContent).toContain("before");
    expect(container.textContent).toContain("after");
    expectNoSchemaError(warn);

    const toggleDom = container.querySelector(".note-toggle");
    expect(toggleDom?.getAttribute("data-open")).toBe("true");
    const button = container.querySelector("[data-toggle-list-switch]");
    expect(button?.getAttribute("aria-expanded")).toBe("true");
    // Named by its summary — the disclosure pattern.
    expect(button?.getAttribute("aria-label")).toBe("Weekly plan");
    expect(toggleDom?.querySelector("[data-toggle-summary]")?.textContent).toBe(
      "Weekly plan",
    );
    expect(toggleDom?.querySelector("[data-toggle-content]")?.textContent).toBe(
      "Write the report",
    );
  });

  it("opens the shapes markdownToTiptap writes: a list inside, an empty body, a closed and a nested toggle", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bullets: Json = {
      type: "bulletList",
      content: [
        { type: "listItem", content: [paragraph("first item")] },
        { type: "listItem", content: [paragraph("second item")] },
      ],
    };
    const { container } = renderEditor(
      doc(
        // `<details>\n<summary>Steps</summary>\n- first item\n- second item\n</details>`
        toggle("Steps", [bullets]),
        // `<details>\n</details>` — default summary, the builder's empty paragraph.
        toggle("Details", []),
        // A summary left empty, as the builder writes it.
        toggle("", [paragraph("no title")]),
        toggle("Closed one", [paragraph("hidden text")], false),
        toggle("Outer", [toggle("Inner", [paragraph("deep text")])]),
      ),
      () => {},
    );

    await waitFor(() =>
      expect(container.querySelectorAll(".note-toggle")).toHaveLength(6),
    );
    expectNoSchemaError(warn);
    expect(container.textContent).toContain("second item");
    expect(container.textContent).toContain("no title");
    // Closed content is still in the document — only CSS hides it.
    expect(container.textContent).toContain("hidden text");
    expect(container.textContent).toContain("deep text");

    const states = Array.from(container.querySelectorAll(".note-toggle")).map(
      (el) => el.getAttribute("data-open"),
    );
    expect(states).toEqual(["true", "true", "true", "false", "true", "true"]);
  });

  it("does not write an empty body when the note is only opened and closed", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const onUpdate = vi.fn();
    // The toggle as the LAST block, so anything the editor appends on load
    // (the trailing paragraph) is a real chance for a write.
    const { unmount, handle } = renderEditor(
      doc(paragraph("intro"), toggle("Summary line", [paragraph("Body text")])),
      onUpdate,
    );

    act(() => void vi.advanceTimersByTime(800));
    // The body the next save would carry. When the schema rejected the
    // document this was already empty, and the first keystroke (or the flush
    // below, once anything was pending) wrote that emptiness back.
    const live = handle.editor?.getJSON() as Json;
    expect(nodesOfType(live, "toggleList")).toHaveLength(1);
    expect(JSON.stringify(live)).toContain("Body text");
    unmount();

    // Whatever was written — nothing, or a body the editor normalised — still
    // holds the toggle and its text.
    for (const [body] of onUpdate.mock.calls as [string][]) {
      const saved = JSON.parse(body) as Json;
      const toggles = nodesOfType(saved, "toggleList");
      expect(toggles).toHaveLength(1);
      expect(JSON.stringify(toggles[0])).toContain("Summary line");
      expect(JSON.stringify(toggles[0])).toContain("Body text");
      expect(JSON.stringify(saved)).toContain("intro");
    }
  });

  it("keeps the toggle, its open state and its text through a save", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { handle } = renderEditor(
      doc(
        paragraph("before"),
        toggle("Kept summary", [paragraph("Kept body")], false),
      ),
      onUpdate,
    );
    const editor = handle.editor;
    if (!editor) throw new Error("editor did not mount");

    // A real document change outside the toggle: Enter at the end of "before".
    act(() => void editor.commands.setTextSelection(1 + "before".length));
    pressEnter(editor);
    act(() => void vi.advanceTimersByTime(800));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(onUpdate.mock.calls[0][0] as string) as Json;
    const [savedToggle] = nodesOfType(saved, "toggleList");
    expect(savedToggle?.attrs).toMatchObject({ open: false });
    expect(nodesOfType(savedToggle, "toggleSummary")).toHaveLength(1);
    expect(nodesOfType(savedToggle, "toggleContent")).toHaveLength(1);
    expect(JSON.stringify(savedToggle)).toContain("Kept summary");
    expect(JSON.stringify(savedToggle)).toContain("Kept body");
  });

  it("closes and opens from the chevron, and saves the open state", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { container, handle } = renderEditor(
      doc(toggle("Click me", [paragraph("inside")]), paragraph("after")),
      onUpdate,
    );
    const toggleDom = () => container.querySelector(".note-toggle");
    const button = () => container.querySelector("[data-toggle-list-switch]");

    pressSwitch(container);
    expect(toggleDom()?.getAttribute("data-open")).toBe("false");
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
    expect(
      nodesOfType(handle.editor!.getJSON() as Json, "toggleList")[0]?.attrs,
    ).toMatchObject({ open: false });

    act(() => void vi.advanceTimersByTime(800));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const closed = JSON.parse(onUpdate.mock.calls[0][0] as string) as Json;
    expect(nodesOfType(closed, "toggleList")[0]?.attrs).toMatchObject({
      open: false,
    });
    expect(JSON.stringify(closed)).toContain("inside");

    pressSwitch(container);
    expect(toggleDom()?.getAttribute("data-open")).toBe("true");
    act(() => void vi.advanceTimersByTime(800));
    const reopened = JSON.parse(onUpdate.mock.calls[1][0] as string) as Json;
    expect(nodesOfType(reopened, "toggleList")[0]?.attrs).toMatchObject({
      open: true,
    });
  });

  it("keeps folding out of the Undo history", () => {
    const { container, handle } = renderEditor(
      doc(toggle("Fold", [paragraph("inside")])),
      () => {},
    );
    const editor = handle.editor!;
    pressSwitch(container);
    expect(editor.can().undo()).toBe(false);
  });

  it("moves the caret out of the content when the toggle closes over it", () => {
    const { container, handle } = renderEditor(
      doc(toggle("Head", [paragraph("caret here")])),
      () => {},
    );
    const editor = handle.editor!;
    const contentPos = posOf(editor, "toggleContent");
    // Inside "caret here".
    act(() => void editor.commands.setTextSelection(contentPos + 3));
    expect(editor.state.selection.$from.parent.textContent).toBe("caret here");

    pressSwitch(container);

    expect(editor.state.selection.$from.parent.type.name).toBe("toggleSummary");
    expect(editor.state.selection.$from.parentOffset).toBe("Head".length);
  });

  it("folds only the view on a read-only surface, and writes nothing", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { container, handle, unmount } = renderEditor(
      doc(toggle("Locked", [paragraph("inside")])),
      onUpdate,
      false,
    );

    pressSwitch(container);
    expect(
      container.querySelector(".note-toggle")?.getAttribute("data-open"),
    ).toBe("false");
    expect(
      nodesOfType(handle.editor!.getJSON() as Json, "toggleList")[0]?.attrs,
    ).toMatchObject({ open: true });

    act(() => void vi.advanceTimersByTime(800));
    unmount();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("ignores a press on the chevron while an IME composition is open", () => {
    const { container, handle } = renderEditor(
      doc(toggle("変換中", [paragraph("inside")])),
      () => {},
    );
    const editor = handle.editor!;
    // jsdom has no IME; `composing` is the flag ProseMirror sets between
    // compositionstart and compositionend.
    Object.defineProperty(editor.view, "composing", {
      configurable: true,
      get: () => true,
    });

    pressSwitch(container);

    expect(
      container.querySelector(".note-toggle")?.getAttribute("data-open"),
    ).toBe("true");
  });

  it("opens a closed toggle and moves into its content on Enter in the summary", () => {
    const { handle, container } = renderEditor(
      doc(toggle("Press Enter", [paragraph("first line")], false)),
      () => {},
    );
    const editor = handle.editor!;
    const summaryPos = posOf(editor, "toggleSummary");
    act(() => void editor.commands.setTextSelection(summaryPos + 3));

    pressEnter(editor);

    expect(
      container.querySelector(".note-toggle")?.getAttribute("data-open"),
    ).toBe("true");
    const { $from } = editor.state.selection;
    expect($from.parent.textContent).toBe("first line");
    expect($from.node(-1).type.name).toBe("toggleContent");
    // The summary moved the caret; it was not split.
    const json = editor.getJSON() as Json;
    expect(nodesOfType(json, "toggleSummary")).toHaveLength(1);
    expect(JSON.stringify(nodesOfType(json, "toggleSummary")[0])).toContain(
      "Press Enter",
    );
  });

  it("leaves the summary alone on an Enter that confirms an IME candidate", () => {
    const { handle, container } = renderEditor(
      doc(toggle("日本語", [paragraph("first line")], false)),
      () => {},
    );
    const editor = handle.editor!;
    const summaryPos = posOf(editor, "toggleSummary");
    act(() => void editor.commands.setTextSelection(summaryPos + 2));

    // WebKit's confirming Enter: isComposing false, keyCode 229 (#737).
    pressEnter(editor, { keyCode: 229 });
    // And the Enter Chromium sends while the candidate window is still open.
    pressEnter(editor, { isComposing: true });

    expect(
      container.querySelector(".note-toggle")?.getAttribute("data-open"),
    ).toBe("false");
    expect(editor.state.selection.$from.parent.type.name).toBe("toggleSummary");
  });
});

/*
 * #3099 — the three gaps the second review of #3097 left: no key closes an
 * open toggle (the chevron is out of the Tab order), a toggle with an empty
 * summary has an unnamed button, and a <details> pasted from elsewhere has
 * nothing that maps the blocks after its <summary> to the toggle's content.
 */

function pressModEnter(editor: Editor, init: KeyboardEventInit = {}) {
  pressEnter(editor, { ctrlKey: true, ...init });
}

/** Caret inside the first summary, `offset` characters in. */
function caretInSummary(editor: Editor, offset = 1) {
  const summaryPos = posOf(editor, "toggleSummary");
  act(() => void editor.commands.setTextSelection(summaryPos + 1 + offset));
}

describe("toggle keyboard, unnamed summary and pasted details (#3099)", () => {
  it("closes and reopens the toggle with Ctrl+Enter in the summary, keeping the caret there", () => {
    const { container, handle } = renderEditor(
      doc(toggle("Fold me", [paragraph("inside")])),
      () => {},
    );
    const editor = handle.editor!;
    const toggleDom = () => container.querySelector(".note-toggle");
    caretInSummary(editor, 2);
    // Placing the caret already lets the editor append its trailing
    // paragraph as an undoable step, so the fold is measured against this.
    const historyBefore = undoDepth(editor.state);

    pressModEnter(editor);

    expect(toggleDom()?.getAttribute("data-open")).toBe("false");
    expect(
      nodesOfType(editor.getJSON() as Json, "toggleList")[0]?.attrs,
    ).toMatchObject({ open: false });
    // The caret stays in the summary, not in the content it just hid.
    expect(editor.state.selection.$from.parent.type.name).toBe("toggleSummary");
    expect(editor.state.selection.$from.parentOffset).toBe(2);
    // No hard break went into the summary (TipTap's own Mod-Enter there).
    expect(nodesOfType(editor.getJSON() as Json, "hardBreak")).toHaveLength(0);
    // Folding is not an edit Undo should take back.
    expect(undoDepth(editor.state)).toBe(historyBefore);

    pressModEnter(editor);

    expect(toggleDom()?.getAttribute("data-open")).toBe("true");
    expect(editor.state.selection.$from.parent.type.name).toBe("toggleSummary");
  });

  it("accepts Cmd+Enter as well, for the Mac", () => {
    const { container, handle } = renderEditor(
      doc(toggle("Mac", [paragraph("inside")])),
      () => {},
    );
    const editor = handle.editor!;
    caretInSummary(editor);

    pressEnter(editor, { metaKey: true });

    expect(
      container.querySelector(".note-toggle")?.getAttribute("data-open"),
    ).toBe("false");
  });

  it("closes only the toggle whose summary holds the caret", () => {
    const { container, handle } = renderEditor(
      doc(toggle("Outer", [toggle("Inner", [paragraph("deep")])])),
      () => {},
    );
    const editor = handle.editor!;
    // The second summary in document order is the inner one.
    let innerSummary = -1;
    let seen = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "toggleSummary" && ++seen === 2) innerSummary = pos;
      return innerSummary === -1;
    });
    act(() => void editor.commands.setTextSelection(innerSummary + 2));

    pressModEnter(editor);

    const states = Array.from(container.querySelectorAll(".note-toggle")).map(
      (el) => el.getAttribute("data-open"),
    );
    expect(states).toEqual(["true", "false"]);
  });

  it("does nothing on Ctrl+Enter while an IME candidate is open or being confirmed", () => {
    const { container, handle } = renderEditor(
      doc(toggle("変換", [paragraph("inside")])),
      () => {},
    );
    const editor = handle.editor!;
    caretInSummary(editor);

    // WebKit's confirming Enter: isComposing false, keyCode 229 (#737). Only
    // the fold is checked: what else TipTap's keymap does with this event is
    // outside the toggle, and a real browser drops it as part of composition.
    // Checked after EACH press: two folds in a row would cancel out.
    const expectStillOpen = () => {
      expect(
        container.querySelector(".note-toggle")?.getAttribute("data-open"),
      ).toBe("true");
      expect(
        nodesOfType(editor.getJSON() as Json, "toggleList")[0]?.attrs,
      ).toMatchObject({ open: true });
      expect(editor.state.selection.$from.parent.type.name).toBe(
        "toggleSummary",
      );
    };
    pressModEnter(editor, { keyCode: 229 });
    expectStillOpen();
    pressModEnter(editor, { isComposing: true });
    expectStillOpen();
  });

  it("leaves Ctrl+Enter outside a summary as it was: a hard break, no fold", () => {
    const { container, handle } = renderEditor(
      doc(paragraph("plain"), toggle("Head", [paragraph("body")])),
      () => {},
    );
    const editor = handle.editor!;

    // In an ordinary paragraph.
    act(() => void editor.commands.setTextSelection(1 + 2));
    pressModEnter(editor);
    // In the toggle's content.
    const contentPos = posOf(editor, "toggleContent");
    act(() => void editor.commands.setTextSelection(contentPos + 3));
    pressModEnter(editor);

    expect(nodesOfType(editor.getJSON() as Json, "hardBreak")).toHaveLength(2);
    expect(
      container.querySelector(".note-toggle")?.getAttribute("data-open"),
    ).toBe("true");
  });

  it("names the chevron with a fixed label when the summary is empty, and by the summary once it has text", () => {
    const { container, handle } = renderEditor(
      doc(toggle("", [paragraph("no title")])),
      () => {},
    );
    const editor = handle.editor!;
    const button = () => container.querySelector("[data-toggle-list-switch]");

    expect(button()?.getAttribute("aria-label")).toBe("Untitled toggle");

    caretInSummary(editor, 0);
    act(() => void editor.commands.insertContent("Named"));
    expect(button()?.getAttribute("aria-label")).toBe("Named");
  });

  /** Paste HTML (the path a clipboard paste takes) into an empty note. */
  function pasteHtml(html: string): Json[] {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { handle } = renderEditor(doc(paragraph()), () => {});
    const editor = handle.editor!;
    act(() => void editor.commands.setTextSelection(1));
    act(() => void editor.commands.insertContent(html));
    return nodesOfType(editor.getJSON() as Json, "toggleList");
  }

  function summaryText(t: Json): string {
    const summary = nodesOfType(t, "toggleSummary")[0];
    return (summary?.content ?? []).map((c) => c.text ?? "").join("");
  }

  function contentOf(t: Json): Json {
    const content = t.content?.[1];
    if (content?.type !== "toggleContent") throw new Error("no toggleContent");
    return content;
  }

  it("puts a pasted <details>'s summary and body into ONE toggle", () => {
    const toggles = pasteHtml(
      "<details open><summary>要約</summary><p>中身</p><p>二行目</p></details>",
    );

    expect(toggles).toHaveLength(1);
    expect(summaryText(toggles[0])).toBe("要約");
    const content = contentOf(toggles[0]);
    expect(content.content?.map((c) => c.type)).toEqual([
      "paragraph",
      "paragraph",
    ]);
    expect(JSON.stringify(content)).toContain("中身");
    expect(JSON.stringify(content)).toContain("二行目");
    expect(toggles[0].attrs).toMatchObject({ open: true });
  });

  it("reads the open attribute of a pasted <details>: absent is closed", () => {
    const [closed] = pasteHtml(
      "<details><summary>Closed</summary><p>hidden</p></details>",
    );
    expect(closed.attrs).toMatchObject({ open: false });
    expect(JSON.stringify(contentOf(closed))).toContain("hidden");
  });

  it("keeps bare text and whitespace-separated markup after the summary in the content", () => {
    const [t] = pasteHtml(
      "<details open>\n  <summary>Head</summary>\n  bare text\n</details>",
    );
    expect(summaryText(t)).toBe("Head");
    expect(JSON.stringify(contentOf(t))).toContain("bare text");
  });

  it("reads a <details> with no <summary> as a toggle with an empty summary", () => {
    const toggles = pasteHtml("<details open><p>only body</p></details>");
    expect(toggles).toHaveLength(1);
    expect(summaryText(toggles[0])).toBe("");
    expect(JSON.stringify(contentOf(toggles[0]))).toContain("only body");
  });

  it("nests a pasted <details> inside another as a toggle in the outer content", () => {
    const toggles = pasteHtml(
      "<details open><summary>Outer</summary><p>outer body</p>" +
        "<details><summary>Inner</summary><p>inner body</p></details></details>",
    );
    // nodesOfType walks depth-first: outer first, then the nested one.
    expect(toggles).toHaveLength(2);
    const [outer, inner] = toggles;
    expect(summaryText(outer)).toBe("Outer");
    expect(summaryText(inner)).toBe("Inner");
    expect(
      contentOf(outer).content?.map((c) => c.type),
    ).toEqual(["paragraph", "toggleList"]);
    expect(inner.attrs).toMatchObject({ open: false });
    expect(JSON.stringify(contentOf(inner))).toContain("inner body");
    expect(JSON.stringify(summaryText(outer))).not.toContain("Inner");
  });

  it("still reads the editor's own copied HTML (div[data-toggle-*]) back as the same toggle", () => {
    const { handle } = renderEditor(
      doc(toggle("Own", [paragraph("own body")], false)),
      () => {},
    );
    const html = handle.editor!.getHTML();
    expect(html).toContain("data-toggle-content");

    const [t] = pasteHtml(html);
    expect(summaryText(t)).toBe("Own");
    expect(t.attrs).toMatchObject({ open: false });
    expect(contentOf(t).content?.map((c) => c.type)).toEqual(["paragraph"]);
    expect(JSON.stringify(contentOf(t))).toContain("own body");
  });
});
