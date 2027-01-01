import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act, waitFor, fireEvent } from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {
  createCalloutNode,
  type OnOpenCalloutPicker,
} from "../src/notes/calloutNode";
import { setCalloutColor, setCalloutEmoji } from "../src/notes/calloutEdits";
import { RichTextEditor } from "../src/notes/RichTextEditor";

/*
 * #1521 — a note the MCP server wrote with a callout must OPEN, and must
 * survive being saved.
 *
 * The bug was not that the callout drew badly: `enableContentCheck: true`
 * rejects a document containing a node the schema does not know, RichTextEditor
 * only logs that, and the editor comes up empty. The 800ms autosave then wrote
 * the empty document back over the real body — so opening the note once was
 * enough to lose it. Both halves are asserted here: the body is on screen, and
 * a later edit round-trips a document that still HAS the callout, with its
 * attributes, and still has everything that sat around it.
 *
 * Driven through the real RichTextEditor like attachmentNode / itemLinkClick:
 * the schema check and the getJSON() round-trip are plain ProseMirror work with
 * no coordinate pipeline in them, so jsdom's missing layout (#475) is not in
 * the way.
 */

/** The exact shape mcp-server/src/utils/tiptapJsonBuilder.ts::callout() emits. */
function docWithCallout(
  attrs: { iconName: string; color: string } = {
    iconName: "Info",
    color: "blue",
  },
) {
  return JSON.stringify({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "before" }] },
      {
        type: "callout",
        attrs,
        content: [
          { type: "paragraph", content: [{ type: "text", text: "inside" }] },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "after" }] },
    ],
  });
}

function renderEditor(content: string, onUpdate: (json: string) => void) {
  return render(
    <RichTextEditor
      noteId="note-1"
      initialContent={content}
      onUpdate={onUpdate}
    />,
  );
}

