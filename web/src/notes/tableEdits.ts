import {
  createChainableState,
  getText,
  getTextSerializersFromSchema,
} from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import {
  addColumn,
  addRow,
  CellSelection,
  moveTableColumn,
  moveTableRow,
  removeColumn,
  removeRow,
  TableMap,
  tableNodeTypes,
  type TableRect,
} from "@tiptap/pm/tables";
import { Transform } from "@tiptap/pm/transform";

/*
 * What the grips, their menus and the two add bars do to a table (#3165).
 *
 * Every function takes the table's position and a row / column NUMBER, never a
 * point on the screen. The dragging and the grips have to read rectangles,
 * which jsdom answers with zeros, so that layer is kept thin
 * (TableGrips.tsx) and everything that changes the document is here, where a
 * test can reach it.
 *
 * Each returns ONE transaction, or null when there is nothing to do: an index
 * that is not there, a step the table does not allow (the last body row, the
 * last column, a row above the header), or a change that would leave the
 * document as it is. A null is never dispatched, so it cannot leave an empty
 * step in the Undo history.
 *
 * The header row is the first row when every one of its cells is a
 * `tableHeader`, which is what the "/" menu and the MCP builder write. It
 * stays first: no row goes above it, and it cannot be moved or deleted.
 */

export interface TableShape {
  node: PMNode;
  map: TableMap;
  hasHeaderRow: boolean;
  /**
   * A cell spans more than one row or column. The editor never makes one, but
   * a pasted table can hold them. Copying, sorting and moving work on whole
   * rows and columns, and a span cut in two would leave rows of different
   * lengths, so all three are refused for such a table.
   */
  hasMergedCells: boolean;
}

/** The table at `tablePos`, or null when something else is there now. */
export function readTable(doc: PMNode, tablePos: number): TableShape | null {
  if (tablePos < 0 || tablePos >= doc.content.size) return null;
  const node = doc.nodeAt(tablePos);
  if (!node || node.type.spec.tableRole !== "table") return null;
  let hasMergedCells = false;
  node.forEach((row) =>
    row.forEach((cell) => {
      if (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1) {
        hasMergedCells = true;
      }
    }),
  );
  let hasHeaderRow = node.childCount > 0;
  node.firstChild?.forEach((cell) => {
    if (cell.type.spec.tableRole !== "header_cell") hasHeaderRow = false;
  });
  return { node, map: TableMap.get(node), hasHeaderRow, hasMergedCells };
}

/** The first row that can be moved, sorted or deleted. */
function firstBodyRow(table: TableShape): number {
  return table.hasHeaderRow ? 1 : 0;
}

export function canDeleteRow(table: TableShape): boolean {
  return table.map.height - firstBodyRow(table) > 1;
}

export function canDeleteColumn(table: TableShape): boolean {
  return table.map.width > 1;
}

/**
 * A cell's text as it reads on screen, on one line. The schema's own
 * serializers, because a cell may hold nothing but a `[[link]]`, which
 * `textContent` reports as empty.
 */
function cellText(cell: PMNode): string {
  return getText(cell, {
    blockSeparator: " ",
    textSerializers: getTextSerializersFromSchema(cell.type.schema),
  })
    .replace(/\s+/g, " ")
    .trim();
}

/** The text of a column's header cell, "" where the header row ends short. */
export function columnName(table: TableShape, column: number): string {
  // The map answers 0 for a cell that is not there, and 0 is the first row.
  const at = table.map.map[column];
  const cell = at > 0 ? table.node.nodeAt(at) : null;
  return cell ? cellText(cell) : "";
}

/**
 * Give every short row of the table the cells it lacks, at the row's END, so
 * that each cell stays in the column it is seen in.
 *
 * prosemirror-tables pads such a table by itself after any change to it, but
 * in two cases it puts the new cells in FRONT: a first row that is the only
 * short one, and the second of two short rows that follow each other. Under
 * "H1 | H2" above "a | b | c" that moved both headings one column over.
 */
