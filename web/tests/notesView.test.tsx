import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import type { NoteNode } from "@life-editor/shared";
import {
  CARD_BTN_TAP,
  clearRecentNotes,
  FRAMED_FIELD_NARROW,
  ICON_TAP_NARROW,
  recordNoteOpened,
} from "@life-editor/shared";
import { NotesView } from "../src/notes/NotesView";
import { NarrowHeaderRow } from "../src/NarrowHeaderRow";
import { showAllTagGroups, stubDataService } from "./helpers";
import type {
  FormatBubbleMenuProps,
  FormatToolbarLabels,
} from "../src/notes/FormatToolbar";

/*
 * #588 — the Notes screen's host behaviour, pinned BEFORE the file was split
 * so the split has something to be judged against. Every assertion here is
 * about the host's own wiring (which surface renders at which width, what a
 * click reaches, what the sheet is allowed to mount), not about the shared
 * parts it composes — those have their own tests under shared/.
 *
 * What is faked and why:
 *   - the four context hooks + useMediaQuery: the real ones need Providers, a
 *     DataService and a network. The rest of the shared package (buildTagGroups,
 *     the list/sheet/panel components, sortNotesForList) is the REAL code, so a
 *     regression in the derived list still fails here.
 *   - RightSidebarPortal: without a RightSidebar Provider it renders null by
 *     design, which would hide the whole desktop side list from this suite.
 *     Rendering children in place keeps the list assertable; where the nodes
 *     land in the DOM is the panel's business, not this view's. The test id
 *     marks what this view hands to the panel, which is its business (#2390).
 *   - RichTextEditor / TagPicker / LinkPanel: TipTap and the tag master pull in
 *     a ProseMirror instance and more contexts. The editor's own behaviour is
 *     covered by itemLinkClick / itemLinkMenu; here only its PRESENCE matters
 *     (the sheet must not mount one over a body that has not arrived).
 *
 * No jest-dom in web/: presence is asserted through getBy* (which throws when
 * missing) and absence through queryBy* being null.
 */

const state = vi.hoisted(() => ({
  isWide: true,
  /** Plugins the floating format bar registered on the body's editor. */
  editorPlugins: [] as unknown[],
  /** The names the host last handed the floating format bar (#3170). */
  formatLabels: null as FormatToolbarLabels | null,
  isLoading: false,
  error: null as string | null,
  notes: [] as unknown[],
  deletedNotes: [] as unknown[],
  selectedId: null as string | null,
  contentLoaded: true,
  tags: [] as unknown[],
  assignments: {} as Record<string, unknown[]>,
  searchQuery: "",
  sortMode: "updatedAt" as "updatedAt" | "createdAt" | "title",
  sortDirection: "asc" as "asc" | "desc",
  setNotePassword: vi.fn(),
  removeNotePassword: vi.fn(),
  bodySearchFailed: false,
  setSelectedNoteId: vi.fn(),
  setSearchQuery: vi.fn(),
  setSortMode: vi.fn(),
  setSortDirection: vi.fn(),
  reload: vi.fn(),
  createNote: vi.fn(),
  softDeleteNote: vi.fn(),
  restoreNote: vi.fn(),
  permanentDeleteNote: vi.fn(),
  updateNote: vi.fn(),
  togglePin: vi.fn(),
  assignTagToItem: vi.fn(),
  open: vi.fn(),
  close: vi.fn(),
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
    // The "[[" link-target loader watches sync domains for invalidation; the
    // pool itself is never fetched here (no DataService is injected).
    useSyncDomains: () => 0,
    useNotesUnifiedContext: () => ({
      // #2057 — the body saves against a version through these.
      saveNoteBody: vi.fn(async () => ({ status: "saved", updatedAt: "" })),
      fetchNoteBodySnapshot: vi.fn(async () => null),
      replaceNoteBody: vi.fn(async () => true),
      adoptNoteBody: vi.fn(),
      serverStampOf: () => null,
      notes: state.notes,
      deletedNotes: state.deletedNotes,
      selectedNote:
        (state.notes as NoteNode[]).find((n) => n.id === state.selectedId) ??
        null,
      setSelectedNoteId: state.setSelectedNoteId,
      isLoading: state.isLoading,
      error: state.error,
      reload: state.reload,
      searchQuery: state.searchQuery,
      setSearchQuery: state.setSearchQuery,
      bodySearchFailed: state.bodySearchFailed,
      sortMode: state.sortMode,
      setSortMode: state.setSortMode,
      sortDirection: state.sortDirection,
      setSortDirection: state.setSortDirection,
      isContentLoaded: () => state.contentLoaded,
      createNote: state.createNote,
      softDeleteNote: state.softDeleteNote,
      restoreNote: state.restoreNote,
      permanentDeleteNote: state.permanentDeleteNote,
      updateNote: state.updateNote,
      togglePin: state.togglePin,
      setNotePassword: state.setNotePassword,
      removeNotePassword: state.removeNotePassword,
      verifyNotePassword: vi.fn(),
    }),
    useWikiTagsUnifiedContext: () => ({
      allTags: state.tags,
      getTagsForItem: (id: string) => state.assignments[id] ?? [],
      assignTagToItem: state.assignTagToItem,
    }),
    useRightSidebarContext: () => ({ open: state.open, close: state.close }),
    RightSidebarPortal: ({ children }: { children: ReactNode }) => (
      <div data-testid="right-sidebar-portal">{children}</div>
    ),
  };
});

vi.mock("../src/notes/RichTextEditor", async () => {
  const { useEffect } = await import("react");
  // #2060: the body hands its editor up for the formatting bar. A stand-in
  // with just what FormatToolbar reads — editable, nothing active, no "[["
  // extension and no lists (so no link button, #2288, and no list buttons,
  // #3170) — and the plugin hooks the floating bar (#2227) registers through.
  const fakeEditor = {
    isEditable: true,
    isDestroyed: false,
    isActive: () => false,
    extensionManager: { extensions: [] },
    on: () => {},
    off: () => {},
    registerPlugin: (plugin: unknown) => {
      state.editorPlugins.push(plugin);
    },
    unregisterPlugin: () => {},
  };
  return {
    RichTextEditor: ({
      noteId,
      onEditorChange,
      currentLineHint,
    }: {
      noteId: string;
      onEditorChange?: (editor: unknown) => void;
      currentLineHint?: string;
    }) => {
      useEffect(() => {
        onEditorChange?.(fakeEditor);
        return () => onEditorChange?.(null);
      }, [onEditorChange]);
      return (
        <div data-testid="editor" data-line-hint={currentLineHint}>
          {noteId}
        </div>
      );
    },
  };
});

// #3170: the floating bar only opens over a real selection, so its buttons
// never reach this DOM. The real bar still renders; this only records the
// names the host hands it, which decide whether the list buttons are drawn.
vi.mock("../src/notes/FormatToolbar", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../src/notes/FormatToolbar")>();
  return {
    ...actual,
    FormatBubbleMenu: (props: FormatBubbleMenuProps) => {
      state.formatLabels = props.labels;
      return <actual.FormatBubbleMenu {...props} />;
    },
  };
});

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

const ALPHA = note({ id: "note-a", title: "Alpha" });
const BETA = note({ id: "note-b", title: "Beta" });
const TRASHED = note({ id: "note-z", title: "Old note", isDeleted: true });

const WORK_TAG = {
  id: "tag-work",
  name: "Work",
  color: null,
  icon: null,
  isDeleted: false,
  createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-01T00:00:00Z",
};

beforeEach(() => {
  localStorage.clear();
  // #1149's store caches its snapshot at module scope, so clearing storage
  // alone would leave the previous test's list in memory.
  clearRecentNotes();
  state.isWide = true;
  state.editorPlugins = [];
  state.formatLabels = null;
  state.isLoading = false;
  state.error = null;
  state.notes = [ALPHA, BETA];
  state.deletedNotes = [TRASHED];
  state.selectedId = null;
  state.contentLoaded = true;
  state.tags = [WORK_TAG];
  // Alpha carries the Work tag; Beta carries none, so it lands in "untagged".
  state.assignments = {
    "note-a": [{ itemId: "note-a", tagId: "tag-work", isDeleted: false }],
  };
  state.searchQuery = "";
  state.sortMode = "updatedAt";
  state.sortDirection = "asc";
  state.bodySearchFailed = false;
  for (const value of Object.values(state)) {
    if (typeof value === "function" && "mockClear" in value) value.mockClear();
  }
});

/**
 * A tag-group heading by its visible name. Not getByText: the #369 filter chips
 * carry the same tag names, and both surfaces label the heading button with the
 * collapse/expand action rather than the tag.
 */
function groupHeading(name: string): HTMLElement {
  const headings = screen.getAllByRole("button", {
    name: /materials\.notes\.(collapse|expand)Group/,
  });
  const found = headings.find((h) => h.textContent?.includes(name));
  if (!found) throw new Error(`no tag-group heading named ${name}`);
  return found;
}

const LIST_GROUP_REGIONS = [
  'section[aria-label="materials.notes.pinnedHeading"]',
  'section[aria-label="materials.notes.allHeading"]',
].join(",");

/**
 * The collapse/expand buttons of the TAG groups. Since #2927 the default
 * list's "Pinned" and "All" carry the same button, inside their own regions,
 * so those two are left out.
 */
function tagGroupToggles(): HTMLElement[] {
  return screen
    .queryAllByRole("button", {
      name: /materials\.notes\.(collapse|expand)Group/,
    })
    .filter((b) => !b.closest(LIST_GROUP_REGIONS));
}

/**
 * The tag filter's button (#2059). Named by its visible label while nothing is
 * selected and by the "N selected" label once something is.
 */
function tagFilterButton(): HTMLElement {
  return screen.getByRole("button", {
    name: /^materials\.notes\.tagFilter(Label|Selected)/,
  });
}

/**
 * The recently opened cards' titles, in order. Read through each button's
 * `aria-labelledby` because the card's text also holds the excerpt and the
 * updated stamp (#2626).
 */
function recentCardTitles(recent: HTMLElement): (string | null | undefined)[] {
  return within(recent)
    .getAllByRole("button")
    .map(
      (b) =>
        document.getElementById(b.getAttribute("aria-labelledby") ?? "")
          ?.textContent,
    );
}

/**
 * Opens the tag filter panel if it is shut, and returns it (#2059). On narrow
 * the chips are an always-on row with no button (#2578), so it is returned as
 * it is.
 */
