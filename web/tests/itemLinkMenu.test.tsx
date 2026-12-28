import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from "vitest";
import { render, screen } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Link2 } from "lucide-react";
import { createItemLinkNode } from "../src/notes/itemLinkNode";
import {
  createItemLinkSuggestion,
  type ItemLinkSuggestionDeps,
} from "../src/notes/itemLinkSuggestion";
import { CARD_BTN_TAP, i18n } from "@life-editor/shared";
import {
  ItemLinkMenu,
  ItemLinkSearchMenu,
  type ItemLinkMenuItem,
} from "../src/notes/ItemLinkMenu";

/*
 * The "[[" menu, from two sides (#471 — mobile notes went fully editable, which
 * put this picker on a touch screen for the first time).
 *
 * 1. WHEN the candidate pool is fetched. #430 made it lazy: nothing is read
 *    until the menu actually opens, because the old version re-read notes +
 *    dailies + todos on every sync bump — i.e. after every typing pause, for as
 *    long as a note was open. Handing the loader to a second surface (the mobile
 *    sheet) must not quietly undo that, so these drive a real editor and assert
 *    on the loader.
 * 2. HOW a row is chosen. A tap arrives as `mousedown`, not `click` — and it has
 *    to be mousedown rather than pointerdown, or dragging to scroll the list
 *    would insert whatever row the finger started on.
 */

const LABELS = {
  empty: "No matches",
  create: (q: string) => `Create "${q}"`,
  roleNote: "Note",
  roleDaily: "Daily",
  roleTodo: "Todo",
  search: "Search",
};

/*
 * The loader carries its real signature (#711). A bare `vi.fn()` types as
 * vitest's untyped Mock, which the `loadTargets` prop rejects — and typing it
 * here is what makes `toHaveBeenCalledWith({ allowStale })` below check the
 * argument shape rather than take any object at all.
 */
type LoadTargets = ItemLinkSuggestionDeps["loadTargets"];

function makeEditor(loadTargets: LoadTargets) {
  return new Editor({
    element: document.createElement("div"),
    extensions: [
      StarterKit,
      createItemLinkNode({ getOnNavigate: () => undefined }),
      createItemLinkSuggestion({
        loadTargets,
        labels: LABELS,
        getOnResolvedInserted: () => undefined,
        getCreateNote: () => undefined,
      }),
    ],
    content: "<p></p>",
  });
}

let editor: Editor | null = null;

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe('"[[" candidate pool stays lazy (#430)', () => {
  it("fetches nothing while the editor is merely open", () => {
    const loadTargets = vi.fn<LoadTargets>().mockResolvedValue([]);
    editor = makeEditor(loadTargets);
    expect(loadTargets).not.toHaveBeenCalled();
  });

  it("fetches nothing while prose is being typed", async () => {
    const loadTargets = vi.fn<LoadTargets>().mockResolvedValue([]);
    editor = makeEditor(loadTargets);

    editor.commands.insertContent("a note about the roof repair");
    await Promise.resolve();

    expect(loadTargets).not.toHaveBeenCalled();
  });

  it('fetches when "[[" opens the menu', async () => {
    const loadTargets = vi.fn<LoadTargets>().mockResolvedValue([]);
    editor = makeEditor(loadTargets);

    editor.commands.insertContent("see [[");

    await vi.waitFor(() => expect(loadTargets).toHaveBeenCalled());
    // First open: a fresh pool (allowStale false) so a note created elsewhere
    // shows up. Every call after the menu is up may serve the cache — typing the
    // query writes to the doc, which bumps the sync version, which would
    // otherwise re-fetch under the user's fingers.
    expect(loadTargets).toHaveBeenCalledWith({ allowStale: false });

    // The session opens one await after items() resolves, and "allowStale" is
    // what that session flips — so wait for the popup, not just the fetch.
    await vi.waitFor(() =>
      expect(document.querySelector("[data-suggestion-menu]")).not.toBeNull(),
    );
    loadTargets.mockClear();
    editor.commands.insertContent("ro");
    await vi.waitFor(() => expect(loadTargets).toHaveBeenCalled());
    expect(loadTargets).toHaveBeenCalledWith({ allowStale: true });
  });

  it("does not re-fetch for a bracket typed as prose", async () => {
    const loadTargets = vi.fn<LoadTargets>().mockResolvedValue([]);
    editor = makeEditor(loadTargets);

    editor.commands.insertContent("cost [1] was high");
    await Promise.resolve();

    expect(loadTargets).not.toHaveBeenCalled();
  });
});

describe("ItemLinkMenu row selection", () => {
  function row(id: string, title: string): ItemLinkMenuItem {
    return { id, title, kind: "candidate", Icon: Link2, command: vi.fn() };
  }

  it("commits on mousedown — the event a tap produces — without stealing focus", () => {
    const items = [row("note-1", "Roof repair"), row("note-2", "Groceries")];
    const command = vi.fn();
    render(
      <ItemLinkMenu items={items} command={command} emptyLabel="No matches" />,
    );

    const target = screen.getByText("Groceries");
    const event = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    target.dispatchEvent(event);

    expect(command).toHaveBeenCalledExactlyOnceWith(items[1]);
    // preventDefault is what keeps the caret in the document: the insert needs
    // the editor selection the row was opened from.
    expect(event.defaultPrevented).toBe(true);
  });

  it("gives every row a 44px touch target below the breakpoint", () => {
    render(
      <ItemLinkMenu
        items={[row("note-1", "Roof repair")]}
        command={vi.fn()}
        emptyLabel="No matches"
      />,
    );
    const option = screen.getByRole("option");
    expect(option.className).toContain("max-md:min-h-11");
  });

  it("takes the placer's cap so the list scrolls instead of running off-screen", () => {
    render(
      <ItemLinkMenu
        items={[row("note-1", "Roof repair")]}
        command={vi.fn()}
        emptyLabel="No matches"
        maxHeight={174}
      />,
    );
    expect(screen.getByRole("listbox").style.maxHeight).toBe("174px");
  });
});

