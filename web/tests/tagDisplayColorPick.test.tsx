import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { Mock } from "vitest";
import {
  ICON_TAP_NARROW,
  WikiTagsUnifiedProvider,
  type DataService,
  type WikiTagAssignmentUnified,
} from "@life-editor/shared";
import { stubDataService, createBumpableSync } from "./helpers";
import { TagPicker } from "../src/wikitag/TagPicker";
import { TagColorEditButton } from "../src/wikitag/TagColorControls";

/*
 * #1580 — which of an item's tags lends it its colour on the calendar.
 *
 * The rule has two halves and only one of them is stored. The DEFAULT — the
 * tag that was put on first — is derived from the data (pickDisplayAssignment,
 * pinned in shared/tests/scheduleTagColor.test.ts); the OVERRIDE is a row in
 * `wiki_tag_assignments`. This file covers the seam between them, which is the
 * part a user actually operates:
 *
 *   - an item nobody has picked for still shows a checked radio, because the
 *     Schedule is already drawing it in that tag's colour. A control that
 *     showed nothing checked would be accurate about the stored value and
 *     wrong about the screen.
 *   - picking another one writes, and writes the TAG id — the hook resolves
 *     the assignment row itself, off the cache it is already rendering from.
 *
 * #3013 moved the choice onto the tag chips (<TagPicker colorChoice>), which
 * is what the todo detail mounts: there the pick writes on the spot. The event
 * editor stages it instead — eventEditorTagDraft.test.tsx covers that side.
 *
 * The real `useWikiTagsUnifiedAPI` is mounted (via its Provider) rather than
 * stubbed, because "which DataService call does this click make" is the
 * question, and a stubbed context would answer it by construction.
 *
 * No jest-dom in web/: presence comes from getBy* throwing, absence from
 * queryBy* being null.
 */

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) =>
        opts ? `${key}|${Object.values(opts).join(",")}` : key,
    }),
  };
});

const ITEM = "task-1";

interface TestTag {
  id: string;
  name: string;
  color: string | null;
  icon: null;
}

const TAGS: TestTag[] = [
  { id: "tag-work", name: "Work", color: "#1e3a8a", icon: null },
  { id: "tag-home", name: "Home", color: "#fde68a", icon: null },
];

/** Work was added first; Home a month later. Neither is an explicit pick. */
const ASSIGNMENTS: Partial<WikiTagAssignmentUnified>[] = [
  {
    id: "assign-home",
    tagId: "tag-home",
    itemId: ITEM,
    createdAt: "2026-02-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    isDisplayColor: false,
    isDeleted: false,
  },
  {
    id: "assign-work",
    tagId: "tag-work",
    itemId: ITEM,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    isDisplayColor: false,
    isDeleted: false,
  },
];

const { wrapper: SyncWrapper } = createBumpableSync();

function makeHarness(
  assignments: Partial<WikiTagAssignmentUnified>[] = ASSIGNMENTS,
  tags: readonly TestTag[] = TAGS,
) {
  const fns: Record<string, Mock> = {
    listAllWikiTagsUnified: vi.fn(async () => tags.map((t) => ({ ...t }))),
    listAllTagAssignments: vi.fn(async () =>
      assignments.map((a) => ({ ...a })),
    ),
    listAllTagConnections: vi.fn(async () => []),
    setDisplayColorTag: vi.fn(async () => undefined),
    unassignTagFromItem: vi.fn(async () => undefined),
    updateWikiTagUnified: vi.fn(async () => ({ ...TAGS[0] })),
  };
  return { ds: stubDataService(fns) as DataService, fns };
}

async function renderChips(
  assignments: Partial<WikiTagAssignmentUnified>[] = ASSIGNMENTS,
  colorChoice = true,
) {
  const h = makeHarness(assignments);
  const utils = render(
    <SyncWrapper>
      <WikiTagsUnifiedProvider dataService={h.ds}>
        <TagPicker itemId={ITEM} colorChoice={colorChoice} />
      </WikiTagsUnifiedProvider>
    </SyncWrapper>,
  );
  // The chips draw once the bulk load lands.
  await waitFor(() => {
    expect(h.fns.listAllTagAssignments).toHaveBeenCalled();
    expect(screen.queryByText("…")).toBeNull();
  });
  if (assignments.length > 0) await screen.findByText(TAGS[0].name);
  return { ...h, ...utils };
}

/** The chip's colour button whose accessible name names `tagName`. */
const radioFor = (tagName: string) =>
  screen.getByRole("radio", {
    name: `itemActions.displayColorPick|${tagName}`,
  });

const isChecked = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";

