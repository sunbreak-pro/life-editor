import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import {
  CARD_BTN_TAP,
  clearRecentNotes,
  ICON_TAP_NARROW,
  type NoteNode,
} from "@life-editor/shared";
import { NotesView } from "../src/notes/NotesView";
import { showAllTagGroups } from "./helpers";

/*
 * #2032 — on narrow, a note row in the Notes drawer is not a drag handle any
 * more, and holding it neither selects its text nor opens the platform menu.
 * The row's edit moved to a pencil just left of the bin, which opens the note
 * panel Desktop reaches by right-click (#1677) as a bottom sheet: the title
 * and the tags. #2291 folded the pencil and the bin into one "…" button, and
 * the sheet took the delete.
 *
 * Desktop keeps the drag (#312 / #1687): the same press-and-travel there still
 * picks the row up.
 *
 * jsdom has no PointerEvent, so the presses are native MouseEvents typed
 * "pointerdown" / "pointermove" with real coordinates — the same workaround
 * notesSidebarLongPress.test.tsx uses. Mocks follow that file.
 */

const state = vi.hoisted(() => ({
  isWide: false,
  notes: [] as unknown[],
  tags: [] as unknown[],
  assignments: {} as Record<string, unknown[]>,
  updateNote: vi.fn(),
  softDeleteNote: vi.fn(),
}));

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) =>
        opts ? `${key}|${Object.values(opts).join(",")}` : key,
    }),
    useMediaQuery: () => state.isWide,
    useSyncDomains: () => 0,
    useNotesUnifiedContext: () => ({
      notes: state.notes,
      deletedNotes: [],
      selectedNote: null,
      setSelectedNoteId: vi.fn(),
      isLoading: false,
      error: null,
      searchQuery: "",
      setSearchQuery: vi.fn(),
      sortMode: "updatedAt",
      setSortMode: vi.fn(),
      sortDirection: "asc",
      setSortDirection: vi.fn(),
      isContentLoaded: () => true,
      createNote: vi.fn(),
      softDeleteNote: state.softDeleteNote,
      restoreNote: vi.fn(),
      permanentDeleteNote: vi.fn(),
      updateNote: state.updateNote,
      togglePin: vi.fn(),
      setNotePassword: vi.fn(),
      removeNotePassword: vi.fn(),
      verifyNotePassword: vi.fn(),
    }),
    useWikiTagsUnifiedContext: () => ({
      allTags: state.tags,
      getTagsForItem: (id: string) => state.assignments[id] ?? [],
      assignTagToItem: vi.fn(),
      setTagName: vi.fn(),
      setTagIcon: vi.fn(),
      setTagColor: vi.fn(),
      deleteTag: vi.fn(),
    }),
    useRightSidebarContext: () => ({ open: vi.fn(), close: vi.fn() }),
    RightSidebarPortal: ({ children }: { children: ReactNode }) => (
      <>{children}</>
    ),
  };
});

vi.mock("../src/notes/RichTextEditor", () => ({
  RichTextEditor: ({ noteId }: { noteId: string }) => (
    <div data-testid="editor">{noteId}</div>
  ),
}));

vi.mock("../src/wikitag", () => ({
  TagPicker: ({ itemId }: { itemId: string }) => (
    <div data-testid="tag-picker">{itemId}</div>
  ),
  LinkPanel: () => <div data-testid="link-panel" />,
}));

function note(over: Partial<NoteNode> & { id: string }): NoteNode {
  return {
    type: "note",
    title: "Untitled",
    content: "",
    parentId: null,
    order: 0,
    isPinned: false,
    isDeleted: false,
    createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z",
    ...over,
  } as NoteNode;
}

beforeEach(() => {
  localStorage.clear();
  clearRecentNotes();
  state.isWide = false;
  state.notes = [note({ id: "note-a", title: "Alpha" })];
  state.tags = [];
  state.assignments = {};
  state.updateNote.mockClear();
  state.softDeleteNote.mockClear();
});