function openTagFilter(): HTMLElement {
  const button = screen.queryByRole("button", {
    name: /^materials\.notes\.tagFilter(Label|Selected)/,
  });
  if (button && button.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(button);
  }
  return screen.getByRole("group", { name: "materials.notes.tagFilterPanel" });
}

/** The panel option whose visible text starts with this tag name. */
function filterOption(name: string): HTMLElement {
  const found = within(openTagFilter())
    .getAllByRole("button")
    .find((b) => b.textContent?.startsWith(name));
  if (!found) throw new Error(`no tag filter option named ${name}`);
  return found;
}

describe("NotesView — loading", () => {
  /*
   * #2582: the list column used to be hidden behind the main skeleton. Both
   * now draw their own, each a named status, and neither shows a row yet.
   */
  it("shows a named skeleton in the list and in the main area while notes load", () => {
    state.isLoading = true;
    render(<NotesView />);

    const skeletons = screen.getAllByRole("status", {
      name: "materials.notes.loading",
    });
    expect(skeletons).toHaveLength(2);
    for (const el of skeletons) {
      expect(el.getAttribute("aria-busy")).toBe("true");
    }
    const panel = screen.getByTestId("right-sidebar-portal");
    expect(skeletons.filter((el) => panel.contains(el))).toHaveLength(1);

    expect(screen.queryByText("Alpha")).toBeNull();
    expect(screen.queryByText("Beta")).toBeNull();
    expect(screen.queryByText("materials.notes.empty")).toBeNull();
  });

  it("does not claim an empty vault in the list while the first read runs", () => {
    state.isLoading = true;
    state.notes = [];
    render(<NotesView />);

    const panel = within(screen.getByTestId("right-sidebar-portal"));
    panel.getByRole("status", { name: "materials.notes.loading" });
    expect(panel.queryByText("materials.notes.empty")).toBeNull();
  });
});

describe("NotesView — a failed read (#2582)", () => {
  it("offers a retry in the list and the main area when nothing was read", () => {
    state.error = "load failed";
    state.notes = [];
    render(<NotesView />);

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    const panel = screen.getByTestId("right-sidebar-portal");
    const listCard = alerts.find((el) => panel.contains(el));
    const mainCard = alerts.find((el) => !panel.contains(el));
    if (!listCard || !mainCard) throw new Error("expected a card on each side");
    within(listCard).getByText("materials.notes.loadFailedList");
    within(mainCard).getByText("materials.notes.loadFailedMain");
    // The card replaces the empty state, which would say the vault is empty.
    expect(screen.queryByText("materials.notes.empty")).toBeNull();

    fireEvent.click(
      within(listCard).getByRole("button", { name: "common.retry" }),
    );
    expect(state.reload).toHaveBeenCalledTimes(1);
    fireEvent.click(
      within(mainCard).getByRole("button", { name: "common.retry" }),
    );
    expect(state.reload).toHaveBeenCalledTimes(2);
  });

  it("keeps the notes on screen when a re-read fails after they arrived", () => {
    state.error = "load failed";
    render(<NotesView />);

    const alert = screen.getByRole("alert");
    expect(screen.getByTestId("right-sidebar-portal").contains(alert)).toBe(
      true,
    );
    within(alert).getByText("materials.notes.loadFailedList");
    screen.getByText("Alpha");
    screen.getByText("materials.notes.mainEmpty");

    fireEvent.click(
      within(alert).getByRole("button", { name: "common.retry" }),
    );
    expect(state.reload).toHaveBeenCalledTimes(1);
  });

  it("shows the skeleton, not the card, while the retry reads", () => {
    state.error = "load failed";
    state.isLoading = true;
    state.notes = [];
    render(<NotesView />);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getAllByRole("status", { name: "materials.notes.loading" }),
    ).toHaveLength(2);
  });
});

