import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { GripHorizontal, GripVertical } from "lucide-react";
import {
  cn,
  FOCUS_RING,
  useEscapeLayer,
  type MenuAnchorPoint,
} from "@life-editor/shared";
import {
  TableGripMenu,
  type TableEdit,
  type TableMenuLabels,
  type TableMenuTarget,
} from "./TableGripMenu";
import { markTableTarget } from "./tableNodes";
import {
  moveColumn,
  moveRow,
  readTable,
  renameColumn,
  type TableShape,
} from "./tableEdits";

/*
 * The grips beside a table (#3165): one left of the row under the mouse, one
 * above its column, one left of the table's name. A click opens a menu, and a
 * row or column grip can be dragged to move what it holds.
 *
 * ONE SET, LAID OVER THE EDITOR. They belong to the table under the mouse and
 * there is one mouse, so this draws three buttons in the editor's box and
 * moves them, rather than three per table inside ProseMirror's own DOM.
 *
 * WHERE THE COORDINATES STOP. Which cell the mouse is on is read from the
 * event's target, not from a point; the rectangles read here only place the
 * buttons and turn a drag into a row or column number. From that number on it
 * is tableEdits.ts, which knows nothing of the screen and carries the tests
 * (jsdom has no layout, rules/frontend.md).
 *
 * NOTHING STALE ON SCREEN. A position read from the page is right only until
 * the page changes. Any change to the document hides the grips and closes the
 * menu, a table scrolled sideways does too, and a drag ends without moving
 * anything if the table it began on is no longer the one in the document.
 *
 * Mounted by RichTextEditor only on an editable body, on a wide screen with a
 * pointer that can hover. Elsewhere TableControls does the editing.
 *
 * Copy is injected (§6.4). lumen-* only.
 */

export interface TableGripLabels extends TableMenuLabels {
  /** Accessible name and tooltip of each grip. */
  rowGrip: string;
  rowGripHint: string;
  columnGrip: string;
  columnGripHint: string;
  tableGrip: string;
  tableGripHint: string;
}

interface TableGripsProps {
  editor: Editor | null;
  labels: TableGripLabels;
}

type Axis = "row" | "column";
type GripKind = TableMenuTarget["kind"];

/** What the mouse is on. Row and column are -1 off the cells (the name). */
interface Hovered {
  wrapper: HTMLElement;
  row: number;
  column: number;
}

interface Point {
  x: number;
  y: number;
}

interface Grips extends Hovered {
  merged: boolean;
  tableGrip: Point;
  /** Null on the header row, which has no menu and cannot be moved. */
  rowGrip: Point | null;
  columnGrip: Point | null;
}

interface OpenMenu extends TableMenuTarget {
  wrapper: HTMLElement;
  point: MenuAnchorPoint;
  /** Whether the body had the focus, and so gets it back after an item. */
  hadFocus: boolean;
}

interface DropLine extends Point {
  width: number;
  height: number;
}

interface Drag {
  axis: Axis;
  wrapper: HTMLElement;
  from: number;
  /** The first row something can be dropped above. */
  firstRow: number;
  node: ProseMirrorNode;
  start: Point;
  at: Point;
  /** False until the pointer has moved far enough not to be a click. */
  active: boolean;
  /** The item the drop goes in front of; the count means after the last. */
  gap: number;
  listeners: AbortController;
}

/** A grip is 18 x 24px, and the two left ones stand 22px left of the table. */
const GRIP_SHORT = 18;
const GRIP_LONG = 24;
const GRIP_OFFSET = 22;
const HIDE_DELAY_MS = 250;
const DRAG_THRESHOLD_PX = 5;
const INSET_PROPERTY = "--note-table-inset";

/* ---- reading the page ---- */

function locateTable(
  view: EditorView,
  wrapper: HTMLElement,
): (TableShape & { pos: number }) | null {
  // A table ProseMirror has redrawn elsewhere or removed leaves its old
  // element behind, outside the editor.
  if (!view.dom.contains(wrapper)) return null;
  const pos = view.posAtDOM(wrapper, 0) - 1;
  const table = readTable(view.state.doc, pos);
  return table && { ...table, pos };
}