/** A real document change: ProseMirror's own splitBlock through its keymap. */
function edit(container: HTMLElement) {
  const dom = container.querySelector<HTMLElement>(".tiptap");
  if (!dom) throw new Error("editor did not mount");
  act(() => {
    dom.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("callout node (#1521)", () => {
  it("opens a callout note with its body instead of discarding the document", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = renderEditor(docWithCallout(), () => {});

    await waitFor(() =>
      expect(container.querySelector(".tiptap")).toBeTruthy(),
    );

    // The callout body AND the paragraphs around it — a schema rejection takes
    // the whole document, not just the node it choked on.
    expect(container.textContent).toContain("inside");
    expect(container.textContent).toContain("before");
    expect(container.textContent).toContain("after");

    // onContentError is the exact channel the bug reported itself on.
    expect(warn).not.toHaveBeenCalledWith(
      "[web RichTextEditor] TipTap content schema error",
      expect.anything(),
      expect.anything(),
    );
  });

  it("draws the callout with the colour attribute CSS keys off", async () => {
    const { container } = renderEditor(
      docWithCallout({ iconName: "AlertTriangle", color: "yellow" }),
      () => {},
    );

    await waitFor(() =>
      expect(container.querySelector(".note-callout")).toBeTruthy(),
    );
    const el = container.querySelector(".note-callout");
    expect(el?.getAttribute("data-color")).toBe("yellow");
    expect(el?.getAttribute("data-icon")).toBe("AlertTriangle");
  });

  it("keeps the callout and its attributes through a save", () => {
    vi.useFakeTimers();
    try {
      const onUpdate = vi.fn();
      const { container } = renderEditor(
        docWithCallout({ iconName: "Lightbulb", color: "green" }),
        onUpdate,
      );

      edit(container);
      act(() => void vi.advanceTimersByTime(800));

      expect(onUpdate).toHaveBeenCalledTimes(1);
      const saved = JSON.parse(onUpdate.mock.calls[0][0] as string);
      const callout = saved.content.find(
        (n: { type: string }) => n.type === "callout",
      );
      expect(callout).toBeDefined();
      // iconName is carried but never drawn — a round-trip that quietly dropped
      // it would cost the writer's intent on the next MCP read.
      expect(callout.attrs).toMatchObject({
        iconName: "Lightbulb",
        color: "green",
      });
      expect(JSON.stringify(callout)).toContain("inside");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the pre-Tauri emoji / showIcon attributes through a save", () => {
    // A callout authored by the old Tauri app carries two more attributes.
    // ProseMirror drops attributes the schema does not declare, so without
    // them the first save after opening such a note would quietly flatten it.
    vi.useFakeTimers();
    try {
      const onUpdate = vi.fn();
      const doc = JSON.stringify({
        type: "doc",
        content: [
          {
            type: "callout",
            attrs: {
              iconName: "Info",
              color: "blue",
              emoji: "🔥",
              showIcon: false,
            },
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: "inside" }],
              },
            ],
          },
        ],
      });
      const { container } = render(
        <RichTextEditor
          noteId="note-1"
          initialContent={doc}
          onUpdate={onUpdate}
        />,
      );

      edit(container);
      act(() => void vi.advanceTimersByTime(800));

      const saved = JSON.parse(onUpdate.mock.calls[0][0] as string);
      const callout = saved.content.find(
        (n: { type: string }) => n.type === "callout",
      );
      expect(callout.attrs).toMatchObject({ emoji: "🔥", showIcon: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps an unknown colour rather than normalising it away", async () => {
    // Notes written by the retired generate_content (#3044) can carry a
    // free-form colour string; anything the CSS map does not cover has to
    // stay in the document and fall back visually.
    const { container } = renderEditor(
      docWithCallout({ iconName: "Sparkles", color: "chartreuse" }),
      () => {},
    );

    await waitFor(() =>
      expect(container.querySelector(".note-callout")).toBeTruthy(),
    );
    expect(
      container.querySelector(".note-callout")?.getAttribute("data-color"),
    ).toBe("chartreuse");
    expect(container.textContent).toContain("inside");
  });
});

/* ---- #3148: callouts made and changed in the editor ---- */

const text = (t: string): JSONContent => ({ type: "text", text: t });
const p = (t = ""): JSONContent =>
  t === ""
    ? { type: "paragraph" }
    : { type: "paragraph", content: [text(t)] };
const callout = (
  attrs: Record<string, unknown>,
  ...content: JSONContent[]
): JSONContent => ({ type: "callout", attrs, content });
const docOf = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content,
});

/** What the MCP server writes: a colour and an icon name, nothing else. */
const MCP_ATTRS = { iconName: "Info", color: "blue" };

/** The app's editor, with a handle on the TipTap instance. */
function mountBody(
  content: JSONContent,
  onUpdate: (json: string) => void = () => {},
) {
  let editor: Editor | null = null;
  const ui = (editable: boolean) => (
    <RichTextEditor
      noteId="note-1"
      initialContent={JSON.stringify(content)}
      onUpdate={onUpdate}
      editable={editable}
      onEditorChange={(e) => {
        editor = e;
      }}
    />
  );
  const view = render(ui(true));
  if (editor === null) throw new Error("no editor");
  return {
    ...view,
    editor: editor as Editor,
    setEditable: (editable: boolean) => view.rerender(ui(editable)),
  };
}

function posOf(editor: Editor, type: string, nth = 0): number {
  const found: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === type) found.push(pos);
  });
  const pos = found[nth];
  if (pos === undefined) throw new Error(`no ${type} ${nth}`);
  return pos;
}

