import { describe, it, expect, afterEach } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { GapCursor } from "@tiptap/pm/gapcursor";
import StarterKit from "@tiptap/starter-kit";
import { createCalloutNode } from "../src/notes/calloutNode";
import { createTableNodes } from "../src/notes/tableNodes";
import { createToggleNodes } from "../src/notes/toggleNodes";
import {
  canWrapInCallout,
  deleteCallout,
  insertCallout,
  setCalloutColor,
  setCalloutEmoji,
  unwrapCallout,
  wrapInCallout,
} from "../src/notes/calloutEdits";

/*
 * #3148 — what the "/" menu, the format bar and the emoji button do to the
 * document, on a real headless Editor with the app's own nodes. Positions
 * only, so jsdom's missing layout is not in the way.
 */

const text = (t: string): JSONContent => ({ type: "text", text: t });
const p = (t = ""): JSONContent =>
  t === ""
    ? { type: "paragraph" }
    : { type: "paragraph", content: [text(t)] };
const callout = (
  attrs: Record<string, unknown>,
  ...content: JSONContent[]
): JSONContent => ({ type: "callout", attrs, content });
const list = (...items: string[]): JSONContent => ({
  type: "bulletList",
  content: items.map((t) => ({ type: "listItem", content: [p(t)] })),
});
const table = (t: string): JSONContent => ({
  type: "table",
  content: [
    { type: "tableRow", content: [{ type: "tableCell", content: [p(t)] }] },
  ],
});
const toggle = (summary: string, ...content: JSONContent[]): JSONContent => ({
  type: "toggleList",
  content: [
    { type: "toggleSummary", content: [text(summary)] },
    { type: "toggleContent", content },
  ],
});

/** The document as one line: "callout(default 💡)[p:a] p:b". */
function outline(node: JSONContent): string {
  const inner = (node.content ?? []).map(outline);
  switch (node.type) {
    case "doc":
      return inner.join(" ");
    case "text":
      return node.text ?? "";
    case "paragraph":
      return `p:${inner.join("")}`;
    case "callout": {
      const { color, emoji } = node.attrs ?? {};
      return `callout(${color} ${emoji ?? "-"})[${inner.join(" ")}]`;
    }
    default:
      return `${node.type}[${inner.join(" ")}]`;
  }
}

let editor: Editor;

function open(...content: JSONContent[]): void {
  const element = document.createElement("div");
  document.body.appendChild(element);
  editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({ trailingNode: false }),
      createCalloutNode({ labels: { openPicker: "Pick" } }),
      ...createTableNodes({
        labels: {
          name: "Name",
          namePlaceholder: "Name",
          addRow: "Row",
          addColumn: "Column",
        },
      }),
      ...createToggleNodes({ labels: { untitled: "Untitled" } }),
    ],
    content: { type: "doc", content },
  });
}

afterEach(() => editor?.destroy());

const now = (): string => outline(editor.getJSON());

/** The position of a text in the document. */
function at(t: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.isText && node.text?.includes(t)) {
      found = pos + node.text.indexOf(t);
    }
  });
  if (found === -1) throw new Error(`no "${t}" in the document`);
  return found;
}

/** Where the nth callout starts, in document order. */
function calloutPos(nth = 0): number {
  const found: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "callout") found.push(pos);
  });
  const pos = found[nth];
  if (pos === undefined) throw new Error("no such callout");
  return pos;
}

const caret = (from: number, to = from): void => {
  editor.commands.setTextSelection({ from, to });
};

type Edit = (state: EditorState) => Transaction | null;

/** Dispatch the edit, and check that ONE undo takes back it and only it. */
function run(edit: Edit): string {
  const before = editor.getJSON();
  const tr = edit(editor.state);
  if (!tr) throw new Error("nothing to do");
  editor.view.dispatch(tr);
  const after = now();
  editor.commands.undo();
  expect(editor.getJSON()).toEqual(before);
  editor.commands.redo();
  expect(now()).toBe(after);
  return after;
}

/** The chain of node types around the caret, without the document. */
function around(): string[] {
  const { $from } = editor.state.selection;
  return Array.from({ length: $from.depth }, (_, i) => $from.node(i + 1)).map(
    (node) => node.type.name,
  );
}