/** The table, and the cell of it, that an event landed on. */
function hoveredAt(view: EditorView, target: Element): Hovered | null {
  const wrapper = target.closest<HTMLElement>(".tableWrapper");
  const table = wrapper && locateTable(view, wrapper);
  if (!wrapper || !table) return null;
  const cell = target.closest<HTMLElement>("td, th");
  // On the name of a table that itself sits in a cell, the cell is the outer
  // table's.
  if (!cell || cell.closest(".tableWrapper") !== wrapper) {
    return { wrapper, row: -1, column: -1 };
  }
  const cellPos = view.posAtDOM(cell, 0) - 1;
  const { top, left } = table.map.findCell(cellPos - table.pos - 1);
  return { wrapper, row: top, column: left };
}

/** The sides of the part of the table that is scrolled into view. */
function visibleSides(wrapper: HTMLElement): { left: number; right: number } {
  const { left, right } = wrapper.getBoundingClientRect();
  const inset = parseFloat(getComputedStyle(wrapper).paddingLeft) || 0;
  return { left: left + inset, right };
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

/** Where the grips go, measured from `origin`, the corner they hang from. */
function placeGrips(
  view: EditorView,
  origin: DOMRect,
  hovered: Hovered,
): Grips | null {
  const { wrapper, row, column } = hovered;
  const table = locateTable(view, wrapper);
  const grid = wrapper.querySelector("table");
  const name = wrapper.querySelector(".note-table-name-field");
  if (!table || !grid || !name) return null;
  const sides = visibleSides(wrapper);
  const gripX = sides.left - GRIP_OFFSET - origin.left;
  const nameBox = name.getBoundingClientRect();
  const cell =
    row >= 0 && column >= 0
      ? view.nodeDOM(
          table.pos + 1 + table.map.map[row * table.map.width + column],
        )
      : null;
  const cellBox = cell instanceof Element ? cell.getBoundingClientRect() : null;
  const middle = (from: number, size: number) =>
    from + size / 2 - GRIP_LONG / 2 - origin.top;
  return {
    ...hovered,
    merged: table.hasMergedCells,
    tableGrip: { x: gripX, y: middle(nameBox.top, nameBox.height) },
    rowGrip:
      cellBox && !(table.hasHeaderRow && row === 0)
        ? { x: gripX, y: middle(cellBox.top, cellBox.height) }
        : null,
    columnGrip: cellBox && {
      // Kept over the visible part: a column half scrolled away has its middle
      // outside the table.
      x:
        clamp(
          cellBox.left + cellBox.width / 2 - GRIP_LONG / 2,
          sides.left,
          sides.right - GRIP_LONG,
        ) - origin.left,
      y: grid.getBoundingClientRect().top - GRIP_SHORT / 2 - origin.top,
    },
  };
}

function samePoint(a: Point | null, b: Point | null): boolean {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y);
}

function sameGrips(a: Grips | null, b: Grips | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.wrapper === b.wrapper &&
    a.row === b.row &&
    a.column === b.column &&
    a.merged === b.merged &&
    samePoint(a.tableGrip, b.tableGrip) &&
    samePoint(a.rowGrip, b.rowGrip) &&
    samePoint(a.columnGrip, b.columnGrip)
  );
}

/** Which gap between `boxes` the pointer is nearest, from `first` on. */
function gapAt(
  boxes: { start: number; size: number }[],
  pointer: number,
  first: number,
): number {
  for (let i = first; i < boxes.length; i += 1) {
    if (pointer < boxes[i].start + boxes[i].size / 2) return i;
  }
  return boxes.length;
}

