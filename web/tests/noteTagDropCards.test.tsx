import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { clearRecentNotes, type NoteNode } from "@life-editor/shared";
import { NotesView } from "../src/notes/NotesView";
import { tagDroppableId } from "../src/notes/useNoteTagDnd";
import { showAllTagGroups } from "./helpers";

/*
 * #2882 — a held row of the Desktop default list drops on a large card per
 * tag laid over the main area, and the drop lands on a clock: the row flies
 * into the card (0-180ms), the tag is written as it arrives, the card says
 * "added", and the cards leave at 400ms. With motion reduced the write and
 * "added" come at once and the cards still leave at 400ms.
 *
 * jsdom has no layout, so @dnd-kit's pointerWithin finds nothing under the
 * pointer. It is swapped for a collision that answers "the pointer is over
 * `state.overId`", picked only from the droppables @dnd-kit hands it — the
 * ENABLED ones — so a carried tag's card, whose droppable is off, cannot be
 * hit here any more than under a real pointer. Everything else is the real
 * gesture: PointerSensor, DndContext, the list, the cards and the timers.
 */

const state = vi.hoisted(() => ({
  notes: [] as unknown[],
  tags: [] as unknown[],
  assignments: {} as Record<string, unknown[]>,
  assignTagToItem: vi.fn(),
  unassignTagFromItem: vi.fn(),
  overId: null as string | null,
  // What the default list hands @dnd-kit as `autoScroll.canScroll`.
  canScroll: null as ((element: Element) => boolean) | null,
}));

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  const { createElement } = await import("react");
  return {
    ...actual,
    DndContext: (props: Parameters<typeof actual.DndContext>[0]) => {
      if (typeof props.autoScroll === "object" && props.autoScroll.canScroll) {
        state.canScroll = props.autoScroll.canScroll;
      }
      return createElement(actual.DndContext, props);
    },
    pointerWithin: ({
      droppableContainers,
    }: Parameters<typeof actual.pointerWithin>[0]) =>
      droppableContainers
        .filter((container) => container.id === state.overId)
        .map((container) => ({
          id: container.id,
          data: { droppableContainer: container, value: 0 },
        })),
  };
});

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) =>
        opts ? `${key}|${Object.values(opts).join(",")}` : key,
    }),
    useMediaQuery: () => true,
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
      allTags: state.tags,
      getTagsForItem: (id: string) => state.assignments[id] ?? [],
      assignTagToItem: state.assignTagToItem,
      unassignTagFromItem: state.unassignTagFromItem,
    }),
    useRightSidebarContext: () => ({ open: vi.fn(), close: vi.fn() }),
    // Marks what the view hands the right sidebar, so "not in the list" can
    // be asserted.
    RightSidebarPortal: ({ children }: { children: ReactNode }) => (
      <div data-testid="right-sidebar-portal">{children}</div>
    ),
  };
});

vi.mock("../src/notes/RichTextEditor", () => ({
  RichTextEditor: () => <div data-testid="editor" />,
}));