export function padShortRows(tr: Transaction, tablePos: number): void {
  const table = tr.doc.nodeAt(tablePos);
  if (!table) return;
  const missing = new Map<number, number>();
  for (const problem of TableMap.get(table).problems ?? []) {
    if (problem.type === "missing") missing.set(problem.row, problem.n);
  }
  // From the last row, so the positions of the ones above still hold.
  let end = tablePos + table.nodeSize - 1;
  for (let i = table.childCount - 1; i >= 0; i -= 1) {
    const row = table.child(i);
    const type = row.firstChild?.type ?? tableNodeTypes(table.type.schema).cell;
    const cells = Array.from({ length: missing.get(i) ?? 0 }, () =>
      type.createAndFill(),
    ).filter((cell) => cell !== null);
    if (cells.length > 0) tr.insert(end - 1, cells);
    end -= row.nodeSize;
  }
}

interface Edit extends TableShape {
  tr: Transaction;
  tablePos: number;
  /** Where the table's content starts: the offset of the map's positions. */
  start: number;
}

/**
 * Open a transaction on the table.
 *
 * A table whose rows differ in length (a markdown table can arrive so) is
 * padded first, in the same transaction: until it is, the map answers "the
 * table's first row" for a cell that is not there.
 *
 * `closeHistory` makes the edit an Undo step of its own. The history plugin
 * joins changes that touch each other within half a second, and a row added
 * right after typing would take the typing back with it.
 */
function open(state: EditorState, tablePos: number): Edit | null {
  if (!readTable(state.doc, tablePos)) return null;
  const { tr } = state;
  padShortRows(tr, tablePos);
  const table = readTable(tr.doc, tablePos);
  // Rows without a single cell: there is no column to work on.
  if (!table || table.map.width === 0) return null;
  return { ...table, tr: closeHistory(tr), tablePos, start: tablePos + 1 };
}

function rectOf({ node, map, start }: Edit): TableRect {
  return {
    table: node,
    map,
    tableStart: start,
    left: 0,
    top: 0,
    right: map.width,
    bottom: map.height,
  };
}

/** The position just before the cell at `row`, `column`. */
function cellPosAt(edit: Edit, row: number, column: number): number {
  return edit.start + edit.map.map[row * edit.map.width + column];
}

function within(index: number, from: number, end: number): boolean {
  return Number.isInteger(index) && index >= from && index < end;
}

/* ---- rows ---- */

/** A new empty row that ends up at index `at`. */
export function insertRow(
  state: EditorState,
  tablePos: number,
  at: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || !within(at, firstBodyRow(edit), edit.map.height + 1)) {
    return null;
  }
  return addRow(edit.tr, rectOf(edit), at);
}

export function duplicateRow(
  state: EditorState,
  tablePos: number,
  row: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || edit.hasMergedCells) return null;
  if (!within(row, firstBodyRow(edit), edit.map.height)) return null;
  let end = edit.start;
  for (let i = 0; i <= row; i += 1) end += edit.node.child(i).nodeSize;
  return edit.tr.insert(end, edit.node.child(row));
}

/** Empty every cell that starts in the row; the row itself stays. */
export function clearRow(
  state: EditorState,
  tablePos: number,
  row: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || !within(row, firstBodyRow(edit), edit.map.height)) return null;
  const { tr, map, node, start } = edit;
  let changed = false;
  const cells = map.cellsInRect({
    left: 0,
    right: map.width,
    top: row,
    bottom: row + 1,
  });
  // From the last one, so the positions of the others still hold.
  for (const pos of cells.reverse()) {
    const cell = node.nodeAt(pos);
    const empty = cell?.type.createAndFill();
    if (!cell || !empty || cell.content.eq(empty.content)) continue;
    const from = start + pos + 1;
    tr.replaceWith(from, from + cell.content.size, empty.content);
    changed = true;
  }
  return changed ? tr : null;
}

export function deleteRow(
  state: EditorState,
  tablePos: number,
  row: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || !canDeleteRow(edit)) return null;
  if (!within(row, firstBodyRow(edit), edit.map.height)) return null;
  removeRow(edit.tr, rectOf(edit), row);
  return edit.tr;
}