describe("insertCallout (#3148)", () => {
  it("replaces an empty line, grey with a bulb, and puts the caret in it", () => {
    open(p("a"), p(), p("b"));
    caret(4);
    expect(run(insertCallout)).toBe("p:a callout(default 💡)[p:] p:b");
    expect(editor.getJSON().content?.[1].attrs).toEqual({
      iconName: "Lightbulb",
      color: "default",
      emoji: "💡",
      showIcon: true,
    });
  });

  it("leaves the caret on the callout's empty line", () => {
    open(p("a"), p());
    caret(4);
    editor.view.dispatch(insertCallout(editor.state)!);
    expect(around()).toEqual(["callout", "paragraph"]);
    editor.view.dispatch(editor.state.tr.insertText("x"));
    expect(now()).toBe("p:a callout(default 💡)[p:x]");
  });

  it("goes below a line with text", () => {
    open(p("abc"), p("next"));
    caret(at("abc") + 1);
    expect(run(insertCallout)).toBe("p:abc callout(default 💡)[p:] p:next");
  });

  it("goes below a whole list or table, even from an empty item", () => {
    open(list("one", "two"), p("next"));
    caret(at("one"));
    expect(run(insertCallout)).toBe(
      "bulletList[listItem[p:one] listItem[p:two]] callout(default 💡)[p:] p:next",
    );
    editor.destroy();

    open(table(""), p("next"));
    caret(4);
    expect(around()).toContain("tableCell");
    expect(run(insertCallout)).toBe(
      "table[tableRow[tableCell[p:]]] callout(default 💡)[p:] p:next",
    );
  });

  it("nests in a callout and stays inside a toggle", () => {
    open(callout({ color: "blue" }, p("a"), p()), p("after"));
    caret(at("a") + 3);
    expect(run(insertCallout)).toBe(
      "callout(blue -)[p:a callout(default 💡)[p:]] p:after",
    );
    editor.destroy();

    open(toggle("head", list("in")), p("after"));
    caret(at("in"));
    expect(run(insertCallout)).toBe(
      "toggleList[toggleSummary[head] toggleContent[bulletList[listItem[p:in]] callout(default 💡)[p:]]] p:after",
    );
    editor.destroy();

    // The summary holds one line of text, so the callout goes below the toggle.
    open(toggle("head", p("in")), p("after"));
    caret(at("head"));
    expect(run(insertCallout)).toBe(
      "toggleList[toggleSummary[head] toggleContent[p:in]] callout(default 💡)[p:] p:after",
    );
  });
});

