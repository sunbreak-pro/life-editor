import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
} from "vitest";
import {
  render,
  screen,
  fireEvent,
  act,
  within,
  type RenderResult,
} from "@testing-library/react";
import type { JSONContent } from "@tiptap/core";
import { Modal } from "@life-editor/shared";
import { RichTextEditor } from "../src/notes/RichTextEditor";

/*
 * #3165 — the grips beside a table, their menus, and the parts the table draws
 * itself (the name field, the two add bars), through the real RichTextEditor.
 *
 * What each edit does to the document is pinned in tableEdits.test.ts. Here it
 * is the way to it: which grip shows, what its menu offers and refuses, where
 * the focus goes, and that a press ends in the right row or column.
 *
 * The real table rules of index.css are put in the page, because WHO sees the
 * table's own parts is decided there and nowhere else. Role queries then see
 * what a reader would. jsdom has no layout, so the two drags run on rectangles
 * made up below; whether the line sits right on a real screen is a browser's
 * to say.
 */

const here = dirname(fileURLToPath(import.meta.url));
const indexCss = readFileSync(resolve(here, "../src/index.css"), "utf8");
const TABLE_CSS = indexCss.slice(
  indexCss.indexOf(".note-editor .ProseMirror .tableWrapper {"),
  indexCss.indexOf(".note-editor .ProseMirror .note-toggle"),
);

const SAVE_DELAY_MS = 800;

function cell(type: string, text: string): JSONContent {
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

function table(header: string[] | null, body: string[][], name?: string) {
  return {
    type: "table",
    ...(name === undefined ? {} : { attrs: { name } }),
    content: [
      ...(header
        ? [
            {
              type: "tableRow",
              content: header.map((text) => cell("tableHeader", text)),
            },
          ]
        : []),
      ...body.map((texts) => ({
        type: "tableRow",
        content: texts.map((text) => cell("tableCell", text)),
      })),
    ],
  };
}

const PLAN = table(
  ["Day", "Focus"],
  [
    ["Mon", "Sync"],
    ["Tue", "Write"],
    ["Wed", "Rest"],
  ],
);

const AFTER: JSONContent = {
  type: "paragraph",
  content: [{ type: "text", text: "after" }],
};

interface Opened extends RenderResult {
  onUpdate: Mock;
  /** The table as the page shows it, cell texts by row. */
  grid: () => string[][];
}

function open(
  content: JSONContent[] = [PLAN, AFTER],
  { editable = true, inModal }: { editable?: boolean; inModal?: Mock } = {},
): Opened {
  const onUpdate = vi.fn();
  const editor = (
    <RichTextEditor
      noteId="note-1"
      initialContent={JSON.stringify({ type: "doc", content })}
      onUpdate={onUpdate}
      editable={editable}
    />
  );
  const result = render(
    inModal ? (
      <Modal open onClose={inModal} title="Template">
        {editor}
      </Modal>
    ) : (
      editor
    ),
  );
  const grid = () =>
    Array.from(document.querySelectorAll("tr")).map((row) =>
      Array.from(row.cells).map((td) => td.textContent ?? ""),
    );
  return { ...result, onUpdate, grid };
}

function cellOf(text: string): HTMLElement {
  const found = Array.from(
    document.querySelectorAll<HTMLElement>("th, td"),
  ).find((td) => td.textContent === text);
  if (!found) throw new Error(`no cell reads ${text}`);
  return found;
}

function hover(text: string): void {
  fireEvent.mouseMove(cellOf(text).firstElementChild!);
}

const GRIPS = {
  row: "Actions for this row",
  column: "Actions for this column",
  table: "Actions for this table",
};

function grip(kind: keyof typeof GRIPS): HTMLElement {
  return screen.getByRole("button", { name: GRIPS[kind] });
}

function queryGrip(kind: keyof typeof GRIPS): HTMLElement | null {
  return screen.queryByRole("button", { name: GRIPS[kind] });
}

/** Open the menu of the row, column or table the cell is in. */
function openMenu(kind: keyof typeof GRIPS, text: string): HTMLElement {
  hover(text);
  fireEvent.click(grip(kind), { detail: 1 });
  return screen.getByRole("menu");
}

function pick(name: string): void {
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

function nextFrame(): Promise<void> {
  return act(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => done());
      }),
  );
}

