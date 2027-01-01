import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { DndContext } from "@dnd-kit/core";
import type { NoteNode, NoteTagGroup } from "@life-editor/shared";
import { DesktopNoteRow, DesktopTagHeading } from "../src/notes/NoteListRows";

/*
 * #992 — the guard for the two React.memo boundaries in NoteListRows.
 *
 * Why this file exists, when the components under it have no behaviour of
 * their own beyond rendering the props they are handed:
 *
 *   1. These are the FIRST `memo(` boundaries in the repo — there were zero
 *      across shared/, web/ and desktop/ before the #992 re-render subset. A
 *      memo is a standing promise that every prop is compared correctly, and
 *      the moment one of them becomes an object that is MUTATED IN PLACE
 *      instead of replaced, the row silently stops updating. Nothing else in
 *      the toolchain notices: an over-eager memo is not a type error and not a
 *      lint error, and the immutability the two object props (`node`, `group`)
 *      rely on is a convention upheld in four separate files — buildTagGroups,
 *      noteSort, useNoteListState and the notes CRUD hook — none of which
 *      mention that a memo now depends on them.
 *
 *   2. Measured, not assumed. Replacing both boundaries with
 *      `memo(Component, () => true)` — "never re-render" — left ALL 648
 *      existing web tests green. notesView.test.tsx drives these very rows and
 *      still passed, because it asserts what a CLICK reaches, never what a
 *      re-render paints. The whole optimisation could break without turning a
 *      single test red.
 *
 * That mutation is this file's own acceptance test: apply it and all four
 * cases below must go red. If a future edit lets one of them survive it, that
 * case has stopped guarding anything and should be repaired, not deleted.
 *
 * The rows are rendered directly rather than through NotesView so that a
 * failure names the boundary instead of the screen. `selected` is asserted
 * through the `lumen-*` border token because selection carries no text and no
 * ARIA signal — it is purely a tint (see the <li> className in NoteListRows).
 *
 * No jest-dom in web/: presence is asserted through getBy* (which throws when
 * missing) and absence through queryBy* / querySelector being null.
 */

// The rows call useDraggable / useDroppable, which read the dnd-kit context.
// Same wrapper NotesSidebarList puts around the real list.
const inDnd = (ui: ReactNode) => <DndContext>{ui}</DndContext>;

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
  };
}

function group(over: Partial<NoteTagGroup> = {}): NoteTagGroup {
  return {
    tagId: "tag-work",
    tagName: "Work",
    tagColor: null,
    tagIcon: null,
    notes: [note({ id: "note-a" })],
    ...over,
  };
}

/** Everything a row needs except the two props each case varies. */
function rowProps() {
  return {
    dragId: "tag-work::note-a",
    onSelect: vi.fn(),
    onDelete: vi.fn(),
    deleteLabel: "Delete",
    dragHintLabel: "Drag onto a tag heading",
  };
}

describe("DesktopNoteRow — memo must not swallow a prop change", () => {
  it("shows the new title when the note object is replaced", () => {
    const props = rowProps();
    const { rerender } = render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "before" })}
          selected={false}
          {...props}
        />,
      ),
    );
    expect(screen.getByText("before")).toBeTruthy();

    // A title edit arrives as a NEW node object: the CRUD hook replaces the
    // edited row ({ ...n, title }) rather than writing through it, and both
    // buildTagGroups and sortNotesForList only ever re-bucket / re-order the
    // objects they are given. That replacement is what memo has to notice.
    rerender(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "after" })}
          selected={false}
          {...props}
        />,
      ),
    );
    expect(screen.queryByText("before")).toBeNull();
    expect(screen.getByText("after")).toBeTruthy();
  });

  it("repaints when `selected` flips and nothing else moves", () => {
    const props = rowProps();
    // Deliberately the SAME node object in both renders, so `selected` is the
    // only prop that changes.
    const target = note({ id: "note-a", title: "Alpha" });
    const { rerender, container } = render(
      inDnd(<DesktopNoteRow node={target} selected={false} {...props} />),
    );
    expect(container.querySelector(".border-lumen-accent")).toBeNull();

    rerender(inDnd(<DesktopNoteRow node={target} selected {...props} />));
    expect(container.querySelector(".border-lumen-accent")).toBeTruthy();
  });

  it("calls the CURRENT onSelect, not the one from the first render", () => {
    // The counterpart to NotesView's narrowed useCallback deps: the host is
    // allowed to hand down a new handler, and a row that kept the old one
    // would act on stale state without failing anything else.
    const stale = vi.fn();
    const fresh = vi.fn();
    const rest = {
      node: note({ id: "note-a", title: "Alpha" }),
      selected: false,
      dragId: "tag-work::note-a",
      onDelete: vi.fn(),
      deleteLabel: "Delete",
      dragHintLabel: "Drag onto a tag heading",
    };
    const { rerender } = render(
      inDnd(<DesktopNoteRow onSelect={stale} {...rest} />),
    );
    rerender(inDnd(<DesktopNoteRow onSelect={fresh} {...rest} />));

    fireEvent.click(screen.getByText("Alpha"));
    expect(stale).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledExactlyOnceWith("note-a");
  });
});