describe("NotesView — desktop (wide)", () => {
  it("opens on a flat list with no tag headings (#2061)", () => {
    render(<NotesView />);

    screen.getByRole("button", { name: "Alpha" });
    screen.getByRole("button", { name: "Beta" });
    expect(tagGroupToggles()).toHaveLength(0);
  });

  it("groups the side list under tag headings, untagged last, with tags selected", () => {
    render(<NotesView />);
    showAllTagGroups();

    // Group headings come from the REAL buildTagGroups: a tag heading per
    // active tag plus the trailing untagged bucket.
    const work = groupHeading("Work").closest("li") as HTMLElement;
    groupHeading("materials.notes.untagged");
    // The note rows are the group's members, not a flat list.
    within(work).getByText("Alpha");
    expect(within(work).queryByText("Beta")).toBeNull();
  });

  it("selects a note when its side-list row is clicked", () => {
    render(<NotesView />);

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(state.setSelectedNoteId).toHaveBeenCalledExactlyOnceWith("note-a");
  });

  it("renders the selected note's detail as the main content", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const title = screen.getByLabelText(
      "notesView.detailTitle",
    ) as HTMLInputElement;
    expect(title.value).toBe("Alpha");
    // The main editor mounts for the selected note.
    expect(screen.getByTestId("editor").textContent).toBe("note-a");
  });

  // #2583 / #2853: the open note is one centred 46rem column. jsdom has no
  // layout, so the class names on the box are the only thing left to pin; a
  // revert to a full-width box drops them.
  it("puts the open note in a centred 46rem column", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const column = screen.getByTestId("editor").closest("div.mx-auto");
    expect(column).not.toBeNull();
    expect(column!.classList.contains("max-w-[46rem]")).toBe(true);
    expect(column!.classList.contains("w-full")).toBe(true);
    expect(
      column!.contains(screen.getByLabelText("notesView.detailTitle")),
    ).toBe(true);
  });

  /*
   * #1763 — a locked note gets NO editor, not a blurred one.
   *
   * Two things ride on this. The body is not in the DOM at all (the read never
   * fetched it, so `content` here is the light ""), and — the reason it is a
   * mount check rather than a text check — an editor initialised from that ""
   * is one stray save away from writing the emptiness into a note whose text
   * nobody on this screen can see (#471). The title stays editable: the gate
   * has always covered the body only (#526).
   */
  it.each([
    ["wide", true],
    ["narrow", false],
  ])("shows no links on a password-locked note on %s (#2391)", (_, isWide) => {
    state.isWide = isWide;
    state.notes = [
      note({ id: "note-locked", title: "Sealed", hasPassword: true }),
    ];
    state.selectedId = "note-locked";
    render(<NotesView />);

    expect(screen.queryByTestId("link-panel")).toBeNull();
  });

  it.each([
    ["wide", true],
    ["narrow", false],
  ])(
    "names the body's three inputs on the caret's empty line, not under the body, on %s (#2554, #3169)",
    (_, isWide) => {
      state.isWide = isWide;
      state.selectedId = "note-a";
      render(<NotesView />);

      // The fixed line under the body is gone; the editor draws the hint on
      // the empty line the caret is on (noteBodyLineHint.test.tsx).
      expect(screen.queryByTestId("note-body-hint")).toBeNull();
      expect(screen.getByTestId("editor").getAttribute("data-line-hint")).toBe(
        "/materials.notes.bodyHint.slash" +
          "materials.notes.bodyHint.separator" +
          "[[materials.notes.bodyHint.link" +
          "materials.notes.bodyHint.separator" +
          "materials.notes.bodyHint.format",
      );
    },
  );

  it("does not mount the body editor over a password-locked note", () => {
    state.notes = [
      note({ id: "note-locked", title: "Sealed", hasPassword: true }),
    ];
    state.selectedId = "note-locked";
    render(<NotesView />);

    expect(screen.queryByTestId("editor")).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "materials.notes.password.unlockCta",
      }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("notesView.detailTitle") as HTMLInputElement)
        .value,
    ).toBe("Sealed");
  });

  it("creates a note from the + beside the search box", () => {
    render(<NotesView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.notes.addAria" }),
    );
    expect(state.createNote).toHaveBeenCalledExactlyOnceWith();
  });

  // #2793: the spoken name is the action, and nothing is named like the tab.
  // #2926 made the entry an icon-only "+", so the name is all it says; the
  // tooltip says the same for a mouse.
  it("speaks the + as the create action", () => {
    render(<NotesView />);

    const add = screen.getByRole("button", {
      name: "materials.notes.addAria",
    });
    expect(add.textContent).toBe("");
    expect(add.getAttribute("title")).toBe("materials.notes.addAria");
    expect(
      screen.queryAllByRole("button", { name: "materials.notes.addCta" }),
    ).toHaveLength(0);
  });

  /*
   * A media query's rem is the browser's default font size, not the app's font
   * step. With that default raised, a window past 768px draws the wide sidebar
   * with the search field at the phone's height, and the "+" has to match it
   * there. The class is on the element whatever jsdom's width.
   */
  it("keeps the + and the search field at one height under md (#1560)", () => {
    render(<NotesView />);

    const add = screen.getByRole("button", {
      name: "materials.notes.addAria",
    });
    expect(add.classList.contains("size-8")).toBe(true);
    expect([...add.classList]).toEqual(
      expect.arrayContaining(ICON_TAP_NARROW.split(" ")),
    );
    expect(add.classList.contains("max-md:size-11")).toBe(false);

    const field = screen.getByRole("textbox", {
      name: "materials.notes.searchPlaceholder",
    });
    const frame = field.parentElement as HTMLElement;
    expect([...frame.classList]).toEqual(
      expect.arrayContaining(["h-8", ...CARD_BTN_TAP.split(" ")]),
    );
    expect(frame.classList.contains("max-md:h-11")).toBe(false);
    // The input fills the frame rather than repeating its height.
    expect([...field.classList]).toEqual(
      expect.arrayContaining(FRAMED_FIELD_NARROW.split(" ")),
    );
  });

  it("does not offer a trash list of its own (#1286)", () => {
    render(<NotesView />);

    // Recovery is the Trash SECTION's job, for every domain at once. The
    // sidebar used to duplicate it for notes alone, so what is asserted is
    // that nothing here names the deleted note: neither a row nor the
    // disclosure that held them. A substring over the buttons rather than a
    // name matcher, because this suite's `t` is a key echo — the disclosure
    // read out as its catalog key, not as the word "Trash".
    const buttons = screen.queryAllByRole("button");
    expect(
      buttons.some((b) => b.textContent?.includes("materials.notes.trash")),
    ).toBe(false);
    expect(screen.queryByText("Old note")).toBeNull();
  });

  /*
   * #1345 — both of a note's bins ask first now. The template row two lines
   * down the same sidebar has asked since #1248, so a press that deleted a
   * NOTE outright was the odd one out. What is pinned is the pause: the press
   * writes nothing, the answer does.
   */
  it("asks before deleting a note from its side-list row, then deletes", async () => {
    render(<NotesView />);

    fireEvent.click(screen.getByLabelText("materials.notes.deleteNote: Alpha"));

    expect(
      await screen.findByText("materials.notes.deleteConfirmBody|Alpha"),
    ).toBeTruthy();
    expect(state.softDeleteNote).not.toHaveBeenCalled();

    // Named by its heading, with a × beside it (#2587).
    const dialog = screen.getByRole("dialog", {
      name: "materials.notes.deleteConfirmTitle",
    });
    within(dialog).getByRole("button", { name: "common.close" });

    fireEvent.click(screen.getByText("materials.notes.deleteConfirmAction"));

    await waitFor(() =>
      expect(state.softDeleteNote).toHaveBeenCalledExactlyOnceWith("note-a"),
    );
  });

  it("keeps the note when the delete question is refused", async () => {
    render(<NotesView />);

    fireEvent.click(screen.getByLabelText("materials.notes.deleteNote: Alpha"));
    fireEvent.click(await screen.findByText("common.cancel"));

    await waitFor(() =>
      expect(
        screen.queryByText("materials.notes.deleteConfirmBody|Alpha"),
      ).toBeNull(),
    );
    expect(state.softDeleteNote).not.toHaveBeenCalled();
    screen.getByText("Alpha");
  });

  // Both widths, because the kebab is the ONLY delete a phone can reach with
  // the drawer shut — and the dialog is mounted at the view root rather than
  // beside the menu, so it has to outlive the menu closing under it.
  it.each([true, false])(
    "asks before deleting from the detail kebab (isWide=%s)",
    async (isWide) => {
      state.isWide = isWide;
      state.selectedId = "note-a";
      render(<NotesView />);

      fireEvent.click(screen.getByLabelText("notesView.moreActions"));
      fireEvent.click(screen.getByText("materials.notes.deleteNote"));

      expect(
        await screen.findByText("materials.notes.deleteConfirmBody|Alpha"),
      ).toBeTruthy();
      expect(state.softDeleteNote).not.toHaveBeenCalled();

      fireEvent.click(screen.getByText("materials.notes.deleteConfirmAction"));

      await waitFor(() =>
        expect(state.softDeleteNote).toHaveBeenCalledExactlyOnceWith("note-a"),
      );
    },
  );

  it("collapses a tag group and hides only that group's rows", () => {
    render(<NotesView />);
    showAllTagGroups();

    fireEvent.click(groupHeading("Work"));

    expect(screen.queryByText("Alpha")).toBeNull();
    screen.getByText("Beta");
  });

  it("offers create from the list, not from the centre, with no notes", () => {
    state.notes = [];
    render(<NotesView />);

    // Both surfaces say it: the side list and the main content each hold their
    // own empty state.
    expect(screen.getAllByText("materials.notes.empty").length).toBe(2);
    // #1372: TWO add entries, not three: the "+" beside the search box (#2926)
    // and the list's empty-state CTA. The centred empty state used to carry a
    // third, saying the same thing again.
    // #2793 / #2806: both entries are spoken as the action; neither answers to
    // the bare visible label, which is the tab's name.
    expect(
      screen.getAllByRole("button", { name: "materials.notes.addAria" }).length,
    ).toBe(2);
    expect(
      screen.queryAllByRole("button", { name: "materials.notes.addCta" })
        .length,
    ).toBe(0);
    fireEvent.click(
      screen.getAllByRole("button", { name: "materials.notes.addAria" })[0],
    );
    expect(state.createNote).toHaveBeenCalled();
  });

  /*
   * #875 pinned the narrow add entry to the screen's right edge and #1372 took
   * the centred one away; #2926 then moved wide's create button beside the
   * sidebar search, leaving narrow with the create button under the drawer's
   * list (#2933) and the empty state's CTA. Pinned separately from the wide
   * case because that is exactly the width a removal like this can strand.
   */
  it("keeps a working add entry at narrow width with nothing selected", () => {
    state.isWide = false;
    state.notes = [];
    render(<NotesView />);

    screen.getAllByText("materials.notes.empty");
    fireEvent.click(
      screen.getAllByRole("button", { name: "materials.notes.addAria" })[0],
    );
    expect(state.createNote).toHaveBeenCalled();
  });

  /*
   * #1149 — the empty state used to say "select a note or create a new one"
   * while showing nothing to select. These pin BOTH halves: the candidates
   * appear when there is a history, and the screen falls back to exactly the
   * old icon + line + CTA when there is not.
   */
  it("offers the recently opened notes as candidates in the empty state", () => {
    recordNoteOpened("note-a");
    recordNoteOpened("note-b");
    render(<NotesView />);

    const recent = screen.getByRole("navigation", {
      name: "materials.notes.recentHeading",
    });
    // Newest first — "recently opened", so the order is the store's, not the
    // notes array's.
    expect(recentCardTitles(recent)).toEqual(["Beta", "Alpha"]);
  });

  /*
   * #2626 — each candidate is a card: title, excerpt, updated stamp. The order
   * stays the open history's (D-20260828-materials-1), even when it runs
   * against the notes' own update times.
   */
  describe("the recently opened cards (#2626)", () => {
    // Only Date is faked: the excerpt read is scheduled on a real setTimeout.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 7, 20, 12, 0));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const TODAY = new Date(2026, 7, 20, 9, 5).toISOString();
    const EARLIER = new Date(2026, 7, 3, 18, 30).toISOString();

    function renderWithExcerpts(): void {
      render(
        <NotesView
          dataService={stubDataService({
            listNoteTemplatesUnified: async () => [],
            listNoteExcerptsUnified: async () => [
              { id: "note-a", excerpt: "Alpha body first line" },
              { id: "note-b", excerpt: "Beta body first line" },
            ],
          })}
        />,
      );
    }

    it("shows each card's excerpt and updated stamp, in open order", async () => {
      state.notes = [
        { ...ALPHA, updatedAt: TODAY },
        { ...BETA, updatedAt: EARLIER },
      ];
      // Beta opened last although Alpha was updated later.
      recordNoteOpened("note-a");
      recordNoteOpened("note-b");
      renderWithExcerpts();

      const recent = screen.getByRole("navigation", {
        name: "materials.notes.recentHeading",
      });
      await within(recent).findByText("Beta body first line");
      expect(recentCardTitles(recent)).toEqual(["Beta", "Alpha"]);

      const [betaCard, alphaCard] = within(recent).getAllByRole("button");
      within(alphaCard).getByText("Alpha body first line");
      within(alphaCard).getByText("materials.notes.updatedToday|09:05");
      within(betaCard).getByText("materials.notes.updatedOn|8/3");
    });

    it("names the card by its title and describes it by the rest", async () => {
      state.notes = [{ ...ALPHA, updatedAt: TODAY }];
      recordNoteOpened("note-a");
      renderWithExcerpts();

      const recent = screen.getByRole("navigation", {
        name: "materials.notes.recentHeading",
      });
      await within(recent).findByText("Alpha body first line");
      const card = within(recent).getByRole("button", {
        name: "Alpha",
        // A regex: jsdom has no CSS, so whether the two lines are joined by a
        // space is not this test's business.
        description:
          /^Alpha body first line\s*materials\.notes\.updatedToday\|09:05$/,
      });
      fireEvent.click(card);
      expect(state.setSelectedNoteId).toHaveBeenCalledExactlyOnceWith("note-a");
    });

    it("leaves the excerpt off a locked note but keeps its stamp", async () => {
      state.notes = [
        { ...ALPHA, updatedAt: TODAY },
        { ...BETA, updatedAt: EARLIER, hasPassword: true },
      ];
      recordNoteOpened("note-a");
      recordNoteOpened("note-b");
      renderWithExcerpts();

      const recent = screen.getByRole("navigation", {
        name: "materials.notes.recentHeading",
      });
      await within(recent).findByText("Alpha body first line");
      const [betaCard] = within(recent).getAllByRole("button");
      expect(within(betaCard).queryByTestId("recent-note-excerpt")).toBeNull();
      expect(within(recent).queryByText("Beta body first line")).toBeNull();
      within(betaCard).getByText("materials.notes.updatedOn|8/3");
    });
  });

  it("opens the note a candidate row names", () => {
    recordNoteOpened("note-a");
    render(<NotesView />);

    const recent = screen.getByRole("navigation", {
      name: "materials.notes.recentHeading",
    });
    fireEvent.click(within(recent).getByRole("button", { name: "Alpha" }));

    expect(state.setSelectedNoteId).toHaveBeenCalledExactlyOnceWith("note-a");
  });

  it("leaves out a remembered note that is gone", () => {
    recordNoteOpened("note-a");
    recordNoteOpened("note-gone"); // deleted since it was last opened
    render(<NotesView />);

    const recent = screen.getByRole("navigation", {
      name: "materials.notes.recentHeading",
    });
    expect(recentCardTitles(recent)).toEqual(["Alpha"]);
  });

  it("falls back to the plain empty state with no history", () => {
    render(<NotesView />);

    expect(
      screen.queryByRole("navigation", {
        name: "materials.notes.recentHeading",
      }),
    ).toBeNull();
    // Still the line it always was. The CTA that used to sit under it went
    // with #1372, leaving the list's "+" as the one add entry on screen.
    screen.getByText("materials.notes.mainEmpty");
    expect(
      screen.getAllByRole("button", { name: "materials.notes.addAria" }).length,
    ).toBe(1);
  });

  it("surfaces the context error alongside the list", () => {
    state.error = "load failed";
    render(<NotesView />);

    // #2582: the card carries the screen's copy, not the raw error string.
    const alert = screen.getByRole("alert");
    within(alert).getByText("materials.notes.loadFailedList");
    expect(screen.queryByText("load failed")).toBeNull();
  });
});

/*
 * #2390 — the list belongs to the right sidebar. jsdom has no layout, so this
 * pins what the view hands to the panel and what it keeps for its own column;
 * that the panel sits right of the body is AppShell's markup (<main>, then
 * <RightSidebar>).
 */