describe("callouts that are saved and opened again (#3148)", () => {
  /** Apply `change`, wait for the autosave, and mount what it wrote. */
  function saveAndReopen(
    content: JSONContent,
    change: (editor: Editor) => void,
  ) {
    vi.useFakeTimers();
    try {
      const onUpdate = vi.fn();
      const first = mountBody(content, onUpdate);
      act(() => change(first.editor));
      act(() => void vi.advanceTimersByTime(800));
      expect(onUpdate).toHaveBeenCalledTimes(1);
      const saved = JSON.parse(
        onUpdate.mock.calls[0][0] as string,
      ) as JSONContent;
      first.unmount();
      return { saved, ...mountBody(saved) };
    } finally {
      vi.useRealTimers();
    }
  }

  it("keep the emoji and the colour that were chosen", () => {
    const { saved, editor, container } = saveAndReopen(
      docOf(callout(MCP_ATTRS, p("inside")), p("after")),
      (body) => {
        body.view.dispatch(setCalloutEmoji(body.state, 0, "🔥")!);
        body.view.dispatch(setCalloutColor(body.state, 0, "purple")!);
      },
    );
    const attrs = {
      iconName: "Info",
      color: "purple",
      emoji: "🔥",
      showIcon: true,
    };
    expect(saved.content?.[0].attrs).toEqual(attrs);
    expect(editor.getJSON().content?.[0].attrs).toEqual(attrs);
    const box = container.querySelector(".note-callout");
    expect(box?.getAttribute("data-color")).toBe("purple");
    expect(box?.querySelector(".note-callout__emoji")?.textContent).toBe("🔥");
  });

  it("keep a heading and a callout of another colour inside", () => {
    const made = (color: string, emoji: string) => ({
      iconName: "Lightbulb",
      color,
      emoji,
      showIcon: true,
    });
    const nested = callout(
      made("default", "💡"),
      p("outer"),
      callout(made("green", "✅"), {
        type: "heading",
        attrs: { level: 2 },
        content: [text("done")],
      }),
    );
    const { saved, editor, container } = saveAndReopen(
      docOf(p("x"), nested, p("after")),
      (body) => body.view.dispatch(body.state.tr.insertText("y", 2)),
    );
    expect(saved.content?.[1]).toEqual(nested);
    expect(editor.getJSON().content?.[1]).toEqual(nested);
    const inner = container.querySelector(".note-callout .note-callout");
    expect(inner?.getAttribute("data-color")).toBe("green");
    expect(inner?.querySelector("h2")?.textContent).toBe("done");
  });

  it("are not written by opening them, emoji or none", () => {
    vi.useFakeTimers();
    try {
      const onUpdate = vi.fn();
      const { unmount, editor } = mountBody(
        docOf(callout(MCP_ATTRS, p("inside")), p("after")),
        onUpdate,
      );
      act(() => void vi.advanceTimersByTime(800));
      unmount();
      expect(onUpdate).not.toHaveBeenCalled();
      // And a later save would not carry an emoji nobody chose.
      expect(editor.getJSON().content?.[0].attrs?.emoji).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keep their shape in a table's cell and in a toggle", () => {
    const attrs = { ...MCP_ATTRS, emoji: null, showIcon: true };
    const inCell: JSONContent = {
      type: "table",
      attrs: { name: null },
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1, colwidth: null, align: null },
              content: [callout(attrs, p("cell"))],
            },
          ],
        },
      ],
    };
    const inToggle: JSONContent = {
      type: "toggleList",
      attrs: { open: true },
      content: [
        { type: "toggleSummary", content: [text("head")] },
        { type: "toggleContent", content: [callout(attrs, p("fold"))] },
      ],
    };
    const { saved } = saveAndReopen(
      docOf(p("x"), inCell, inToggle, p("after")),
      (body) => body.view.dispatch(body.state.tr.insertText("y", 2)),
    );
    expect(saved.content?.slice(1, 3)).toEqual([inCell, inToggle]);
  });
});