/** The <li> of the one note row, found from its title button. */
function row(): HTMLElement {
  const li = screen.getByRole("button", { name: "Alpha" }).closest("li");
  if (!li) throw new Error("no note row");
  return li;
}

function pointer(el: Element | Document, type: string, x: number, y: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  // @dnd-kit's PointerSensor ignores a press that is not the primary pointer,
  // and a MouseEvent carries no such flag.
  Object.defineProperty(event, "isPrimary", { value: true });
  act(() => {
    el.dispatchEvent(event);
  });
}

/** Press on the title and travel well past the 5px activation distance. */
function pressAndTravel(): void {
  const title = screen.getByRole("button", { name: "Alpha" });
  pointer(title, "pointerdown", 20, 20);
  pointer(document, "pointermove", 20, 60);
  pointer(document, "pointermove", 20, 90);
}

/*
 * Lets go of a drag and waits out @dnd-kit's teardown. A started drag puts a
 * capturing click stopper on `document` and takes it off 50ms after the drag
 * ends; a drag left held, or a click inside that window, swallows a later
 * test's click on the same document.
 */
async function releaseDrag(): Promise<void> {
  pointer(document, "pointerup", 20, 90);
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
}

const SHEET_NAME = "Alpha: materials.notes.rowActions";

function tag(id: string, name: string) {
  return {
    id,
    name,
    color: null,
    icon: null,
    isDeleted: false,
    createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z",
  };
}

const WORK = tag("tag-work", "Work");