describe("NotesView — what goes in the right sidebar (#2390)", () => {
  it("holds search, sort, tag filter, pinned-first rows and folded templates", async () => {
    state.notes = [ALPHA, { ...BETA, isPinned: true }];
    render(
      <NotesView
        dataService={stubDataService({
          listNoteTemplatesUnified: async () => [
            note({ id: "note-t1", type: "template", title: "Weekly" }),
          ],
        })}
      />,
    );

    const panel = within(screen.getByTestId("right-sidebar-portal"));
    panel.getByLabelText("materials.notes.searchPlaceholder");
    panel.getByLabelText("materials.sidebar.sort");
    panel.getByRole("button", { name: /^materials\.notes\.tagFilterLabel/ });
    expect(
      panel
        .getAllByRole("listitem")
        .map((li) => li.querySelector("button > span")?.textContent),
    ).toEqual(["Beta", "Alpha"]);

    const templates = await panel.findByRole("button", {
      name: /^materials\.templates\.sidebarHeading.*1/,
    });
    expect(templates.getAttribute("aria-expanded")).toBe("false");
    expect(panel.queryByText("Weekly")).toBeNull();
  });

  it("leaves none of the list in the column beside the panel", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const panel = screen.getByTestId("right-sidebar-portal");
    for (const el of [
      ...screen.getAllByRole("listitem"),
      ...screen.getAllByText("Beta"),
      ...screen.getAllByLabelText("materials.notes.searchPlaceholder"),
      ...screen.getAllByLabelText("materials.sidebar.sort"),
    ]) {
      expect(panel.contains(el)).toBe(true);
    }
  });

  /*
   * The spec behind #2390 lists "create a note" among the things in the panel.
   * #2926 put it there, on the search box's line; #302 and #1372 had kept it
   * as a pill in the body column.
   */
  it("holds the create button in the panel, not in the body column", () => {
    render(<NotesView />);

    const add = screen.getByRole("button", {
      name: "materials.notes.addAria",
    });
    expect(screen.getByTestId("right-sidebar-portal").contains(add)).toBe(
      true,
    );
  });

  it("adds the empty-state CTA to the panel while there are no notes", () => {
    state.notes = [];
    render(<NotesView />);

    const panel = within(screen.getByTestId("right-sidebar-portal"));
    // #2806: the list's CTA keeps the visible label but is spoken as the action.
    const cta = panel
      .getAllByRole("button", { name: "materials.notes.addAria" })
      .find((b) => b.textContent === "materials.notes.addCta");
    if (!cta) throw new Error("no empty-state CTA in the panel");
    expect(
      screen.getAllByRole("button", { name: "materials.notes.addAria" }).length,
    ).toBe(2);
    expect(
      screen.queryAllByRole("button", { name: "materials.notes.addCta" })
        .length,
    ).toBe(0);
  });
});

/*
 * #876 (ユーザー裁定 D-20260815-materials-2 = A) folded the two widths into one
 * layout: the list is the detail panel's content at both — the push-in
 * rightSidebar on Desktop, the hamburger's drawer on narrow — and the MAIN area
 * shows the selected note's body. The 92%-then-fullscreen detail sheet (#471)
 * and the separate mobile list surface that raised it are gone.
 *
 * The suite stubs RightSidebarPortal to render in place, so "in the panel" here
 * means "rendered"; WHERE those nodes land is the panel's business.
 */
describe("NotesView — mobile (narrow)", () => {
  beforeEach(() => {
    state.isWide = false;
  });

  it("puts the same list in the panel the desktop one uses", () => {
    render(<NotesView />);

    // The same rows the desktop sidebar draws — the flat default list since
    // #2061, and the same tag groups once a tag is selected. (#1286 removed
    // the Trash disclosure that used to be checked here alongside them.)
    screen.getByRole("button", { name: "Alpha" });
    showAllTagGroups();
    groupHeading("Work");
  });

  it("selects into the main area and gets the drawer out of the way", () => {
    render(<NotesView />);

    // No sheet any more — the body is the main content.
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(state.setSelectedNoteId).toHaveBeenCalledExactlyOnceWith("note-a");
    // The drawer is a modal overlay: leaving it up would cover the note.
    expect(state.close).toHaveBeenCalled();
  });

  it("renders the selected note's body as the main content", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    expect(screen.getByTestId("editor").textContent).toBe("note-a");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // #2853: the source applies the same box at every width (the rem cap is
  // wider than a phone, so only the gutter is left). Pin that the narrow box
  // fills the width and gets no cap narrower than 46rem.
  it("fills the width on a phone, with no cap narrower than 46rem", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const column = screen.getByTestId("editor").closest("div.mx-auto");
    expect(column).not.toBeNull();
    expect(column!.classList.contains("w-full")).toBe(true);
    const caps = [...column!.classList].filter((c) => c.startsWith("max-w-"));
    expect(caps).toEqual(["max-w-[46rem]"]);
  });

  it("creates straight into the editor, the way the wide sidebar's + does", () => {
    render(<NotesView />);

    // The button under the drawer's list (#2933) routes through the host's
    // one handler, the same one the wide sidebar's + uses.
    fireEvent.click(
      screen.getAllByRole("button", { name: /materials\.notes\.addAria/ })[0],
    );
    // #1147: no title-first sheet in between. `createNote()` takes no title, so
    // useNotesUnifiedCRUD stores it untitled (#2581) and selects it.
    expect(state.createNote).toHaveBeenCalledExactlyOnceWith();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Same reason selecting closes it: the drawer is a modal overlay, so
    // leaving it up would cover the note that was just opened.
    expect(state.close).toHaveBeenCalled();
  });

  it("opens the new note with its name selected (#1842)", () => {
    // "+" used to leave the focus on the button and the title reading
    // "Untitled", so naming what you had just made meant finding the field and
    // selecting the text by hand.
    //
    // Two steps, because a real create is two: the press hands back an id, and
    // the Provider comes back with that note selected. The title field is
    // keyed on the note id, so it mounts fresh for the new note -- which is
    // the moment the focus is taken, and the only one.
    // Stored untitled since #2581, as the real create leaves it.
    const fresh = note({ id: "note-new", title: "" });
    // Once, so the shared mock does not keep handing an id to the tests after
    // this one.
    state.createNote.mockReturnValueOnce("note-new");
    const { rerender } = render(<NotesView />);

    fireEvent.click(
      screen.getAllByRole("button", { name: /materials\.notes\.addAria/ })[0],
    );
    state.notes = [fresh];
    state.selectedId = "note-new";
    rerender(<NotesView />);

    const field = screen.getByLabelText(
      "notesView.detailTitle",
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(field.value.length);
    // #2581: nothing to select or delete — the name is a grey placeholder.
    expect(field.value).toBe("");
    expect(field.placeholder).toBe("materials.notes.untitledPlaceholder");
  });

  it("shows the Links panel on Mobile too, in the header (#2391)", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    within(screen.getByTestId("note-detail-title-row")).getByTestId(
      "link-panel",
    );
  });
});

/*
 * #2581 — right after "+", the new note is the first row of the list, alone in
 * a group of its own with a "New" badge, and both the row and the title field
 * show the grey "Untitled note" placeholder over its empty title. The search
 * and the tag filter are cleared by the create, since either could hide the
 * row. The badge goes once the selection moves off the note.
 *
 * Two steps, as in the #1842 case above: the press hands back an id, and the
 * Provider comes back with the note listed and selected.
 */
describe("NotesView — the note just created (#2581)", () => {
  const FRESH = note({
    id: "note-new",
    title: "",
    // The oldest stamp, so the badge's group — not the sort — is what puts
    // it first.
    updatedAt: "2026-07-01T00:00:00Z",
  });

  function createFresh(): ReturnType<typeof render> {
    state.createNote.mockReturnValueOnce("note-new");
    const view = render(<NotesView />);
    fireEvent.click(
      screen.getAllByRole("button", { name: "materials.notes.addAria" })[0],
    );
    state.notes = [ALPHA, BETA, FRESH];
    state.selectedId = "note-new";
    view.rerender(<NotesView />);
    return view;
  }

  it("lists it first, alone, with the New badge and the placeholder", () => {
    createFresh();

    const fresh = screen.getByRole("region", {
      name: "materials.notes.newHeading",
    });
    expect(within(fresh).getAllByRole("listitem")).toHaveLength(1);
    within(fresh).getByText("materials.notes.untitledPlaceholder");
    expect(within(fresh).getByTestId("note-row-new-badge").textContent).toBe(
      "materials.notes.newBadge",
    );
    // Above "All", and not drawn there a second time.
    const all = screen.getByRole("region", {
      name: "materials.notes.allHeading",
    });
    expect(
      fresh.compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(all).queryByText("materials.notes.untitledPlaceholder"),
    ).toBeNull();
    expect(screen.getAllByTestId("note-row-new-badge")).toHaveLength(1);
  });

  it("opens the title empty, with the placeholder, and focused", () => {
    createFresh();

    const field = screen.getByLabelText(
      "notesView.detailTitle",
    ) as HTMLInputElement;
    expect(field.value).toBe("");
    expect(field.placeholder).toBe("materials.notes.untitledPlaceholder");
    expect(document.activeElement).toBe(field);
  });

  it("drops the badge once another note is opened, and does not bring it back", () => {
    const view = createFresh();

    state.selectedId = "note-a";
    view.rerender(<NotesView />);
    expect(screen.queryByTestId("note-row-new-badge")).toBeNull();
    expect(
      screen.queryByRole("region", { name: "materials.notes.newHeading" }),
    ).toBeNull();
    // The row is an ordinary one now, still showing its placeholder.
    screen.getByText("materials.notes.untitledPlaceholder");

    state.selectedId = "note-new";
    view.rerender(<NotesView />);
    expect(screen.queryByTestId("note-row-new-badge")).toBeNull();
  });

  it("clears the search on create", () => {
    state.searchQuery = "Alpha";
    render(<NotesView />);

    fireEvent.click(
      screen.getAllByRole("button", { name: "materials.notes.addAria" })[0],
    );
    expect(state.setSearchQuery).toHaveBeenCalledWith("");
    expect(state.createNote).toHaveBeenCalledExactlyOnceWith();
  });

  it("clears the tag filter on create", () => {
    render(<NotesView />);
    fireEvent.click(filterOption("Work"));
    expect(tagFilterButton().getAttribute("aria-label")).toBe(
      "materials.notes.tagFilterSelected|1",
    );

    fireEvent.click(
      screen.getAllByRole("button", { name: "materials.notes.addAria" })[0],
    );
    expect(tagFilterButton().getAttribute("aria-label")).toBeNull();
    // The untagged note is listed again.
    screen.getByText("Beta");
  });

  it("leaves an unfiltered list's search alone", () => {
    render(<NotesView />);

    fireEvent.click(
      screen.getAllByRole("button", { name: "materials.notes.addAria" })[0],
    );
    expect(state.setSearchQuery).not.toHaveBeenCalled();
  });
});