describe("#1580 — picking which tag colours an item", () => {
  it("checks the earliest-added tag when nobody has picked", async () => {
    await renderChips();
    // Work was added in January, Home in February — and the list arrives
    // Home-first, so an implementation that took the first row would fail.
    expect(isChecked(radioFor("Work"))).toBe(true);
    expect(isChecked(radioFor("Home"))).toBe(false);
  });

  it("checks the explicit pick instead, when there is one", async () => {
    await renderChips(
      ASSIGNMENTS.map((a) =>
        a.id === "assign-home" ? { ...a, isDisplayColor: true } : a,
      ),
    );
    expect(isChecked(radioFor("Home"))).toBe(true);
    expect(isChecked(radioFor("Work"))).toBe(false);
  });

  it("writes the choice on the spot, as the ITEM and its row (#3013 todo detail)", async () => {
    const { fns } = await renderChips();
    fireEvent.click(radioFor("Home"));
    await waitFor(() => {
      expect(fns.setDisplayColorTag).toHaveBeenCalledTimes(1);
    });
    // The hook resolves the tag id to its assignment row: the write is a swap
    // guarded by a partial UNIQUE on the item, so the service needs both.
    expect(fns.setDisplayColorTag).toHaveBeenCalledWith(ITEM, "assign-home");
  });

  it("moves the check without waiting for a reload", async () => {
    await renderChips();
    fireEvent.click(radioFor("Home"));
    await waitFor(() => {
      expect(isChecked(radioFor("Home"))).toBe(true);
    });
    // The old mark has to come off in the same pass.
    expect(isChecked(radioFor("Work"))).toBe(false);
  });

  it("does not touch the tag's own colour when the choice moves", async () => {
    // The colour belongs to the TAG; this control only says which tag speaks.
    const { fns } = await renderChips();
    fireEvent.click(radioFor("Home"));
    await waitFor(() => {
      expect(fns.setDisplayColorTag).toHaveBeenCalled();
    });
    expect(fns.updateWikiTagUnified).not.toHaveBeenCalled();
  });
});

describe("#3013 — the chips are the colour choice", () => {
  it("groups two or more chips as one radiogroup, each with its own X", async () => {
    await renderChips();
    const group = screen.getByRole("radiogroup", {
      name: "itemActions.displayColorLegend",
    });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(2);
    // The X is a separate button, not part of the radio.
    for (const name of ["Work", "Home"]) {
      const remove = screen.getByRole("button", {
        name: `materials.tags.pickerRemove|${name}`,
      });
      expect(radioFor(name).contains(remove)).toBe(false);
    }
  });

  // #3215: a chip is one line high on a phone, so a long name is cut at the
  // row. The tag list is a child of the same row and keeps its own width.
  it("caps the chips, and only the chips, at the row on a phone", async () => {
    await renderChips();
    const group = screen.getByRole("radiogroup");
    expect(group.className).toContain("max-md:[&>span]:max-w-full");
    for (const chip of group.children) expect(chip.tagName).toBe("SPAN");
    const row = group.parentElement!;
    expect(row.className).toContain("max-md:max-w-full");
    expect(row.className).toContain("max-md:[&>span]:max-w-full");
    fireEvent.click(
      screen.getByRole("button", { name: "materials.tags.pickerAdd" }),
    );
    const list = screen.getByRole("dialog");
    expect(list.parentElement).toBe(row);
    expect(list.tagName).not.toBe("SPAN");
  });

  it("removing a tag does not count as choosing it", async () => {
    const { fns } = await renderChips();
    fireEvent.click(
      screen.getByRole("button", { name: "materials.tags.pickerRemove|Home" }),
    );
    expect(fns.setDisplayColorTag).not.toHaveBeenCalled();
  });

  it("marks the chosen chip with its tag colour", async () => {
    const { container } = await renderChips();
    const chosen = container.querySelector(
      '[data-tag-choice="checked"]',
    ) as HTMLElement;
    expect(chosen.textContent).toContain("Work");
    // jsdom normalises the inline colour to rgb().
    expect(chosen.style.borderColor).toBe("rgb(30, 58, 138)");
  });

  it("draws one tag's colour square and no radio", async () => {
    const { container } = await renderChips([ASSIGNMENTS[1]]);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    const square = container.querySelector("[data-tag-swatch]") as HTMLElement;
    expect(square.style.backgroundColor).toBe("rgb(30, 58, 138)");
  });

  it("says nothing about colour when there are no tags", async () => {
    const { container } = await renderChips([]);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(container.querySelector("[data-tag-swatch]")).toBeNull();
    expect(container.textContent ?? "").not.toMatch(/displayColor/);
  });

  it("leaves the chips as they were for a host that does not opt in", async () => {
    const { container } = await renderChips(ASSIGNMENTS, false);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(container.querySelector("[data-tag-swatch]")).toBeNull();
    expect(container.querySelector("[data-tag-choice]")).toBeNull();
    // The glyph stays.
    expect(container.querySelectorAll("svg.lucide-tag").length).toBe(2);
  });

  it("draws none of the sentences the old colour block had", async () => {
    const { container } = await renderChips();
    for (const key of [
      "displayColorFrom",
      "displayColorByTag",
      "displayColorDefaultHint",
      "displayColorNone",
    ]) {
      expect(container.textContent ?? "").not.toContain(key);
    }
  });
});

