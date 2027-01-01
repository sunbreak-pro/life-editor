import { describe, it, expect, afterEach } from "vitest";
import { Editor, type JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { createItemLinkNode } from "../src/notes/itemLinkNode";
import { createTableNodes } from "../src/notes/tableNodes";
import { createToggleNodes } from "../src/notes/toggleNodes";
import {
  canDeleteColumn,
  canDeleteRow,
  clearRow,
  columnName,
  deleteColumn,
  deleteRow,
  deleteTable,
  duplicateColumn,
  duplicateRow,
  duplicateTable,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  readTable,
  renameColumn,
  renameTable,
  sortRows,
} from "../src/notes/tableEdits";

/*
 * #3165 — what the table's grips and menus do to the document.
 *
 * Checked on a real headless Editor with the app's own table nodes, from row
 * and column numbers only. jsdom has no layout, so the pointer half of a drag
 * cannot be measured here; everything a drop does once it has its two numbers
 * can (rules/frontend.md, 座標に依存する入力経路を作らない).
 */

const TABLE_LABELS = {
  name: "Table name",
  namePlaceholder: "Name this table",
  addRow: "Add row",
  addColumn: "Add column",
};

function textCell(type: "tableHeader" | "tableCell", text: string) {
  return {
    type,
    content: [
      {
        type: "paragraph",
        ...(text === "" ? {} : { content: [{ type: "text", text }] }),
      },
    ],
  };
}

function row(type: "tableHeader" | "tableCell", texts: string[]) {
  return { type: "tableRow", content: texts.map((t) => textCell(type, t)) };
}

function table(
  header: string[] | null,
  body: string[][],
  attrs?: Record<string, unknown>,
): JSONContent {
  return {
    type: "table",
    ...(attrs ? { attrs } : {}),
    content: [
      ...(header ? [row("tableHeader", header)] : []),
      ...body.map((texts) => row("tableCell", texts)),
    ],
  };
}

const BEFORE: JSONContent = {
  type: "paragraph",
  content: [{ type: "text", text: "before" }],
};
const AFTER: JSONContent = {
  type: "paragraph",
  content: [{ type: "text", text: "after" }],
};

const PLAN = table(
  ["Day", "Focus"],
  [
    ["Mon", "Sync"],
    ["Tue", "Write"],
    ["Wed", "Rest"],
  ],
);

let editor: Editor;

function open(...content: JSONContent[]): Editor {
  const element = document.createElement("div");
  document.body.appendChild(element);
  editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({ trailingNode: false }),
      ...createTableNodes({ labels: TABLE_LABELS }),
      ...createToggleNodes({ labels: { untitled: "Untitled" } }),
      createItemLinkNode({ getOnNavigate: () => undefined }),
    ],
    content: { type: "doc", content },
  });
  return editor;
}

afterEach(() => {
  editor?.destroy();
});

/** Where the nth table of the document starts. */
function tablePos(nth = 0): number {
  const found: number[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "table") found.push(pos);
  });
  return found[nth];
}

/** The nth table as its texts, header cells marked with a "#". */
function grid(nth = 0): string[][] {
  const node = editor.state.doc.nodeAt(tablePos(nth));
  const rows: string[][] = [];
  node?.forEach((tableRow) => {
    const cells: string[] = [];
    tableRow.forEach((cell) => {
      const mark = cell.type.name === "tableHeader" ? "#" : "";
      cells.push(mark + cell.textContent);
    });
    rows.push(cells);
  });
  return rows;
}

/** Dispatch an edit as the menus do, and say whether there was one. */
function run(
  edit: (state: EditorState, pos: number) => Transaction | null,
): boolean {
  const tr = edit(editor.state, tablePos());
  if (tr) editor.view.dispatch(tr);
  return tr !== null;
}

/** Put the caret `offset` characters into the cell holding `text`. */
function caretIn(text: string, offset = 0) {
  let at = -1;
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text === text) at = pos;
  });
  editor.commands.setTextSelection(at + offset);
}

function caret(): { text: string; offset: number } {
  const { $head } = editor.state.selection;
  return { text: $head.parent.textContent, offset: $head.parentOffset };
}