/*
 * #2933 — on a phone the create entry is a full-width button pinned under the
 * drawer's list, not a "+" in the top bar (#2795 had it there). The suite
 * stubs RightSidebarPortal to render in place, so the drawer's list is in the
 * tree. MainScreen builds the bar and needs the whole Provider stack, so the
 * real NarrowHeaderRow is rendered beside the view, as PageContainer does.
 */
describe("NotesView — the create button under the drawer's list (#2933)", () => {
  function renderWithTopBar(): ReturnType<typeof render> {
    return render(
      <>
        <NarrowHeaderRow
          shape="tabs+hamburger"
          tabs={<div className="flex-1" />}
          hamburger={<button type="button">hamburger</button>}
          actions={
            <>
              <button type="button">common.undo</button>
              <button type="button">common.redo</button>
            </>
          }
        />
        <NotesView />
      </>,
    );
  }

  const createButton = (): HTMLElement =>
    screen.getByRole("button", { name: "materials.notes.addAria" });

  // The main column is the narrow scroll owner (#875). Read off the empty
  // state, so it needs nothing selected.
  const mainColumn = (): HTMLElement =>
    screen
      .getByText("materials.notes.mainEmpty")
      .closest(".overflow-y-auto") as HTMLElement;

  beforeEach(() => {
    state.isWide = false;
  });

  it("leaves the top bar with Undo and Redo only", () => {
    renderWithTopBar();

    const bar = screen.getByRole("button", { name: "common.redo" })
      .parentElement as HTMLElement;
    expect(
      within(bar)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["common.undo", "common.redo"]);
    expect(
      within(
        screen.getByRole("button", { name: "hamburger" }).parentElement!,
      ).queryAllByRole("button", { name: "materials.notes.addAria" }),
    ).toHaveLength(0);
  });

  it("pins one full-width create button under the list and the templates", () => {
    renderWithTopBar();

    const button = createButton();
    expect(button.textContent).toBe("materials.notes.addAria");
    expect(button.classList.contains("w-full")).toBe(true);
    const bar = button.parentElement as HTMLElement;
    // The bar itself no longer pins: the box around it does, and holds the
    // templates row too, so the two cannot paint over each other (#2940).
    expect(bar.className.split(" ")).not.toContain("sticky");
    expect(bar.className.split(" ")).toContain("border-t");
    const box = bar.parentElement as HTMLElement;
    expect(box.className.split(" ")).toEqual(
      expect.arrayContaining(["sticky", "bottom-0", "bg-lumen-bg-subsidebar"]),
    );
    // Last in the box, so it sits below the templates slot.
    expect(bar.nextElementSibling).toBeNull();
    expect(box.nextElementSibling?.className ?? "").not.toContain("sticky");
    // Not in the note's column.
    expect(mainColumn().contains(button)).toBe(false);
  });

  it("pins the templates row and the button in one box, row first (#2940)", async () => {
    render(
      <NotesView
        dataService={stubDataService({
          listNoteTemplatesUnified: async () => [
            note({ id: "note-t1", type: "template", title: "Weekly" }),
          ],
        })}
      />,
    );

    const row = await screen.findByTestId("template-list-panel");
    const box = createButton().parentElement!.parentElement as HTMLElement;
    expect(box.className.split(" ")).toContain("sticky");
    expect(box.contains(row)).toBe(true);
    expect(
      row.compareDocumentPosition(createButton()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("makes a note in one press and gets the drawer out of the way", () => {
    renderWithTopBar();

    fireEvent.click(createButton());

    expect(state.createNote).toHaveBeenCalledExactlyOnceWith();
    expect(state.close).toHaveBeenCalled();
  });

  it("keeps the empty-state button as it was when there are no notes", () => {
    state.notes = [];
    renderWithTopBar();

    const buttons = screen.getAllByRole("button", {
      name: "materials.notes.addAria",
    });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    expect(state.createNote).toHaveBeenCalled();
  });

  it("leaves only the #2291 top gap in the column, on no scroller padding", () => {
    renderWithTopBar();

    const column = mainColumn();
    expect(column.className.split(" ")).not.toContain("pt-2");
    const gap = column.firstElementChild as HTMLElement;
    expect(gap.childElementCount).toBe(0);
    expect(gap.className.split(" ")).toEqual(
      expect.arrayContaining(["pt-2", "pb-2"]),
    );
  });

  // Desktop puts its "+" beside the search box (#2926) and draws no button
  // under the list.
  it("draws no bar under the list on Desktop", () => {
    state.isWide = true;
    renderWithTopBar();

    const add = createButton();
    expect(add.textContent).toBe("");
    expect(add.classList.contains("w-full")).toBe(false);
    expect(document.querySelector(".sticky.bottom-0")).toBeNull();
    // The column keeps its 12px top gap, empty now that the pill is gone.
    // Wide has no scroller of its own, so the gap is read off the empty state
    // it sits above.
    const gap = screen
      .getByText("materials.notes.mainEmpty")
      .closest(".min-h-\\[50vh\\]")?.previousElementSibling as HTMLElement;
    expect(gap.childElementCount).toBe(0);
    expect(gap.className.split(" ")).toEqual(["pb-3"]);
  });
});

/*
 * #2926 (decided 2026-12-17) — wide moves its create button from the main
 * column's top right (the #302 pill) to the sidebar, on the search box's own
 * line. Narrow keeps #2933's bar under the drawer's list and puts nothing
 * beside its search box.
 */
describe("NotesView — the create button beside the search box (#2926)", () => {
  const searchInput = (): HTMLElement =>
    screen.getByRole("textbox", { name: "materials.notes.searchPlaceholder" });
  const addButtons = (): HTMLElement[] =>
    screen.queryAllByRole("button", { name: "materials.notes.addAria" });

  it("puts the + on the search box's line on wide, and it creates once", () => {
    render(<NotesView />);

    const [add] = addButtons();
    const row = add.parentElement as HTMLElement;
    expect(row.contains(searchInput())).toBe(true);
    // A row, not a column: the field and the "+" sit side by side.
    expect(row.className.split(" ")).toContain("flex");
    expect(row.className.split(" ")).not.toContain("flex-col");
    // The sort button is not on that line; it stays under the search box.
    expect(
      within(row).queryByRole("button", { name: "materials.sidebar.sort" }),
    ).toBeNull();

    fireEvent.click(add);
    expect(state.createNote).toHaveBeenCalledExactlyOnceWith();
  });

  it("takes the pill out of the main column on wide", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const [add] = addButtons();
    expect(screen.getByTestId("right-sidebar-portal").contains(add)).toBe(true);
    expect(
      screen.queryAllByRole("button", { name: "materials.notes.addCta" }),
    ).toHaveLength(0);
  });

  it.each([
    ["wide", true],
    ["narrow", false],
  ])("draws exactly one create button with notes on %s", (_, isWide) => {
    state.isWide = isWide;
    render(<NotesView />);

    expect(addButtons()).toHaveLength(1);
  });

  it("keeps the bar under the list on narrow and nothing beside the search box", () => {
    state.isWide = false;
    render(<NotesView />);

    const [add] = addButtons();
    expect(add.classList.contains("w-full")).toBe(true);
    expect(add.closest(".sticky.bottom-0")).not.toBeNull();
    // The search box's slot holds the field alone.
    const field = searchInput().parentElement as HTMLElement;
    const slot = field.parentElement as HTMLElement;
    expect(slot.childElementCount).toBe(1);
    expect(slot.contains(add)).toBe(false);
    expect(
      within(slot.parentElement as HTMLElement).queryAllByRole("button", {
        name: "materials.notes.addAria",
      }),
    ).toHaveLength(0);
  });
});

/*
 * #1288 — the tag filter row, now multi-select, and the unfiltered list's cap.
 *
 * The suite's fixtures give one tagged group (Work → Alpha) and the untagged
 * bucket (Beta), which is the smallest shape that can tell "two selections" and
 * "one selection" apart at all.
 */
describe("NotesView — multi-select tag filter (#1288)", () => {
  const filterChip = filterOption;

  it("shows both groups when two tags are selected", () => {
    render(<NotesView />);

    // One selected → only that heading. This is #369's behaviour, kept.
    fireEvent.click(filterChip("Work"));
    expect(screen.queryByText("Beta")).toBeNull();
    screen.getByText("Alpha");

    // Two selected → both. OR, not AND: an option means "show this heading".
    fireEvent.click(filterChip("materials.notes.untagged"));
    screen.getByText("Alpha");
    screen.getByText("Beta");
  });

  it("drops every selection at once through the clear button", () => {
    render(<NotesView />);
    fireEvent.click(filterChip("Work"));
    expect(screen.queryByText("Beta")).toBeNull();

    fireEvent.click(screen.getByLabelText("materials.notes.tagFilterClear"));

    screen.getByText("Alpha");
    screen.getByText("Beta");
    // The clear control is only drawn while there is something to clear.
    expect(
      screen.queryByLabelText("materials.notes.tagFilterClear"),
    ).toBeNull();
  });

  // #1288's per-group row cap and #1842's "show fewer" were pinned here. Both
  // went with #2061: the cap only applied with NO tag selected, and that state
  // draws the flat default list now, so no group is ever capped.
  it("does not cap a group the user filtered to", () => {
    const many = ["A", "B", "C", "D", "E", "F"].map((n) =>
      note({ id: `note-${n}`, title: `Note ${n}` }),
    );
    // BETA stays untagged so there are TWO buckets: the chip row only renders
    // with more than one group to choose between (`showTagFilter`).
    state.notes = [...many, BETA];
    state.assignments = Object.fromEntries(
      many.map((n) => [
        n.id,
        [{ itemId: n.id, tagId: "tag-work", isDeleted: false }],
      ]),
    );
    render(<NotesView />);

    fireEvent.click(filterChip("Work"));

    // Asking for the tag IS asking for its contents — nothing is held back.
    screen.getByText("Note F");
    expect(screen.queryByText(/materials\.notes\.otherItems/)).toBeNull();
  });
});

/*
 * #2059 — the chip row became a button that opens a tag panel inside the
 * sidebar. Same filter underneath (multi-select, OR, the untagged bucket
 * included); what changed is that it costs one row until it is asked for.
 * Wide only since #2578: narrow draws the chips as an always-on row instead,
 * pinned in the next describe.
 */
describe("NotesView — the tag filter button and panel (#2059)", () => {
  it("draws a shut button over the unfiltered list", () => {
    render(<NotesView />);

    const button = tagFilterButton();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.queryByRole("group", { name: "materials.notes.tagFilterPanel" }),
    ).toBeNull();
    // Nothing selected: every note is listed (flat since #2061).
    screen.getByText("Alpha");
    screen.getByText("Beta");
  });

  it("filters from the panel, counts on the button, and clears back", () => {
    render(<NotesView />);

    // The untagged bucket is an option like any tag.
    within(openTagFilter()).getByRole("button", {
      name: /materials\.notes\.untagged/,
    });
    fireEvent.click(filterOption("Work"));

    expect(screen.queryByText("Beta")).toBeNull();
    screen.getByText("Alpha");
    expect(filterOption("Work").getAttribute("aria-pressed")).toBe("true");
    expect(tagFilterButton().getAttribute("aria-label")).toBe(
      "materials.notes.tagFilterSelected|1",
    );

    fireEvent.click(screen.getByLabelText("materials.notes.tagFilterClear"));

    screen.getByText("Alpha");
    screen.getByText("Beta");
    expect(tagFilterButton().getAttribute("aria-label")).toBeNull();
  });

  it("closes on Esc, keeps the filter on, and hands the focus back", () => {
    render(<NotesView />);
    fireEvent.click(filterOption("Work"));
    const option = filterOption("Work");
    option.focus();

    fireEvent.keyDown(option, { key: "Escape" });

    expect(
      screen.queryByRole("group", { name: "materials.notes.tagFilterPanel" }),
    ).toBeNull();
    expect(document.activeElement).toBe(tagFilterButton());
    // Closing the panel is not clearing the filter.
    expect(screen.queryByText("Beta")).toBeNull();
  });
});

/*
 * #2578 — on narrow the tag filter is an always-on chip row above the list,
 * "All" first, with no button to open: a thumb filters in one tap. These run
 * through NotesView so the host's wide / narrow switch is what picks the row.
 */
describe("NotesView — the narrow tag chip row (#2578)", () => {
  beforeEach(() => {
    state.isWide = false;
  });

  const chipRow = (): HTMLElement =>
    screen.getByRole("group", { name: "materials.notes.tagFilterPanel" });
  const chip = (name: string): HTMLElement => {
    const found = within(chipRow())
      .getAllByRole("button")
      .find((b) => b.textContent?.startsWith(name));
    if (!found) throw new Error(`no chip named ${name}`);
    return found;
  };
  const pressed = (name: string): string | null =>
    chip(name).getAttribute("aria-pressed");
  const ALL = "materials.notes.tagFilterAll";
  const UNTAGGED = "materials.notes.untagged";

  it("shows the chips without a button, with All on", () => {
    render(<NotesView />);

    expect(
      screen.queryByRole("button", {
        name: /^materials\.notes\.tagFilter(Label|Selected)/,
      }),
    ).toBeNull();
    const labels = within(chipRow())
      .getAllByRole("button")
      .map((b) => b.textContent ?? "");
    expect(labels[0]).toBe(ALL);
    expect(labels.some((l) => l.startsWith("Work"))).toBe(true);
    expect(labels.some((l) => l.startsWith(UNTAGGED))).toBe(true);
    expect(pressed(ALL)).toBe("true");
    screen.getByText("Alpha");
    screen.getByText("Beta");
  });

  it("filters on a tap, takes several, and All clears back", () => {
    render(<NotesView />);

    fireEvent.click(chip("Work"));
    expect(screen.queryByText("Beta")).toBeNull();
    screen.getByText("Alpha");
    expect(pressed("Work")).toBe("true");
    expect(pressed(ALL)).toBe("false");

    // Multi-select, OR, as on wide.
    fireEvent.click(chip(UNTAGGED));
    screen.getByText("Alpha");
    screen.getByText("Beta");

    fireEvent.click(chip(ALL));
    expect(pressed("Work")).toBe("false");
    expect(pressed(UNTAGGED)).toBe("false");
    expect(pressed(ALL)).toBe("true");
  });
});

/*
 * #2061 — the sidebar's default list: pinned notes first, then the current
 * sort, 15 rows in all, and "Other items (N)" under the 15th for the rest —
 * a flyout on the sidebar's left edge on wide, a view inside the drawer on
 * narrow. The tag-grouped list is what the tag filter shows.
 *
 * The ordering rules themselves (every sort mode, pinned overflow) are pinned
 * on the pure function in shared/tests/defaultNoteList.test.ts; these pin the
 * host wiring around it.
 */
describe("NotesView — the default list (#2061)", () => {
  /** `count` untagged notes "Note 01"…, updated a day apart (01 the oldest). */
  function manyNotes(count: number): NoteNode[] {
    return Array.from({ length: count }, (_, i) => {
      const n = String(i + 1).padStart(2, "0");
      return note({
        id: `note-${n}`,
        title: `Note ${n}`,
        updatedAt: `2026-08-${n}T00:00:00Z`,
        createdAt: `2026-07-${n}T00:00:00Z`,
      });
    });
  }

  /** The note titles the sidebar lists, top to bottom. */
  function listedTitles(root: HTMLElement = document.body): string[] {
    return within(root)
      .queryAllByRole("listitem")
      .map((li) => li.querySelector("button > span")?.textContent ?? "")
      .filter((t) => t !== "");
  }

  const othersButton = () =>
    screen.getByRole("button", { name: /^materials\.notes\.otherItems\|/ });

  it("puts pinned notes first, then follows the current sort", () => {
    const old = note({
      id: "n-old",
      title: "Old",
      updatedAt: "2026-08-01T00:00:00Z",
      createdAt: "2026-08-03T00:00:00Z",
    });
    const fresh = note({
      id: "n-new",
      title: "New",
      updatedAt: "2026-08-03T00:00:00Z",
      createdAt: "2026-08-01T00:00:00Z",
    });
    const pinned = note({
      id: "n-pin",
      title: "Pinned",
      isPinned: true,
      updatedAt: "2026-08-02T00:00:00Z",
      createdAt: "2026-08-02T00:00:00Z",
    });
    state.notes = [old, pinned, fresh];
    state.assignments = {};
    // Updated, newest first (the date modes read "asc" as newest-first).
    const { rerender } = render(<NotesView />);
    expect(listedTitles()).toEqual(["Pinned", "New", "Old"]);

    // Changing the sort setting reorders the default list behind the pin.
    state.sortMode = "createdAt";
    rerender(<NotesView />);
    expect(listedTitles()).toEqual(["Pinned", "Old", "New"]);

    state.sortMode = "title";
    state.sortDirection = "desc";
    rerender(<NotesView />);
    expect(listedTitles()).toEqual(["Pinned", "Old", "New"]);

    state.sortDirection = "asc";
    rerender(<NotesView />);
    expect(listedTitles()).toEqual(["Pinned", "New", "Old"]);
  });

  it("shows 15 rows and offers the rest as 'Other items'", () => {
    state.notes = manyNotes(20);
    state.assignments = {};
    render(<NotesView />);

    const titles = listedTitles();
    expect(titles).toHaveLength(15);
    // Newest first: Note 20 … Note 06; the five oldest are the others.
    expect(titles[0]).toBe("Note 20");
    expect(titles[14]).toBe("Note 06");
    expect(othersButton().textContent).toContain(
      "materials.notes.otherItems|5",
    );
  });

  it("offers no 'Other items' at 15 notes or fewer", () => {
    state.notes = manyNotes(15);
    state.assignments = {};
    render(<NotesView />);

    expect(listedTitles()).toHaveLength(15);
    expect(
      screen.queryByRole("button", { name: /materials\.notes\.otherItems/ }),
    ).toBeNull();
  });

  it("makes the default list's rows drag sources as the grouped ones are (#2579)", () => {
    render(<NotesView />);

    // #2061 kept them still for want of a target; #2579 gave them the
    // every-tag panel.
    const flatRow = screen.getByRole("button", { name: "Alpha" }).closest("li");
    expect(flatRow?.getAttribute("aria-label")).toBe(
      "materials.notes.assignTagHint",
    );

    showAllTagGroups();
    const groupedRow = screen
      .getByRole("button", { name: "Alpha" })
      .closest("li");
    expect(groupedRow?.getAttribute("aria-label")).toBe(
      "materials.notes.assignTagHint",
    );
  });

  it("drops the cap while a search is on, with no 'Other items'", () => {
    state.notes = manyNotes(20);
    state.assignments = {};
    state.searchQuery = "Note";
    render(<NotesView />);

    expect(listedTitles()).toHaveLength(20);
    expect(
      screen.queryByRole("button", { name: /materials\.notes\.otherItems/ }),
    ).toBeNull();
  });

  it("switches to the tag groups while a tag is selected, and back when cleared", () => {
    render(<NotesView />);

    fireEvent.click(filterOption("Work"));
    groupHeading("Work");
    expect(screen.queryByText("Beta")).toBeNull();

    fireEvent.click(screen.getByLabelText("materials.notes.tagFilterClear"));
    expect(tagGroupToggles()).toHaveLength(0);
    screen.getByText("Alpha");
    screen.getByText("Beta");
  });

  describe("wide — the flyout", () => {
    beforeEach(() => {
      state.notes = manyNotes(20);
      state.assignments = {};
    });

    const flyout = () =>
      screen.getByRole("dialog", { name: "materials.notes.otherItems|5" });

    it("opens the rest beside the sidebar and moves the focus into it", () => {
      render(<NotesView />);

      fireEvent.click(othersButton());

      expect(othersButton().getAttribute("aria-expanded")).toBe("true");
      expect(othersButton().getAttribute("aria-controls")).toBe(flyout().id);
      expect(listedTitles(flyout())).toEqual([
        "Note 05",
        "Note 04",
        "Note 03",
        "Note 02",
        "Note 01",
      ]);
      expect(document.activeElement).toBe(
        within(flyout()).getByRole("button", {
          name: "materials.notes.closeOtherItems",
        }),
      );
    });

    it("closes on Esc and returns the focus to 'Other items'", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      fireEvent.keyDown(document.activeElement as HTMLElement, {
        key: "Escape",
      });

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(othersButton());
    });

    it("closes from its close button", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      fireEvent.click(
        within(flyout()).getByRole("button", {
          name: "materials.notes.closeOtherItems",
        }),
      );

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(othersButton());
    });

    it("squares its close button for a phone", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      const close = within(flyout()).getByRole("button", {
        name: "materials.notes.closeOtherItems",
      });
      expect([...close.classList]).toEqual(
        expect.arrayContaining(ICON_TAP_NARROW.split(" ")),
      );
      expect(close.classList.contains("max-md:min-h-11")).toBe(false);
    });

    it("closes on a press outside it", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      fireEvent.pointerDown(document.body);

      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("opens the note picked from it and gets out of its way", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      fireEvent.click(
        within(flyout()).getByRole("button", { name: "Note 03" }),
      );

      expect(state.setSelectedNoteId).toHaveBeenCalledExactlyOnceWith(
        "note-03",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("narrow — the view inside the drawer", () => {
    beforeEach(() => {
      state.isWide = false;
      state.notes = manyNotes(20);
      state.assignments = {};
    });

    it("replaces the list with the rest, behind a back button", () => {
      render(<NotesView />);
      // A row under the list, so it keeps a row's height.
      expect(othersButton().classList.contains("max-md:min-h-11")).toBe(true);

      fireEvent.click(othersButton());

      // No overlay on an overlay: the drawer's own list gives way.
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("button", { name: "Note 20" })).toBeNull();
      const view = screen.getByRole("region", {
        name: "materials.notes.otherItems|5",
      });
      expect(listedTitles(view)).toEqual([
        "Note 05",
        "Note 04",
        "Note 03",
        "Note 02",
        "Note 01",
      ]);
      const back = within(view).getByRole("button", {
        name: "materials.notes.backToList",
      });
      expect(document.activeElement).toBe(back);
      expect([...back.classList]).toEqual(
        expect.arrayContaining(ICON_TAP_NARROW.split(" ")),
      );
      expect(back.classList.contains("max-md:min-h-11")).toBe(false);
    });

    it("goes back to the list and to 'Other items'", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      fireEvent.click(
        screen.getByRole("button", { name: "materials.notes.backToList" }),
      );

      screen.getByRole("button", { name: "Note 20" });
      expect(document.activeElement).toBe(othersButton());
    });

    it("opens a note from it and closes the drawer", () => {
      render(<NotesView />);
      fireEvent.click(othersButton());

      fireEvent.click(screen.getByRole("button", { name: "Note 02" }));

      expect(state.setSelectedNoteId).toHaveBeenCalledExactlyOnceWith(
        "note-02",
      );
      expect(state.close).toHaveBeenCalled();
    });
  });
});

/*
 * #1365 — the chip row above the note list drew a hand-rolled colour dot, so
 * the icon a user picks in the tag editor reached the group headings, the
 * master list and the detail's picker but stopped here. #1291 made
 * <TagHeadingIcon> the ONE read path for `wiki_tags.icon`; these pin that the
 * chips are on it, colour and fallback included.
 *
 * lucide stamps its component name onto the rendered <svg> (`lucide-star`),
 * which is what lets these say WHICH glyph came out without a snapshot.
 */
describe("NotesView — the tag chips carry the tag's own icon (#1365)", () => {
  const glyphNames = (root: HTMLElement): string[] =>
    [...root.querySelectorAll("svg")]
      .map((svg) => /lucide-([a-z0-9-]+)/.exec(svg.getAttribute("class") ?? ""))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => match[1]);

  // The chips became the options of the #2059 panel; the glyph rides along.
  const chipRow = openTagFilter;

  it("draws the stored icon", () => {
    state.tags = [{ ...WORK_TAG, icon: "Star" }];
    render(<NotesView />);

    expect(glyphNames(chipRow())).toContain("star");
  });

  it("falls back to the generic tag glyph rather than to nothing", () => {
    render(<NotesView />);

    // Two chips — Work, which has no icon of its own, and untagged. A chip
    // without a glyph would be the dot's old behaviour for a colourless tag:
    // a blank where the tag should be.
    expect(glyphNames(chipRow())).toEqual(["tag", "tag"]);
  });

  it("keeps the colour on the glyph the dot used to carry", () => {
    state.tags = [{ ...WORK_TAG, icon: "Star", color: "#336699" }];
    render(<NotesView />);

    // Colour is user data, so it arrives as an inline style, not a token.
    const glyph = chipRow().querySelector("svg");
    expect(glyph?.style.color).toBe("rgb(51, 102, 153)");
  });
});

/*
 * #1470 — a query nobody's notes match. The list used to answer it with the
 * empty-VAULT copy ("No notes yet") plus its accent create button, and the tag
 * chips vanished with the result set, so the search box was the only way back.
 * Three separate wrong statements about a vault that is full.
 */
describe("NotesView — a search that matches nothing (#1470)", () => {
  beforeEach(() => {
    state.searchQuery = "ZZZQQNOMATCH";
  });

  /** The tag filter's options — the #2059 panel, opened. */
  const chipRow = openTagFilter;

  it("says nothing matched rather than that the vault is empty", () => {
    render(<NotesView />);

    screen.getByText("materials.notes.searchEmpty");
    expect(screen.queryByText("materials.notes.empty")).toBeNull();
  });

  it("leaves the create offer to the + beside the search box", () => {
    render(<NotesView />);

    // One entry, not two: the side list's accent CTA belonged to "no notes
    // yet" and here would offer to create out of a search term.
    expect(
      screen.getAllByRole("button", { name: "materials.notes.addAria" }).length,
    ).toBe(1);
  });

  it("keeps the tag chips on screen, drawn from the whole vault", () => {
    render(<NotesView />);

    const chips = within(chipRow())
      .getAllByRole("button")
      .map((b) => b.textContent ?? "");
    expect(chips.some((c) => c.startsWith("Work"))).toBe(true);
    expect(chips.some((c) => c.startsWith("materials.notes.untagged"))).toBe(
      true,
    );
  });

  it("drops the query when one of those chips is pressed", () => {
    render(<NotesView />);

    const work = within(chipRow())
      .getAllByRole("button")
      .find((b) => b.textContent?.startsWith("Work"));
    if (!work) throw new Error("no Work chip");
    fireEvent.click(work);

    // Otherwise the restored row would be inert: the chip narrows a set the
    // query has already emptied.
    expect(state.setSearchQuery).toHaveBeenCalledWith("");
  });

  it("still says the vault is empty when it really is", () => {
    state.notes = [];
    render(<NotesView />);

    expect(screen.queryByText("materials.notes.searchEmpty")).toBeNull();
    expect(screen.getAllByText("materials.notes.empty").length).toBe(2);
  });
});

/*
 * The same query, in the phone's drawer (#1470).
 *
 * The Issue was filed off the Desktop audit and fixed against it; the Mobile
 * audit then reported the identical three symptoms at 390x844, which is a
 * different SURFACE even though #876 gave it the same component: on narrow the
 * list is mounted inside the hamburger's MobileDrawer, the create button
 * sits under that drawer's list (#2933), and the centre panel behind
 * it is showing the empty state rather than a note.
 *
 * The cases above all run wide (`state.isWide` is reset to true), so nothing
 * held the narrow surface to the same answers. These do — and they are the
 * evidence for the Mobile half of the Issue rather than an assumption that one
 * shared component means one behaviour.
 */
describe("NotesView — a search that matches nothing, on narrow (#1470)", () => {
  beforeEach(() => {
    state.isWide = false;
    state.searchQuery = "ZZZQQNOMATCH";
  });

  const chipRow = openTagFilter;

  it("says nothing matched, in the drawer and in the panel behind it", () => {
    render(<NotesView />);

    screen.getByText("materials.notes.searchEmpty");
    // The centre panel reads `hasNotes`, which is the VAULT's — so a query
    // cannot make the screen behind the drawer claim the vault is empty.
    expect(screen.queryByText("materials.notes.empty")).toBeNull();
    screen.getByText("materials.notes.mainEmpty");
  });

  it("leaves the one create button, the bar under the drawer's list", () => {
    render(<NotesView />);

    // The bar under the drawer's list (#2933), and not an empty-state CTA: the
    // no-match state carries none, so it cannot offer to make a note out of
    // the search term.
    expect(
      screen.getAllByRole("button", { name: "materials.notes.addAria" }).length,
    ).toBe(1);
  });

  it("keeps the tag chips, so the drawer still has a way back", () => {
    render(<NotesView />);

    const chips = within(chipRow())
      .getAllByRole("button")
      .map((b) => b.textContent ?? "");
    expect(chips.some((c) => c.startsWith("Work"))).toBe(true);
    expect(chips.some((c) => c.startsWith("materials.notes.untagged"))).toBe(
      true,
    );
  });

  it("drops the query when one of those chips is pressed", () => {
    render(<NotesView />);

    const work = within(chipRow())
      .getAllByRole("button")
      .find((b) => b.textContent?.startsWith("Work"));
    if (!work) throw new Error("no Work chip");
    fireEvent.click(work);

    expect(state.setSearchQuery).toHaveBeenCalledWith("");
  });
});

/*
 * #1843 / D-20260922-materials-1 = A — the way in to the note lock is back in
 * the detail kebab. Both widths, because the kebab is the same panel on both
 * and a phone has no other route to it. What has to hold:
 *
 *   - an unlocked note offers "set" and not "remove", and a locked one the
 *     reverse — one row, the one thing that can be done
 *   - "set" opens the dialog with the warning on screen before anything is
 *     written, and writes only after the password is typed twice
 *   - "remove" asks for the current password and hands it to the service
 */
describe("NotesView — the password entries in the kebab (#1843)", () => {
  it.each([true, false])(
    "sets a password after the warning (isWide=%s)",
    async (isWide) => {
      state.isWide = isWide;
      state.selectedId = "note-a";
      state.setNotePassword.mockResolvedValue(undefined);
      render(<NotesView />);

      fireEvent.click(screen.getByLabelText("notesView.moreActions"));
      expect(
        screen.queryByText("materials.notes.password.removeEntry"),
      ).toBeNull();
      fireEvent.click(screen.getByText("materials.notes.password.setEntry"));

      const dialog = await screen.findByRole("dialog");
      within(dialog).getByText("materials.notes.password.setWarning");
      expect(state.setNotePassword).not.toHaveBeenCalled();

      const fields = dialog.querySelectorAll('input[type="password"]');
      expect(fields).toHaveLength(2);
      fireEvent.change(fields[0], { target: { value: "hunter2" } });
      fireEvent.change(fields[1], { target: { value: "hunter2" } });
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: "materials.notes.password.submit",
        }),
      );

      await waitFor(() =>
        expect(state.setNotePassword).toHaveBeenCalledExactlyOnceWith(
          "note-a",
          "hunter2",
        ),
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    },
  );

  it.each([true, false])(
    "removes a password with the current one (isWide=%s)",
    async (isWide) => {
      state.isWide = isWide;
      state.notes = [
        note({ id: "note-locked", title: "Sealed", hasPassword: true }),
      ];
      state.selectedId = "note-locked";
      state.removeNotePassword.mockResolvedValue(undefined);
      render(<NotesView />);

      fireEvent.click(screen.getByLabelText("notesView.moreActions"));
      expect(
        screen.queryByText("materials.notes.password.setEntry"),
      ).toBeNull();
      fireEvent.click(screen.getByText("materials.notes.password.removeEntry"));

      const dialog = await screen.findByRole("dialog");
      // Removing is not the decision the warning is about.
      expect(
        within(dialog).queryByText("materials.notes.password.setWarning"),
      ).toBeNull();
      const fields = dialog.querySelectorAll('input[type="password"]');
      expect(fields).toHaveLength(1);
      fireEvent.change(fields[0], { target: { value: "hunter2" } });
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: "materials.notes.password.submit",
        }),
      );

      await waitFor(() =>
        expect(state.removeNotePassword).toHaveBeenCalledExactlyOnceWith(
          "note-locked",
          "hunter2",
        ),
      );
    },
  );
});