/*
 * #3013 — the colour chips keep the keys of the native radios they replaced:
 * one tab stop for the group, the arrows move to a neighbour and choose it,
 * wrapping at the ends. Each X stays a tab stop of its own. A staged host
 * drives most of these, so a choice shows at once; the last one runs on the
 * spot-writing path the todo detail uses.
 */
describe("#3013 — the colour chips' arrow keys", () => {
  const GYM: TestTag = { id: "tag-gym", name: "Gym", color: null, icon: null };
  const THREE = ["tag-work", "tag-home", "tag-gym"];

  function StagedChips({
    initial,
    onColorChange,
  }: {
    initial: string | null;
    onColorChange: (tagId: string) => void;
  }) {
    const [color, setColor] = useState<string | null>(initial);
    return (
      <TagPicker
        itemId={ITEM}
        colorChoice
        staged={{
          tagIds: THREE,
          onChange: vi.fn(),
          colorTagId: color,
          onColorChange: (tagId) => {
            onColorChange(tagId);
            setColor(tagId);
          },
        }}
      />
    );
  }

  async function renderStaged(initial: string | null) {
    const h = makeHarness([], [...TAGS, GYM]);
    const onColorChange = vi.fn();
    render(
      <SyncWrapper>
        <WikiTagsUnifiedProvider dataService={h.ds}>
          <StagedChips initial={initial} onColorChange={onColorChange} />
        </WikiTagsUnifiedProvider>
      </SyncWrapper>,
    );
    await screen.findByRole("radiogroup");
    await screen.findByText("Gym");
    return { ...h, onColorChange };
  }

  const radios = () => screen.getAllByRole("radio");
  const names = () => radios().map((r) => r.textContent ?? "");
  const tabIndexes = () => radios().map((r) => r.getAttribute("tabindex"));

  it("puts only the chosen radio in the Tab order, and every X", async () => {
    await renderStaged("tag-home");
    expect(names()).toEqual(["Work", "Home", "Gym"]);
    expect(tabIndexes()).toEqual(["-1", "0", "-1"]);
    for (const name of ["Work", "Home", "Gym"]) {
      const remove = screen.getByRole("button", {
        name: `materials.tags.pickerRemove|${name}`,
      });
      expect(remove.getAttribute("tabindex")).toBeNull();
    }
  });

  it("puts the first radio in the Tab order while none is chosen", async () => {
    await renderStaged(null);
    expect(tabIndexes()).toEqual(["0", "-1", "-1"]);
  });

  it("moves and chooses with → and ↓, and back with ← and ↑", async () => {
    const { onColorChange, fns } = await renderStaged("tag-work");
    act(() => {
      fireEvent.keyDown(radios()[0], { key: "ArrowRight" });
    });
    expect(onColorChange).toHaveBeenLastCalledWith("tag-home");
    expect(document.activeElement).toBe(radios()[1]);
    expect(isChecked(radios()[1])).toBe(true);
    expect(tabIndexes()).toEqual(["-1", "0", "-1"]);

    act(() => {
      fireEvent.keyDown(radios()[1], { key: "ArrowDown" });
    });
    expect(onColorChange).toHaveBeenLastCalledWith("tag-gym");
    expect(document.activeElement).toBe(radios()[2]);

    act(() => {
      fireEvent.keyDown(radios()[2], { key: "ArrowLeft" });
    });
    expect(onColorChange).toHaveBeenLastCalledWith("tag-home");
    expect(document.activeElement).toBe(radios()[1]);

    act(() => {
      fireEvent.keyDown(radios()[1], { key: "ArrowUp" });
    });
    expect(onColorChange).toHaveBeenLastCalledWith("tag-work");
    expect(document.activeElement).toBe(radios()[0]);
    // Staged: the arrows choose into the draft, nothing is written.
    expect(fns.setDisplayColorTag).not.toHaveBeenCalled();
  });

  it("wraps around at both ends", async () => {
    const { onColorChange } = await renderStaged("tag-work");
    act(() => {
      fireEvent.keyDown(radios()[0], { key: "ArrowLeft" });
    });
    expect(onColorChange).toHaveBeenLastCalledWith("tag-gym");
    expect(document.activeElement).toBe(radios()[2]);

    act(() => {
      fireEvent.keyDown(radios()[2], { key: "ArrowRight" });
    });
    expect(onColorChange).toHaveBeenLastCalledWith("tag-work");
    expect(document.activeElement).toBe(radios()[0]);
  });

  it("leaves other keys, and arrows with a modifier, alone", async () => {
    const { onColorChange } = await renderStaged("tag-work");
    act(() => {
      fireEvent.keyDown(radios()[0], { key: "Tab" });
      fireEvent.keyDown(radios()[0], { key: "ArrowRight", altKey: true });
    });
    expect(onColorChange).not.toHaveBeenCalled();
  });

  it("writes on the spot in a host that does not stage (the todo detail)", async () => {
    const { fns } = await renderChips();
    const work = radioFor("Work");
    expect(work.getAttribute("tabindex")).toBe("0");
    // Two radios: the neighbour either way is Home.
    fireEvent.keyDown(work, { key: "ArrowRight" });
    expect(document.activeElement).toBe(radioFor("Home"));
    await waitFor(() => {
      expect(fns.setDisplayColorTag).toHaveBeenCalledExactlyOnceWith(
        ITEM,
        "assign-home",
      );
    });
    await waitFor(() => {
      expect(isChecked(radioFor("Home"))).toBe(true);
    });
    expect(radioFor("Home").getAttribute("tabindex")).toBe("0");
    expect(radioFor("Work").getAttribute("tabindex")).toBe("-1");
  });

  it("writes a held arrow's choices one at a time, and only the newest waiting one", async () => {
    // The write is two statements; overlapping ones interleave and the later
    // is refused by the one-mark-per-item constraint, leaving an earlier chip.
    const { fns } = await renderChips();
    const pending: { resolve: () => void; reject: (e: Error) => void }[] = [];
    fns.setDisplayColorTag.mockImplementation(
      () =>
        new Promise<void>((resolve, reject) => {
          pending.push({ resolve, reject });
        }),
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    fireEvent.keyDown(radioFor("Work"), { key: "ArrowRight" }); // Home: written
    await waitFor(() => {
      expect(fns.setDisplayColorTag).toHaveBeenCalledTimes(1);
    });
    fireEvent.keyDown(radioFor("Home"), { key: "ArrowRight" }); // Work: waits
    fireEvent.keyDown(radioFor("Work"), { key: "ArrowRight" }); // Home: replaces it
    fireEvent.keyDown(radioFor("Home"), { key: "ArrowRight" }); // Work: replaces it
    expect(fns.setDisplayColorTag).toHaveBeenCalledTimes(1);
    expect(fns.setDisplayColorTag).toHaveBeenLastCalledWith(ITEM, "assign-home");

    // A write that fails does not strand the choice waiting behind it.
    await act(async () => {
      pending[0].reject(new Error("offline"));
    });
    await waitFor(() => {
      expect(fns.setDisplayColorTag).toHaveBeenCalledTimes(2);
    });
    expect(fns.setDisplayColorTag).toHaveBeenLastCalledWith(ITEM, "assign-work");

    await act(async () => {
      pending[1].resolve();
    });
    expect(fns.setDisplayColorTag).toHaveBeenCalledTimes(2);

    // The queue is free again for the next press.
    fireEvent.keyDown(radioFor("Work"), { key: "ArrowRight" });
    await waitFor(() => {
      expect(fns.setDisplayColorTag).toHaveBeenCalledTimes(3);
    });
    await act(async () => {
      pending[2].resolve();
    });
    logged.mockRestore();
  });
});

/*
 * #2407 / #3013 — 「タグの色を変える」, now an icon button. A way to the tag's
 * own colour on Connect, not a picker.
 */
describe("#3013 — the icon button to the tag's colour", () => {
  it("is an icon with a spoken name and a tooltip, and opens the tag", () => {
    const onOpenTag = vi.fn();
    render(<TagColorEditButton tagId="tag-home" onOpenTag={onOpenTag} />);
    const button = screen.getByRole("button", {
      name: "itemActions.displayColorEditTag",
    });
    expect(button.getAttribute("title")).toBe("itemActions.displayColorEditTag");
    expect(button.textContent).toBe("");
    expect(button.querySelector("svg.lucide-palette")).not.toBeNull();
    fireEvent.click(button);
    expect(onOpenTag).toHaveBeenCalledWith("tag-home");
  });

  it("is 1.75rem wide, and the phone's icon-only square below the breakpoint", () => {
    render(<TagColorEditButton tagId="tag-home" onOpenTag={vi.fn()} />);
    const cls = screen.getByRole("button").className.split(" ");
    expect(cls).toContain("size-7");
    expect(cls).toEqual(expect.arrayContaining(ICON_TAP_NARROW.split(" ")));
    expect(cls).not.toContain("max-md:size-11");
  });
});
