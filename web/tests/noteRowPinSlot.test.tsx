import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { DndContext } from "@dnd-kit/core";
import type { NoteNode } from "@life-editor/shared";
import { DesktopNoteRow, DesktopTagHeading } from "../src/notes/NoteListRows";
import {
  NotesSidebarList,
  type NotesSidebarListLabels,
} from "../src/notes/NotesSidebarList";
import {
  ALL_LIST_GROUP_KEY,
  PINNED_LIST_GROUP_KEY,
} from "../src/notes/hooks/useNoteListState";
import type { NoteTagDnd } from "../src/notes/useNoteTagDnd";

/*
 * #1287 — the note row's LEADING glyph slot.
 *
 * It used to hold a document icon drawn identically on every row, which spent
 * width to say nothing, while the pin — the one thing a row can differ by —
 * sat AFTER the title where it moved with the text and was easy to miss. The
 * two swapped places.
 *
 * Two things have to hold together, and only together: the pin has to be in
 * the leading position, AND the slot has to keep its width when there is no
 * pin. Drop the second and the list gains a ragged left edge around exactly
 * the rows the user pinned — worse than what was there before.
 *
 * SVG COUNTING is how "the document icon is gone" is asserted: lucide glyphs
 * are aria-hidden and carry no text, so there is nothing to query them by. An
 * unpinned, password-free row has exactly ONE svg left (the delete bin); a
 * pinned one has two. A returning document icon pushes both numbers up.
 *
 * The rows call useDraggable, which reads the dnd-kit context — same wrapper
 * NotesSidebarList puts around the real list.
 */
const inDnd = (ui: ReactNode) => <DndContext>{ui}</DndContext>;