describe("wrapInCallout (#3148)", () => {
  it("wraps the caret's line", () => {
    open(p("a"), p("b"), p("c"));
    caret(at("b"));
    expect(run(wrapInCallout)).toBe("p:a callout(default 💡)[p:b] p:c");
  });

  it("wraps every selected line in one callout and keeps the selection", () => {
    open(p("one"), p("two"), p("three"));
    caret(at("one") + 1, at("two") + 2);
    const selected = () => {
      const { from, to } = editor.state.selection;
      return editor.state.doc.textBetween(from, to, "|");
    };
    expect(selected()).toBe("ne|tw");
    editor.view.dispatch(wrapInCallout(editor.state)!);
    expect(now()).toBe("callout(default 💡)[p:one p:two] p:three");
    expect(selected()).toBe("ne|tw");
    editor.commands.undo();
    expect(now()).toBe("p:one p:two p:three");
  });

  it("leaves out a line the selection only touches", () => {
    open(p("one"), p("two"), p("three"));
    // Shift + Down from the start of "one".
    caret(at("one"), at("two"));
    expect(run(wrapInCallout)).toBe(
      "callout(default 💡)[p:one] p:two p:three",
    );
    editor.commands.undo();
    // From the end of "one" into "two".
    caret(at("one") + 3, at("two") + 1);
    expect(run(wrapInCallout)).toBe(
      "p:one callout(default 💡)[p:two] p:three",
    );
  });

  it("takes a list or a table whole, never a piece of it", () => {
    open(list("one", "two"), p("next"));
    caret(at("one"), at("one") + 2);
    expect(run(wrapInCallout)).toBe(
      "callout(default 💡)[bulletList[listItem[p:one] listItem[p:two]]] p:next",
    );
    editor.destroy();

    open(p("a"), table("cell"));
    caret(at("cell"));
    expect(run(wrapInCallout)).toBe(
      "p:a callout(default 💡)[table[tableRow[tableCell[p:cell]]]]",
    );
  });

  it("nests inside a callout and inside a toggle", () => {
    open(callout({ color: "green", emoji: "✅" }, p("a"), p("b")));
    caret(at("b"));
    expect(run(wrapInCallout)).toBe(
      "callout(green ✅)[p:a callout(default 💡)[p:b]]",
    );
    editor.destroy();

    open(toggle("head", p("one"), p("two")));
    caret(at("one"), at("two") + 1);
    expect(run(wrapInCallout)).toBe(
      "toggleList[toggleSummary[head] toggleContent[callout(default 💡)[p:one p:two]]]",
    );
  });

  it("takes the whole callout when the selection runs out of it", () => {
    open(callout({ color: "red" }, p("a"), p("b")), p("c"));
    caret(at("b"), at("c") + 1);
    expect(run(wrapInCallout)).toBe(
      "callout(default 💡)[callout(red -)[p:a p:b] p:c]",
    );
  });

  it("wraps the whole body when everything is selected", () => {
    open(p("a"), { type: "horizontalRule" }, p("b"));
    editor.commands.selectAll();
    expect(run(wrapInCallout)).toBe(
      "callout(default 💡)[p:a horizontalRule[] p:b]",
    );
  });

  it("wraps a block that is selected as a whole", () => {
    open(p("a"), { type: "horizontalRule" });
    editor.view.dispatch(
      editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 3)),
    );
    expect(run(wrapInCallout)).toBe("p:a callout(default 💡)[horizontalRule[]]");
  });

  it("has nothing to wrap where no line is selected", () => {
    open(table("a"), table("b"));
    const between = editor.state.doc.resolve(
      editor.state.doc.firstChild!.nodeSize,
    );
    const state = editor.state.apply(
      editor.state.tr.setSelection(new GapCursor(between)),
    );
    expect(canWrapInCallout(state)).toBe(false);
    expect(wrapInCallout(state)).toBeNull();
    expect(canWrapInCallout(editor.state)).toBe(true);
  });
});

describe("unwrapCallout (#3148)", () => {
  it("leaves the content where it was, and the caret in it", () => {
    open(p("x"), callout({ color: "blue" }, p("a"), list("b")), p("y"));
    caret(at("b") + 1);
    expect(run((s) => unwrapCallout(s, calloutPos()))).toBe(
      "p:x p:a bulletList[listItem[p:b]] p:y",
    );
    expect(around()).toEqual(["bulletList", "listItem", "paragraph"]);
    expect(editor.state.selection.from).toBe(at("b") + 1);
  });

  it("takes only the callout it was given, inner or outer", () => {
    const nested = callout(
      { color: "default", emoji: "💡" },
      p("a"),
      callout({ color: "green", emoji: "✅" }, p("b")),
      p("c"),
    );
    open(nested);
    expect(run((s) => unwrapCallout(s, calloutPos(1)))).toBe(
      "callout(default 💡)[p:a p:b p:c]",
    );
    editor.commands.undo();
    expect(run((s) => unwrapCallout(s, calloutPos(0)))).toBe(
      "p:a callout(green ✅)[p:b] p:c",
    );
  });
});

describe("deleteCallout (#3148)", () => {
  it("takes the callout and what is in it", () => {
    open(p("x"), callout({ color: "blue" }, p("a")), p("y"));
    expect(run((s) => deleteCallout(s, calloutPos()))).toBe("p:x p:y");
  });

  it("leaves an empty line where a block has to stay", () => {
    open(callout({ color: "red" }, callout({ color: "blue" }, p("a"))));
    caret(at("a"));
    expect(run((s) => deleteCallout(s, calloutPos(1)))).toBe(
      "callout(red -)[p:]",
    );
    editor.commands.undo();
    expect(run((s) => deleteCallout(s, calloutPos(0)))).toBe("p:");
  });

  it("keeps the caret in the line it leaves, not in the next block", () => {
    open(callout({ color: "red" }, callout({}, p("a"))), p("next"));
    caret(at("a"));
    editor.view.dispatch(deleteCallout(editor.state, calloutPos(1))!);
    expect(around()).toEqual(["callout", "paragraph"]);
  });
});

