import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from "react";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  Eraser,
  Plus,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import {
  cn,
  FOCUS_RING,
  isImeComposing,
  Menu,
  useEscapeLayer,
  type MenuAnchorPoint,
} from "@life-editor/shared";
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
  sortRows,
  type TableShape,
} from "./tableEdits";

/*
 * The small menu a table grip opens (#3165), for a row, a column or the whole
 * table: what it offers, what it refuses and why, and the keyboard. Running an
 * item and writing the column's name are left to TableGrips, which knows where
 * the table is.
 *
 * Built on the shared Menu, which brings the arrow / Home / End movement, the
 * close on an outside press and the focus going back to the grip. Two things
 * are added here because that Menu has neither: a text field above the items,
 * and a place in the dialogs' Escape order.
 *
 * Copy is injected (§6.4). lumen-* only.
 */

export interface TableMenuLabels {
  /** The heading and accessible name of each menu. */
  rowMenu: string;
  columnMenu: string;
  tableMenu: string;
  insertRowAbove: string;
  insertRowBelow: string;
  duplicateRow: string;
  clearRow: string;
  deleteRow: string;
  columnName: string;
  sortAscending: string;
  sortDescending: string;
  insertColumnLeft: string;
  insertColumnRight: string;
  duplicateColumn: string;
  deleteColumn: string;
  addRow: string;
  addColumn: string;
  duplicateTable: string;
  deleteTable: string;
  /** Why an item is disabled. */
  lastRow: string;
  lastColumn: string;
  mergedCells: string;
}

export type TableEdit = (
  state: EditorState,
  tablePos: number,
) => Transaction | null;

/** What a menu is about. `row` and `column` are unused on the table's. */
export interface TableMenuTarget {
  kind: "row" | "column" | "table";
  /** The table as it was when the menu opened. */
  table: TableShape;
  row: number;
  column: number;
}

interface TableGripMenuProps {
  target: TableMenuTarget;
  labels: TableMenuLabels;
  /** The grip: it takes the focus back, and a press on it is not "outside". */
  anchorRef: RefObject<HTMLElement | null>;
  anchorPoint: MenuAnchorPoint;
  onRun: (edit: TableEdit) => void;
  /** Every change of the column's name. The host writes it once, on closing. */
  onNameDraft: (value: string) => void;
  onClose: () => void;
  /** Escape: close, and drop the name typed so far. */
  onCancel: () => void;
}

interface Item {
  /** Stable key, also `data-table-action`. */
  id: string;
  label: string;
  Icon: LucideIcon;
  edit: TableEdit;
  danger?: boolean;
  /** Draw the line that sets this item off from the ones above. */
  divided?: boolean;
  /** Why it cannot run now. Given, the item is disabled and says so. */
  blocked?: string;
}

function rowItems(
  { table, row }: TableMenuTarget,
  labels: TableMenuLabels,
): Item[] {
  return [
    {
      id: "insert-row-above",
      label: labels.insertRowAbove,
      Icon: ArrowUp,
      edit: (state, pos) => insertRow(state, pos, row),
    },
    {
      id: "insert-row-below",
      label: labels.insertRowBelow,
      Icon: ArrowDown,
      edit: (state, pos) => insertRow(state, pos, row + 1),
    },
    {
      id: "duplicate-row",
      label: labels.duplicateRow,
      Icon: Copy,
      edit: (state, pos) => duplicateRow(state, pos, row),
      blocked: table.hasMergedCells ? labels.mergedCells : undefined,
    },
    {
      id: "clear-row",
      label: labels.clearRow,
      Icon: Eraser,
      edit: (state, pos) => clearRow(state, pos, row),
    },
    {
      id: "delete-row",
      label: labels.deleteRow,
      Icon: Trash2,
      edit: (state, pos) => deleteRow(state, pos, row),
      danger: true,
      divided: true,
      blocked: canDeleteRow(table) ? undefined : labels.lastRow,
    },
  ];
}

function columnItems(
  { table, column }: TableMenuTarget,
  labels: TableMenuLabels,
): Item[] {
  const merged = table.hasMergedCells ? labels.mergedCells : undefined;
  return [
    {
      id: "sort-ascending",
      label: labels.sortAscending,
      Icon: ArrowUp,
      edit: (state, pos) => sortRows(state, pos, column, "ascending"),
      blocked: merged,
    },
    {
      id: "sort-descending",
      label: labels.sortDescending,
      Icon: ArrowDown,
      edit: (state, pos) => sortRows(state, pos, column, "descending"),
      blocked: merged,
    },
    {
      id: "insert-column-left",
      label: labels.insertColumnLeft,
      Icon: ArrowLeft,
      edit: (state, pos) => insertColumn(state, pos, column),
      divided: true,
    },
    {
      id: "insert-column-right",
      label: labels.insertColumnRight,
      Icon: ArrowRight,
      edit: (state, pos) => insertColumn(state, pos, column + 1),
    },
    {
      id: "duplicate-column",
      label: labels.duplicateColumn,
      Icon: Copy,
      edit: (state, pos) => duplicateColumn(state, pos, column),
      blocked: merged,
    },
    {
      id: "delete-column",
      label: labels.deleteColumn,
      Icon: Trash2,
      edit: (state, pos) => deleteColumn(state, pos, column),
      danger: true,
      divided: true,
      blocked: canDeleteColumn(table) ? undefined : labels.lastColumn,
    },
  ];
}

