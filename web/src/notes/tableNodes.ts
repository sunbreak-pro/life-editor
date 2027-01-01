import type { Editor, Extensions } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { fixTables, TableMap } from "@tiptap/pm/tables";
import {
  Decoration,
  DecorationSet,
  type EditorView,
  type ViewMutationRecord,
} from "@tiptap/pm/view";
import {
  Table,
  TableRow,
  TableHeader,
  TableCell,
  TableView,
  type TableOptions,
} from "@tiptap/extension-table";
import { FOCUS_RING, isImeComposing } from "@life-editor/shared";
import {
  insertColumn,
  insertRow,
  padShortRows,
  readTable,
  renameTable,
} from "./tableEdits";

/*
 * table / tableRow / tableHeader / tableCell — the four nodes the MCP server
 * writes for a `table` block (#1579).
 *
 * The MCP server writes tables through `tiptapJsonBuilder.table()`, which
 * builds exactly this shape: a `table` of `tableRow`s, the first row built
 * from `tableHeader` cells and the rest from `tableCell`s, each cell holding a
 * paragraph. `generate_content` fed it a `table` block until #3044 retired the
 * tool; since then `markdownToTiptap` builds it from a GFM `| a | b |` table.
 * The web editor's schema knew none of the four.
 *
 * That is not a table drawing badly. RichTextEditor sets
 * `enableContentCheck: true`, so ONE unknown node rejects the WHOLE document;
 * onContentError only console.warns, TipTap comes up empty, and the 800ms
 * autosave writes that empty document back over the real body. Opening the
 * note once was enough to lose all of it. This is the same failure #1521 hit
 * with `callout`, on the sibling node type that PR named on its way out.
 *
 * Registered UNCONDITIONALLY by RichTextEditor, like itemLink, attachment
 * (#1404) and callout (#1521): a note authored through one surface has to open
 * on every other one. Since #1903 this surface authors tables too — the "/"
 * menu's table item builds the same shape tiptapJsonBuilder does — so the
 * rule now cuts both ways rather than only inwards.
 *
 * WHY THE PACKAGE, NOT A HAND-WRITTEN NODE. callout got a hand-written
 * `Node.create` because it is a div with two attributes. A table is not: cells
 * carry colspan / rowspan / colwidth, and the editing behaviour that keeps a
 * table well-formed while it is typed in (cell selection, Tab between cells,
 * the repair pass) lives in prosemirror-tables' `tableEditing` plugin, which
 * needs a `tableRole` on each node spec — a field @tiptap/core only declares
 * for this package. Hand-rolling the schema without it would leave a document
 * that opens but degrades as soon as it is edited, which is the bug again with
 * more steps. The pre-Tauri app used these same packages (`frontend/
 * package.json` at git tag `pre-tauri-removal`), so notes it wrote parse as
 * the same nodes.
 *
 * The version is deliberately the one the editor already runs: this package
 * pins @tiptap/core and @tiptap/pm to an EXACT version in its peer deps, so
 * taking the newest would have dragged the whole editor stack from 3.23.4 to
 * 3.31.3 inside a bug fix. 3.23.4 matches what is installed, and the lockfile
 * gains one package.
 */

/**
 * A table's name (#2011), or null when it has none.
 *
 * Tables written before #2011, and every table the MCP builder writes, carry
 * no `name` at all; the attribute's default makes those null, and this reads
 * a blank string the same way so an emptied field does not leave "" behind.
 */
export function tableNameOf(
  node: ProseMirrorNode | null | undefined,
): string | null {
  const name: unknown = node?.attrs.name;
  return typeof name === "string" && name.trim() !== "" ? name : null;
}

/** Already-translated copy for the controls the table draws itself. */
export interface TableNodeLabels {
  /** Accessible name of the name field. */
  name: string;
  namePlaceholder: string;
  addRow: string;
  addColumn: string;
}

/**
 * The table's node view: the package's own TableView, plus the parts drawn
 * around the grid — the name above it (#2011), and since #3165 the field that
 * edits the name in place and the "add a row" / "add a column" bars.
 *
 * All of them are drawn by the view rather than as document content, because
 * the name is an attribute and the bars are controls. That keeps the table's
 * shape the one the MCP builder writes (#1579): four node types and nothing
 * else, so a named table still opens on a surface that does not know about
 * names, and an unnamed one opens here unchanged.
 *
 * They sit inside `div.tableWrapper` but outside `contentDOM` (the tbody).
 * TableView.ignoreMutation already tells ProseMirror to leave changes there
 * alone, and `stopEvent` keeps the keys and clicks they receive from being
 * read as typing in the body.
 *
 * WHO SEES WHICH PART IS CSS (web/src/index.css). The plain name is for a
 * surface that only reads and for a phone, where TableControls edits it; the
 * field and the bars are for `.note-editor--table-grips` on an editable body.
 * Locking a note flips `contenteditable` without an `update`, so a view that
 * decided it here would keep the field it drew before the lock.
 */