describe("row edits", () => {
  it("inserts an empty body row where it is asked to", () => {
    open(BEFORE, PLAN, AFTER);
    // Above the first body row: still a row of plain cells, not of headers.
    expect(run((s, p) => insertRow(s, p, 1))).toBe(true);
    expect(grid()[1]).toEqual(["", ""]);
    expect(grid()[2]).toEqual(["Mon", "Sync"]);
    expect(run((s, p) => insertRow(s, p, 5))).toBe(true);
    expect(grid()).toHaveLength(6);
    expect(grid()[5]).toEqual(["", ""]);
  });

  it("never puts a row above the header row", () => {
    open(PLAN);
    expect(run((s, p) => insertRow(s, p, 0))).toBe(false);
    expect(run((s, p) => moveRow(s, p, 2, 0))).toBe(false);
    expect(run((s, p) => moveRow(s, p, 0, 2))).toBe(false);
  });

  it("copies a row right under itself", () => {
    open(PLAN);
    run((s, p) => duplicateRow(s, p, 2));
    expect(grid()).toEqual([
      ["#Day", "#Focus"],
      ["Mon", "Sync"],
      ["Tue", "Write"],
      ["Tue", "Write"],
      ["Wed", "Rest"],
    ]);
  });

  it("empties a row without removing it, and does nothing to an empty one", () => {
    open(PLAN);
    run((s, p) => clearRow(s, p, 1));
    expect(grid()[1]).toEqual(["", ""]);
    expect(grid()).toHaveLength(4);
    expect(run((s, p) => clearRow(s, p, 1))).toBe(false);
  });

  it("deletes a row, but not the header and not the last body row", () => {
    open(PLAN);
    run((s, p) => deleteRow(s, p, 1));
    expect(grid().map(([first]) => first)).toEqual(["#Day", "Tue", "Wed"]);
    expect(run((s, p) => deleteRow(s, p, 0))).toBe(false);
    run((s, p) => deleteRow(s, p, 1));
    expect(run((s, p) => deleteRow(s, p, 1))).toBe(false);
    expect(grid()).toEqual([
      ["#Day", "#Focus"],
      ["Wed", "Rest"],
    ]);
  });

  it("moves a row down and up by number alone", () => {
    open(PLAN);
    run((s, p) => moveRow(s, p, 1, 3));
    expect(grid().map(([first]) => first)).toEqual([
      "#Day",
      "Tue",
      "Wed",
      "Mon",
    ]);
    run((s, p) => moveRow(s, p, 3, 1));
    expect(grid().map(([first]) => first)).toEqual([
      "#Day",
      "Mon",
      "Tue",
      "Wed",
    ]);
    expect(run((s, p) => moveRow(s, p, 2, 2))).toBe(false);
  });

  it("moves the first row of a table that has no header row", () => {
    open(table(null, [["a"], ["b"], ["c"]]));
    run((s, p) => moveRow(s, p, 2, 0));
    expect(grid()).toEqual([["c"], ["a"], ["b"]]);
  });
});