/*
 * #1972 — a failed body search looked exactly like "no body matched": the
 * hook swallowed the error and the list showed title matches under a query
 * that had in fact searched nothing. The list now says so.
 */
describe("NotesView — a body search that failed (#1972)", () => {
  it("says only titles were searched", () => {
    state.searchQuery = "Alpha";
    state.bodySearchFailed = true;
    render(<NotesView />);

    screen.getByText("materials.notes.bodySearchFailed");
    // The title matches are still right, and still shown.
    screen.getByText("Alpha");
  });

  it("stays quiet while the body search is fine", () => {
    state.searchQuery = "Alpha";
    render(<NotesView />);

    expect(screen.queryByText("materials.notes.bodySearchFailed")).toBeNull();
  });
});

/*
 * #2058 — the title and tags stay on screen while the body scrolls, at both
 * widths. The two widths scroll different elements (the page scroller on
 * wide, the main column on narrow), and `position: sticky` binds to whichever
 * that is, so what this host owns is only that it ASKS for the sticky header
 * on both — narrow renders the panel's "sidebar" variant, which must not be
 * left out. The sticky mechanics themselves are pinned in shared/.
 */
describe("NotesView — sticky note header (#2058)", () => {
  it.each([
    ["wide", true],
    ["narrow", false],
  ])("pins the title and tags above the body on %s", (_, isWide) => {
    state.isWide = isWide;
    state.selectedId = "note-a";
    render(<NotesView />);

    const header = screen.getByTestId("note-detail-header");
    expect(header.className).toContain("sticky");
    within(header).getByLabelText("notesView.detailTitle");
    within(header).getByTestId("tag-picker");
    // The body scrolls under the header, so it is not part of it.
    expect(within(header).queryByTestId("editor")).toBeNull();
    screen.getByTestId("editor");
    // The scroll owner on narrow is the main column itself (#875).
    if (!isWide) {
      expect(header.closest(".overflow-y-auto")).not.toBeNull();
    }
  });

  it("keeps the wide link row inside the pinned header", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const header = screen.getByTestId("note-detail-header");
    within(header).getByTestId("link-panel");
    // The header is its only home: the note's foot carries no second list.
    expect(screen.getAllByTestId("link-panel")).toHaveLength(1);
  });
});