/** Move a row so that it ends up at index `to`. */
export function moveRow(
  state: EditorState,
  tablePos: number,
  from: number,
  to: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || edit.hasMergedCells || from === to) return null;
  const first = firstBodyRow(edit);
  if (!within(from, first, edit.map.height)) return null;
  if (!within(to, first, edit.map.height)) return null;
  return rearrange(
    state,
    edit,
    (row, column) => [indexAfterMove(row, from, to), column],
    (scratch, run) =>
      moveTableRow({ from, to, select: false, pos: edit.start })(scratch, run),
  );
}

/* ---- columns ---- */

/** A new empty column that ends up at index `at`. */
export function insertColumn(
  state: EditorState,
  tablePos: number,
  at: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || !within(at, 0, edit.map.width + 1)) return null;
  const { tr, tablePos: pos, start } = edit;
  // On a transform of its own: addColumn maps its positions through everything
  // the transaction did, and the padding in `open` is already in them.
  const added = new Transform(tr.doc);
  addColumn(added as Transaction, rectOf(edit), at);
  added.steps.forEach((step) => tr.step(step));
  // Beside a column that is all header cells addColumn falls back to a plain
  // cell, and a table that is only its header row is made of such columns.
  const table = readTable(tr.doc, pos);
  if (edit.hasHeaderRow && table && !table.hasHeaderRow) {
    const cellPos = table.map.map[at];
    tr.setNodeMarkup(
      start + cellPos,
      tableNodeTypes(state.schema).header_cell,
      table.node.nodeAt(cellPos)?.attrs,
    );
  }
  return tr;
}

export function duplicateColumn(
  state: EditorState,
  tablePos: number,
  column: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || edit.hasMergedCells) return null;
  if (!within(column, 0, edit.map.width)) return null;
  for (let row = edit.map.height - 1; row >= 0; row -= 1) {
    const cell = edit.node.child(row).child(column);
    edit.tr.insert(cellPosAt(edit, row, column) + cell.nodeSize, cell);
  }
  return edit.tr;
}

export function deleteColumn(
  state: EditorState,
  tablePos: number,
  column: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || !canDeleteColumn(edit)) return null;
  if (!within(column, 0, edit.map.width)) return null;
  removeColumn(edit.tr, rectOf(edit), column);
  return edit.tr;
}

/** Move a column so that it ends up at index `to`. */
export function moveColumn(
  state: EditorState,
  tablePos: number,
  from: number,
  to: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || edit.hasMergedCells || from === to) return null;
  if (!within(from, 0, edit.map.width)) return null;
  if (!within(to, 0, edit.map.width)) return null;
  return rearrange(
    state,
    edit,
    (row, column) => [row, indexAfterMove(column, from, to)],
    (scratch, run) =>
      moveTableColumn({ from, to, select: false, pos: edit.start })(
        scratch,
        run,
      ),
  );
}

/**
 * Sort the body rows by one column. The header row stays, and rows with the
 * same text keep their order in both directions. An empty cell is compared as
 * the empty text it is, so it comes first going up.
 */
export function sortRows(
  state: EditorState,
  tablePos: number,
  column: number,
  direction: "ascending" | "descending",
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || edit.hasMergedCells) return null;
  if (!within(column, 0, edit.map.width)) return null;
  const first = firstBodyRow(edit);
  const sign = direction === "ascending" ? 1 : -1;
  const body: { from: number; row: PMNode; text: string }[] = [];
  for (let i = first; i < edit.node.childCount; i += 1) {
    const row = edit.node.child(i);
    body.push({ from: i, row, text: cellText(row.child(column)) });
  }
  body.sort(
    (a, b) => sign * a.text.localeCompare(b.text, "ja", { numeric: true }),
  );
  if (body.every(({ from }, i) => from === first + i)) return null;
  return rearrange(
    state,
    edit,
    (row, at) => [
      row < first ? row : first + body.findIndex(({ from }) => from === row),
      at,
    ],
    () => {
      const from = cellPosAt(edit, first, 0) - 1;
      edit.tr.replaceWith(
        from,
        edit.start + edit.node.content.size,
        body.map(({ row }) => row),
      );
      return true;
    },
  );
}