describe("the emoji and the colour (#3148)", () => {
  it("are changed one Undo step at a time, and only on that callout", () => {
    open(callout({ color: "blue" }, p("a")), callout({ color: "red" }, p("b")));
    const pos = calloutPos(1);
    for (const edit of [
      (s: EditorState) => setCalloutColor(s, pos, "green"),
      (s: EditorState) => setCalloutColor(s, pos, "purple"),
      (s: EditorState) => setCalloutEmoji(s, pos, "🔥"),
    ]) {
      editor.view.dispatch(edit(editor.state)!);
    }
    expect(now()).toBe("callout(blue -)[p:a] callout(purple 🔥)[p:b]");
    editor.commands.undo();
    expect(now()).toBe("callout(blue -)[p:a] callout(purple -)[p:b]");
    editor.commands.undo();
    expect(now()).toBe("callout(blue -)[p:a] callout(green -)[p:b]");
  });

  it("do not move a position that is being followed", () => {
    open(p("x"), callout({ color: "blue" }, p("a")));
    const pos = calloutPos();
    for (const tr of [
      setCalloutColor(editor.state, pos, "green"),
      setCalloutEmoji(editor.state, pos, "🔥"),
    ]) {
      expect(tr?.mapping.mapResult(pos).deleted).toBe(false);
    }
  });

  it("turn an old switched-off emoji back on when one is chosen", () => {
    open(callout({ color: "blue", emoji: "🔥", showIcon: false }, p("a")));
    const pos = calloutPos();
    // It shows none already, so "none" is no change.
    expect(setCalloutEmoji(editor.state, pos, null)).toBeNull();
    run((s) => setCalloutEmoji(s, pos, "🔥"));
    expect(editor.getJSON().content?.[0].attrs).toMatchObject({
      emoji: "🔥",
      showIcon: true,
    });
  });

  it("take the emoji off", () => {
    open(callout({ color: "blue", emoji: "🔥" }, p("a")));
    expect(run((s) => setCalloutEmoji(s, calloutPos(), null))).toBe(
      "callout(blue -)[p:a]",
    );
  });

  it("are no change when they are what is there", () => {
    open(callout({ color: "blue", emoji: "🔥" }, p("a")));
    expect(setCalloutColor(editor.state, 0, "blue")).toBeNull();
    expect(setCalloutEmoji(editor.state, 0, "🔥")).toBeNull();
  });
});

describe("an edit right after typing (#3148)", () => {
  it.each<[string, Edit]>([
    ["insert", insertCallout],
    ["wrap", wrapInCallout],
    ["unwrap", (s) => unwrapCallout(s, 0)],
    ["delete", (s) => deleteCallout(s, 0)],
  ])("is undone without the typing: %s", (_, edit) => {
    open(callout({ color: "blue" }, p("a")));
    caret(at("a") + 1);
    editor.view.dispatch(editor.state.tr.insertText("bc"));
    run(edit);
    editor.commands.undo();
    expect(now()).toBe("callout(blue -)[p:abc]");
  });
});

describe("a callout that is gone (#3148)", () => {
  it("is left alone by every edit that takes a position", () => {
    open(p("a"), callout({ color: "blue" }, p("b")));
    const gone = calloutPos();
    caret(at("a"));
    editor.view.dispatch(deleteCallout(editor.state, gone)!);
    for (const pos of [gone, 0, -1, 9999]) {
      const { state } = editor;
      expect(unwrapCallout(state, pos)).toBeNull();
      expect(deleteCallout(state, pos)).toBeNull();
      expect(setCalloutColor(state, pos, "red")).toBeNull();
      expect(setCalloutEmoji(state, pos, "🔥")).toBeNull();
    }
  });
});