describe("DesktopTagHeading — memo must not swallow a prop change", () => {
  it("updates its count and its collapsed affordance", () => {
    const props = {
      onToggle: vi.fn(),
      collapseLabel: "Collapse Work",
      expandLabel: "Expand Work",
    };
    const { rerender } = render(
      inDnd(
        <DesktopTagHeading
          group={group({ notes: [note({ id: "note-a" })] })}
          collapsed={false}
          {...props}
        />,
      ),
    );
    expect(screen.getByText("1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Collapse Work" })).toBeTruthy();

    // useNoteListState rebuilds every group ({ ...group, notes }) whenever the
    // frozen sort key moves, so a membership change always arrives as a new
    // group object — never as an edit to the one already on screen.
    rerender(
      inDnd(
        <DesktopTagHeading
          group={group({
            notes: [
              note({ id: "note-a" }),
              note({ id: "note-b" }),
              note({ id: "note-c" }),
            ],
          })}
          collapsed
          {...props}
        />,
      ),
    );
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Expand Work" })).toBeTruthy();
  });
});

/*
 * #2576 — the row's second and third lines. Rendered directly, like the memo
 * cases above, so a failure names the row rather than the screen.
 */
describe("DesktopNoteRow — three lines (#2576)", () => {
  it("draws the excerpt, the updated date and the first tag with +n", () => {
    render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "Plan" })}
          selected={false}
          excerpt="First line of the body"
          updatedLabel="Updated today 09:05"
          tagName="Work"
          tagColor="#336699"
          tagIcon={null}
          extraTagCount={2}
          {...rowProps()}
        />,
      ),
    );
    expect(screen.getByText("Plan")).toBeTruthy();
    expect(screen.getByText("First line of the body")).toBeTruthy();
    expect(screen.getByText("Updated today 09:05")).toBeTruthy();
    expect(screen.getByTestId("note-row-tag").textContent).toBe("Work");
    expect(screen.getByText("+2")).toBeTruthy();
  });

  it("washes the chip of an emoji tag, and only that one (#3168)", () => {
    const rowWith = (id: string, tagIcon: string) => (
      <DesktopNoteRow
        node={note({ id })}
        selected={false}
        tagName="Work"
        tagColor="#336699"
        tagIcon={tagIcon}
        {...rowProps()}
      />
    );
    render(
      inDnd(
        <>
          {rowWith("note-a", "🔥")}
          {rowWith("note-b", "Star")}
        </>,
      ),
    );

    const [emoji, icon] = screen.getAllByTestId("note-row-tag");
    expect(emoji.textContent).toBe("🔥Work");
    expect(emoji.style.backgroundColor).toContain("#336699 14%");
    expect(icon.textContent).toBe("Work");
    expect(icon.querySelector("svg.lucide-star")).not.toBeNull();
    expect(icon.hasAttribute("style")).toBe(false);
  });

  it("draws no +n for a single tag", () => {
    render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a" })}
          selected={false}
          tagName="Work"
          {...rowProps()}
        />,
      ),
    );
    expect(screen.getByTestId("note-row-tag")).toBeTruthy();
    expect(screen.queryByText(/^\+\d+$/)).toBeNull();
  });

  it("never shows the excerpt of a locked note", () => {
    render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", hasPassword: true })}
          selected={false}
          excerpt="secret text"
          updatedLabel="Updated 11/3"
          {...rowProps()}
        />,
      ),
    );
    expect(screen.queryByText("secret text")).toBeNull();
    expect(screen.queryByTestId("note-row-excerpt")).toBeNull();
    // The date still shows: it is not the body.
    expect(screen.getByText("Updated 11/3")).toBeTruthy();
  });
});

/*
 * #2581 — a new note is stored untitled. Its row shows the host's translated
 * placeholder in grey (it used to be an English "(untitled)" literal), and
 * the note "+" just made carries the "New" badge on its title line.
 */
describe("DesktopNoteRow — the untitled placeholder and the New badge (#2581)", () => {
  it("shows the host's placeholder, greyed, for an empty title", () => {
    render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "" })}
          selected
          untitledLabel="無題のノート"
          {...rowProps()}
        />,
      ),
    );
    const placeholder = screen.getByText("無題のノート");
    expect(placeholder.classList.contains("text-lumen-text-tertiary")).toBe(
      true,
    );
    // Grey even on the selected row, where a real title turns accent.
    expect(placeholder.classList.contains("text-lumen-accent")).toBe(false);
    expect(screen.queryByText("(untitled)")).toBeNull();
    // The bin names the row by what it shows, not by an English word.
    expect(screen.getByLabelText("Delete: 無題のノート")).toBeTruthy();
  });

  it("draws a typed title in the title colour, not the placeholder's", () => {
    render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "Plan" })}
          selected={false}
          untitledLabel="無題のノート"
          {...rowProps()}
        />,
      ),
    );
    const title = screen.getByText("Plan");
    expect(title.classList.contains("text-lumen-text")).toBe(true);
    expect(screen.queryByText("無題のノート")).toBeNull();
  });

  it("puts the New badge on the title line of a fresh row only", () => {
    const { rerender } = render(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "" })}
          selected
          untitledLabel="無題のノート"
          isNew
          newLabel="新規"
          {...rowProps()}
        />,
      ),
    );
    const badge = screen.getByTestId("note-row-new-badge");
    expect(badge.textContent).toBe("新規");
    // On the first line, beside the title (#2576's row has three).
    expect(badge.parentElement).toBe(
      screen.getByText("無題のノート").parentElement,
    );

    // memo has to let the flag going off through as well.
    rerender(
      inDnd(
        <DesktopNoteRow
          node={note({ id: "note-a", title: "" })}
          selected
          untitledLabel="無題のノート"
          isNew={false}
          newLabel="新規"
          {...rowProps()}
        />,
      ),
    );
    expect(screen.queryByTestId("note-row-new-badge")).toBeNull();
  });
});
