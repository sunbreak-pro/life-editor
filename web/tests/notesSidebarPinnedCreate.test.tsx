import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { clearRecentNotes, type NoteNode } from "@life-editor/shared";
import { NotesView } from "../src/notes/NotesView";

/*
 * #2966 — the narrow drawer pins the create button (and the templates row)
 * in one box at the bottom of the shared scroll well. The box has to stick
 * to the bottom edge and be opaque, or the note rows scrolling under it show
 * through. jsdom has no layout, so the classes and the structure are what can
 * be pinned; the 0px gap itself is checked in a real browser. Mocks follow
 * notesSidebarSearchSize.test.tsx.
 */

const state = vi.hoisted(() => ({
  isWide: false,
  notes: [] as unknown[],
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
      softDeleteNote: vi.fn(),
      restoreNote: vi.fn(),
      permanentDeleteNote: vi.fn(),
      updateNote: vi.fn(),
      togglePin: vi.fn(),
      setNotePassword: vi.fn(),
      removeNotePassword: vi.fn(),
      verifyNotePassword: vi.fn(),
    }),
    useWikiTagsUnifiedContext: () => ({
      allTags: [],
      getTagsForItem: () => [],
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
});

describe("Notes drawer pinned create box (#2966)", () => {
  it("sticks the create button's box to the bottom with an opaque fill", () => {
    render(<NotesView />);
    const button = screen.getByRole("button", {
      name: "materials.notes.addAria",
    });
    // [box > button row > button]: the box is what sticks, not the row.
    const box = button.parentElement?.parentElement;
    if (!box) throw new Error("create button has no box around its row");
    for (const cls of ["sticky", "bottom-0", "bg-lumen-bg-subsidebar"]) {
      expect(box.classList.contains(cls)).toBe(true);
    }
    // The side margins run the box across the well's px-3; the bottom one
    // carries it over the portal target's pb-3 at the end of the list.
    expect(box.classList.contains("-mx-3")).toBe(true);
    expect(box.classList.contains("-mb-3")).toBe(true);
  });

  it("draws no pinned create box on Desktop, where create sits beside the sidebar search", () => {
    state.isWide = true;
    const { container } = render(<NotesView />);
    expect(container.querySelector(".sticky.bottom-0.-mb-3")).toBeNull();
  });
});