/*
 * #2227 — the formatting bar left the pinned header: it floats over the
 * selected text instead, at both widths, on the editor the body hands up.
 * Showing / hiding and the commands are pinned in formatToolbar.test.tsx
 * against a real editor; here, only where it lives.
 */
describe("NotesView — floating format bar (#2227)", () => {
  it.each([
    ["wide", true],
    ["narrow", false],
  ])("keeps no formatting bar in the pinned header on %s", (_, isWide) => {
    state.isWide = isWide;
    state.selectedId = "note-a";
    render(<NotesView />);

    const header = screen.getByTestId("note-detail-header");
    expect(within(header).queryByRole("toolbar")).toBeNull();
    expect(
      screen.queryByRole("toolbar", {
        name: "materials.notes.formatToolbar.label",
      }),
    ).toBeNull();
    // The floating bar hooked itself onto the body's editor instead.
    expect(state.editorPlugins).toHaveLength(1);
  });

  it.each([
    ["wide", true],
    ["narrow", false],
  ])("names the three list buttons of the floating bar on %s (#3170)", (_, isWide) => {
    state.isWide = isWide;
    state.selectedId = "note-a";
    render(<NotesView />);

    expect(state.formatLabels).toMatchObject({
      bulletList: "materials.notes.formatToolbar.bulletList",
      orderedList: "materials.notes.formatToolbar.orderedList",
      taskList: "materials.notes.formatToolbar.taskList",
    });
  });

  it("puts the title and the tag picker on one row", () => {
    state.selectedId = "note-a";
    render(<NotesView />);

    const row = screen.getByTestId("note-detail-title-row");
    within(row).getByTestId("tag-picker");
    expect(within(row).getAllByRole("textbox").length).toBeGreaterThan(0);
  });
});