describe("column edits", () => {
  it("inserts an empty column on either side, header cell included", () => {
    open(PLAN);
    run((s, p) => insertColumn(s, p, 0));
    run((s, p) => insertColumn(s, p, 3));
    expect(grid()[0]).toEqual(["#", "#Day", "#Focus", "#"]);
    expect(grid()[1]).toEqual(["", "Mon", "Sync", ""]);
  });

  it("keeps the header row a header row when it is the only row", () => {
    open(table(["Day"], []));
    run((s, p) => insertColumn(s, p, 1));
    expect(grid()).toEqual([["#Day", "#"]]);
  });

  it("copies a column right beside itself", () => {
    open(PLAN);
    run((s, p) => duplicateColumn(s, p, 0));
    expect(grid()[0]).toEqual(["#Day", "#Day", "#Focus"]);
    expect(grid()[2]).toEqual(["Tue", "Tue", "Write"]);
  });

  it("deletes a column, but not the last one", () => {
    open(PLAN);
    run((s, p) => deleteColumn(s, p, 0));
    expect(grid().map((cells) => cells.join())).toEqual([
      "#Focus",
      "Sync",
      "Write",
      "Rest",
    ]);
    expect(run((s, p) => deleteColumn(s, p, 0))).toBe(false);
  });

  it("moves a column by number alone, its header with it", () => {
    open(table(["A", "B", "C"], [["a", "b", "c"]]));
    run((s, p) => moveColumn(s, p, 0, 2));
    expect(grid()).toEqual([
      ["#B", "#C", "#A"],
      ["b", "c", "a"],
    ]);
    run((s, p) => moveColumn(s, p, 2, 1));
    expect(grid()[1]).toEqual(["b", "a", "c"]);
    expect(run((s, p) => moveColumn(s, p, 0, 3))).toBe(false);
  });

  it("writes the column's name into its header cell", () => {
    open(PLAN);
    run((s, p) => renameColumn(s, p, 1, "  Theme "));
    expect(grid()[0]).toEqual(["#Day", "#Theme"]);
    // The same name again, and no header row to write it in: nothing to do.
    expect(run((s, p) => renameColumn(s, p, 1, "Theme"))).toBe(false);
    run((s, p) => renameColumn(s, p, 1, ""));
    expect(grid()[0]).toEqual(["#Day", "#"]);

    editor.destroy();
    open(table(null, [["a"]]));
    expect(run((s, p) => renameColumn(s, p, 0, "Name"))).toBe(false);
  });
});

describe("sorting", () => {
  const MIXED = table(
    ["Item", "Order"],
    [
      ["項目 10", "first"],
      ["項目 2", "second"],
      ["", "third"],
      ["項目 2", "fourth"],
    ],
  );

  it("goes up with numbers by value, the header row staying first", () => {
    open(MIXED);
    run((s, p) => sortRows(s, p, 0, "ascending"));
    expect(grid()).toEqual([
      ["#Item", "#Order"],
      ["", "third"],
      ["項目 2", "second"],
      ["項目 2", "fourth"],
      ["項目 10", "first"],
    ]);
  });

  it("goes down with equal rows still in the order they had", () => {
    open(MIXED);
    run((s, p) => sortRows(s, p, 0, "descending"));
    expect(grid().map(([, second]) => second)).toEqual([
      "#Order",
      "first",
      "second",
      "fourth",
      "third",
    ]);
  });

  it("writes nothing when the rows are already in order", () => {
    open(PLAN);
    expect(run((s, p) => sortRows(s, p, 0, "ascending"))).toBe(false);
    expect(run((s, p) => sortRows(s, p, 0, "descending"))).toBe(true);
    expect(run((s, p) => sortRows(s, p, 0, "descending"))).toBe(false);
  });

  it("reads a cell that holds only a [[link]] by the link's label", () => {
    const link = (label: string): JSONContent => ({
      type: "tableRow",
      content: [
        {
          type: "tableCell",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "itemLink",
                  attrs: { id: `note-${label}`, role: "note", label },
                },
              ],
            },
          ],
        },
      ],
    });
    open({ type: "table", content: [link("b"), link("a")] });
    expect(run((s, p) => sortRows(s, p, 0, "ascending"))).toBe(true);
    expect(JSON.stringify(editor.getJSON())).toMatch(
      /"label":"a".*"label":"b"/,
    );
  });
});