function dropAt(
  drag: Drag,
  origin: DOMRect,
): { gap: number; line: DropLine } | null {
  const rows = Array.from(drag.wrapper.querySelector("tbody")?.rows ?? []);
  if (rows.length === 0) return null;
  const sides = visibleSides(drag.wrapper);
  const rowBoxes = rows.map((row) => row.getBoundingClientRect());
  const top = rowBoxes[0].top;
  const bottom = rowBoxes[rowBoxes.length - 1].bottom;
  if (drag.axis === "row") {
    const gap = gapAt(
      rowBoxes.map((box) => ({ start: box.top, size: box.height })),
      drag.at.y,
      drag.firstRow,
    );
    return {
      gap,
      line: {
        x: sides.left - origin.left,
        y: (rowBoxes[gap]?.top ?? bottom) - origin.top - 1,
        width: sides.right - sides.left,
        height: 2,
      },
    };
  }
  // The longest row, because the header row can end before the last column.
  const longest = rows.reduce((a, b) =>
    b.cells.length > a.cells.length ? b : a,
  );
  const cellBoxes = Array.from(longest.cells).map((cell) =>
    cell.getBoundingClientRect(),
  );
  const gap = gapAt(
    cellBoxes.map((box) => ({ start: box.left, size: box.width })),
    drag.at.x,
    0,
  );
  const edge = cellBoxes[gap]?.left ?? cellBoxes[cellBoxes.length - 1].right;
  return {
    gap,
    line: {
      x: clamp(edge, sides.left, sides.right) - origin.left - 1,
      y: top - origin.top,
      width: 2,
      height: bottom - top,
    },
  };
}

/**
 * How far left of the body something can be drawn before it is cut off or runs
 * into a frame: the inner edge of the nearest box around it that clips or has
 * a border.
 *
 * It differs by surface. Notes and Daily leave the page gutter (24px) beside
 * the body and the grips fit in it. Briefing's evening box leaves 1rem, the
 * todo panel 0.75rem, and the template editor nothing: its scroller starts
 * where the text does. What is missing becomes the table's own left padding
 * (`--note-table-inset`, index.css), so that the grips are neither cut off nor
 * laid over the first column.
 */
function roomLeftOf(host: HTMLElement): number {
  const padding = parseFloat(getComputedStyle(host).paddingLeft) || 0;
  const body = host.getBoundingClientRect().left + host.clientLeft + padding;
  for (let box: HTMLElement | null = host; box; box = box.parentElement) {
    const { overflowX, borderLeftWidth } = getComputedStyle(box);
    const clips = /auto|scroll|hidden|clip/.test(overflowX);
    if (clips || parseFloat(borderLeftWidth) > 0) {
      return body - box.getBoundingClientRect().left - box.clientLeft;
    }
  }
  return body;
}

/* ---- the components ---- */