/*
 * #2927 — the default list's "Pinned" and "All" fold like a tag group, and
 * the fold rides in the tag groups' saved set under keys of its own. Driven
 * through the real useNoteListState, so the storage round trip is the real one.
 */
describe("NotesView — folding Pinned and All (#2927)", () => {
  const COLLAPSED_KEY = "life-editor:note-tag-groups-collapsed";
  const PINNED_BETA = { ...BETA, isPinned: true };

  beforeEach(() => {
    // Alpha carries Work and is not pinned; Beta is pinned and untagged.
    state.notes = [ALPHA, PINNED_BETA];
  });

  const region = (key: "pinnedHeading" | "allHeading") =>
    screen.getByRole("region", { name: `materials.notes.${key}` });
  const toggleOf = (group: HTMLElement) =>
    within(group).getByRole("button", {
      name: /^materials\.notes\.(collapse|expand)Group$/,
    });
  const saved = (): string[] =>
    JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]") as string[];

  it("folds Pinned and All on their own and unfolds them", () => {
    render(<NotesView />);

    fireEvent.click(toggleOf(region("pinnedHeading")));
    expect(screen.queryByRole("button", { name: "Beta" })).toBeNull();
    expect(
      toggleOf(region("pinnedHeading")).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(toggleOf(region("pinnedHeading")).getAttribute("aria-label")).toBe(
      "materials.notes.expandGroup",
    );
    // The count stays while folded.
    expect(toggleOf(region("pinnedHeading")).textContent).toBe(
      "materials.notes.pinnedHeading1",
    );
    screen.getByRole("button", { name: "Alpha" });

    fireEvent.click(toggleOf(region("allHeading")));
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull();
    expect(toggleOf(region("allHeading")).getAttribute("aria-expanded")).toBe(
      "false",
    );

    fireEvent.click(toggleOf(region("pinnedHeading")));
    fireEvent.click(toggleOf(region("allHeading")));
    screen.getByRole("button", { name: "Alpha" });
    screen.getByRole("button", { name: "Beta" });
    expect(
      toggleOf(region("pinnedHeading")).getAttribute("aria-expanded"),
    ).toBe("true");
    expect(toggleOf(region("allHeading")).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("keeps the fold in the tag groups' key, folded after a remount", () => {
    const first = render(<NotesView />);
    fireEvent.click(toggleOf(region("pinnedHeading")));
    expect(saved()).toEqual(["__pinned__"]);
    // No storage key of its own: reset and the legacy migration know this one.
    const holders = Array.from(
      { length: localStorage.length },
      (_, i) => localStorage.key(i) ?? "",
    ).filter((k) => localStorage.getItem(k)?.includes("__pinned__"));
    expect(holders).toEqual([COLLAPSED_KEY]);

    first.unmount();
    render(<NotesView />);
    expect(
      toggleOf(region("pinnedHeading")).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.queryByRole("button", { name: "Beta" })).toBeNull();
    screen.getByRole("button", { name: "Alpha" });
  });

  it("does not fold or unfold a tag group, and a tag group does not fold them", () => {
    render(<NotesView />);
    fireEvent.click(toggleOf(region("pinnedHeading")));
    fireEvent.click(toggleOf(region("allHeading")));

    // The tag groups open as they were: unfolded, rows drawn.
    showAllTagGroups();
    expect(groupHeading("Work").getAttribute("aria-expanded")).toBe("true");
    expect(
      groupHeading("materials.notes.untagged").getAttribute("aria-expanded"),
    ).toBe("true");
    screen.getByRole("button", { name: "Alpha" });
    screen.getByRole("button", { name: "Beta" });

    // Fold Work, go back to the default list, and unfold the two there.
    fireEvent.click(groupHeading("Work"));
    expect(saved().sort()).toEqual(["__all__", "__pinned__", "tag-work"]);
    fireEvent.click(screen.getByLabelText("materials.notes.tagFilterClear"));
    expect(
      toggleOf(region("pinnedHeading")).getAttribute("aria-expanded"),
    ).toBe("false");
    fireEvent.click(toggleOf(region("pinnedHeading")));
    fireEvent.click(toggleOf(region("allHeading")));
    expect(saved()).toEqual(["tag-work"]);
    screen.getByRole("button", { name: "Alpha" });

    // Work is still folded behind the filter, the untagged bucket still open.
    showAllTagGroups();
    expect(groupHeading("Work").getAttribute("aria-expanded")).toBe("false");
    expect(
      groupHeading("materials.notes.untagged").getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("keeps the fold while a search narrows the list", () => {
    const view = render(<NotesView />);
    fireEvent.click(toggleOf(region("pinnedHeading")));

    state.searchQuery = "Be";
    view.rerender(<NotesView />);
    expect(
      toggleOf(region("pinnedHeading")).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(toggleOf(region("pinnedHeading")).textContent).toBe(
      "materials.notes.pinnedHeading1",
    );
    expect(screen.queryByRole("button", { name: "Beta" })).toBeNull();

    state.searchQuery = "";
    view.rerender(<NotesView />);
    expect(
      toggleOf(region("pinnedHeading")).getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("folds on narrow too, with the tag headings' press area", () => {
    state.isWide = false;
    render(<NotesView />);

    fireEvent.click(toggleOf(region("allHeading")));
    expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull();
    expect(toggleOf(region("allHeading")).getAttribute("aria-expanded")).toBe(
      "false",
    );
    screen.getByRole("button", { name: "Beta" });

    // The same box as a tag heading's toggle on the same breakpoint.
    const listToggleClass = toggleOf(region("pinnedHeading")).className;
    fireEvent.click(toggleOf(region("allHeading")));
    showAllTagGroups();
    expect(groupHeading("Work").className).toBe(listToggleClass);
  });
});