describe("table edits", () => {
  it("copies the table right under itself, name and all", () => {
    open(BEFORE, table(["Day"], [["Mon"]], { name: "Weekly plan" }), AFTER);
    run((s, p) => duplicateTable(s, p));
    const { content = [] } = editor.getJSON();
    expect(content.map((node) => node.type)).toEqual([
      "paragraph",
      "table",
      "table",
      "paragraph",
    ]);
    expect(content[2]).toEqual(content[1]);
    expect(content[2].attrs?.name).toBe("Weekly plan");
  });

  it("deletes the table, and leaves a valid block where it was alone", () => {
    open(BEFORE, PLAN, AFTER);
    run((s, p) => deleteTable(s, p));
    expect(editor.getJSON().content).toEqual([BEFORE, AFTER]);

    editor.destroy();
    open({
      type: "toggleList",
      attrs: { open: true },
      content: [
        { type: "toggleSummary" },
        { type: "toggleContent", content: [PLAN] },
      ],
    });
    run((s, p) => deleteTable(s, p));
    expect(() => editor.state.doc.check()).not.toThrow();
    expect(tablePos()).toBeUndefined();
  });

  it("sets and clears the name, and skips the name it already has", () => {
    open(PLAN);
    run((s, p) => renameTable(s, p, " Weekly "));
    expect(editor.state.doc.nodeAt(0)?.attrs.name).toBe("Weekly");
    expect(run((s, p) => renameTable(s, p, "Weekly"))).toBe(false);
    run((s, p) => renameTable(s, p, "  "));
    expect(editor.state.doc.nodeAt(0)?.attrs.name).toBeNull();
  });

  it("does not tidy a stored name nobody changed", () => {
    // Written by something other than the field, which trims.
    open(table(["Day"], [["Mon"]], { name: " Weekly " }));
    expect(run((s, p) => renameTable(s, p, " Weekly "))).toBe(false);
    expect(run((s, p) => renameTable(s, p, "Weekly"))).toBe(true);
    editor.destroy();
    open(table(["Day"], [["Mon"]], { name: "" }));
    expect(run((s, p) => renameTable(s, p, ""))).toBe(false);
    editor.destroy();
    // A name of spaces is shown as none, so the field holds "".
    open(table(["Day"], [["Mon"]], { name: "  " }));
    expect(run((s, p) => renameTable(s, p, ""))).toBe(false);
  });
});

describe("what the menus read", () => {
  it("says when the last body row and the last column are left", () => {
    open(table(["A"], [["a"], ["b"]]), table(["A", "B"], [["a", "b"]]));
    const first = readTable(editor.state.doc, tablePos(0))!;
    expect([canDeleteRow(first), canDeleteColumn(first)]).toEqual([
      true,
      false,
    ]);
    const second = readTable(editor.state.doc, tablePos(1))!;
    expect([canDeleteRow(second), canDeleteColumn(second)]).toEqual([
      false,
      true,
    ]);
    expect(columnName(second, 1)).toBe("B");
  });

  it("answers null where there is no table", () => {
    open(BEFORE, PLAN);
    expect(readTable(editor.state.doc, 0)).toBeNull();
    expect(readTable(editor.state.doc, -1)).toBeNull();
    expect(readTable(editor.state.doc, 9999)).toBeNull();
    expect(insertRow(editor.state, 0, 1)).toBeNull();
  });
});

describe("Undo", () => {
  const edits: [
    string,
    (state: EditorState, pos: number) => Transaction | null,
  ][] = [
    ["insertRow", (s, p) => insertRow(s, p, 1)],
    ["duplicateRow", (s, p) => duplicateRow(s, p, 1)],
    ["clearRow", (s, p) => clearRow(s, p, 1)],
    ["deleteRow", (s, p) => deleteRow(s, p, 1)],
    ["moveRow", (s, p) => moveRow(s, p, 1, 3)],
    ["insertColumn", (s, p) => insertColumn(s, p, 1)],
    ["duplicateColumn", (s, p) => duplicateColumn(s, p, 1)],
    ["deleteColumn", (s, p) => deleteColumn(s, p, 1)],
    ["moveColumn", (s, p) => moveColumn(s, p, 0, 1)],
    ["sortRows", (s, p) => sortRows(s, p, 0, "descending")],
    ["renameColumn", (s, p) => renameColumn(s, p, 0, "Date")],
    ["duplicateTable", (s, p) => duplicateTable(s, p)],
    ["deleteTable", (s, p) => deleteTable(s, p)],
    ["renameTable", (s, p) => renameTable(s, p, "Plan")],
  ];

  it.each(edits)("takes %s back in one step, and only it", (_name, edit) => {
    open(BEFORE, PLAN, AFTER);
    // Typed in the table a moment before: the history plugin would join the
    // two into one step if the edit did not ask for its own.
    caretIn("Mon");
    editor.commands.insertContent("x");
    const before = editor.getJSON();

    expect(run(edit)).toBe(true);
    expect(editor.getJSON()).not.toEqual(before);
    expect(() => editor.state.doc.check()).not.toThrow();

    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });
});

