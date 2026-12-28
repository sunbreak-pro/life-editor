import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import {
  buildTagHubModel,
  RelationPanel,
  TagHubView,
  type TagHubItem,
} from "../src/components";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "../src/components/styleTokens";
import type { WikiTag, WikiTagAssignment } from "../src/types/wikiTagUnified";
import {
  TAG_HUB_LABELS as LABELS,
  formatCount,
  formatUnusedTags,
} from "./tagHubLabels";

/*
 * The narrow layout's three steps (#1646 / M1–M8).
 *
 * jsdom has no layout (CLAUDE.md §7.1), so the touch floors are pinned as the
 * CLASS contract that produces them — the same way #1561's suite does — and
 * the sheets are pinned by their accessible names, which is what a phone user
 * is actually told.
 */

const tag = (id: string, name: string): WikiTag => ({
  id,
  name,
  color: null,
  icon: null,
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt: "2026-09-01T00:00:00Z",
  isDeleted: false,
  deletedAt: null,
});

const assign = (itemId: string, tagId: string): WikiTagAssignment => ({
  id: `a-${itemId}`,
  itemId,
  tagId,
  createdAt: "2026-09-01T00:00:00Z",
  isDisplayColor: false,
  updatedAt: "2026-09-01T00:00:00Z",
  isDeleted: false,
  deletedAt: null,
});

const ITEMS: TagHubItem[] = [
  { id: "task-1", role: "task", title: "Draft the PR" },
  { id: "note-1", role: "note", title: "Migration notes" },
];

function renderNarrow(over: Record<string, unknown> = {}, empty = false) {
  const spies = {
    onEditTag: vi.fn(),
    onDeleteTag: vi.fn(),
    onItemMenu: vi.fn(),
  };
  const model = buildTagHubModel({
    tags: empty ? [] : [tag("t-work", "Work")],
    assignments: empty ? [] : [assign("task-1", "t-work")],
    items: empty ? [] : ITEMS,
    untaggedName: "Untagged",
  });
  render(
    <TagHubView
      model={model}
      selectedTagId={null}
      onSelectTag={vi.fn()}
      query=""
      onQueryChange={vi.fn()}
      onOpenItem={vi.fn()}
      formatCount={formatCount}
      formatUnusedTags={formatUnusedTags}
      wide={false}
      isLoading={false}
      labels={LABELS}
      onToggleEdit={vi.fn()}
      onEditChange={vi.fn()}
      formatItemMenu={(title) => `${title}: Item actions`}
      {...spies}
      {...over}
    />,
  );
  return spies;
}

beforeEach(cleanup);

describe("TagHub narrow — the tag list (M1 / M2)", () => {
  it("opens the row's actions as a sheet, not a dropdown", () => {
    renderNarrow();
    fireEvent.click(screen.getByRole("button", { name: "Work: Tag actions" }));

    const sheet = screen.getByRole("dialog", { name: "Work: Tag actions" });
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(
      within(sheet)
        .getAllByRole("button")
        .map((b) => b.textContent)
        .filter((text) => text),
    ).toEqual(["Edit tag", "Delete tag"]);
  });

  it("reports the picked action and closes behind it", () => {
    const { onEditTag } = renderNarrow();
    fireEvent.click(screen.getByRole("button", { name: "Work: Tag actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit tag" }));

    expect(onEditTag).toHaveBeenCalledWith("t-work");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the tag rows at their floor and draws the “…” as a square", () => {
    renderNarrow();
    const row = screen.getByRole("button", { name: "Work: 1 items" });
    expect(row).toHaveClass("min-h-11");
    const menu = screen.getByRole("button", { name: "Work: Tag actions" });
    expect(menu).toHaveClass(...ICON_TAP_NARROW.split(" "));
    expect(menu).not.toHaveClass("h-lumen-tap-touch");
    // A row with no "…" keeps the same slot, so the counts line up.
    expect(menu.parentElement).toHaveClass("w-lumen-control-narrow");
  });

  it("draws the add field at the one control height", () => {
    renderNarrow({ onCreateTag: vi.fn() });
    const field = screen.getByLabelText("Enter a tag name");
    expect(field).toHaveClass(...CARD_BTN_TAP.split(" "));
    expect(field).not.toHaveClass("min-h-11");
  });
});

describe("TagHub narrow — a tag's items (M3)", () => {
  it("gives each row its own icon-sized actions button", () => {
    const { onItemMenu } = renderNarrow({ selectedTagId: "t-work" });
    const menu = screen.getByRole("button", {
      name: "Draft the PR: Item actions",
    });
    expect(menu).toHaveClass(...ICON_TAP_NARROW.split(" "));
    expect(menu).not.toHaveClass("size-lumen-tap-touch");
    // #2673: the row's icon buttons touch on a phone.
    expect(menu.closest("li")).toHaveClass("gap-0");

    fireEvent.click(menu);
    expect(onItemMenu).toHaveBeenCalledWith(
      expect.objectContaining({ id: "task-1" }),
    );
  });
});