/** Put plain text in the column's header cell, in place of what it holds. */
export function renameColumn(
  state: EditorState,
  tablePos: number,
  column: number,
  name: string,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit || !edit.hasHeaderRow) return null;
  if (!within(column, 0, edit.map.width)) return null;
  const next = name.trim();
  if (next === columnName(edit, column)) return null;
  const cellPos = cellPosAt(edit, 0, column);
  const cell = edit.tr.doc.nodeAt(cellPos);
  if (!cell) return null;
  const { paragraph } = state.schema.nodes;
  return edit.tr.replaceWith(
    cellPos + 1,
    cellPos + 1 + cell.content.size,
    paragraph.create(null, next === "" ? null : state.schema.text(next)),
  );
}

/* ---- the table ---- */

/** A copy right under the table, name included. */
export function duplicateTable(
  state: EditorState,
  tablePos: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit) return null;
  return edit.tr.insert(edit.tablePos + edit.node.nodeSize, edit.node);
}

export function deleteTable(
  state: EditorState,
  tablePos: number,
): Transaction | null {
  const edit = open(state, tablePos);
  if (!edit) return null;
  return edit.tr.delete(edit.tablePos, edit.tablePos + edit.node.nodeSize);
}

/**
 * Set the table's name (#2011), trimmed. A blank one is stored as null, so
 * that an emptied field saves the same body as a table that never had a name.
 *
 * Text equal to the stored name is no change, even where the stored one has
 * spaces around it or is "" (this app writes neither): a field is left without
 * being typed in far more often than not, and that must not save the body.
 */
export function renameTable(
  state: EditorState,
  tablePos: number,
  name: string,
): Transaction | null {
  const table = readTable(state.doc, tablePos);
  const stored: string = table?.node.attrs.name ?? "";
  const next = name.trim();
  if (!table || name === stored || next === stored) return null;
  if (next === "" && stored.trim() === "") return null;
  return closeHistory(state.tr).setNodeAttribute(
    tablePos,
    "name",
    next === "" ? null : next,
  );
}

/* ---- keeping the caret ---- */

/** Where index `at` lands once the item at `from` has moved to `to`. */
function indexAfterMove(at: number, from: number, to: number): number {
  if (at === from) return to;
  if (from < at && at <= to) return at - 1;
  if (to <= at && at < from) return at + 1;
  return at;
}

/** The cell of THIS table the caret is in, and how far into it. */
function caretCell(
  edit: Edit,
): { row: number; column: number; offset: number } | null {
  const { $head } = edit.tr.selection;
  // table > row > cell. Comparing the position of the node two levels up keeps
  // a table nested in one of our cells from being taken for ours.
  for (let depth = $head.depth; depth > 2; depth -= 1) {
    if ($head.before(depth - 2) !== edit.tablePos) continue;
    const cellPos = $head.before(depth);
    const { top, left } = edit.map.findCell(cellPos - edit.start);
    return { row: top, column: left, offset: $head.pos - cellPos };
  }
  return null;
}

/**
 * Run a change that rewrites the table's rows, and put the caret back in the
 * cell it was in, wherever that cell went. ProseMirror follows a caret through
 * insertions and deletions, but a replaced range only has edges to offer, and
 * the caret would jump out of the table.
 *
 * The package's two move commands look the table up through the SELECTION, so
 * one is set in the table first; the grips are used with the mouse, and the
 * caret is usually somewhere else.
 */
function rearrange(
  state: EditorState,
  edit: Edit,
  movedTo: (row: number, column: number) => [row: number, column: number],
  apply: (scratch: EditorState, run: () => void) => boolean,
): Transaction | null {
  const { tr, tablePos, start } = edit;
  const caret = caretCell(edit);
  const before = tr.selection;
  const mapFrom = tr.mapping.maps.length;
  tr.setSelection(CellSelection.create(tr.doc, start + edit.map.map[0]));
  const done = apply(
    createChainableState({ state, transaction: tr }),
    () => undefined,
  );
  if (!done) return null;
  if (caret) {
    const table = readTable(tr.doc, tablePos);
    if (!table) return null;
    const [row, column] = movedTo(caret.row, caret.column);
    const cellPos = start + table.map.map[row * table.map.width + column];
    tr.setSelection(TextSelection.near(tr.doc.resolve(cellPos + caret.offset)));
  } else {
    tr.setSelection(before.map(tr.doc, tr.mapping.slice(mapFrom)));
  }
  return tr;
}