describe("the caret", () => {
  it("stays in its cell when the rows or columns are moved", () => {
    open(BEFORE, PLAN, AFTER);
    caretIn("Write", 2);
    run((s, p) => moveRow(s, p, 2, 1));
    expect(caret()).toEqual({ text: "Write", offset: 2 });
    run((s, p) => moveRow(s, p, 3, 1));
    expect(caret()).toEqual({ text: "Write", offset: 2 });
    run((s, p) => moveColumn(s, p, 1, 0));
    expect(caret()).toEqual({ text: "Write", offset: 2 });
    run((s, p) => sortRows(s, p, 1, "ascending"));
    expect(caret()).toEqual({ text: "Write", offset: 2 });
  });

  it("is left alone outside the table, on both sides of it", () => {
    for (const text of ["before", "after"]) {
      open(BEFORE, PLAN, AFTER);
      caretIn(text, 3);
      run((s, p) => moveRow(s, p, 1, 3));
      run((s, p) => moveColumn(s, p, 0, 1));
      run((s, p) => sortRows(s, p, 1, "descending"));
      expect(caret()).toEqual({ text, offset: 3 });
      editor.destroy();
    }
  });

  it("does not take the caret from another table", () => {
    open(PLAN, table(["X"], [["other"], ["cell"]]));
    caretIn("other", 1);
    run((s, p) => moveRow(s, p, 1, 3));
    expect(grid(0).map(([first]) => first)).toEqual([
      "#Day",
      "Tue",
      "Wed",
      "Mon",
    ]);
    expect(caret()).toEqual({ text: "other", offset: 1 });
  });
});

describe("tables that are not a plain grid", () => {
  /** "Week" over two columns, as a paste from a spreadsheet brings. */
  const MERGED: JSONContent = {
    type: "table",
    content: [
      {
        type: "tableRow",
        content: [
          { ...textCell("tableHeader", "Week"), attrs: { colspan: 2 } },
        ],
      },
      row("tableCell", ["Mon", "Sync"]),
      row("tableCell", ["Tue", "Write"]),
    ],
  };

  it("refuses to copy, sort or move a table with a merged cell", () => {
    open(MERGED);
    expect(readTable(editor.state.doc, 0)?.hasMergedCells).toBe(true);
    expect(run((s, p) => duplicateRow(s, p, 1))).toBe(false);
    expect(run((s, p) => duplicateColumn(s, p, 0))).toBe(false);
    expect(run((s, p) => sortRows(s, p, 0, "descending"))).toBe(false);
    expect(run((s, p) => moveRow(s, p, 1, 2))).toBe(false);
    expect(run((s, p) => moveColumn(s, p, 0, 1))).toBe(false);
  });

  it("still inserts and deletes around the merged cell", () => {
    open(MERGED);
    run((s, p) => insertColumn(s, p, 1));
    run((s, p) => insertRow(s, p, 1));
    run((s, p) => deleteColumn(s, p, 2));
    expect(grid()).toEqual([["#Week"], ["", ""], ["Mon", ""], ["Tue", ""]]);
    expect(readTable(editor.state.doc, 0)?.map.problems).toBeNull();
  });

  it.each([
    ["insertColumn", (s: EditorState, p: number) => insertColumn(s, p, 1)],
    ["insertRow", (s: EditorState, p: number) => insertRow(s, p, 2)],
    [
      "duplicateColumn",
      (s: EditorState, p: number) => duplicateColumn(s, p, 1),
    ],
    ["moveColumn", (s: EditorState, p: number) => moveColumn(s, p, 1, 0)],
    ["sortRows", (s: EditorState, p: number) => sortRows(s, p, 1, "ascending")],
  ])(
    "takes rows of different lengths in %s, which one Undo takes back",
    (_name, edit) => {
      const ragged = table(["Day", "Focus"], [["Mon", "Sync"], ["Tue"]]);
      open(BEFORE, ragged, AFTER);
      expect(run(edit)).toBe(true);
      const widths = grid().map((cells) => cells.length);
      expect(new Set(widths).size).toBe(1);
      expect(grid().flat()).toContain("Tue");
      editor.commands.undo();
      // The short row keeps its new empty cell: prosemirror-tables pads such a
      // table on every change to the document, an Undo included.
      expect(grid()).toEqual([
        ["#Day", "#Focus"],
        ["Mon", "Sync"],
        ["Tue", ""],
      ]);
    },
  );
});