class NoteTableView extends TableView {
  private readonly editor: Editor;
  private readonly getPos: () => number | undefined;
  private readonly nameText: HTMLDivElement;
  private readonly nameField: HTMLInputElement;
  private readonly rail: HTMLDivElement;
  private readonly controls: HTMLElement[];
  private drawnName: string | null = null;
  /**
   * The table being named: where it is now, from the moment the field takes
   * the focus, or null. NOT `getPos()` when the name is written. ProseMirror
   * keeps an element it can use again, so a body that came from another device
   * can leave this view, its field and what was typed in it on a different
   * table (#3165).
   */
  private namingAt: number | null = null;

  constructor(
    node: ProseMirrorNode,
    cellMinWidth: number,
    editor: Editor,
    getPos: () => number | undefined,
    labels: TableNodeLabels,
  ) {
    super(node, cellMinWidth);
    this.editor = editor;
    this.getPos = getPos;

    const title = element("div", "note-table-title");
    this.nameText = element("div", "note-table-name");
    this.nameField = element("input", `note-table-name-field ${FOCUS_RING}`);
    this.nameField.type = "text";
    this.nameField.placeholder = labels.namePlaceholder;
    this.nameField.setAttribute("aria-label", labels.name);
    this.nameField.addEventListener("keydown", this.onFieldKey);
    this.nameField.addEventListener("focus", this.onFieldFocus);
    this.nameField.addEventListener("blur", this.onFieldBlur);
    title.append(this.nameText, this.nameField);

    /*
     * The "add a column" bar stands on the header row, right after the last
     * column. Only the table's own layout knows where that is, so the bar is
     * laid out by it: a row of no height above the tbody, one blank cell per
     * column and the bar in the cell after them. Divs drawn as table parts,
     * because a second `thead` would be announced as a row of the table and
     * would match every `th` / `td` rule and lookup meant for the real cells.
     */
    this.rail = element("div", "note-table-rail");
    const railRow = element("div", "note-table-rail__row");
    const slot = element("div", "note-table-rail__slot");
    const slotBox = element("div", "note-table-rail__slot-box");
    slotBox.append(
      this.addButton(labels.addColumn, "note-table-add-column", (state, pos) =>
        insertColumn(state, pos, readTable(state.doc, pos)?.map.width ?? -1),
      ),
    );
    slot.append(slotBox);
    railRow.append(slot);
    this.rail.append(railRow);

    const addRow = this.addButton(
      labels.addRow,
      "note-table-add-row",
      (state, pos) =>
        insertRow(state, pos, readTable(state.doc, pos)?.map.height ?? -1),
    );

    this.controls = [title, this.rail, addRow];
    for (const control of this.controls) {
      control.setAttribute("contenteditable", "false");
    }
    this.dom.insertBefore(title, this.table);
    this.table.insertBefore(this.rail, this.contentDOM);
    this.dom.append(addRow);

    this.drawRail(node);
    this.nameText.hidden = true;
    this.drawName(node);
  }

  update(node: ProseMirrorNode): boolean {
    if (!super.update(node)) return false;
    this.drawRail(node);
    this.drawName(node);
    return true;
  }

  stopEvent(event: Event): boolean {
    return this.isControl(event.target);
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    // A caret in the name field is the field's, not a selection of the body.
    if (mutation.type === "selection") return this.isControl(mutation.target);
    return super.ignoreMutation(mutation);
  }

  destroy(): void {
    this.stopNaming();
  }

  private isControl(target: EventTarget | null): boolean {
    return (
      target instanceof Node &&
      this.controls.some((control) => control.contains(target))
    );
  }

  /** Redrawn only when the name changed, so a draft being typed survives. */
  private drawName(node: ProseMirrorNode): void {
    const name = tableNameOf(node);
    if (name === this.drawnName) return;
    this.drawnName = name;
    this.nameText.textContent = name ?? "";
    this.nameText.hidden = name === null;
    this.nameField.value = name ?? "";
    this.nameField.title = name ?? "";
  }

  private drawRail(node: ProseMirrorNode): void {
    const row = this.rail.firstElementChild;
    const columns = TableMap.get(node).width;
    while (row && row.childElementCount <= columns) {
      row.prepend(element("div", "note-table-rail__blank"));
    }
    while (row && row.childElementCount > columns + 1) {
      row.firstElementChild?.remove();
    }
  }

  private addButton(
    label: string,
    className: string,
    edit: (state: EditorState, pos: number) => Transaction | null,
  ): HTMLButtonElement {
    const button = element(
      "button",
      `note-table-add ${className} ${FOCUS_RING}`,
    );
    button.type = "button";
    const plus = element("span", "");
    plus.textContent = "＋";
    plus.setAttribute("aria-hidden", "true");
    button.append(plus, ` ${label}`);
    button.setAttribute("aria-label", label);
    // The press must not take the caret out of the body.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => this.apply(edit));
    return button;
  }

