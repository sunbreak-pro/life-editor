import { useState, type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ItemActionPopover, Modal } from "../src/components";
import type { ItemAction } from "../src/components";

/*
 * ItemActionPopover (#307 → #551) — the unified item panel: left AND right
 * click both open this bubble. #551 folded the retired ItemContextMenu into
 * it, so the inline-input swap (rename) is covered here now: selecting the
 * action swaps the list for a seeded input (Enter commits, Escape cancels,
 * IME-safe) and hides the edit-detail button while the input is up.
 */

function renderPopover(overrides?: {
  onRename?: (v: string) => void;
  onEditDetail?: () => void;
  autoFocus?: boolean;
  summary?: ReactNode;
  editDetailIcon?: ReactNode;
}) {
  const onRename = overrides?.onRename ?? vi.fn();
  const onDuplicate = vi.fn();
  const onDelete = vi.fn();
  const onEditDetail = overrides?.onEditDetail ?? vi.fn();
  const onClose = vi.fn();
  const actions: ItemAction[] = [
    {
      id: "rename",
      label: "Rename",
      inlineInput: { value: "Gym", ariaLabel: "Rename", onCommit: onRename },
    },
    { id: "duplicate", label: "Duplicate", onSelect: onDuplicate },
    { id: "delete", label: "Delete", danger: true, onSelect: onDelete },
  ];
  render(
    <ItemActionPopover
      position={{ x: 100, y: 100 }}
      summary={overrides?.summary ?? <p>Gym · 09:00–10:00</p>}
      actions={actions}
      onEditDetail={onEditDetail}
      editDetailLabel="Edit detail"
      editDetailIcon={overrides?.editDetailIcon}
      label="Item actions"
      onClose={onClose}
      autoFocus={overrides?.autoFocus}
    />,
  );
  return { onRename, onDuplicate, onDelete, onEditDetail, onClose };
}