interface GripProps {
  kind: GripKind;
  at: Point;
  label: string;
  hint: string;
  /** Its menu is open. */
  open: boolean;
  onPress: (
    kind: GripKind,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => void;
  onToggle: (kind: GripKind, event: ReactMouseEvent<HTMLButtonElement>) => void;
}

function Grip({
  kind,
  at,
  label,
  hint,
  open,
  onPress,
  onToggle,
}: GripProps): ReactElement {
  const wide = kind === "column";
  const Icon = wide ? GripHorizontal : GripVertical;
  return (
    <button
      type="button"
      data-table-grip={kind}
      aria-label={label}
      title={hint}
      aria-haspopup="menu"
      aria-expanded={open}
      // The press must not take the caret, or a cell selection, out of the
      // body. Same guard as TableControls and the add bars.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => onPress(kind, event)}
      onClick={(event) => onToggle(kind, event)}
      style={{
        left: at.x,
        top: at.y,
        width: wide ? GRIP_LONG : GRIP_SHORT,
        height: wide ? GRIP_SHORT : GRIP_LONG,
      }}
      className={cn(
        // z-10: over the cells, under a note's sticky header (z-20). The two
        // min-* undo the app's floor for icon-only buttons (tokens.css), which
        // is wider than the margin these stand in.
        "absolute z-10 flex min-h-0 min-w-0 items-center justify-center rounded p-0",
        open
          ? "bg-lumen-hover text-lumen-text"
          : "bg-lumen-bg text-lumen-text-tertiary hover:bg-lumen-hover hover:text-lumen-text",
        wide && "border border-lumen-border",
        kind === "table" ? "cursor-pointer" : "cursor-grab",
        FOCUS_RING,
      )}
    >
      <Icon aria-hidden size={14} className="min-h-0 min-w-0 shrink-0" />
    </button>
  );
}

export function TableGrips({ editor, labels }: TableGripsProps): ReactElement {
  const rootRef = useRef<HTMLDivElement>(null);
  /** The grip whose menu is open: Menu hands the focus back to it. */
  const gripRef = useRef<HTMLButtonElement | null>(null);
  const [grips, setGrips] = useState<Grips | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [drop, setDrop] = useState<DropLine | null>(null);

  /*
   * What the listeners need to know NOW. They outlive a render, and one press
   * can close a menu, write a name and run an item before the next one.
   */
  const live = useRef<{
    hovered: Hovered | null;
    menu: OpenMenu | null;
    /** The column's new name, or null while it has not been touched. */
    draft: string | null;
    drag: Drag | null;
    hideTimer: number;
    /** The document change under way is the column's name being written. */
    renaming: boolean;
    /** The press now ending was a drag, so its click is not one. */
    dragged: boolean;
  }>({
    hovered: null,
    menu: null,
    draft: null,
    drag: null,
    hideTimer: 0,
    renaming: false,
    dragged: false,
  });

  const show = useCallback(
    (hovered: Hovered | null) => {
      const origin = rootRef.current?.getBoundingClientRect();
      const next =
        hovered && origin && editor
          ? placeGrips(editor.view, origin, hovered)
          : null;
      live.current.hovered = next && hovered;
      setGrips((now) => (sameGrips(now, next) ? now : next));
    },
    [editor],
  );

  const keep = useCallback(() => {
    window.clearTimeout(live.current.hideTimer);
  }, []);

  const hideSoon = useCallback(() => {
    keep();
    live.current.hideTimer = window.setTimeout(() => {
      // A grip that has the focus (Escape put it there) stays until it loses
      // it; taken away, it would drop the keyboard at the top of the page.
      const focused = rootRef.current?.contains(document.activeElement);
      if (live.current.menu || live.current.drag || focused) return;
      show(null);
    }, HIDE_DELAY_MS);
  }, [keep, show]);

  const closeMenu = useCallback(() => {
    const { menu: open, draft } = live.current;
    if (!open || !editor) return;
    live.current.menu = null;
    live.current.draft = null;
    setMenu(null);
    hideSoon();
    if (editor.isDestroyed) return;
    const table = locateTable(editor.view, open.wrapper);
    // Only into the very table the name was typed for. If another device's
    // version came in meanwhile, this number may be a different column.
    if (draft !== null && table?.node === open.table.node) {
      const tr = renameColumn(editor.state, table.pos, open.column, draft);
      if (tr && editor.isEditable) {
        live.current.renaming = true;
        editor.view.dispatch(tr);
        live.current.renaming = false;
      }
    }
    markTableTarget(editor.view, null);
  }, [editor, hideSoon]);

  const cancelMenu = useCallback(() => {
    live.current.draft = null;
    closeMenu();
  }, [closeMenu]);

  const followDrag = useCallback(() => {
    const origin = rootRef.current?.getBoundingClientRect();
    const { drag } = live.current;
    const next = drag && origin && dropAt(drag, origin);
    if (!drag || !next) return;
    drag.gap = next.gap;
    setDrop(next.line);
  }, []);

  const endDrag = useCallback(
    (commit: boolean) => {
      const { drag } = live.current;
      if (!drag || !editor) return;
      live.current.drag = null;
      drag.listeners.abort();
      hideSoon();
      if (!drag.active) return;
      setDrop(null);
      rootRef.current?.parentElement?.removeAttribute("data-table-dragging");
      if (editor.isDestroyed) return;
      markTableTarget(editor.view, null);
      const table = locateTable(editor.view, drag.wrapper);
      if (!commit || !editor.isEditable || table?.node !== drag.node) return;
      // Taking the item out first shifts every gap after it by one.
      const to = drag.gap > drag.from ? drag.gap - 1 : drag.gap;
      const move = drag.axis === "row" ? moveRow : moveColumn;
      const tr = move(editor.state, table.pos, drag.from, to);
      if (tr) editor.view.dispatch(tr);
    },
    [editor, hideSoon],
  );

  // A drag in a dialog takes the Escape before the dialog does. The menu has a
  // layer of its own (TableGripMenu).
  const cancelDrag = useCallback(() => endDrag(false), [endDrag]);
  useEscapeLayer({ open: drop !== null, onEscape: cancelDrag });

  useLayoutEffect(() => {
    const host = rootRef.current?.parentElement;
    if (!host) return;
    const measure = () => {
      const missing = Math.max(0, GRIP_OFFSET - roomLeftOf(host));
      host.style.setProperty(INSET_PROPERTY, `${missing}px`);
    };
    measure();
    // Again on the way in: a body first drawn inside a hidden panel measured
    // nothing at all.
    host.addEventListener("mouseenter", measure);
    window.addEventListener("resize", measure);
    return () => {
      host.removeEventListener("mouseenter", measure);
      window.removeEventListener("resize", measure);
      host.style.removeProperty(INSET_PROPERTY);
    };
  }, []);

  useEffect(() => {
    const host = rootRef.current?.parentElement;
    if (!host || !editor) return;
    const busy = () => live.current.menu !== null || live.current.drag !== null;

    const onMove = (event: MouseEvent) => {
      if (busy() || !(event.target instanceof Element)) return;
      if (rootRef.current?.contains(event.target)) {
        keep();
        return;
      }
      const hovered = editor.isEditable
        ? hoveredAt(editor.view, event.target)
        : null;
      if (!hovered) {
        hideSoon();
        return;
      }
      keep();
      // The strip between the left grips and the first column is the table's
      // but no cell's. Crossing it must not take the grip being reached for.
      const last = live.current.hovered;
      const offCells =
        hovered.row < 0 && !event.target.closest(".note-table-title");
      if (offCells && last?.wrapper === hovered.wrapper) return;
      show(hovered);
    };

    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      if (live.current.renaming) {
        // The columns may have changed width, and the grip the focus is about
        // to go back to has to be there.
        show(live.current.hovered);
        return;
      }
      endDrag(false);
      closeMenu();
      show(null);
    };

    const onScroll = (event: Event) => {
      const wrapper = live.current.hovered?.wrapper;
      const moved = event.target;
      if (!wrapper || !(moved instanceof Node) || !moved.contains(wrapper)) {
        return;
      }
      if (live.current.drag?.active) {
        followDrag();
        return;
      }
      // The menu is fixed to the screen and would be left behind.
      closeMenu();
      // The page carries the grips along with the table; a table scrolled
      // sideways inside its own box does not.
      if (moved === wrapper) show(null);
    };

    const onResize = () => {
      closeMenu();
      show(null);
    };

    host.addEventListener("mousemove", onMove);
    host.addEventListener("mouseleave", hideSoon);
    // Capture, because a scroll does not bubble.
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    editor.on("transaction", onTransaction);
    const state = live.current;
    return () => {
      host.removeEventListener("mousemove", onMove);
      host.removeEventListener("mouseleave", hideSoon);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      editor.off("transaction", onTransaction);
      endDrag(false);
      window.clearTimeout(state.hideTimer);
      state.menu = null;
      if (!editor.isDestroyed) markTableTarget(editor.view, null);
    };
  }, [editor, closeMenu, endDrag, followDrag, hideSoon, keep, show]);