/*
 * #1518 — the menu is now capped to the screen, so a row that used to widen it
 * has to fit inside it instead. Which half of a row survives the squeeze is a
 * per-KIND decision, and that is what these pin.
 */
describe("ItemLinkMenu — long rows inside a capped menu (#1518)", () => {
  function makeItem(
    id: string,
    title: string,
    kind: ItemLinkMenuItem["kind"],
  ): ItemLinkMenuItem {
    return { id, title, kind, Icon: Link2, command: vi.fn() };
  }

  const LONG = "「PWV1409-schedule-2」のノートを作成してリンク";

  it("wraps an action row rather than cutting the verb off it", () => {
    render(
      <ItemLinkMenu
        items={[makeItem("create", LONG, "create")]}
        command={vi.fn()}
        emptyLabel="No matches"
      />,
    );
    // An action row says what it DOES at its end, so an ellipsis would leave a
    // row that names a note and no longer says what pressing it will do.
    const label = screen.getByText(LONG);
    expect(label.className).toContain("break-words");
    expect(label.className).not.toContain("truncate");
  });

  it("still gives a candidate one line and an ellipsis", () => {
    render(
      <ItemLinkMenu
        items={[
          makeItem("note-1", "A very long note title indeed", "candidate"),
        ]}
        command={vi.fn()}
        emptyLabel="No matches"
      />,
    );
    // A note is named at its START — one line identifies it, and a list of
    // wrapped titles would be a wall rather than a picker.
    const label = screen.getByText("A very long note title indeed");
    expect(label.className).toContain("truncate");
  });
});

/*
 * #2586 — the "[[" menu opens with a grey「リンク」heading, on an empty
 * result as well. The search form under the floating bar's link button
 * (#2288) has its own field saying what the list is, so it goes without.
 */
describe("ItemLinkMenu heading (#2586)", () => {
  let before = "";
  beforeAll(async () => {
    before = i18n.language;
    await i18n.changeLanguage("ja");
  });
  afterAll(async () => {
    await i18n.changeLanguage(before);
  });

  function row(id: string, title: string): ItemLinkMenuItem {
    return { id, title, kind: "candidate", Icon: Link2, command: vi.fn() };
  }

  function heading(): HTMLElement | null {
    return document.querySelector<HTMLElement>("[data-item-link-heading]");
  }

  it("titles the list「リンク」and names the listbox with it", () => {
    render(
      <ItemLinkMenu
        items={[row("note-1", "Roof repair")]}
        command={vi.fn()}
        emptyLabel="No matches"
      />,
    );
    expect(heading()?.textContent).toContain("リンク");
    // Inside the listbox the heading is hidden (a listbox owns only options);
    // the listbox's own name carries the word instead.
    expect(heading()?.getAttribute("aria-hidden")).toBe("true");
    screen.getByRole("listbox", { name: "リンク" });
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });

  it("keeps the heading when nothing matches", () => {
    render(
      <ItemLinkMenu items={[]} command={vi.fn()} emptyLabel="No matches" />,
    );
    expect(heading()?.textContent).toContain("リンク");
    screen.getByText("No matches");
  });

  it("stands the search field at the phone's control height, not its rows (#3215)", () => {
    render(
      <ItemLinkSearchMenu
        itemsFor={() => [row("note-1", "Roof repair")]}
        command={vi.fn()}
        onClose={vi.fn()}
        emptyLabel="No matches"
        searchLabel="Search"
      />,
    );
    const field = screen.getByRole("searchbox", { name: "Search" });
    expect([...field.classList]).toEqual(
      expect.arrayContaining(["py-1.5", ...CARD_BTN_TAP.split(" ")]),
    );
    expect(field.classList.contains("max-md:min-h-11")).toBe(false);
    expect(
      screen.getByRole("option").classList.contains("max-md:min-h-11"),
    ).toBe(true);
  });

  it("leaves the heading out of the search form under the floating bar", () => {
    render(
      <ItemLinkSearchMenu
        itemsFor={() => [row("note-1", "Roof repair")]}
        command={vi.fn()}
        onClose={vi.fn()}
        emptyLabel="No matches"
        searchLabel="Search"
      />,
    );
    expect(heading()).toBeNull();
  });

  it("draws the row icon bare, with the hover fill as the highlight", () => {
    render(
      <ItemLinkMenu
        items={[row("note-1", "Roof repair"), row("note-2", "Groceries")]}
        command={vi.fn()}
        emptyLabel="No matches"
      />,
    );
    const options = screen.getAllByRole("option");
    expect(options[0]!.classList.contains("bg-lumen-hover")).toBe(true);
    expect(options[1]!.classList.contains("bg-lumen-hover")).toBe(false);
    // No bordered tile around the icon any more: the svg is the row's child.
    const icon = options[0]!.querySelector("svg");
    expect(icon?.parentElement).toBe(options[0]);
  });
});