describe("Notes sidebar rows on narrow (#2032)", () => {
  it("does not start a drag when a held finger travels", () => {
    render(<NotesView />);
    const li = row();
    // No drag wiring on the row at all: no roledescription, no tab stop.
    expect(li.getAttribute("aria-roledescription")).toBeNull();
    expect(li.hasAttribute("tabindex")).toBe(false);

    pressAndTravel();
    expect(li.classList.contains("opacity-40")).toBe(false);
  });

  // #2579 brought the drag to the Desktop default list, the list this is.
  it("draws no tag drop cards either, with tags to drop on", () => {
    state.tags = [WORK];
    render(<NotesView />);
    pressAndTravel();
    expect(screen.queryByTestId("note-tag-drop-targets")).toBeNull();
  });

  it("keeps a hold from selecting text or opening the platform menu", () => {
    render(<NotesView />);
    const li = row();
    expect(li.classList.contains("select-none")).toBe(true);
    expect(li.classList.contains("[-webkit-touch-callout:none]")).toBe(true);
    // Android fires contextmenu on a hold; fireEvent returns false when the
    // default was prevented.
    expect(fireEvent.contextMenu(li)).toBe(false);
  });

  // #2291: the pencil and the bin were folded into one "…" button, and the
  // title gets the width back — two lines of it.
  it('ends the row in one square "…" button and no bin', () => {
    render(<NotesView />);
    const more = screen.getByRole("button", {
      name: "materials.notes.rowActions: Alpha",
    });
    expect(more.getAttribute("aria-haspopup")).toBe("dialog");
    expect([...more.classList]).toEqual(
      expect.arrayContaining([
        "items-center",
        "justify-center",
        ...ICON_TAP_NARROW.split(" "),
      ]),
    );
    expect(more.className).not.toMatch(/min-[hw]-11\b/);
    expect(more.nextElementSibling).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "materials.notes.deleteNote: Alpha",
      }),
    ).toBeNull();
  });

  it("clamps the title to two lines instead of one", () => {
    render(<NotesView />);
    const title = screen.getByRole("button", { name: "Alpha" });
    // The title line (#2576) holds the clamped title text.
    const text = title.querySelector("span > span")!;
    expect(text.classList.contains("max-md:line-clamp-2")).toBe(true);
    expect(text.classList.contains("max-md:whitespace-normal")).toBe(true);
    expect(title.classList.contains("max-md:whitespace-normal")).toBe(true);
    // The row grows with the second line rather than clipping it: since
    // #2576 it has floors only, no fixed height to clip at.
    expect(row().className).not.toMatch(/(^|\s)h-\[/);
  });

  it("deletes from the sheet, closing it before the question", async () => {
    render(<NotesView />);
    fireEvent.click(
      screen.getByRole("button", { name: "materials.notes.rowActions: Alpha" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "materials.notes.deleteNote" }),
    );
    expect(screen.queryByRole("dialog", { name: SHEET_NAME })).toBeNull();
    // The in-app question, then the delete on yes.
    fireEvent.click(
      await screen.findByRole("button", {
        name: "materials.notes.deleteConfirmAction",
      }),
    );
    await waitFor(() =>
      expect(state.softDeleteNote).toHaveBeenCalledExactlyOnceWith("note-a"),
    );
  });

  it("opens the note's title and tags in a sheet and renames it", () => {
    render(<NotesView />);
    fireEvent.click(
      screen.getByRole("button", { name: "materials.notes.rowActions: Alpha" }),
    );

    const sheet = screen.getByRole("dialog", { name: SHEET_NAME });
    // The same tag picker the Desktop panel carries, for this note.
    expect(screen.getByTestId("tag-picker").textContent).toBe("note-a");
    expect(sheet.contains(screen.getByTestId("tag-picker"))).toBe(true);

    const field = screen.getByLabelText("materials.notes.renameNote");
    expect((field as HTMLInputElement).value).toBe("Alpha");
    fireEvent.change(field, { target: { value: "Alpha 2" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(state.updateNote).toHaveBeenCalledExactlyOnceWith("note-a", {
      title: "Alpha 2",
    });
  });

  it("stands the sheet's field and delete at the phone's control height (#3215)", () => {
    render(<NotesView />);
    fireEvent.click(
      screen.getByRole("button", { name: "materials.notes.rowActions: Alpha" }),
    );
    for (const el of [
      screen.getByLabelText("materials.notes.renameNote"),
      screen.getByRole("button", { name: "materials.notes.deleteNote" }),
    ]) {
      expect([...el.classList]).toEqual(
        expect.arrayContaining(CARD_BTN_TAP.split(" ")),
      );
      expect(el.className).not.toMatch(/min-h-11\b/);
    }
  });

  it("does not commit a rename while an IME conversion is open", () => {
    render(<NotesView />);
    fireEvent.click(
      screen.getByRole("button", { name: "materials.notes.rowActions: Alpha" }),
    );
    const field = screen.getByLabelText("materials.notes.renameNote");
    fireEvent.change(field, { target: { value: "あるふぁ" } });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(state.updateNote).not.toHaveBeenCalled();
  });

  // #2291 item 6: a sticky box stops at its scroller's padding edge, so the
  // column's top gap must not be that padding, or 9px of body shows above
  // the stuck note header.
  it("keeps the narrow column's top gap off the scroller's padding", () => {
    render(<NotesView />);
    const scroller = screen
      .getByText("materials.notes.mainEmpty")
      .closest(".overflow-y-auto") as HTMLElement;
    expect(scroller).not.toBeNull();
    expect(scroller.className.split(" ")).not.toContain("pt-2");
    // The create button now sits under the drawer's list (#2933), so the band
    // that carries the gap is the column's first child, left empty.
    const band = scroller.firstElementChild as HTMLElement;
    expect(band.className.split(" ")).toContain("pt-2");
  });

  it("does not open the sheet from the row's title tap", () => {
    render(<NotesView />);
    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(screen.queryByRole("dialog", { name: SHEET_NAME })).toBeNull();
  });
});

describe("Notes sidebar rows on Desktop (#2032 leaves them alone)", () => {
  beforeEach(() => {
    state.isWide = true;
  });

  it("still picks the row up on press-and-travel", async () => {
    // The tag-grouped list (#1687). Two groups, so the tag filter that opens
    // the grouped list is drawn at all.
    state.tags = [WORK];
    state.assignments = {
      "note-a": [{ itemId: "note-a", tagId: "tag-work", isDeleted: false }],
    };
    state.notes = [...state.notes, note({ id: "note-b", title: "Beta" })];
    render(<NotesView />);
    showAllTagGroups();
    const li = row();
    expect(li.getAttribute("aria-roledescription")).toBe("draggable");
    pressAndTravel();
    expect(li.classList.contains("opacity-40")).toBe(true);
    // The headings are the targets there; the tag cards are the flat
    // list's (#2579, #2882).
    expect(screen.queryByTestId("note-tag-drop-targets")).toBeNull();
    await releaseDrag();
  });

  describe("the default list (#2579)", () => {
    beforeEach(() => {
      // Home carries no note: an empty tag is a target too.
      state.tags = [
        WORK,
        tag("tag-home", "Home"),
        {
          ...tag("tag-gone", "Gone"),
          isDeleted: true,
        },
      ];
      state.assignments = {
        "note-a": [
          {
            id: "asg-1",
            itemId: "note-a",
            tagId: "tag-work",
            isDeleted: false,
          },
        ],
      };
    });

    // #2882 moved the targets out of this list to cards over the main area;
    // noteTagDropCards.test.tsx covers where they land and the drop itself.
    it("picks a row up and offers a card per live tag", async () => {
      render(<NotesView />);
      const li = row();
      expect(li.getAttribute("aria-roledescription")).toBe("draggable");
      expect(screen.queryByTestId("note-tag-drop-targets")).toBeNull();

      pressAndTravel();
      expect(li.classList.contains("opacity-40")).toBe(true);
      const panel = screen.getByRole("region", {
        name: "materials.notes.tagDropTitle",
      });
      const targets = within(panel).getAllByTestId("note-tag-drop-target");
      expect(
        targets.map((t) => within(t).queryByText(/^(Work|Home)$/)?.textContent),
      ).toEqual(["Work", "Home"]);
      await releaseDrag();
      expect(screen.queryByTestId("note-tag-drop-targets")).toBeNull();
    });

    it("turns off the target of a tag the note already carries", async () => {
      render(<NotesView />);
      pressAndTravel();
      const [work, home] = screen.getAllByTestId("note-tag-drop-target");
      expect(work.getAttribute("aria-disabled")).toBe("true");
      expect(home.hasAttribute("aria-disabled")).toBe(false);
      await releaseDrag();
    });

    it("takes the cards away when the drag is cancelled", async () => {
      render(<NotesView />);
      pressAndTravel();
      screen.getByTestId("note-tag-drop-targets");
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", code: "Escape" }),
        );
      });
      expect(screen.queryByTestId("note-tag-drop-targets")).toBeNull();
      // The pointerup the helper sends finds no drag left; only the wait counts.
      await releaseDrag();
    });

    it("leaves the 'Other items' rows undraggable", () => {
      state.notes = Array.from({ length: 16 }, (_, i) =>
        note({
          id: `note-${i}`,
          title: `Note ${String(i).padStart(2, "0")}`,
          updatedAt: `2026-08-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
        }),
      );
      render(<NotesView />);
      fireEvent.click(
        screen.getByRole("button", { name: /materials\.notes\.otherItems/ }),
      );
      const flyout = screen.getByRole("dialog", {
        name: "materials.notes.otherItems|1",
      });
      const other = within(flyout).getByRole("listitem");
      expect(other.getAttribute("aria-roledescription")).toBeNull();
      expect(other.hasAttribute("tabindex")).toBe(false);
    });
  });

  it("draws no edit button — right-click is the Desktop door", () => {
    render(<NotesView />);
    expect(
      screen.queryByRole("button", {
        name: "materials.notes.rowActions: Alpha",
      }),
    ).toBeNull();
    expect(row().classList.contains("select-none")).toBe(false);
  });
});