  const press = (
    kind: GripKind,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    live.current.dragged = false;
    if (kind !== "table") startDrag(kind, event);
  };

  const startDrag = (
    axis: Axis,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (!editor || !grips || event.button !== 0) return;
    // A finger on a hybrid laptop scrolls; it can still tap for the menu.
    if (event.pointerType === "touch") return;
    const table = locateTable(editor.view, grips.wrapper);
    if (!table || table.hasMergedCells || !editor.isEditable) return;
    const start = { x: event.clientX, y: event.clientY };
    const drag: Drag = {
      axis,
      wrapper: grips.wrapper,
      from: grips[axis],
      firstRow: table.hasHeaderRow ? 1 : 0,
      node: table.node,
      start,
      at: start,
      active: false,
      gap: grips[axis],
      listeners: new AbortController(),
    };
    live.current.drag = drag;

    const onPointerMove = (move: PointerEvent) => {
      // The button came up where the page could not hear it.
      if (move.buttons === 0) {
        endDrag(false);
        return;
      }
      drag.at = { x: move.clientX, y: move.clientY };
      if (!drag.active) {
        const distance =
          Math.abs(drag.at.x - start.x) + Math.abs(drag.at.y - start.y);
        if (distance < DRAG_THRESHOLD_PX) return;
        drag.active = true;
        live.current.dragged = true;
        closeMenu();
        // Closing can write a column's name, which makes the table a new node.
        const now = locateTable(editor.view, drag.wrapper);
        if (!now) return;
        drag.node = now.node;
        markTableTarget(editor.view, {
          tablePos: now.pos,
          axis,
          index: drag.from,
        });
        rootRef.current?.parentElement?.setAttribute("data-table-dragging", "");
      }
      followDrag();
    };
    const { signal } = drag.listeners;
    window.addEventListener("pointermove", onPointerMove, { signal });
    window.addEventListener("pointerup", () => endDrag(true), { signal });
    window.addEventListener("pointercancel", cancelDrag, { signal });
  };