  /** `isEditable` is read at the press: the note may have been locked since. */
  private apply(
    edit: (state: EditorState, pos: number) => Transaction | null,
  ): void {
    const pos = this.getPos();
    if (pos === undefined || this.editor.isDestroyed) return;
    if (!this.editor.isEditable) return;
    const tr = edit(this.editor.state, pos);
    if (tr) this.editor.view.dispatch(tr);
  }

  /** The name is one Undo step, not one per letter. */
  private commitName(): void {
    const at = this.namingAt;
    const typed = this.nameField.value;
    this.namingAt = null;
    if (at !== null && typed !== (this.drawnName ?? "")) {
      this.apply((state) => renameTable(state, at, typed));
    }
    // What is stored: trimmed, or the old name when nothing was written.
    this.nameField.value = this.drawnName ?? "";
  }

  private stopNaming(): void {
    this.namingAt = null;
    window.removeEventListener("keydown", this.onFieldEscape, true);
    this.editor.off("beforeTransaction", this.onBeforeChange);
    this.editor.off("transaction", this.onChange);
  }

  /*
   * The table being named is gone, or was replaced by another device's version
   * of it, and the two cannot be told apart. The draft is dropped, and the
   * focus with it: the keys still to come would otherwise name whichever table
   * the field is on next.
   *
   * Before the redraw, because the redraw can take the field out of the page,
   * which is leaving it. `namingAt` goes first, because leaving a field ends an
   * IME conversion, which types its text into it.
   */
  private readonly onBeforeChange = ({
    transaction,
  }: {
    transaction: Transaction;
  }): void => {
    if (this.namingAt === null) return;
    // `deleted` and not `deletedAfter`, which a plain insertion here sets too.
    if (!transaction.mapping.mapResult(this.namingAt).deleted) return;
    this.namingAt = null;
    this.nameField.blur();
  };

  private readonly onChange = ({
    transaction,
    appendedTransactions,
  }: {
    transaction: Transaction;
    appendedTransactions: Transaction[];
  }): void => {
    if (this.namingAt === null) return;
    for (const { mapping } of [transaction, ...appendedTransactions]) {
      this.namingAt = mapping.map(this.namingAt);
    }
  };

  /** Hand the focus to the table: to the caret if it is there already. */
  private leaveField(): void {
    const pos = this.getPos();
    if (pos === undefined || this.editor.isDestroyed) return;
    const { view, state } = this.editor;
    const { from } = state.selection;
    if (from <= pos || from >= pos + this.node.nodeSize) {
      view.dispatch(
        state.tr.setSelection(TextSelection.near(state.doc.resolve(pos + 1))),
      );
    }
    view.focus();
  }

  private readonly onFieldKey = (event: KeyboardEvent): void => {
    // An Enter that closes an IME conversion is the conversion's (#551).
    if (event.key !== "Enter" || isImeComposing(event)) return;
    event.preventDefault();
    this.commitName();
    this.leaveField();
  };

  private readonly onFieldFocus = (): void => {
    // An abandoned IME conversion can type into the field after it was left.
    const shown = this.drawnName ?? "";
    if (this.nameField.value !== shown) this.nameField.value = shown;
    this.namingAt = this.getPos() ?? null;
    window.addEventListener("keydown", this.onFieldEscape, true);
    this.editor.on("beforeTransaction", this.onBeforeChange);
    this.editor.on("transaction", this.onChange);
  };

  private readonly onFieldBlur = (): void => {
    this.commitName();
    this.stopNaming();
  };

  /*
   * Escape drops the draft. Heard on the window while the field has the focus,
   * because the template editor and the todo panel are dialogs: theirs is a
   * capture listener on `document`, which would close the dialog, and the
   * unsaved body with it, before the key ever reached the field.
   */
  private readonly onFieldEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || isImeComposing(event)) return;
    event.preventDefault();
    event.stopPropagation();
    this.nameField.value = this.drawnName ?? "";
    this.leaveField();
  };
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.className = className;
  return created;
}

/* ---- the row or column a menu or a drag is about (#3165) ---- */

/** Put on the cells of the target row or column; painted in index.css. */
const TARGET_CLASS = "note-table-target";

export interface TableTarget {
  tablePos: number;
  axis: "row" | "column";
  index: number;
}

const tableTargetKey = new PluginKey<DecorationSet>("noteTableTarget");

/**
 * Tint one row or column, or none. A decoration and not a class written on the
 * cells: ProseMirror owns those elements, and reads an attribute it did not
 * write as an edit to undo. Nothing in the document changes, so there is
 * nothing to save and no Undo step.
 */