/*
 * #1749 — on a 390px screen the "…" of a long-titled row was pushed past the
 * right edge and the list grew a horizontal scrollbar. jsdom has no layout
 * (CLAUDE.md §7.1), so the fit is pinned as the STRUCTURE that produces it:
 * both controls in one row element, a title button allowed to shrink below its
 * own content, and a trailing button that is never asked to.
 */
describe("TagHub narrow — a long title stays inside the row (#1749)", () => {
  const LONG = "A tag hub row whose title runs far past the width of a phone";

  function renderLongRow() {
    renderNarrow({
      selectedTagId: "t-work",
      model: buildTagHubModel({
        tags: [tag("t-work", "Work")],
        assignments: [assign("task-1", "t-work")],
        items: [{ id: "task-1", role: "task", title: LONG }],
        untaggedName: "Untagged",
      }),
    });
    return {
      // #2224 — the row's day is read after its title; an undated todo's is
      // "No date".
      title: screen.getByRole("button", { name: `${LONG}, No date` }),
      menu: screen.getByRole("button", { name: `${LONG}: Item actions` }),
    };
  }

  it("lets the title shrink below its own content, at every level", () => {
    const { title } = renderLongRow();
    // The button is the flex level that used to refuse: its automatic minimum
    // size is its min-content width unless min-w-0 says otherwise.
    expect(title).toHaveClass("min-w-0");
    expect(title).toHaveClass("flex-1");
    // …and the span it hands the shrink on to is the one that ellipsises.
    const label = within(title).getByTitle(LONG);
    expect(label).toHaveClass("min-w-0");
    expect(label).toHaveClass("truncate");
  });

  it("keeps the “…” unshrunk, in the same row as the title", () => {
    const { title, menu } = renderLongRow();
    expect(menu).toHaveClass("shrink-0");
    // Same row element — so the width the title gives up is the width the
    // button takes, instead of the row widening to hold both.
    expect(menu.parentElement?.tagName).toBe("LI");
    expect(menu.parentElement).toBe(title.parentElement);
  });
});

/*
 * #3215 — the relations sheet's one-line controls. Its rows of items are rows
 * of a list and keep the height of their own text.
 */
describe("RelationPanel — control heights on a phone (#3215)", () => {
  function renderPanel() {
    render(
      <RelationPanel
        item={ITEMS[1]}
        linked={[{ item: ITEMS[0], linkIds: ["link-1"] }]}
        sharedTagItems={[]}
        sameDayDaily={null}
        candidates={[]}
        onBack={vi.fn()}
        onOpenItem={vi.fn()}
        onRemoveLink={vi.fn()}
        onAddLink={vi.fn()}
        labels={{
          back: "Back to this tag",
          openItem: "Open in its section",
          links: "Links",
          sharedTags: "Shared tags",
          sameDayDaily: "Same day",
          formatSection: (label, count) => `${label} (${count})`,
          sectionEmpty: "Nothing",
          formatRemoveLink: (title) => `Remove ${title}`,
          addLink: "Add a link",
          addLinkDialog: "Link to an item",
          searchPlaceholder: "Search",
          candidates: "Candidates",
          noCandidates: "No candidates",
          roles: LABELS.roles,
        }}
      />,
    );
  }

  it("draws every labelled button and the search field at one height", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
    for (const control of [
      screen.getByRole("button", { name: "Open in its section" }),
      screen.getByRole("button", { name: "Back to this tag" }),
      screen.getByRole("button", { name: "Add a link" }),
      screen.getByRole("textbox", { name: "Search" }),
    ]) {
      expect(control).toHaveClass(...CARD_BTN_TAP.split(" "));
      expect(control).not.toHaveClass("max-md:min-h-11");
    }
  });

  it("draws the remove × as a square and leaves the item row alone", () => {
    renderPanel();
    expect(
      screen.getByRole("button", { name: "Remove Draft the PR" }),
    ).toHaveClass(
      "inline-flex",
      "items-center",
      "justify-center",
      ...ICON_TAP_NARROW.split(" "),
    );
    const row = screen.getByTitle("Draft the PR").closest("button");
    expect(row?.className).not.toMatch(/max-md:/);
  });
});

describe("TagHub narrow — empty and loading (M6 / M7)", () => {
  it("says there is nothing yet, without a filter box", () => {
    renderNarrow({}, true);
    screen.getByText("No tags or items yet.");
    expect(screen.queryByLabelText("Filter tags by name")).toBeNull();
  });

  it("announces the wait while the reads are in flight", () => {
    renderNarrow({ isLoading: true });
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.getAttribute("aria-label")).toBe("Loading tags");
    expect(screen.queryByRole("list", { name: "Tags" })).toBeNull();
  });
});