describe("a header row shorter than the rows under it", () => {
  const SHORT = table(
    ["H1", "H2"],
    [
      ["a", "b", "c"],
      ["d", "e", "f"],
    ],
  );

  it("reads the heading that is not there as empty", () => {
    open(SHORT);
    const shape = readTable(editor.state.doc, 0)!;
    expect([0, 1, 2].map((at) => columnName(shape, at))).toEqual([
      "H1",
      "H2",
      "",
    ]);
  });

  it.each<
    [
      string,
      (state: EditorState, pos: number) => Transaction | null,
      string[][],
    ]
  >([
    [
      "renameColumn",
      (s, p) => renameColumn(s, p, 2, "H3"),
      [
        ["#H1", "#H2", "#H3"],
        ["a", "b", "c"],
        ["d", "e", "f"],
      ],
    ],
    [
      "insertColumn",
      (s, p) => insertColumn(s, p, 2),
      [
        ["#H1", "#H2", "#", "#"],
        ["a", "b", "", "c"],
        ["d", "e", "", "f"],
      ],
    ],
    [
      "duplicateColumn",
      (s, p) => duplicateColumn(s, p, 1),
      [
        ["#H1", "#H2", "#H2", "#"],
        ["a", "b", "b", "c"],
        ["d", "e", "e", "f"],
      ],
    ],
    [
      "deleteColumn",
      (s, p) => deleteColumn(s, p, 0),
      [
        ["#H2", "#"],
        ["b", "c"],
        ["e", "f"],
      ],
    ],
    [
      "moveColumn",
      (s, p) => moveColumn(s, p, 2, 0),
      [
        ["#", "#H1", "#H2"],
        ["c", "a", "b"],
        ["f", "d", "e"],
      ],
    ],
    [
      "sortRows",
      (s, p) => sortRows(s, p, 2, "descending"),
      [
        ["#H1", "#H2", "#"],
        ["d", "e", "f"],
        ["a", "b", "c"],
      ],
    ],
    [
      "deleteRow",
      (s, p) => deleteRow(s, p, 1),
      [
        ["#H1", "#H2", "#"],
        ["d", "e", "f"],
      ],
    ],
    [
      "renameTable",
      (s, p) => renameTable(s, p, "Plan"),
      [
        ["#H1", "#H2", "#"],
        ["a", "b", "c"],
        ["d", "e", "f"],
      ],
    ],
  ])("keeps every heading over its column in %s", (_name, edit, expected) => {
    open(BEFORE, SHORT, AFTER);
    expect(run(edit)).toBe(true);
    expect(grid()).toEqual(expected);
    // An Undo, too, leaves the new empty cell at the end.
    editor.commands.undo();
    expect(grid()).toEqual([
      ["#H1", "#H2", "#"],
      ["a", "b", "c"],
      ["d", "e", "f"],
    ]);
  });

  it("keeps them there when a cell is typed in", () => {
    open(SHORT);
    caretIn("a", 1);
    editor.commands.insertContent("x");
    expect(grid()[0]).toEqual(["#H1", "#H2", "#"]);
  });

  it("leaves the other tables of the body alone", () => {
    open(SHORT, SHORT);
    run((s, p) => renameColumn(s, p, 2, "H3"));
    expect(grid(0)[0]).toEqual(["#H1", "#H2", "#H3"]);
    expect(grid(1)[0]).toEqual(["#H1", "#H2"]);

    editor.destroy();
    open(SHORT, SHORT);
    caretIn("a", 1);
    editor.commands.insertContent("x");
    expect(grid(0)[0]).toEqual(["#H1", "#H2", "#"]);
    expect(grid(1)[0]).toEqual(["#H1", "#H2"]);
  });
});
