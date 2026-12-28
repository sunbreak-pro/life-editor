import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { StrictMode, type ReactNode } from "react";
import { TemplateListPanel, type NoteNode } from "@life-editor/shared";
import {
  NotesSidebarList,
  type NotesSidebarListLabels,
} from "../src/notes/NotesSidebarList";
import type { NoteTagDnd } from "../src/notes/useNoteTagDnd";

/*
 * #3176 — a row reached with Tab stopped under the band stuck to the list's
 * edge: the browser counts a row behind a sticky box as already in view. The
 * list publishes the bands' heights, and its rows carry them as scroll
 * margins.
 *
 * jsdom has no layout and never scrolls, so what is pinned here is the values
 * and the classes; whether the row clears the band is checked in a real
 * browser.
 */

const heights = { top: 0, bottom: 0 };
const observers = new Set<StubResizeObserver>();

class StubResizeObserver {
  readonly targets = new Set<Element>();
  private readonly callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
    observers.add(this);
  }
  observe(el: Element) {
    this.targets.add(el);
  }
  unobserve(el: Element) {
    this.targets.delete(el);
  }
  disconnect() {
    observers.delete(this);
  }
  fire() {
    this.callback();
  }
}

/** The list's own observers; @dnd-kit makes some for its rows too. */
const bandObservers = () =>
  [...observers].filter((o) =>
    [...o.targets].some((el) => el.hasAttribute("data-stuck-band")),
  );

/** Resizes a band the way folding the templates open does. */
function resizeBand(band: "top" | "bottom", height: number) {
  heights[band] = height;
  act(() => {
    for (const observer of bandObservers()) observer.fire();
  });
}

const LABELS: NotesSidebarListLabels = {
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
  pinnedHeading: "Pinned",
  allHeading: "All",
  updatedToday: (time) => `Updated today ${time}`,
  updatedOn: (date) => `Updated ${date}`,
};

const NOTE = {
  id: "note-a",
  type: "note",
  title: "Alpha",
  content: "",
  parentId: null,
  order: 0,
  isPinned: false,
  isDeleted: false,
  createdAt: "2026-08-01T00:00:00Z",
  updatedAt: "2026-08-01T00:00:00Z",
} as NoteNode;

const templates = (
  <TemplateListPanel
    templates={[]}
    open={false}
    onToggle={vi.fn()}
    onEdit={vi.fn()}
    onDelete={vi.fn()}
    labels={{
      heading: "Templates",
      empty: "None",
      untitled: "Untitled",
      edit: "Edit",
      delete: "Delete",
      loading: "Loading",
      apply: "Apply",
    }}
  />
);

function list({
  notes = [NOTE],
  templatesSlot,
  pinnedCreate = false,
}: {
  notes?: NoteNode[];
  templatesSlot?: ReactNode;
  pinnedCreate?: boolean;
}) {
  return (
    <NotesSidebarList
      labels={LABELS}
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
      defaultNotes={notes}
      otherNotes={[]}
      othersPresentation="flyout"
      error={null}
      hasNotes
      searchEmpty={false}
      visibleGroups={[]}
      collapsedGroups={new Set()}
      onToggleGroup={vi.fn()}
      selectedNoteId={null}
      onSelectNote={vi.fn()}
      onDeleteNote={vi.fn()}
      onCreateNote={vi.fn()}
      dnd={{} as NoteTagDnd}
      templatesSlot={templatesSlot}
      pinnedCreate={pinnedCreate}
    />
  );
}

function rootOf(container: HTMLElement): HTMLElement {
  const root = container.firstElementChild;
  if (!(root instanceof HTMLElement)) throw new Error("the list has no root");
  return root;
}

const bandVar = (root: HTMLElement, band: "top" | "bottom") =>
  root.style.getPropertyValue(`--note-list-${band}-band`);

beforeEach(() => {
  heights.top = 32;
  heights.bottom = 41;
  observers.clear();
  vi.stubGlobal("ResizeObserver", StubResizeObserver);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      const band = this.dataset.stuckBand;
      return band === "top" || band === "bottom" ? heights[band] : 0;
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Notes list scroll margins against the stuck bands (#3176)", () => {
  it("publishes the templates band's height on Desktop and follows it", () => {
    const { container } = render(list({ templatesSlot: templates }));
    const root = rootOf(container);
    expect(bandVar(root, "bottom")).toBe("41px");
    expect(bandVar(root, "top")).toBe("32px");

    resizeBand("bottom", 210);
    expect(bandVar(root, "bottom")).toBe("210px");
  });

  it("measures the whole pinned box on narrow, not the templates row inside it", () => {
    const { container } = render(
      list({ templatesSlot: templates, pinnedCreate: true }),
    );
    const box = screen
      .getByRole("button", { name: "Add note" })
      .closest('[data-stuck-band="bottom"]');
    expect(box?.parentElement).toBe(rootOf(container));
    const watched = bandObservers().flatMap((o) => [...o.targets]);
    expect(watched).toContain(box);
    expect(watched).not.toContain(screen.getByTestId("template-list-panel"));
  });

  it("publishes 0px without a bottom band, and catches one that arrives later", () => {
    const { container, rerender } = render(list({}));
    const root = rootOf(container);
    expect(bandVar(root, "bottom")).toBe("0px");

    rerender(list({ templatesSlot: templates }));
    expect(bandVar(root, "bottom")).toBe("41px");

    rerender(list({}));
    expect(bandVar(root, "bottom")).toBe("0px");
  });

  it("still publishes the heights where ResizeObserver is missing", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { container } = render(list({ templatesSlot: templates }));
    expect(bandVar(rootOf(container), "bottom")).toBe("41px");
  });

  it("puts the margins on the list's rows and not on the band", () => {
    render(list({ templatesSlot: templates }));
    const box = screen
      .getByRole("listitem")
      .closest('[class*="--note-list-bottom-band"]');
    expect(box?.className).toContain(
      "[&_*]:scroll-mb-[var(--note-list-bottom-band,0px)]",
    );
    expect(box?.className).toContain(
      "[&_li,&_li_*]:scroll-mt-[var(--note-list-top-band,0px)]",
    );
    // The row itself is a Tab stop, not only the buttons in it.
    expect(screen.getByRole("listitem").tabIndex).toBe(0);
    expect(box?.contains(screen.getByTestId("template-list-panel"))).toBe(
      false,
    );
  });

  it("follows the new first heading once the last pinned note is unpinned", () => {
    const { rerender } = render(
      list({
        notes: [
          { ...NOTE, isPinned: true },
          { ...NOTE, id: "note-b" },
        ],
      }),
    );
    const topOf = () =>
      bandObservers()
        .flatMap((o) => [...o.targets])
        .find((el) => el.getAttribute("data-stuck-band") === "top");
    expect(topOf()?.textContent).toContain("Pinned");

    rerender(list({ notes: [NOTE] }));
    expect(topOf()?.textContent).toContain("All");
  });

  it("still follows the bands after the remount StrictMode runs", () => {
    const { container } = render(
      <StrictMode>{list({ templatesSlot: templates })}</StrictMode>,
    );
    resizeBand("bottom", 210);
    expect(bandVar(rootOf(container), "bottom")).toBe("210px");
  });

  it("stops observing when the list goes away", () => {
    const { unmount } = render(list({ templatesSlot: templates }));
    expect(bandObservers()).toHaveLength(1);
    unmount();
    expect(bandObservers()).toHaveLength(0);
  });
});