export function markTableTarget(
  view: EditorView,
  target: TableTarget | null,
): void {
  const shown = tableTargetKey.getState(view.state);
  if (!target && (!shown || shown === DecorationSet.empty)) return;
  view.dispatch(
    view.state.tr
      .setMeta(tableTargetKey, target)
      // StarterKit's TrailingNode answers ANY transaction on a body that ends
      // in a table with a paragraph after it, and that is an edit: looking at
      // a menu would save the note.
      .setMeta("skipTrailingNode", true),
  );
}

function targetDecorations(
  doc: ProseMirrorNode,
  { tablePos, axis, index }: TableTarget,
): DecorationSet {
  const table = readTable(doc, tablePos);
  if (!table) return DecorationSet.empty;
  const { map, node } = table;
  const [end, bottom] = [map.width, map.height];
  const cells = map.cellsInRect(
    axis === "row"
      ? { left: 0, right: end, top: index, bottom: index + 1 }
      : { left: index, right: index + 1, top: 0, bottom },
  );
  return DecorationSet.create(
    doc,
    // 0 is the map's answer for a cell a short row does not have.
    cells.filter(Boolean).map((pos) => {
      const from = tablePos + 1 + pos;
      const size = node.nodeAt(pos)?.nodeSize ?? 0;
      return Decoration.node(from, from + size, { class: TARGET_CLASS });
    }),
  );
}

/**
 * Pad the short rows of a table that changed before the package does, which in
 * some tables puts the new cells in front (padShortRows). tableEdits pads the
 * table it is about to change; this is for the changes made elsewhere, typing
 * in a cell and an Undo among them.
 */
function shortRowPlugin(): Plugin {
  return new Plugin({
    appendTransaction: (_transactions, before, state) => {
      // The package's own look at the changed tables. It finds nothing wrong
      // nearly always, and the walks below are for the rest.
      if (!fixTables(state, before)) return null;
      const unchanged = new Set<ProseMirrorNode>();
      before.doc.descendants((node) => {
        if (node.type.name === "table") unchanged.add(node);
      });
      const { tr } = state;
      state.doc.descendants((node, pos) => {
        if (node.type.name !== "table" || unchanged.has(node)) return;
        padShortRows(tr, tr.mapping.map(pos));
      });
      return tr.docChanged ? tr : null;
    },
  });
}

function tableTargetPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: tableTargetKey,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, shown) => {
        const target: TableTarget | null | undefined =
          tr.getMeta(tableTargetKey);
        if (target) return targetDecorations(tr.doc, target);
        if (target === null) return DecorationSet.empty;
        return tr.docChanged ? shown.map(tr.mapping, tr.doc) : shown;
      },
    },
    props: {
      decorations: (state) => tableTargetKey.getState(state),
    },
  });
}

interface NoteTableOptions extends TableOptions {
  labels: TableNodeLabels;
}

/**
 * The table node with its name (#2011). `data-name` is its HTML form, so a
 * copied table keeps its name when pasted into another note.
 *
 * Bodies saved while a table could be tagged (#2094, removed by #2761) may
 * still carry a `tableId` attribute. It is no longer declared, and
 * ProseMirror builds a node from the declared attributes only, so the old
 * value is dropped on load instead of failing the content check; the next
 * save writes the body without it.
 */
const NamedTable = Table.extend<NoteTableOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      labels: { name: "", namePlaceholder: "", addRow: "", addColumn: "" },
    } as NoteTableOptions;
  },

  addNodeView() {
    return ({ node, getPos }) =>
      new NoteTableView(
        node,
        this.options.cellMinWidth,
        this.editor,
        getPos,
        this.options.labels,
      );
  },

  addProseMirrorPlugins() {
    return [shortRowPlugin(), ...(this.parent?.() ?? []), tableTargetPlugin()];
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      name: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute("data-name") || null,
        renderHTML: (attributes: Record<string, unknown>) =>
          typeof attributes.name === "string" && attributes.name !== ""
            ? { "data-name": attributes.name }
            : {},
      },
    };
  },
});

/**
 * Build the table nodes for RichTextEditor's extension list.
 *
 * `resizable` stays off: column-width dragging is out of scope on purpose
 * (#1903, #3165). It is spelled out rather than left to the default because it
 * is a decision, and because with it on the package's columnResizing plugin
 * would register a node view of its own over NoteTableView.
 *
 * `div.tableWrapper`, the element the view is, is the scroll container
 * web/src/index.css hangs `overflow-x: auto` on, so an MCP table wider than
 * the note pane scrolls itself instead of stretching the pane.
 */
export function createTableNodes(options: {
  labels: TableNodeLabels;
}): Extensions {
  return [
    NamedTable.configure({ resizable: false, labels: options.labels }),
    TableRow,
    TableHeader,
    TableCell,
  ];
}
