import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  CARD_BTN_TAP,
  ICON_TAP_NARROW,
  ToastProvider,
  WikiTagsUnifiedProvider,
  type DataService,
} from "@life-editor/shared";
import { stubDataService, createBumpableSync } from "./helpers";
import { TagPicker } from "../src/wikitag/TagPicker";
import type { ReactNode } from "react";
import { DndContext } from "@dnd-kit/core";
import type { NoteNode } from "@life-editor/shared";
import { DesktopNoteRow } from "../src/notes/NoteListRows";
import { NoteTagFilterPanel } from "../src/notes/NoteTagFilterPanel";

/*
 * #1560 — the phone size of the MATERIALS controls that #1512 still listed
 * after PR #1556 took the shared chrome. This file holds the two the Notes
 * drawer draws itself: the note rows, which keep a 44px floor, and the tag
 * filter (a chip row until #2059, a button + panel since), whose one-line
 * controls stand at the phone's one height (#3215). The kebab
 * menu is shared-side (`shared/tests/materialsTapTargets.test.tsx`) and the
 * "+ note" pill is asserted where its host can be rendered
 * (`web/tests/notesView.test.tsx`).
 *
 * The audit read `getBoundingClientRect()` at 390px width; jsdom has no layout
 * (CLAUDE.md §7.1), so nothing here can re-measure that. Every assertion pins
 * the CLASS CONTRACT that produces the size — the same shape as
 * shared/tests/sharedTapTargets.test.tsx, which explains it at length.
 *
 * `max-md:` and never a bare size: both components draw the Desktop sidebar
 * as well, so an unconditional one would change the mouse layout too.
 *
 * No jest-dom in web/ (see notesView.test.tsx), so class membership is read
 * off `classList` rather than through `toHaveClass`.
 */

/** The phone's size is there, and no older one is left to outrank it. */
function expectTap(el: Element, tap: string): void {
  expect([...el.classList]).toEqual(expect.arrayContaining(tap.split(" ")));
  expect(el.className).not.toMatch(
    /max-md:(min-h|min-w|h|w|size)-(11|lumen-tap-touch)\b/,
  );
}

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

function renderRow(): { row: HTMLElement; title: HTMLElement } {
  render(
    inDnd(
      <DesktopNoteRow
        node={note({ id: "note-a" })}
        dragId="tag-work::note-a"
        selected={false}
        onSelect={vi.fn()}
        onDelete={vi.fn()}
        deleteLabel="Delete"
        dragHintLabel="Drag onto a tag heading"
      />,
    ),
  );
  return {
    row: screen.getByRole("listitem"),
    title: screen.getByRole("button", { name: "Alpha" }),
  };
}

describe("#1560 — the note row keeps a 44px floor", () => {
  it("floors the row on narrow and stretches the button that is the target", () => {
    const { row, title } = renderRow();
    expect(row.classList.contains("max-md:min-h-11")).toBe(true);
    // The row alone is not enough: the audit measured 22.5 on the INNER title
    // button, and a 44px row wrapped around a 22.5px button is still a 22.5px
    // tap target. `self-stretch` fills the floored row.
    expect(title.classList.contains("max-md:self-stretch")).toBe(true);
  });

  it("leaves the DESKTOP row at its 36px floor", () => {
    const { row, title } = renderRow();
    // #2576: the row is three lines tall now, so 36px is a floor, not a height.
    expect(row.classList.contains("min-h-[36px]")).toBe(true);
    // Unprefixed floors would grow the Desktop side list, which is the same
    // component. `min-h-*` rather than a second `h-*` so the two never race
    // through `cn`'s plain string join (#830).
    expect(row.classList.contains("min-h-11")).toBe(false);
    expect(title.classList.contains("self-stretch")).toBe(false);
  });
});

const FILTER_LABELS = {
  button: "Tags",
  buttonSelected: (count: number) => `Tags ${count}`,
  panel: "Tag options",
  clear: "Clear",
};

/*
 * #2059 replaced the chip row with a button + panel. The chip-row sizes this
 * block used to pin moved with it: the button, each option and the clear.
 */
function renderFilter(value: string[] = []) {
  render(
    <NoteTagFilterPanel
      options={[
        { id: "t-a", label: "tag-a", count: 1 },
        { id: "t-b", label: "tag-b", count: 2 },
      ]}
      value={value}
      onToggle={vi.fn()}
      onClear={vi.fn()}
      labels={FILTER_LABELS}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Tags/ }));
}

/** The options themselves — the button and the clear carry no aria-pressed. */
const optionButtons = () =>
  screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"));