describe("ItemActionPopover unified panel (#551)", () => {
  it("renders summary, the action rows and the edit-detail hand-off", () => {
    renderPopover();
    expect(screen.getByText("Gym · 09:00–10:00")).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Rename" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Duplicate" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Delete" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Edit detail" }),
    ).toBeInTheDocument();
  });

  it("fires onSelect + onClose for a plain action", () => {
    const { onDuplicate, onClose } = renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("fires onEditDetail + onClose from the primary button", () => {
    const { onEditDetail, onClose } = renderPopover();
    fireEvent.click(screen.getByRole("button", { name: "Edit detail" }));
    expect(onEditDetail).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("swaps to a seeded input on Rename and hides the edit-detail button", () => {
    renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(screen.getByRole("textbox", { name: "Rename" })).toHaveValue("Gym");
    // Enter must have exactly one meaning while the input is up.
    expect(screen.queryByRole("button", { name: "Edit detail" })).toBeNull();
  });

  it("commits the trimmed title + onClose on Enter", () => {
    const { onRename, onClose } = renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Rename" });
    fireEvent.change(input, { target: { value: "  Yoga  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("Yoga");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes without committing when the draft is blank", () => {
    const { onRename, onClose } = renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Rename" });
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not commit while an IME composition is active", () => {
    const { onRename, onClose } = renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Rename" });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("cancels rename (onClose, no commit) on Escape in the input", () => {
    const { onRename, onClose } = renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Rename" });
    fireEvent.change(input, { target: { value: "changed" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a document-level Escape", () => {
    const { onClose } = renderPopover();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on an outside mousedown", () => {
    const { onClose } = renderPopover();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

/** True when `b` comes after `a` in document order. */
function follows(a: Node, b: Node): boolean {
  return (
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  );
}

/*
 * #2935 — one arrangement for every caller: summary, then the action rows,
 * then the edit-detail button, top to bottom. #1625's two columns (summary
 * left, actions right) were Schedule's only other shape and are gone, so
 * these cases pin the order and that no column split comes back.
 */
describe("ItemActionPopover stacked order (#2935)", () => {
  const panel = () => screen.getByRole("dialog", { name: "Item actions" });

  it("stacks summary, the action rows and edit-detail in that order", () => {
    renderPopover();
    const summary = screen.getByText("Gym · 09:00–10:00");
    const rows = screen.getAllByRole("menuitem");
    const button = screen.getByRole("button", { name: "Edit detail" });

    expect(rows.map((row) => row.textContent)).toEqual([
      "Rename",
      "Duplicate",
      "Delete",
    ]);
    expect(follows(summary, rows[0])).toBe(true);
    expect(follows(rows[rows.length - 1], button)).toBe(true);
  });

  it("draws edit-detail as the filled full-width button at the bottom", () => {
    const { onEditDetail } = renderPopover();
    const button = screen.getByRole("button", { name: "Edit detail" });
    const row = button.closest("[data-item-panel-edit-detail]") as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.parentElement).toBe(panel());
    expect(panel().lastElementChild).toBe(row);
    expect(button.className).toContain("w-full");
    expect(button.className).toContain("bg-lumen-accent");

    fireEvent.click(button);
    expect(onEditDetail).toHaveBeenCalledTimes(1);
  });

  it("splits the panel into no columns", () => {
    renderPopover();
    expect(panel().querySelector("[data-item-panel-column]")).toBeNull();
    expect(panel().querySelector('[class*="grid-cols-"]')).toBeNull();
  });

  it("puts the rename input under the summary, in place of the rows", () => {
    renderPopover();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Rename" });
    // The summary still says which item is being renamed, above the input.
    expect(follows(screen.getByText("Gym · 09:00–10:00"), input)).toBe(true);
    expect(screen.queryAllByRole("menuitem")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Edit detail" })).toBeNull();
  });
});

/*
 * #2998 — Connect's bottom button leaves for the item instead of editing it,
 * so it carries an arrow. Every other caller passes no icon and keeps the
 * Pencil.
 */
describe("ItemActionPopover edit-detail icon (#2998)", () => {
  const icons = () =>
    [
      ...screen
        .getByRole("button", { name: "Edit detail" })
        .querySelectorAll("svg"),
    ].map((svg) => svg.getAttribute("class") ?? "");

  it("keeps the Pencil when no icon is given", () => {
    renderPopover();
    const classes = icons();
    expect(classes).toHaveLength(1);
    expect(classes[0]).toContain("lucide-pencil");
  });

  it("draws the host's icon in place of the Pencil", () => {
    renderPopover({ editDetailIcon: <svg className="go-arrow" /> });
    expect(icons()).toEqual(["go-arrow"]);
  });
});

/*
 * #2049 — a bubble opened from the keyboard (the month cell's "他 N 件" panel,
 * which closes as it hands over) takes focus, so the next key lands in it.
 * A mouse-opened bubble keeps focus where it was, as before.
 */
describe("ItemActionPopover autoFocus (#2049)", () => {
  it("moves focus to the first action when asked", () => {
    renderPopover({ autoFocus: true });
    expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
  });

  it("lands on the first action, not on a button inside the summary", () => {
    // Not just the first button in the panel: a summary can hold buttons too.
    renderPopover({
      autoFocus: true,
      summary: (
        <p>
          Gym <button type="button">Pick icon</button>
        </p>
      ),
    });
    expect(screen.getByRole("menuitem", { name: "Rename" })).toHaveFocus();
  });

  it("leaves focus alone by default", () => {
    renderPopover();
    expect(document.body).toHaveFocus();
  });
});

/*
 * #3063 — the panel portals to the end of <body>, so closing it used to drop
 * focus on <body>. A host that mounts the panel while open and drops it on
 * close, the way the schedule does; `onPick` runs before the close.
 */
function FocusHost({
  autoFocus = true,
  showOpener = true,
  onPick,
}: {
  autoFocus?: boolean;
  showOpener?: boolean;
  onPick?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {showOpener && (
        <button type="button" onClick={() => setOpen(true)}>
          Agenda row
        </button>
      )}
      <input aria-label="Elsewhere" />
      {open && (
        <ItemActionPopover
          position={{ x: 100, y: 100 }}
          summary={<p>Gym</p>}
          actions={[
            {
              id: "pick",
              label: "Pick",
              onSelect: () => onPick?.(),
            },
          ]}
          label="Item actions"
          autoFocus={autoFocus}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

describe("ItemActionPopover hands focus back on close (#3063)", () => {
  const opener = () => screen.getByRole("button", { name: "Agenda row" });
  const elsewhere = () => screen.getByRole("textbox", { name: "Elsewhere" });
  const panel = () => screen.queryByRole("dialog", { name: "Item actions" });

  function openFromKeyboard(props?: Parameters<typeof FocusHost>[0]) {
    const view = render(<FocusHost {...props} />);
    opener().focus();
    fireEvent.click(opener());
    return view;
  }

  it("returns focus to the opener when Escape closes a focused panel", () => {
    openFromKeyboard();
    expect(screen.getByRole("menuitem", { name: "Pick" })).toHaveFocus();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    expect(panel()).toBeNull();
    expect(opener()).toHaveFocus();
  });

  it("returns focus to the opener after an action closes the panel", () => {
    openFromKeyboard();
    fireEvent.click(screen.getByRole("menuitem", { name: "Pick" }));
    expect(panel()).toBeNull();
    expect(opener()).toHaveFocus();
  });

  it("does not pull focus back after a press outside", () => {
    openFromKeyboard();
    fireEvent.mouseDown(elsewhere());
    expect(panel()).toBeNull();
    expect(opener()).not.toHaveFocus();
  });

  it("hands focus back on Escape after a press inside the panel", () => {
    openFromKeyboard();
    const pick = screen.getByRole("menuitem", { name: "Pick" });
    fireEvent.mouseDown(pick);
    fireEvent.keyDown(pick, { key: "Escape" });
    expect(panel()).toBeNull();
    expect(opener()).toHaveFocus();
  });

  it("hands focus back after a press in a Modal the summary opened (#2395)", () => {
    // That press is outside the panel but does not close it, so it must not
    // cost the opener its focus when Escape closes the panel later.
    function IconPicker() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Pick icon
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Icons">
            <button type="button">Icon A</button>
          </Modal>
        </>
      );
    }
    function DialogHost() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Agenda row
          </button>
          {open && (
            <ItemActionPopover
              position={{ x: 100, y: 100 }}
              summary={<IconPicker />}
              actions={[{ id: "pick", label: "Pick" }]}
              label="Item actions"
              autoFocus
              hostsDialogs
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    render(<DialogHost />);
    opener().focus();
    fireEvent.click(opener());
    fireEvent.click(screen.getByRole("button", { name: "Pick icon" }));
    const icon = screen.getByRole("button", { name: "Icon A" });
    fireEvent.mouseDown(icon);
    fireEvent.keyDown(icon, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Icons" })).toBeNull();
    expect(panel()).not.toBeNull();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    expect(panel()).toBeNull();
    expect(opener()).toHaveFocus();
  });

  it("leaves focus where the action put it", () => {
    openFromKeyboard({ onPick: () => elsewhere().focus() });
    fireEvent.click(screen.getByRole("menuitem", { name: "Pick" }));
    expect(panel()).toBeNull();
    expect(elsewhere()).toHaveFocus();
  });

  it("does not throw when the opener is gone by the time it closes", () => {
    const { rerender } = openFromKeyboard();
    rerender(<FocusHost showOpener={false} />);
    expect(screen.queryByRole("button", { name: "Agenda row" })).toBeNull();

    expect(() =>
      fireEvent.keyDown(document.activeElement!, { key: "Escape" }),
    ).not.toThrow();
    expect(panel()).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it("changes nothing for a panel opened without autoFocus", () => {
    render(<FocusHost autoFocus={false} />);
    opener().focus();
    fireEvent.click(opener());
    // A mouse-opened panel never took focus, so whatever has it on close keeps it.
    elsewhere().focus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel()).toBeNull();
    expect(elsewhere()).toHaveFocus();
  });
});

/*
 * #2222: the summary itself as the edit target. The schedule host covers the
 * fields it asks for (web/tests/scheduleOverlays.test.tsx); here, the rules
 * the popover owns whoever asks.
 */
describe("ItemActionPopover — in-place edit of the summary (#2222)", () => {
  const LABELS = {
    hint: "Double-click to edit",
    title: "Title",
    date: "Date",
    start: "Start",
    end: "End",
    save: "Save",
    cancel: "Cancel",
  };

  function renderEditable(onCommit = vi.fn(), onEditDetail = vi.fn()) {
    const onClose = vi.fn();
    render(
      <ItemActionPopover
        position={{ x: 100, y: 100 }}
        summary={<p>Gym</p>}
        onEditDetail={onEditDetail}
        editDetailLabel="Edit detail"
        onClose={onClose}
        quickEdit={{ value: { title: "Gym" }, labels: LABELS, onCommit }}
      />,
    );
    return { onCommit, onClose };
  }

  it("keeps the hint for screen readers only and hides the edit-detail button while editing", () => {
    renderEditable();
    const target = screen.getByText("Gym").closest(
      "[data-item-quick-edit-target]",
    ) as HTMLElement;
    // #2632: no native tooltip, and the hint line never shows on screen.
    expect(target.hasAttribute("title")).toBe(false);
    const hint = screen.getByText(LABELS.hint);
    expect(hint.classList.contains("sr-only")).toBe(true);
    expect(target.getAttribute("aria-describedby")).toBe(hint.id);
    expect(screen.getByText("Edit detail")).toBeTruthy();

    fireEvent.doubleClick(target);
    expect(screen.getByLabelText("Title")).toHaveFocus();
    expect(screen.queryByText("Edit detail")).toBeNull();
  });

  it("writes nothing when the save changes nothing, and keeps a cleared title", () => {
    const { onCommit, onClose } = renderEditable();
    fireEvent.doubleClick(screen.getByText("Gym"));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByText("Save"));
    expect(onCommit).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("does not close the panel on the Escape that leaves the form", () => {
    const { onClose } = renderEditable();
    fireEvent.doubleClick(screen.getByText("Gym"));
    fireEvent.keyDown(screen.getByLabelText("Title"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Gym")).toBeTruthy();
  });
});