  const toggleMenu = (
    kind: GripKind,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    if (!editor || !grips) return;
    // `detail` 0 is the keyboard's click, which no drag ends in.
    if (live.current.dragged && event.detail !== 0) return;
    const before = live.current.menu;
    closeMenu();
    if (before?.kind === kind) return;
    const table = locateTable(editor.view, grips.wrapper);
    if (!table || !editor.isEditable) return;
    keep();
    gripRef.current = event.currentTarget;
    const box = event.currentTarget.getBoundingClientRect();
    const open: OpenMenu = {
      kind,
      wrapper: grips.wrapper,
      row: grips.row,
      column: grips.column,
      table,
      point: { x: box.left, y: box.bottom + 2, flipY: box.top - 2 },
      hadFocus: editor.view.hasFocus() || (before?.hadFocus ?? false),
    };
    live.current.menu = open;
    setMenu(open);
    if (kind !== "table") {
      markTableTarget(editor.view, {
        tablePos: table.pos,
        axis: kind,
        index: grips[kind],
      });
    }
  };

  const runItem = (edit: TableEdit) => {
    const open = live.current.menu;
    if (!editor || !open) return;
    closeMenu();
    const table = locateTable(editor.view, open.wrapper);
    const tr =
      table && editor.isEditable ? edit(editor.state, table.pos) : null;
    if (tr) editor.view.dispatch(tr);
    if (open.hadFocus) editor.view.focus();
  };

  return (
    // No size of its own: a corner for the grips to hang from, which scrolls
    // with the body where the editor is its own scroller (Daily).
    <div
      ref={rootRef}
      data-table-grips=""
      onBlur={hideSoon}
      className="absolute left-0 top-0 h-0 w-0"
    >
      {grips && drop === null && (
        <>
          <Grip
            kind="table"
            open={menu?.kind === "table"}
            onPress={press}
            onToggle={toggleMenu}
            at={grips.tableGrip}
            label={labels.tableGrip}
            hint={labels.tableGripHint}
          />
          {grips.rowGrip && (
            <Grip
              kind="row"
              open={menu?.kind === "row"}
              onPress={press}
              onToggle={toggleMenu}
              at={grips.rowGrip}
              label={labels.rowGrip}
              hint={grips.merged ? labels.mergedCells : labels.rowGripHint}
            />
          )}
          {grips.columnGrip && (
            <Grip
              kind="column"
              open={menu?.kind === "column"}
              onPress={press}
              onToggle={toggleMenu}
              at={grips.columnGrip}
              label={labels.columnGrip}
              hint={grips.merged ? labels.mergedCells : labels.columnGripHint}
            />
          )}
        </>
      )}
      {drop && (
        <div
          aria-hidden
          data-table-drop-line=""
          style={{
            left: drop.x,
            top: drop.y,
            width: drop.width,
            height: drop.height,
          }}
          className="pointer-events-none absolute z-10 rounded-[1px] bg-lumen-accent"
        />
      )}
      {menu && (
        <TableGripMenu
          key={menu.kind}
          target={menu}
          labels={labels}
          anchorRef={gripRef}
          anchorPoint={menu.point}
          onRun={runItem}
          onNameDraft={(value) => {
            live.current.draft = value;
          }}
          onClose={closeMenu}
          onCancel={cancelMenu}
        />
      )}
    </div>
  );
}