function tableItems(
  { table }: TableMenuTarget,
  labels: TableMenuLabels,
): Item[] {
  return [
    {
      id: "add-row",
      label: labels.addRow,
      Icon: Plus,
      edit: (state, pos) => insertRow(state, pos, table.map.height),
    },
    {
      id: "add-column",
      label: labels.addColumn,
      Icon: Plus,
      edit: (state, pos) => insertColumn(state, pos, table.map.width),
    },
    {
      id: "duplicate-table",
      label: labels.duplicateTable,
      Icon: Copy,
      edit: duplicateTable,
    },
    {
      id: "delete-table",
      label: labels.deleteTable,
      Icon: Trash2,
      edit: deleteTable,
      danger: true,
      divided: true,
    },
  ];
}

/**
 * Escape closes this menu and nothing under it. The template editor and the
 * todo panel are dialogs, and one Escape would otherwise close the dialog too,
 * taking the unsaved body along.
 *
 * A component of its own, rendered INSIDE Menu: effects run child first, so
 * this listener is registered before Menu's own Escape listener and stops the
 * key there. Were Menu first, it would close, this layer would be gone before
 * the key went on, and a dialog listening after them would take it as its own.
 */
function EscapeLayer({ onEscape }: { onEscape: () => void }): null {
  useEscapeLayer({ open: true, onEscape });
  return null;
}

export function TableGripMenu({
  target,
  labels,
  anchorRef,
  anchorPoint,
  onRun,
  onNameDraft,
  onClose,
  onCancel,
}: TableGripMenuProps): ReactElement {
  const fieldRef = useRef<HTMLInputElement>(null);
  const [title, items] = {
    row: [labels.rowMenu, rowItems(target, labels)] as const,
    column: [labels.columnMenu, columnItems(target, labels)] as const,
    table: [labels.tableMenu, tableItems(target, labels)] as const,
  }[target.kind];

  // Menu puts the focus on its first item a frame after it opens. This effect
  // runs after Menu's (children first), so its frame callback comes second and
  // the field keeps the focus.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      fieldRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Home" || event.key === "End") {
      // The ends of the text, not of the menu.
      event.stopPropagation();
    }
  };

  // Menu walks its items only, so Up on the first one is the way back to the
  // field; without it the keyboard could leave the field but not return.
  const onItemsKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowUp" || !fieldRef.current) return;
    const first = event.currentTarget.querySelector("button:not(:disabled)");
    if (event.target !== first) return;
    event.preventDefault();
    event.stopPropagation();
    fieldRef.current.focus();
  };

  return (
    <Menu
      open
      onClose={onClose}
      label={title}
      anchorRef={anchorRef}
      anchorPoint={anchorPoint}
      className="w-56 px-1"
    >
      <EscapeLayer onEscape={onCancel} />
      <p
        aria-hidden
        className="px-2 pb-0.5 pt-1 text-[11px] font-semibold text-lumen-text-tertiary"
      >
        {title}
      </p>
      {target.kind === "column" && target.table.hasHeaderRow && (
        <input
          ref={fieldRef}
          type="text"
          defaultValue={columnName(target.table, target.column)}
          onChange={(event) => onNameDraft(event.target.value)}
          onKeyDown={onFieldKeyDown}
          aria-label={labels.columnName}
          placeholder={labels.columnName}
          className={cn(
            "mx-1 mb-1.5 mt-1 w-[calc(100%-0.5rem)] rounded-lumen-sm border border-lumen-border bg-lumen-bg-secondary px-2 py-1 text-[0.8125rem] text-lumen-text",
            "placeholder:text-lumen-text-tertiary",
            FOCUS_RING,
          )}
        />
      )}
      <div role="presentation" onKeyDown={onItemsKeyDown}>
        {items.map(({ id, label, Icon, edit, danger, divided, blocked }) => (
          <button
            key={id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-table-action={id}
            disabled={blocked !== undefined}
            aria-disabled={blocked !== undefined || undefined}
            title={blocked}
            onClick={() => onRun(edit)}
            className={cn(
              "flex w-full items-center gap-2 px-2 py-1.5 text-left text-[0.8125rem] focus:outline-none",
              divided
                ? "mt-1 rounded-none shadow-[0_-1px_0_var(--color-lumen-border)]"
                : "rounded-lumen-sm",
              danger ? "text-lumen-danger" : "text-lumen-text",
              blocked !== undefined
                ? "cursor-default opacity-40"
                : "hover:bg-lumen-hover focus-visible:bg-lumen-hover",
            )}
          >
            <Icon aria-hidden size={14} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
          </button>
        ))}
      </div>
    </Menu>
  );
}