function note(over: Partial<NoteNode> & { id: string }): NoteNode {
  return {
    type: "note",
    title: "Alpha",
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

function rowProps() {
  return {
    dragId: "tag-work::note-a",
    selected: false,
    onSelect: vi.fn(),
    onDelete: vi.fn(),
    deleteLabel: "Delete",
    dragHintLabel: "Drag onto a tag heading",
  };
}

function renderRow(over: Partial<NoteNode>): HTMLElement {
  render(
    inDnd(
      <DesktopNoteRow node={note({ id: "note-a", ...over })} {...rowProps()} />,
    ),
  );
  return screen.getByRole("listitem");
}

describe("DesktopNoteRow — pin in the leading slot (#1287)", () => {
  it("draws the pin first and no document icon", () => {
    const row = renderRow({ isPinned: true });

    const pin = screen.getByLabelText("Pinned");
    expect(row.firstElementChild?.contains(pin)).toBe(true);
    // The pin and the delete bin — nothing else.
    expect(row.querySelectorAll("svg")).toHaveLength(2);
  });

  it("keeps the slot's width on an unpinned row so titles stay aligned", () => {
    // Both rows in ONE render, which is how the list actually draws them: the
    // claim is that they measure the same beside each other, so comparing two
    // separate renders would be answering a slightly different question.
    render(
      inDnd(
        <>
          <DesktopNoteRow
            node={note({
              id: "note-pinned",
              title: "Pinned one",
              isPinned: true,
            })}
            {...rowProps()}
          />
          <DesktopNoteRow
            node={note({ id: "note-plain", title: "Plain one" })}
            {...rowProps()}
          />
        </>,
      ),
    );

    const [pinnedRow, plainRow] = screen.getAllByRole("listitem");
    expect(plainRow.firstElementChild?.tagName).toBe("SPAN");
    expect(plainRow.firstElementChild?.className).toBe(
      pinnedRow.firstElementChild?.className,
    );
    // The pinned row carries the pin and the bin; the plain one only the bin.
    expect(pinnedRow.querySelectorAll("svg")).toHaveLength(2);
    expect(plainRow.querySelectorAll("svg")).toHaveLength(1);
  });
});

/*
 * #2576 — the default list's two groups. A pinned note is drawn under
 * "Pinned" only, and the leading pin slot of #1287 stays on its row.
 */
const LIST_LABELS: NotesSidebarListLabels = {
  searchPlaceholder: "Search",
  sort: "Sort",
  toggleDirection: "Toggle",
  tagFilter: "Filter",
  empty: "No notes",
  searchEmpty: "No match",
  bodySearchFailed: "Body search failed",
  addCta: "Add",
  addAria: "Add note",
  collapseGroup: "Collapse",
  expandGroup: "Expand",
  deleteNote: "Delete",
  rowActions: "Actions",
  assignTagHint: "Drag onto a tag heading",
  clearTagFilter: "Clear",
  tagFilterSelected: (n) => `Filter ${n}`,
  tagFilterPanel: "Tags",
  otherItems: (n) => `Other items (${n})`,
  closeOtherItems: "Close",
  backToList: "Back",
  createdOffline: "Offline",
  unsentLocked: "Unsent",
  pinnedHeading: "Pinned",
  allHeading: "All",
  updatedToday: (time) => `Updated today ${time}`,
  updatedOn: (date) => `Updated ${date}`,
};

/**
 * The list with the fold state held the way the host holds it: a set of group
 * keys and a toggle that flips one. `initiallyCollapsed` seeds the set.
 */
function ListHarness({
  defaultNotes,
  otherNotes,
  initiallyCollapsed = [],
}: {
  defaultNotes: NoteNode[];
  otherNotes: NoteNode[];
  initiallyCollapsed?: string[];
}) {
  const [collapsed, setCollapsed] = useState(
    () => new Set(initiallyCollapsed),
  );
  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <NotesSidebarList
      labels={LIST_LABELS}
      searchQuery=""
      onSearchChange={vi.fn()}
      sortModes={[]}
      sortMode="updatedAt"
      onSortModeChange={vi.fn()}
      sortDirection="desc"
      onToggleDirection={vi.fn()}
      directionLabel="Newest"
      showTagFilter={false}
      tagFilterOptions={[]}
      tagFilters={[]}
      onToggleTagFilter={vi.fn()}
      onClearTagFilters={vi.fn()}
      listMode="flat"
      defaultNotes={defaultNotes}
      otherNotes={otherNotes}
      othersPresentation="flyout"
      error={null}
      hasNotes
      searchEmpty={false}
      visibleGroups={[]}
      collapsedGroups={collapsed}
      onToggleGroup={toggle}
      selectedNoteId={null}
      onSelectNote={vi.fn()}
      onDeleteNote={vi.fn()}
      onCreateNote={vi.fn()}
      dnd={{} as NoteTagDnd}
    />
  );
}

function renderList(
  defaultNotes: NoteNode[],
  otherNotes: NoteNode[] = [],
  initiallyCollapsed: string[] = [],
) {
  render(
    <ListHarness
      defaultNotes={defaultNotes}
      otherNotes={otherNotes}
      initiallyCollapsed={initiallyCollapsed}
    />,
  );
}

/** A group's fold button, found inside the group it folds. */
function toggleOf(group: HTMLElement): HTMLElement {
  return within(group).getByRole("button", { name: /^(Collapse|Expand)$/ });
}

describe("NotesSidebarList — Pinned and All groups (#2576)", () => {
  it("draws a pinned note under Pinned only, with its leading pin", () => {
    renderList(
      [
        note({ id: "note-p", title: "Pinned one", isPinned: true }),
        note({ id: "note-x", title: "Plain one" }),
      ],
      [note({ id: "note-y", title: "Past the cap" })],
    );
    const pinned = screen.getByRole("region", { name: "Pinned" });
    const all = screen.getByRole("region", { name: "All" });
    expect(within(pinned).getByText("Pinned one")).toBeTruthy();
    expect(within(all).queryByText("Pinned one")).toBeNull();
    expect(within(all).getByText("Plain one")).toBeTruthy();
    // The pin slot of #1287 is still the row's first child.
    const row = within(pinned).getByRole("listitem");
    expect(
      row.firstElementChild?.contains(within(row).getByLabelText("Pinned")),
    ).toBe(true);
    // Counts take in the rows past the 15th as well. The heading is the fold
    // button since #2927, and it opens on an unfolded group.
    expect(toggleOf(pinned).textContent).toBe("Pinned1");
    expect(toggleOf(all).textContent).toBe("All2");
    expect(toggleOf(pinned).getAttribute("aria-expanded")).toBe("true");
    expect(toggleOf(all).getAttribute("aria-expanded")).toBe("true");
  });

  it("draws only All when nothing is pinned", () => {
    renderList([note({ id: "note-x", title: "Plain one" })]);
    expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
    expect(screen.getByRole("region", { name: "All" })).toBeTruthy();
  });

  it("writes the updated date as today HH:MM or M/D", () => {
    const now = new Date();
    const earlier = new Date(now.getFullYear(), 0, 2, 8, 0).toISOString();
    renderList([
      note({ id: "note-t", title: "Today", updatedAt: now.toISOString() }),
      note({ id: "note-e", title: "Earlier", updatedAt: earlier }),
    ]);
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    expect(screen.getByText(`Updated today ${hh}:${mm}`)).toBeTruthy();
    // Jan 2 is "today" only on Jan 2 itself; the case is then the other line.
    if (!(now.getMonth() === 0 && now.getDate() === 2)) {
      expect(screen.getByText("Updated 1/2")).toBeTruthy();
    }
  });
});

/*
 * #2927 — "Pinned" and "All" fold like a tag group. The persistence behind
 * the fold is the host's (useNoteListState); notesView.test.tsx drives it
 * through the real hook and localStorage.
 */
describe("NotesSidebarList — folding Pinned and All (#2927)", () => {
  const rows = () => [
    note({ id: "note-p", title: "Pinned one", isPinned: true }),
    note({ id: "note-x", title: "Plain one" }),
  ];

  it("folds Pinned and unfolds it, keeping the count drawn", () => {
    renderList(rows());
    const pinned = screen.getByRole("region", { name: "Pinned" });
    const all = screen.getByRole("region", { name: "All" });

    fireEvent.click(toggleOf(pinned));
    expect(within(pinned).queryAllByRole("listitem")).toHaveLength(0);
    expect(toggleOf(pinned).getAttribute("aria-expanded")).toBe("false");
    expect(toggleOf(pinned).getAttribute("aria-label")).toBe("Expand");
    expect(toggleOf(pinned).textContent).toBe("Pinned1");
    // The other group is a key of its own.
    expect(within(all).getByText("Plain one")).toBeTruthy();
    expect(toggleOf(all).getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(toggleOf(pinned));
    expect(within(pinned).getByText("Pinned one")).toBeTruthy();
    expect(toggleOf(pinned).getAttribute("aria-expanded")).toBe("true");
    expect(toggleOf(pinned).getAttribute("aria-label")).toBe("Collapse");
  });

  it("folds All and unfolds it, leaving Pinned open", () => {
    renderList(rows());
    const pinned = screen.getByRole("region", { name: "Pinned" });
    const all = screen.getByRole("region", { name: "All" });

    fireEvent.click(toggleOf(all));
    expect(within(all).queryAllByRole("listitem")).toHaveLength(0);
    expect(toggleOf(all).getAttribute("aria-expanded")).toBe("false");
    expect(toggleOf(all).textContent).toBe("All1");
    expect(within(pinned).getByText("Pinned one")).toBeTruthy();

    fireEvent.click(toggleOf(all));
    expect(within(all).getByText("Plain one")).toBeTruthy();
    expect(toggleOf(all).getAttribute("aria-expanded")).toBe("true");
  });

  it("reads the fold from the host's set under its own keys", () => {
    renderList(rows(), [], [PINNED_LIST_GROUP_KEY, ALL_LIST_GROUP_KEY]);
    for (const name of ["Pinned", "All"]) {
      const group = screen.getByRole("region", { name });
      expect(within(group).queryAllByRole("listitem")).toHaveLength(0);
      expect(toggleOf(group).getAttribute("aria-expanded")).toBe("false");
    }
  });

  it("keeps the heading stuck to the top on an opaque fill", () => {
    renderList(rows());
    const holder = toggleOf(
      screen.getByRole("region", { name: "Pinned" }),
    ).parentElement;
    for (const cls of ["sticky", "top-0", "bg-lumen-bg-subsidebar"]) {
      expect(holder?.classList.contains(cls)).toBe(true);
    }
  });

  it("draws the same toggle as a tag heading, past the leading icon", () => {
    renderList(rows());
    const listToggle = toggleOf(screen.getByRole("region", { name: "All" }));
    const { container } = render(
      inDnd(
        <DesktopTagHeading
          group={{
            tagId: "tag-work",
            tagName: "Work",
            tagColor: null,
            tagIcon: null,
            notes: [note({ id: "note-a" })],
          }}
          collapsed={false}
          onToggle={vi.fn()}
          collapseLabel="Collapse"
          expandLabel="Expand"
        />,
      ),
    );
    const tagToggle = within(container).getByRole("button");

    // The press area, the band, the count, the rule and the arrow line up
    // only while every class past the icon agrees.
    expect(listToggle.className).toBe(tagToggle.className);
    const classesPastIcon = (el: HTMLElement) =>
      Array.from(el.children)
        .slice(1)
        .map((child) => child.getAttribute("class"));
    expect(classesPastIcon(listToggle)).toEqual(classesPastIcon(tagToggle));
  });
});