vi.mock("../src/wikitag", () => ({
  TagPicker: () => <div data-testid="tag-picker" />,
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

function tag(id: string, name: string, isDeleted = false) {
  return {
    id,
    name,
    color: null,
    icon: null,
    isDeleted,
    createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z",
  };
}

const SURFACE = "materials.notes.tagDropTitle";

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
function pressAndTravel(title = "Alpha"): void {
  pointer(screen.getByRole("button", { name: title }), "pointerdown", 20, 20);
  pointer(document, "pointermove", 20, 60);
  pointer(document, "pointermove", 20, 90);
}

/** Puts the pointer over a droppable and moves, so @dnd-kit asks again. */
function hover(droppableId: string | null): void {
  state.overId = droppableId;
  pointer(document, "pointermove", 22, 92);
}

function release(): void {
  pointer(document, "pointerup", 22, 92);
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function surface(): HTMLElement | null {
  return screen.queryByRole("region", { name: SURFACE });
}

function card(name: string): HTMLElement {
  const found = screen
    .getAllByTestId("note-tag-drop-target")
    .find((el) => within(el).queryByText(name) !== null);
  if (!found) throw new Error(`no card for ${name}`);
  return found;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  clearRecentNotes();
  document.documentElement.removeAttribute("data-reduce-motion");
  state.overId = null;
  state.canScroll = null;
  state.notes = [note({ id: "note-a", title: "Alpha" })];
  // Home carries no note: an empty tag is a target too.
  state.tags = [
    tag("tag-work", "Work"),
    tag("tag-home", "Home"),
    tag("tag-gone", "Gone", true),
  ];
  state.assignments = {
    "note-a": [
      { id: "asg-1", itemId: "note-a", tagId: "tag-work", isDeleted: false },
    ],
  };
  state.assignTagToItem.mockClear();
  state.unassignTagFromItem.mockClear();
});

afterEach(() => {
  // @dnd-kit takes its click stopper off 50ms after a drag ends.
  advance(100);
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-reduce-motion");
});

describe("the tag cards of the default list (#2882)", () => {
  it("draws the cards in the main area's container, not in the side list", () => {
    render(<NotesView />);
    expect(surface()).toBeNull();

    pressAndTravel();
    const cards = surface();
    expect(cards).not.toBeNull();
    expect(screen.getByTestId("note-tag-drop-host").contains(cards)).toBe(true);
    expect(screen.getByTestId("right-sidebar-portal").contains(cards)).toBe(
      false,
    );
    // Names the note in the line under the heading.
    within(cards!).getByText("materials.notes.tagDropLead|Alpha");
    release();
  });

  it("offers one card per live tag, the carried one off and marked", () => {
    render(<NotesView />);
    pressAndTravel();
    const cards = screen.getAllByTestId("note-tag-drop-target");
    expect(cards).toHaveLength(2);
    expect(card("Work").getAttribute("aria-disabled")).toBe("true");
    within(card("Work")).getByText("materials.notes.tagDropCarried");
    expect(card("Home").hasAttribute("aria-disabled")).toBe(false);
    release();
  });

  it("writes nothing on a drop over the carried tag's card", () => {
    render(<NotesView />);
    pressAndTravel();
    hover(tagDroppableId("tag-work"));
    expect(card("Work").getAttribute("data-state")).toBe("carried");
    release();
    advance(500);
    expect(state.assignTagToItem).not.toHaveBeenCalled();
    expect(surface()).toBeNull();
  });

  it("flies, writes once at 180ms, says added, and leaves at 400ms", () => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
    render(<NotesView />);
    pressAndTravel();
    hover(tagDroppableId("tag-home"));
    expect(card("Home").getAttribute("data-state")).toBe("over");
    within(card("Home")).getByText("materials.notes.tagDropCardRelease");
    within(surface()!).getByText("materials.notes.tagDropRelease");

    release();
    // The row is still on its way in: nothing written yet.
    expect(state.assignTagToItem).not.toHaveBeenCalled();
    expect(card("Home").getAttribute("data-state")).toBe("over");
    expect(surface()!.className).toContain("pointer-events-none");
    within(surface()!).getByText("materials.notes.tagDropAdded|Home");

    advance(179);
    expect(state.assignTagToItem).not.toHaveBeenCalled();
    advance(1);
    expect(state.assignTagToItem).toHaveBeenCalledExactlyOnceWith(
      "note-a",
      "tag-home",
    );
    expect(card("Home").getAttribute("data-state")).toBe("landed");
    within(card("Home")).getByText("materials.notes.tagDropLanded");
    expect(card("Home").className).toContain("note-tag-drop-settle");

    advance(120);
    expect(surface()!.className).toContain("note-tag-drop-fade");
    advance(99);
    expect(surface()).not.toBeNull();
    advance(1);
    expect(surface()).toBeNull();
    expect(state.assignTagToItem).toHaveBeenCalledTimes(1);
  });

  it("with motion reduced, writes at once, says added, and leaves at 400ms", () => {
    document.documentElement.setAttribute("data-reduce-motion", "reduce");
    render(<NotesView />);
    pressAndTravel();
    hover(tagDroppableId("tag-home"));
    release();

    expect(state.assignTagToItem).toHaveBeenCalledExactlyOnceWith(
      "note-a",
      "tag-home",
    );
    expect(card("Home").getAttribute("data-state")).toBe("landed");
    // No flight, no bounce, no fade.
    expect(document.querySelector(".note-tag-drop-fly")).toBeNull();
    expect(card("Home").className).not.toContain("note-tag-drop-settle");
    advance(399);
    expect(surface()!.className).not.toContain("note-tag-drop-fade");
    advance(1);
    expect(surface()).toBeNull();
    expect(state.assignTagToItem).toHaveBeenCalledTimes(1);
  });

  it("writes the landing at once when another row is picked up first", () => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
    state.notes = [...state.notes, note({ id: "note-b", title: "Beta" })];
    render(<NotesView />);
    pressAndTravel();
    hover(tagDroppableId("tag-home"));
    release();
    advance(100);
    expect(state.assignTagToItem).not.toHaveBeenCalled();

    state.overId = null;
    pressAndTravel("Beta");
    expect(state.assignTagToItem).toHaveBeenCalledExactlyOnceWith(
      "note-a",
      "tag-home",
    );
    release();
    advance(500);
    expect(state.assignTagToItem).toHaveBeenCalledTimes(1);
  });

  it("writes nothing and leaves when let go over no card", () => {
    render(<NotesView />);
    pressAndTravel();
    hover(null);
    release();
    expect(surface()).toBeNull();
    advance(500);
    expect(state.assignTagToItem).not.toHaveBeenCalled();
  });

  it("writes nothing and leaves on Esc", () => {
    render(<NotesView />);
    pressAndTravel();
    hover(tagDroppableId("tag-home"));
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", code: "Escape" }),
      );
    });
    expect(surface()).toBeNull();
    advance(500);
    expect(state.assignTagToItem).not.toHaveBeenCalled();
  });

  it("keeps the drag library from scrolling the cards as well", () => {
    // Over a card @dnd-kit scrolls the scrollers around it, which stacked on
    // the cards' own edge scroll; jsdom has no layout to see the speed, so
    // this pins the box being handed to the edge scroll alone.
    render(<NotesView />);
    pressAndTravel();
    const box = screen.getByTestId("note-tag-drop-cards");
    expect(state.canScroll).not.toBeNull();
    expect(state.canScroll!(box)).toBe(false);
    expect(state.canScroll!(surface()!)).toBe(true);
    expect(state.canScroll!(document.body)).toBe(true);
    release();
  });

  it("says where tags are made when there is none", () => {
    state.tags = [];
    state.assignments = {};
    render(<NotesView />);
    pressAndTravel();
    within(surface()!).getByText("materials.notes.tagDropNoTags");
    expect(screen.queryAllByTestId("note-tag-drop-target")).toHaveLength(0);
    release();
  });
});

describe("the tag-filtered list keeps its heading drop (#1687)", () => {
  it("moves the note between headings at once, with no cards", () => {
    state.notes = [
      note({ id: "note-a", title: "Alpha" }),
      note({ id: "note-b", title: "Beta" }),
    ];
    state.assignments = {
      "note-a": [
        { id: "asg-1", itemId: "note-a", tagId: "tag-work", isDeleted: false },
      ],
      "note-b": [
        { id: "asg-2", itemId: "note-b", tagId: "tag-home", isDeleted: false },
      ],
    };
    render(<NotesView />);
    showAllTagGroups();
    pressAndTravel();
    expect(surface()).toBeNull();
    expect(screen.queryByTestId("note-tag-drop-targets")).toBeNull();

    hover(tagDroppableId("tag-home"));
    release();
    expect(state.unassignTagFromItem).toHaveBeenCalledExactlyOnceWith("asg-1");
    expect(state.assignTagToItem).toHaveBeenCalledExactlyOnceWith(
      "note-a",
      "tag-home",
    );
  });
});