describe("#1560 — the tag filter stands at the phone's one control height", () => {
  it("sizes the button and every option on narrow", () => {
    renderFilter();
    const options = optionButtons();
    expect(options).toHaveLength(2);
    for (const el of [
      screen.getByRole("button", { name: /^Tags/ }),
      ...options,
    ]) {
      expectTap(el, CARD_BTN_TAP);
    }
  });

  it("squares the bare ×, and leaves the clear with words its width", () => {
    renderFilter(["t-a"]);
    // The × beside the button (#2847) and the clear inside the panel.
    const clears = screen.getAllByRole("button", { name: "Clear" });
    expect(clears).toHaveLength(2);
    const [bare, worded] = clears as [HTMLElement, HTMLElement];
    expect(bare.textContent).toBe("");
    expectTap(bare, ICON_TAP_NARROW);
    // A square would cut the words off beside its own ×.
    expect(worded.textContent).toBe("Clear");
    expectTap(worded, CARD_BTN_TAP);
    expect(worded.className).not.toMatch(/max-md:(size|min-w)-/);
  });

  it("leaves the DESKTOP controls at their mouse size", () => {
    renderFilter(["t-a"]);
    for (const el of [
      screen.getByRole("button", { name: /^Tags/ }),
      ...optionButtons(),
      ...screen.getAllByRole("button", { name: "Clear" }),
    ]) {
      expect(el.classList.contains("min-h-11")).toBe(false);
    }
  });
});

/*
 * #1840 — the bin on a note row was hidden with `opacity: 0` and revealed on
 * hover. A finger has no hover, and `opacity` hides a button from the eye and
 * from nobody else: at 390px a tap on the row's right edge opened a delete
 * confirm nobody could see coming (measured with elementFromPoint).
 *
 * It is shown rather than removed, because narrow width also turns the row's
 * context menu off (NotesView passes `enabled: isWide`), so this is the only
 * way to delete a note from the list there.
 */
describe("#1840 — the row's delete button is visible where it is tappable", () => {
  function deleteButton(): HTMLElement {
    renderRow();
    return screen.getByRole("button", { name: "Delete: Alpha" });
  }

  it("shows itself on narrow widths and on any pointer that cannot hover", () => {
    const bin = deleteButton();
    expect(bin.classList.contains("max-md:opacity-100")).toBe(true);
    // A desktop browser narrowed to 390px is not a touch device, so the width
    // query is not enough on its own — and a phone held in landscape is wider
    // than the breakpoint, so the pointer query is not either.
    expect(bin.classList.contains("[@media(hover:none)]:opacity-100")).toBe(
      true,
    );
  });

  it("is the phone's icon-only square where it is shown", () => {
    expectTap(deleteButton(), ICON_TAP_NARROW);
  });

  it("leaves the DESKTOP row exactly as it was", () => {
    const bin = deleteButton();
    // Still hidden until the row is hovered, and still a mouse-sized glyph.
    expect(bin.classList.contains("opacity-0")).toBe(true);
    expect(bin.classList.contains("group-hover:opacity-100")).toBe(true);
    expect(bin.classList.contains("opacity-100")).toBe(false);
    expect(bin.className).not.toMatch(/(^|\s)(min-[hw]|size|h|w)-/);
  });
});

/*
 * #1840 — the tag picker's "+". TAP_TARGET is 1.75rem, which is 31.5px at the
 * app's 18px root: the icon floor of every width.
 *
 * The phone size goes on the component rather than behind a prop, so the same
 * control is not two sizes depending on who drew it — which means Schedule's
 * rows grow too. That is the trade, and it is called out in the PR.
 */
const { wrapper: SyncWrapper } = createBumpableSync();

describe("#1840 — the tag picker's + on a phone", () => {
  async function plusButton(): Promise<HTMLElement> {
    const ds = stubDataService({
      listAllWikiTagsUnified: async () => [],
      listAllTagConnections: async () => [],
      listAllTagAssignments: async () => [],
    }) as DataService;
    render(
      <SyncWrapper>
        <ToastProvider>
          <WikiTagsUnifiedProvider dataService={ds}>
            <TagPicker itemId="note-a" />
          </WikiTagsUnifiedProvider>
        </ToastProvider>
      </SyncWrapper>,
    );
    return screen.findByRole("button", { name: "Add tag" });
  }

  it("takes the labelled height while it shows its name", async () => {
    // No tag on yet, so the button is "+ Add tag" and not the bare "+".
    expectTap(await plusButton(), CARD_BTN_TAP);
  });

  it("leaves the shared icon floor where every other icon button reads it", async () => {
    // TAP_TARGET is not touched: it is the floor for every icon-only button in
    // the app, and raising it would grow all of them on Desktop too.
    const plus = await plusButton();
    expect(plus.classList.contains("min-h-lumen-tap-min")).toBe(true);
    expect(plus.classList.contains("min-h-11")).toBe(false);
  });
});