describe("the emoji at a callout's top left (#3148)", () => {
  const emojis = (container: HTMLElement) =>
    Array.from(container.querySelectorAll(".note-callout__emoji"));

  const THREE = docOf(
    callout({ color: "blue", emoji: "🔥" }, p("a")),
    callout(MCP_ATTRS, p("b")),
    callout({ color: "red", emoji: "🔥", showIcon: false }, p("c")),
    p("after"),
  );

  it("is a named button, with a plus where there is no emoji", () => {
    const { container, getAllByRole } = mountBody(THREE);
    expect(emojis(container).map((el) => el.textContent)).toEqual([
      "🔥",
      "＋",
      // Switched off by the pre-Tauri app: it counts as none.
      "＋",
    ]);
    expect(emojis(container).map((el) => el.hasAttribute("data-empty"))).toEqual(
      [false, true, true],
    );
    expect(
      getAllByRole("button", { name: "Choose the callout's emoji and colour" }),
    ).toHaveLength(3);
    // Outside the text: the document still reads a, b, c.
    expect(
      container.querySelector(".note-callout__body .note-callout__emoji"),
    ).toBeNull();
  });

  it("is plain text on a read-only body, and nothing where there is none", () => {
    const { container } = render(
      <RichTextEditor
        noteId="note-1"
        initialContent={JSON.stringify(THREE)}
        onUpdate={() => {}}
        editable={false}
      />,
    );
    expect(container.querySelectorAll(".note-callout")).toHaveLength(3);
    expect(container.querySelector(".note-callout button")).toBeNull();
    expect(container.textContent).not.toContain("＋");
    expect(emojis(container).map((el) => el.textContent)).toEqual(["🔥"]);
  });

  it("follows a note that is locked and unlocked while it is open", () => {
    const { container, setEditable } = mountBody(THREE);
    setEditable(false);
    expect(container.querySelector(".note-callout button")).toBeNull();
    expect(container.textContent).not.toContain("＋");
    setEditable(true);
    expect(container.querySelectorAll(".note-callout button")).toHaveLength(3);
  });

  describe("when pressed", () => {
    let editor: Editor | null = null;
    afterEach(() => {
      editor?.destroy();
      editor = null;
    });

    function openEditor(
      getOnOpenPicker?: () => OnOpenCalloutPicker | undefined,
    ): Editor {
      const element = document.createElement("div");
      document.body.appendChild(element);
      editor = new Editor({
        element,
        extensions: [
          StarterKit.configure({ trailingNode: false }),
          createCalloutNode({ getOnOpenPicker, labels: { openPicker: "Pick" } }),
        ],
        content: docOf(p("x"), callout(MCP_ATTRS, p("a"))),
      });
      return editor;
    }
    const button = (body: Editor) =>
      body.view.dom.querySelector<HTMLButtonElement>("[data-callout-picker]")!;

    it("hands the host the callout's position now and the button", () => {
      const onOpen = vi.fn();
      // Wired after the editor was built, as a host's latest callback is.
      const host: { onOpen?: OnOpenCalloutPicker } = {};
      const body = openEditor(() => host.onOpen);
      host.onOpen = onOpen;
      fireEvent.click(button(body));
      expect(onOpen).toHaveBeenLastCalledWith({ pos: 3, anchor: button(body) });

      // Something typed above moves the callout down.
      body.view.dispatch(body.state.tr.insertText("yz", 1));
      fireEvent.click(button(body));
      expect(onOpen).toHaveBeenLastCalledWith({ pos: 5, anchor: button(body) });
    });

    it("stays the same element while the emoji changes", () => {
      const body = openEditor();
      const anchor = button(body);
      body.view.dispatch(setCalloutEmoji(body.state, 3, "🔥")!);
      expect(button(body)).toBe(anchor);
      expect(anchor.textContent).toBe("🔥");
      body.view.dispatch(setCalloutEmoji(body.state, 3, null)!);
      expect(button(body)).toBe(anchor);
      expect(anchor.textContent).toBe("＋");
    });

    it("leaves the caret alone, and does nothing without a host", () => {
      const body = openEditor();
      const before = body.getJSON();
      const { selection } = body.state;
      // Prevented: the press does not move the focus or the caret.
      expect(fireEvent.mouseDown(button(body))).toBe(false);
      fireEvent.click(button(body));
      expect(body.getJSON()).toEqual(before);
      expect(body.state.selection.eq(selection)).toBe(true);
    });

    it("does nothing while an IME conversion is open", () => {
      const onOpen = vi.fn();
      const body = openEditor(() => onOpen);
      vi.spyOn(body.view, "composing", "get").mockReturnValue(true);
      fireEvent.click(button(body));
      expect(onOpen).not.toHaveBeenCalled();
    });
  });
});