function undo(): void {
  const dom = document.querySelector(".tiptap")!;
  fireEvent.keyDown(dom, { key: "z", ctrlKey: true });
}

let style: HTMLStyleElement;

beforeEach(() => {
  // An Undo scrolls to the caret, and jsdom has no rectangles for a range.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  style = document.createElement("style");
  style.textContent = TABLE_CSS;
  document.head.append(style);
});

afterEach(() => {
  style.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

/** Answer each query on its own: the app asks for the width and the pointer. */
function mockMedia(matches: (query: string) => boolean): void {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: matches(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
}

describe("which controls a screen gets", () => {
  function clickInto(text: string) {
    // The bar follows the caret; the grips follow the mouse.
    const dom = document.querySelector<HTMLElement>(".tiptap")!;
    act(() => {
      dom.focus();
      const range = document.createRange();
      range.setStart(cellOf(text).querySelector("p")!.firstChild!, 1);
      range.collapse(true);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
  }

  it("has grips and no bar on a wide screen with a mouse", () => {
    mockMedia(() => true);
    open();
    clickInto("Mon");
    expect(screen.queryByRole("toolbar")).toBeNull();
    hover("Mon");
    expect(grip("row")).toBeTruthy();
    expect(grip("column")).toBeTruthy();
    expect(grip("table")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Table name" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add row" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add column" })).toBeTruthy();
  });

  it.each([
    ["a narrow screen", (query: string) => !query.includes("min-width")],
    ["a wide screen with no hover", (query: string) => !/hover/.test(query)],
  ])("has the bar and no grips on %s", (_name, matches) => {
    mockMedia(matches);
    open();
    clickInto("Mon");
    const bar = screen.getByRole("toolbar", { name: "Table controls" });
    hover("Mon");
    expect(queryGrip("row")).toBeNull();
    expect(queryGrip("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add row" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
    // One field, the bar's.
    const field = screen.getByRole("textbox", { name: "Table name" });
    expect(bar.contains(field)).toBe(true);
  });

  it("has no control at all where the body is only read", () => {
    const { container } = open([PLAN, AFTER], { editable: false });
    hover("Mon");
    for (const kind of ["row", "column", "table"] as const) {
      expect(queryGrip(kind)).toBeNull();
    }
    expect(screen.queryByRole("textbox", { name: "Table name" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add row" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
    expect(
      container.querySelector<HTMLElement>(".note-table-name")?.hidden,
    ).toBe(true);
  });

  it("still reads the name out as text there", () => {
    open([table(["Day"], [["Mon"]], "Weekly plan")], { editable: false });
    expect(getComputedStyle(screen.getByText("Weekly plan")).display).toBe(
      "block",
    );
  });

  it("drops the controls when an open note is locked", () => {
    const { rerender, onUpdate } = open();
    hover("Mon");
    expect(grip("row")).toBeTruthy();
    rerender(
      <RichTextEditor
        noteId="note-1"
        initialContent={JSON.stringify({ type: "doc", content: [PLAN, AFTER] })}
        onUpdate={onUpdate}
        editable={false}
      />,
    );
    expect(queryGrip("row")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add row" })).toBeNull();
  });
});

describe("the grips", () => {
  it("have none for the header row, and go 250ms after the mouse left", () => {
    vi.useFakeTimers();
    open();
    hover("Day");
    expect(queryGrip("row")).toBeNull();
    expect(grip("column")).toBeTruthy();

    hover("Mon");
    expect(grip("row")).toBeTruthy();
    fireEvent.mouseMove(screen.getByText("after"));
    act(() => void vi.advanceTimersByTime(200));
    expect(grip("row")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(60));
    expect(queryGrip("row")).toBeNull();
    expect(queryGrip("table")).toBeNull();
  });

  it("stay while the mouse crosses over to them", () => {
    vi.useFakeTimers();
    open();
    hover("Mon");
    fireEvent.mouseMove(document.querySelector(".tableWrapper")!);
    expect(grip("row")).toBeTruthy();
    fireEvent.mouseMove(screen.getByText("after"));
    fireEvent.mouseMove(grip("row"));
    act(() => void vi.advanceTimersByTime(1000));
    expect(grip("row")).toBeTruthy();
  });

  it("go at once when the body changes or the table scrolls sideways", () => {
    open();
    hover("Mon");
    fireEvent.keyDown(document.querySelector(".tiptap")!, { key: "Enter" });
    expect(queryGrip("row")).toBeNull();

    hover("Mon");
    expect(grip("row")).toBeTruthy();
    fireEvent.scroll(document.querySelector(".tableWrapper")!);
    expect(queryGrip("row")).toBeNull();
  });
});

describe("the row menu", () => {
  it("offers its five actions in order, on a row it tints", () => {
    open();
    const menu = openMenu("row", "Tue");
    expect(menu.getAttribute("aria-label")).toBe("Row");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((button) => button.textContent),
    ).toEqual([
      "Insert row above",
      "Insert row below",
      "Duplicate row",
      "Clear contents",
      "Delete row",
    ]);
    const tinted = Array.from(document.querySelectorAll(".note-table-target"));
    expect(tinted.map((td) => td.textContent)).toEqual(["Tue", "Write"]);
  });

  it.each([
    ["Insert row above", ["Day", "Mon", "", "Tue", "Wed"]],
    ["Insert row below", ["Day", "Mon", "Tue", "", "Wed"]],
    ["Duplicate row", ["Day", "Mon", "Tue", "Tue", "Wed"]],
    ["Clear contents", ["Day", "Mon", "", "Wed"]],
    ["Delete row", ["Day", "Mon", "Wed"]],
  ])("runs %s on the row it was opened on", (name, expected) => {
    const { grid } = open();
    openMenu("row", "Tue");
    pick(name);
    expect(grid().map(([first]) => first)).toEqual(expected);
    // Nothing of the menu is left behind.
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.querySelector(".note-table-target")).toBeNull();
  });

  it("is one Undo step, and saves", () => {
    vi.useFakeTimers();
    const { grid, onUpdate } = open();
    const before = grid();
    openMenu("row", "Tue");
    pick("Delete row");
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0][0]).not.toContain("Tue");
    undo();
    expect(grid()).toEqual(before);
  });

  it("will not delete the last body row, and says why", () => {
    const { grid } = open([table(["Day"], [["Mon"]]), AFTER]);
    openMenu("row", "Mon");
    const item = screen.getByRole("menuitem", { name: "Delete row" });
    expect((item as HTMLButtonElement).disabled).toBe(true);
    expect(item.title).toBe("The last row cannot be deleted");
    fireEvent.click(item);
    expect(grid()).toEqual([["Day"], ["Mon"]]);
  });
});

describe("the column menu", () => {
  it("offers its six actions in order, under the column's name", () => {
    open();
    const menu = openMenu("column", "Write");
    expect(menu.getAttribute("aria-label")).toBe("Column");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((button) => button.textContent),
    ).toEqual([
      "Sort ascending",
      "Sort descending",
      "Insert column left",
      "Insert column right",
      "Duplicate column",
      "Delete column",
    ]);
    const field = within(menu).getByRole("textbox", { name: "Column name" });
    expect((field as HTMLInputElement).value).toBe("Focus");
    const tinted = Array.from(document.querySelectorAll(".note-table-target"));
    expect(tinted.map((td) => td.textContent)).toEqual([
      "Focus",
      "Sync",
      "Write",
      "Rest",
    ]);
  });

  it.each([
    ["Sort ascending", ["Day", "Focus"], ["Wed", "Rest"]],
    ["Sort descending", ["Day", "Focus"], ["Tue", "Write"]],
    ["Insert column left", ["Day", "", "Focus"], ["Mon", "", "Sync"]],
    ["Insert column right", ["Day", "Focus", ""], ["Mon", "Sync", ""]],
    ["Duplicate column", ["Day", "Focus", "Focus"], ["Mon", "Sync", "Sync"]],
    ["Delete column", ["Day"], ["Mon"]],
  ])("runs %s on the column it was opened on", (name, header, first) => {
    const { grid } = open();
    openMenu("column", "Sync");
    pick(name);
    expect(grid().slice(0, 2)).toEqual([header, first]);
  });

  it("will not delete the last column, and says why", () => {
    open([table(["Day"], [["Mon"]]), AFTER]);
    openMenu("column", "Mon");
    const item = screen.getByRole("menuitem", { name: "Delete column" });
    expect((item as HTMLButtonElement).disabled).toBe(true);
    expect(item.title).toBe("The last column cannot be deleted");
  });

  it("writes the name once, when the menu closes", async () => {
    const { grid } = open();
    const before = grid();
    openMenu("column", "Mon");
    await nextFrame();
    const field = screen.getByRole("textbox", { name: "Column name" });
    expect(document.activeElement).toBe(field);

    fireEvent.change(field, { target: { value: "日付" } });
    // The Enter that ends an IME conversion is not ours (#551).
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(grid()).toEqual(before);

    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(grid()[0]).toEqual(["日付", "Focus"]);
    // Writing the name is a change to the body, and those hide the grips; the
    // one the focus goes back to has to outlast this one.
    expect(document.activeElement).toBe(grip("column"));
    undo();
    expect(grid()).toEqual(before);
  });

  it("drops the name typed on Escape", () => {
    vi.useFakeTimers();
    const { grid, onUpdate } = open();
    const before = grid();
    openMenu("column", "Mon");
    const field = screen.getByRole("textbox", { name: "Column name" });
    fireEvent.change(field, { target: { value: "Abandoned" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(grid()).toEqual(before);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("writes the name typed when the press lands outside", () => {
    const { grid } = open();
    openMenu("column", "Mon");
    fireEvent.change(screen.getByRole("textbox", { name: "Column name" }), {
      target: { value: "Date" },
    });
    fireEvent(
      screen.getByText("after"),
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    expect(grid()[0]).toEqual(["Date", "Focus"]);
  });

  it("names the last column of a table whose header row is short", () => {
    const short = table(["H1", "H2"], [["a", "b", "c"]]);
    const { grid } = open([short, AFTER]);
    openMenu("column", "c");
    const field = screen.getByRole("textbox", { name: "Column name" });
    expect((field as HTMLInputElement).value).toBe("");
    // The heading is not there to tint, and neither is the row in its place.
    const tinted = Array.from(document.querySelectorAll(".note-table-target"));
    expect(tinted.map((td) => td.textContent)).toEqual(["c"]);
    fireEvent.change(field, { target: { value: "H3" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(grid()).toEqual([
      ["H1", "H2", "H3"],
      ["a", "b", "c"],
    ]);
  });

  it("keeps a name typed before an action was picked", () => {
    const { grid } = open();
    openMenu("column", "Mon");
    fireEvent.change(screen.getByRole("textbox", { name: "Column name" }), {
      target: { value: "Date" },
    });
    pick("Insert column right");
    expect(grid()[0]).toEqual(["Date", "", "Focus"]);
  });

  it("has no name field on a table without a header row", () => {
    open([table(null, [["a"], ["b"]]), AFTER]);
    const menu = openMenu("column", "a");
    expect(within(menu).queryByRole("textbox")).toBeNull();
    fireEvent.keyDown(menu, { key: "Escape" });
    // Its first row is a row like the others.
    hover("a");
    expect(grip("row")).toBeTruthy();
  });
});

describe("the table menu", () => {
  it.each([
    ["Add row", 1, 5, 2],
    ["Add column", 1, 4, 3],
    ["Duplicate table", 2, 8, 2],
    ["Delete table", 0, 0, 0],
  ])("runs %s", (name, tables, rows, columns) => {
    const { grid } = open();
    openMenu("table", "Mon");
    pick(name);
    expect(document.querySelectorAll("table")).toHaveLength(tables);
    expect(grid()).toHaveLength(rows);
    expect(grid()[0]?.length ?? 0).toBe(columns);
  });
});

describe("closing a menu", () => {
  it("gives the focus back to the grip on Escape", async () => {
    open();
    openMenu("row", "Mon");
    await nextFrame();
    const first = screen.getByRole("menuitem", { name: "Insert row above" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement?.textContent).toBe("Insert row below");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(document.activeElement?.textContent).toBe("Delete row");

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(grip("row"));
  });

  it("does not take the dialog around the editor with it", () => {
    const onClose = vi.fn();
    open([PLAN, AFTER], { inModal: onClose });
    openMenu("row", "Mon");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    // The next one is the dialog's again.
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a press outside, and on a second click of the grip", () => {
    open();
    openMenu("row", "Mon");
    fireEvent(
      screen.getByText("after"),
      new MouseEvent("pointerdown", { bubbles: true }),
    );
    expect(screen.queryByRole("menu")).toBeNull();

    openMenu("row", "Mon");
    fireEvent.click(grip("row"), { detail: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("a table with a merged cell", () => {
  const MERGED: JSONContent = {
    type: "table",
    content: [
      {
        type: "tableRow",
        content: [{ ...cell("tableHeader", "Week"), attrs: { colspan: 2 } }],
      },
      ...PLAN.content.slice(1),
    ],
  };

  it("does not offer to copy or sort, and says why", () => {
    open([MERGED, AFTER]);
    const reason = "Not available for a table with merged cells";
    const disabled = () =>
      screen
        .getAllByRole("menuitem")
        .filter((item) => (item as HTMLButtonElement).disabled)
        .map((item) => [item.textContent, item.title]);

    openMenu("row", "Mon");
    expect(disabled()).toEqual([["Duplicate row", reason]]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    openMenu("column", "Mon");
    expect(disabled()).toEqual([
      ["Sort ascending", reason],
      ["Sort descending", reason],
      ["Duplicate column", reason],
    ]);
  });
});

describe("the add bars", () => {
  it("add to the end of the table, one Undo step each", () => {
    const { grid } = open();
    const button = screen.getByRole("button", { name: "Add row" });
    // A press that moved the focus would take the caret out of the body.
    expect(fireEvent.mouseDown(button)).toBe(false);
    fireEvent.click(button);
    expect(grid()).toHaveLength(5);
    expect(grid()[4]).toEqual(["", ""]);
    fireEvent.click(screen.getByRole("button", { name: "Add column" }));
    expect(grid()[0]).toEqual(["Day", "Focus", ""]);
    expect(document.querySelectorAll("th")).toHaveLength(3);
    undo();
    expect(grid()[0]).toEqual(["Day", "Focus"]);
    undo();
    expect(grid()).toHaveLength(4);
  });
});

describe("the name field", () => {
  const nameField = () =>
    screen.getByRole<HTMLInputElement>("textbox", { name: "Table name" });
  const savedName = (onUpdate: Mock) =>
    JSON.parse(onUpdate.mock.calls.at(-1)?.[0] as string).content[0].attrs.name;

  it("writes the name once, on Enter, and not on an IME conversion's", () => {
    vi.useFakeTimers();
    const { onUpdate } = open();
    const field = nameField();
    expect(field.placeholder).toBe("Name this table");
    act(() => field.focus());
    fireEvent.input(field, { target: { value: "週の予定" } });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.keyDown(field, { key: "Enter" });
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(savedName(onUpdate)).toBe("週の予定");
    // On to the table, as Enter in a title goes on to the body.
    expect(document.activeElement).toBe(document.querySelector(".tiptap"));
    undo();
    expect(nameField().value).toBe("");
  });

  it("writes it on leaving the field, trimmed, and clears a blank one", () => {
    vi.useFakeTimers();
    const { onUpdate } = open([table(["Day"], [["Mon"]], "Old"), AFTER]);
    const field = nameField();
    expect(field.value).toBe("Old");
    act(() => field.focus());
    fireEvent.input(field, { target: { value: " New " } });
    act(() => field.blur());
    expect(field.value).toBe("New");
    // A long name is cut short in the field; the tooltip has all of it.
    expect(field.title).toBe("New");
    act(() => field.focus());
    fireEvent.input(field, { target: { value: "  " } });
    act(() => field.blur());
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(savedName(onUpdate)).toBeNull();
  });

  it("drops the draft on Escape, and leaves the dialog around it open", () => {
    const onClose = vi.fn();
    const { onUpdate } = open([PLAN, AFTER], { inModal: onClose });
    const field = nameField();
    act(() => field.focus());
    fireEvent.input(field, { target: { value: "Abandoned" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field.value).toBe("");
    expect(onClose).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("a name half typed when the body changes under it", () => {
  const one = (text: string, name?: string) => table([text], [[text]], name);

  /** Every table of the page: its first heading and the name it shows. */
  const names = () =>
    Array.from(document.querySelectorAll(".tableWrapper")).map((wrapper) => [
      wrapper.querySelector("th")?.textContent,
      wrapper.querySelector<HTMLInputElement>(".note-table-name-field")?.value,
      wrapper.querySelector(".note-table-name")?.textContent,
    ]);

  function fieldOf(heading: string): HTMLInputElement {
    const wrapper = cellOf(heading).closest(".tableWrapper")!;
    return wrapper.querySelector<HTMLInputElement>(".note-table-name-field")!;
  }

  /*
   * A browser takes the focus off a field as it is removed from the page, in
   * the middle of ProseMirror's redraw. jsdom only forgets the focus.
   */
  beforeEach(() => {
    const remove = Node.prototype.removeChild;
    vi.spyOn(Node.prototype, "removeChild").mockImplementation(function (
      this: Node,
      child: Node,
    ) {
      const { activeElement } = document;
      if (activeElement instanceof HTMLElement && child.contains(activeElement))
        activeElement.blur();
      return remove.call(this, child);
    } as typeof remove);
  });

  /** Type into the table's field, then put another device's body in. */
  function typeThenReceive(
    content: JSONContent[],
    heading: string,
    next: JSONContent[],
    typing: (field: HTMLInputElement) => void = () => undefined,
  ): HTMLInputElement {
    const onUpdate = vi.fn();
    const json = (body: JSONContent[]) =>
      JSON.stringify({ type: "doc", content: body });
    const at = (seq: number) => (
      <RichTextEditor
        noteId="note-1"
        initialContent={json(content)}
        onUpdate={onUpdate}
        replaceContent={seq === 0 ? null : { content: json(next), seq }}
      />
    );
    const { rerender } = render(at(0));
    const field = fieldOf(heading);
    act(() => field.focus());
    typing(field);
    fireEvent.input(field, { target: { value: "Half" } });
    rerender(at(1));
    return field;
  }

  it.each<[string, JSONContent[], string, JSONContent[]]>([
    [
      "its table was deleted and another one is left",
      [one("A"), one("B"), AFTER],
      "A",
      [one("B"), AFTER],
    ],
    [
      "its table was deleted and the next one was changed",
      [one("A"), one("B"), AFTER],
      "A",
      [one("B2"), AFTER],
    ],
    [
      "a new table was put above it",
      [one("A"), AFTER],
      "A",
      [one("N"), one("A"), AFTER],
    ],
    [
      "a new table was put above it and it was changed",
      [one("A"), AFTER],
      "A",
      [one("N"), one("A2"), AFTER],
    ],
    [
      "it was the second of three and was deleted",
      [one("A"), one("B"), one("C", "Third"), AFTER],
      "B",
      [one("A"), one("C", "Third"), AFTER],
    ],
    [
      "it was the second of three, deleted, and the third was changed",
      [one("A"), one("B"), one("D"), AFTER],
      "B",
      [one("A"), one("D2"), AFTER],
    ],
  ])("never ends up on another table: %s", (_case, before, heading, after) => {
    const field = typeThenReceive(before, heading, after);
    act(() => field.blur());
    // The table it was typed for, or nowhere.
    for (const [text, value, shown] of names()) {
      const expected = text === "C" ? "Third" : "";
      expect(text === heading ? [expected, "Half"] : [expected]).toContain(
        value,
      );
      expect(shown).toBe(value);
    }
  });

  it.each<[string, JSONContent[], string[]]>([
    ["above it", [one("N"), one("A"), AFTER], ["N", "A"]],
    [
      "below it",
      [
        one("A"),
        { type: "paragraph", content: [{ type: "text", text: "elsewhere" }] },
      ],
      ["A"],
    ],
  ])("stays with its table when the change is %s", (_where, next, tables) => {
    const field = typeThenReceive([one("A"), AFTER], "A", next);
    expect(document.activeElement).toBe(field);
    act(() => field.blur());
    expect(names()).toEqual(
      tables.map((text) =>
        text === "A" ? ["A", "Half", "Half"] : [text, "", ""],
      ),
    );
  });

  it("is not written by the IME conversion that was open", () => {
    const field = typeThenReceive(
      [one("A"), one("B"), AFTER],
      "A",
      [one("B2"), AFTER],
      (typed) => fireEvent.compositionStart(typed),
    );
    // The keys still to come have to go nowhere, not into the next table.
    expect(document.activeElement).toBe(document.body);
    // What a browser still sends for a conversion it was made to end.
    fireEvent.input(field, { target: { value: "変換" } });
    fireEvent.compositionEnd(field);
    act(() => field.blur());
    expect(names()).toEqual([["B2", expect.any(String), ""]]);

    // And not by passing through the field afterwards.
    const left = fieldOf("B2");
    act(() => left.focus());
    act(() => left.blur());
    expect(names()).toEqual([["B2", "", ""]]);
  });

  it("outlasts a row added from the table's own bar", () => {
    const { grid } = open([one("A"), AFTER]);
    const field = fieldOf("A");
    act(() => field.focus());
    fireEvent.input(field, { target: { value: "Half" } });
    fireEvent.click(screen.getByRole("button", { name: "Add row" }));
    expect(grid()).toHaveLength(3);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("Half");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(names()).toEqual([["A", "Half", "Half"]]);
  });
});

describe("dragging a grip", () => {
  const ROW_HEIGHT = 30;
  const COLUMN_WIDTH = 120;

  /** Rows of 30px from y = 100 and columns of 120px from x = 100. */
  beforeEach(() => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element): DOMRect {
        const row = this.closest("tr");
        const rows = Array.from(this.closest("table")?.rows ?? []);
        const top = 100 + (row ? rows.indexOf(row) * ROW_HEIGHT : 0);
        if (this instanceof HTMLTableCellElement) {
          const left = 100 + this.cellIndex * COLUMN_WIDTH;
          return new DOMRect(left, top, COLUMN_WIDTH, ROW_HEIGHT);
        }
        if (row) return new DOMRect(100, top, 600, ROW_HEIGHT);
        if (this.matches(".tableWrapper, table")) {
          return new DOMRect(100, 100, 600, 120);
        }
        return new DOMRect(0, 0, 0, 0);
      },
    );
  });

  function pointer(type: string, x: number, y: number, init = {}): void {
    const target = type === "pointerdown" ? document.activeElement! : window;
    fireEvent(
      target,
      new MouseEvent(type, {
        clientX: x,
        clientY: y,
        buttons: type === "pointerup" ? 0 : 1,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  }

  function pressGrip(kind: "row" | "column", x: number, y: number): void {
    fireEvent(
      grip(kind),
      new MouseEvent("pointerdown", {
        clientX: x,
        clientY: y,
        buttons: 1,
        bubbles: true,
      }),
    );
  }

  const line = () =>
    document.querySelector<HTMLElement>("[data-table-drop-line]");

  it("puts the grips beside the hovered cell", () => {
    open();
    hover("Write");
    // Row 2 spans y 160-190, column 1 x 220-340.
    expect(grip("row").style.cssText).toContain("left: 78px; top: 163px;");
    expect(grip("column").style.cssText).toContain("left: 268px; top: 91px;");
  });

  it("moves a row to the line, in one Undo step", () => {
    const { grid } = open();
    const before = grid();
    hover("Mon");
    pressGrip("row", 85, 145);
    // Under 5px it is still a click.
    pointer("pointermove", 85, 148);
    expect(line()).toBeNull();
    pointer("pointermove", 85, 200);
    expect(line()?.style.top).toBe("189px");
    expect(line()?.style.height).toBe("2px");
    expect(
      Array.from(document.querySelectorAll(".note-table-target")).map(
        (td) => td.textContent,
      ),
    ).toEqual(["Mon", "Sync"]);

    pointer("pointerup", 85, 200);
    expect(line()).toBeNull();
    expect(document.querySelector(".note-table-target")).toBeNull();
    expect(grid().map(([first]) => first)).toEqual([
      "Day",
      "Tue",
      "Mon",
      "Wed",
    ]);
    undo();
    expect(grid()).toEqual(before);
  });

  it("never offers a place above the header row", () => {
    const { grid } = open();
    hover("Wed");
    pressGrip("row", 85, 205);
    pointer("pointermove", 85, 20);
    // The top of the first body row, not of the header.
    expect(line()?.style.top).toBe("129px");
    pointer("pointerup", 85, 20);
    expect(grid().map(([first]) => first)).toEqual([
      "Day",
      "Wed",
      "Mon",
      "Tue",
    ]);
  });

  it("moves a column, header and all", () => {
    const { grid } = open();
    hover("Mon");
    pressGrip("column", 160, 95);
    pointer("pointermove", 330, 95);
    expect(line()?.style.left).toBe("339px");
    expect(line()?.style.width).toBe("2px");
    pointer("pointerup", 330, 95);
    expect(grid().slice(0, 2)).toEqual([
      ["Focus", "Day"],
      ["Sync", "Mon"],
    ]);
  });

  it("moves the last column of a table whose header row is short", () => {
    const short = table(["H1", "H2"], [["a", "b", "c"]]);
    const { grid } = open([short, AFTER]);
    hover("a");
    pressGrip("column", 160, 95);
    // Past the middle of the third column, which the header row ends before.
    pointer("pointermove", 420, 95);
    expect(line()?.style.left).toBe("459px");
    pointer("pointerup", 420, 95);
    expect(grid()).toEqual([
      ["H2", "", "H1"],
      ["b", "c", "a"],
    ]);
  });

  it("changes nothing where it began, or on Escape", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const { grid, onUpdate } = open([PLAN, AFTER], { inModal: onClose });
    const before = grid();
    hover("Mon");
    pressGrip("row", 85, 145);
    pointer("pointermove", 85, 155);
    expect(line()).not.toBeNull();
    pointer("pointerup", 85, 155);
    expect(grid()).toEqual(before);

    hover("Mon");
    pressGrip("row", 85, 145);
    pointer("pointermove", 85, 200);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(line()).toBeNull();
    pointer("pointerup", 85, 200);
    expect(grid()).toEqual(before);
    expect(onClose).not.toHaveBeenCalled();

    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("does not open the menu with the click that ends it", () => {
    open();
    hover("Mon");
    pressGrip("row", 85, 145);
    pointer("pointermove", 85, 155);
    pointer("pointerup", 85, 155);
    hover("Mon");
    fireEvent.click(grip("row"), { detail: 1 });
    expect(screen.queryByRole("menu")).toBeNull();
    // A press of its own opens it again.
    pressGrip("row", 85, 145);
    pointer("pointerup", 85, 145);
    fireEvent.click(grip("row"), { detail: 1 });
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("does not start on a table with a merged cell", () => {
    const merged: JSONContent = {
      ...PLAN,
      content: [
        {
          type: "tableRow",
          content: [{ ...cell("tableHeader", "Week"), attrs: { colspan: 2 } }],
        },
        ...PLAN.content.slice(1),
      ],
    };
    const { grid } = open([merged, AFTER]);
    const before = grid();
    hover("Mon");
    pressGrip("row", 85, 145);
    pointer("pointermove", 85, 200);
    expect(line()).toBeNull();
    pointer("pointerup", 85, 200);
    expect(grid()).toEqual(before);
  });
});

describe("a table that is only looked at", () => {
  it("is not saved by opening it, hovering it or opening its menus", () => {
    vi.useFakeTimers();
    const { onUpdate } = open([table(["Day"], [["Mon"]], "Plan"), AFTER]);
    for (const kind of ["row", "column", "table"] as const) {
      openMenu(kind, "Mon");
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    }
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS * 2));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("is not saved either as the last block of the body", () => {
    vi.useFakeTimers();
    const { container, onUpdate } = open([table(["Day"], [["Mon"]], "Plan")]);
    for (const kind of ["row", "column", "table"] as const) {
      openMenu(kind, "Mon");
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    }
    act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS * 2));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(container.querySelector(".ProseMirror > p")).toBeNull();
  });

  it.each([" Plan ", "", null])(
    "is not saved by passing through the name field (%j)",
    (name) => {
      vi.useFakeTimers();
      const stored = { ...table(["Day"], [["Mon"]]), attrs: { name } };
      const { onUpdate } = open([stored, AFTER]);
      const field = screen.getByRole("textbox", { name: "Table name" });
      act(() => field.focus());
      act(() => field.blur());
      act(() => void vi.advanceTimersByTime(SAVE_DELAY_MS * 2));
      expect(onUpdate).not.toHaveBeenCalled();
    },
  );
});