describe("Enter on an empty line of a callout (#3148)", () => {
  const BLUE = { color: "blue" };

  /** The blocks as "callout[a|] b": "|" parts the lines of a callout. */
  function shape(node: JSONContent): string {
    const inner = (node.content ?? []).map(shape);
    if (node.type === "doc") return inner.join(" ");
    if (node.type === "text") return node.text ?? "";
    if (node.type === "paragraph") return inner.join("") || "_";
    return `${node.type}[${inner.join("|")}]`;
  }

  function press(editor: Editor, init: KeyboardEventInit = {}) {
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

  /** The body with the caret on its nth paragraph. */
  function bodyAt(content: JSONContent, nth: number): Editor {
    const { editor } = mountBody(content);
    act(() => {
      editor.commands.setTextSelection(posOf(editor, "paragraph", nth) + 1);
    });
    return editor;
  }

  it("leaves the callout from its last line, and one Undo goes back", () => {
    const editor = bodyAt(docOf(callout(BLUE, p("a"), p()), p("b")), 1);
    press(editor);
    expect(shape(editor.getJSON())).toBe("callout[a] _ b");
    expect(editor.state.selection.$from.depth).toBe(1);
    act(() => void editor.commands.undo());
    expect(shape(editor.getJSON())).toBe("callout[a|_] b");
  });

  it("leaves one callout at a time when they are nested", () => {
    const editor = bodyAt(
      docOf(callout(BLUE, callout({ color: "red" }, p("a"), p())), p("b")),
      1,
    );
    press(editor);
    expect(shape(editor.getJSON())).toBe("callout[callout[a]|_] b");
    press(editor);
    expect(shape(editor.getJSON())).toBe("callout[callout[a]] _ b");
  });

  it("adds a line when it is the only one, so a new callout can be left by two", () => {
    const editor = bodyAt(docOf(callout(BLUE, p()), p("b")), 0);
    press(editor);
    expect(shape(editor.getJSON())).toBe("callout[_|_] b");
    const { $from } = editor.state.selection;
    expect($from.node(-1).type.name).toBe("callout");
    expect($from.index(-1)).toBe(1);
    press(editor);
    expect(shape(editor.getJSON())).toBe("callout[_] _ b");
  });

  it("adds a line in the middle instead of cutting the callout in two", () => {
    for (const nth of [0, 1]) {
      const lines = nth === 0 ? [p(), p("c")] : [p("a"), p(), p("c")];
      const editor = bodyAt(docOf(callout(BLUE, ...lines), p("b")), nth);
      press(editor);
      expect(shape(editor.getJSON())).toBe(
        nth === 0 ? "callout[_|_|c] b" : "callout[a|_|_|c] b",
      );
      expect(editor.state.selection.$from.index(-1)).toBe(nth + 1);
    }
  });

  it("splits a line with text as anywhere else", () => {
    const editor = bodyAt(docOf(callout(BLUE, p("ab")), p("b")), 0);
    act(() => {
      editor.commands.setTextSelection(editor.state.selection.from + 1);
    });
    press(editor);
    expect(shape(editor.getJSON())).toBe("callout[a|b] b");
  });

  it("lets a list in the callout end first", () => {
    const list: JSONContent = {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p("a")] },
        { type: "listItem", content: [p()] },
      ],
    };
    const editor = bodyAt(docOf(callout(BLUE, list), p("b")), 1);
    press(editor);
    expect(shape(editor.getJSON())).toBe(
      "callout[bulletList[listItem[a]]|_] b",
    );
  });

  it.each([
    ["Chromium's, flagged as composing", { isComposing: true }],
    // WebKit's confirming Enter: isComposing false, keyCode 229 (#737).
    ["WebKit's, which confirms a candidate", { keyCode: 229 }],
  ])("is not taken from an IME conversion: %s", (_, init) => {
    for (const [lines, nth] of [
      [[p("a"), p()], 1],
      [[p("a"), p(), p("c")], 1],
      [[p()], 0],
    ] as const) {
      const editor = bodyAt(docOf(callout(BLUE, ...lines), p("b")), nth);
      const before = editor.getJSON();
      press(editor, init);
      expect(editor.getJSON()).toEqual(before);
    }
  });
});
