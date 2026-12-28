import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup, within, fireEvent } from "@testing-library/react";
import { TagHubItemGroups, type TagHubGroup } from "../src/components";
import { ICON_TAP_NARROW } from "../src/components/styleTokens";
import { TAG_HUB_LABELS as LABELS, formatCount } from "./tagHubLabels";

/*
 * #2498 — on a 390px phone the row's fixed day column, the Done chip and the
 * hidden chevron left a todo's title 37px: three letters.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so the fix is pinned as STRUCTURE:
 * on narrow the day and the Done chip sit in a line under the title, inside
 * the title's own column; on wide they keep the left edge and the right of
 * the title exactly as before. The widths themselves are checked in a real
 * browser.
 */

const GROUPS: TagHubGroup[] = [
  {
    role: "task",
    items: [
      {
        id: "task-done",
        role: "task",
        title: "Ship the release notes for the autumn update",
        status: "DONE",
        dayKey: "2026-08-29",
        time: "09:30",
      },
      { id: "task-undated", role: "task", title: "Someday" },
    ],
  },
  {
    role: "event",
    items: [
      {
        id: "event-rep",
        role: "event",
        title: "Weekly review",
        dayKey: "2026-08-30",
        time: "18:00",
        repeats: true,
      },
    ],
  },
  {
    role: "note",
    items: [
      {
        id: "note-1",
        role: "note",
        title: "Migration notes",
        detail: "What moved where",
        dayKey: "2026-08-27",
        time: "14:05",
      },
    ],
  },
];

function renderRows(
  wide: boolean,
  selection?: { selecting: boolean; checkedIds: ReadonlySet<string> },
) {
  return render(
    <TagHubItemGroups
      groups={GROUPS}
      onOpenItem={vi.fn()}
      formatCount={formatCount}
      wide={wide}
      labels={LABELS}
      onToggleChecked={selection ? vi.fn() : undefined}
      {...selection}
      onItemMenu={wide ? undefined : vi.fn()}
      formatItemMenu={(title) => `${title}: Item actions`}
      onSelectItem={wide ? vi.fn() : undefined}
      formatGoToItem={(label, title) => `${label}: “${title}”`}
      onToggleTodoStatus={vi.fn()}
    />,
  );
}

const row = (id: string): HTMLElement => {
  const el = document.querySelector(`[data-taghub-row="${id}"]`);
  if (!(el instanceof HTMLElement)) throw new Error(`no row ${id}`);
  return el;
};

/** The span holding the title and whatever sits under it. */
const titleColumn = (id: string): HTMLElement => {
  const title = within(row(id)).getByTitle(
    GROUPS.flatMap((g) => g.items).find((i) => i.id === id)!.title,
  );
  const column = title.parentElement;
  if (!column) throw new Error(`no title column on ${id}`);
  return column;
};

beforeEach(() => {
  cleanup();
});

describe("TagHubItemGroups — narrow rows give the title the width (#2498)", () => {
  it("puts the day and time under the title, inside its column", () => {
    renderRows(false);
    for (const id of ["task-done", "task-undated", "note-1"]) {
      const when = row(id).querySelector("[data-taghub-when]");
      if (!when) throw new Error(`no day on ${id}`);
      // Inside the title's column, under the title — not a column of its own.
      expect(titleColumn(id).contains(when)).toBe(true);
      expect(when.closest("[data-taghub-meta]")).not.toBeNull();
      expect(when.className).not.toMatch(/(^| )w-\[/);
      // The title comes first in its column.
      expect(titleColumn(id).firstElementChild?.getAttribute("title")).toBe(
        GROUPS.flatMap((g) => g.items).find((i) => i.id === id)!.title,
      );
    }
    // The same day and time are still there.
    const doneWhen = row("task-done").querySelector("[data-taghub-when]");
    expect(doneWhen?.textContent).toContain("2026-08-29");
    expect(doneWhen?.textContent).toContain("09:30");
    expect(
      row("task-undated").querySelector("[data-taghub-when]")?.textContent,
    ).toBe("No date");
    // A note's excerpt still reads under it.
    expect(within(titleColumn("note-1")).getByText("What moved where")).toBe(
      within(row("note-1")).getByText("What moved where"),
    );
  });

  it("leaves the kind box and the title's repeat glyph to wide (#2601)", () => {
    renderRows(false);
    expect(row("event-rep").querySelector("[data-taghub-kind]")).toBeNull();
    expect(row("event-rep").querySelector("[data-taghub-repeat]")).toBeNull();
    // A phone keeps the repeat beside the time, on the line under the title.
    expect(
      row("event-rep").querySelector("[data-taghub-meta] .lucide-repeat"),
    ).not.toBeNull();
  });

  it("moves the Done chip into that line too", () => {
    renderRows(false);
    const chip = within(row("task-done")).getByText("Done");
    expect(chip.closest("[data-taghub-meta]")).not.toBeNull();
    expect(titleColumn("task-done").contains(chip)).toBe(true);
    expect(within(row("task-undated")).queryByText("Done")).toBeNull();
  });

  it("keeps the 44px row, the “…” button and a visible chevron", () => {
    renderRows(false);
    const r = row("task-done");
    const rowButton = r.querySelector("[data-taghub-when]")?.closest("button");
    expect(rowButton?.className).toContain("min-h-11");
    const menu = within(r).getByRole("button", {
      name: "Ship the release notes for the autumn update: Item actions",
    });
    expect(menu).toHaveClass(...ICON_TAP_NARROW.split(" "));
    expect(menu).not.toHaveClass("size-lumen-tap-touch");
    // A phone has no hover: the chevron is drawn, not hover-revealed.
    const chevron = rowButton?.querySelector("svg.lucide-chevron-right");
    expect(chevron).not.toBeNull();
    expect(chevron?.getAttribute("class")).not.toContain("opacity-0");
    // The row's name still carries the day, the time and Done.
    expect(rowButton?.getAttribute("aria-label")).toBe(
      "Ship the release notes for the autumn update, 2026-08-29, 09:30, Done",
    );
  });
});

describe("TagHubItemGroups — room under the narrow selection bar (#2601)", () => {
  const reserved = (
    wide: boolean,
    selecting: boolean,
    checkedIds: ReadonlySet<string>,
  ) => {
    const { container, unmount } = renderRows(wide, { selecting, checkedIds });
    const has = container.firstElementChild!.className.includes("pb-26");
    unmount();
    return has;
  };

  it("leaves it only while the bar is up, on narrow", () => {
    // The bar is a card pinned over the list, so without the room the last
    // rows could never be scrolled out from under it.
    expect(reserved(false, true, new Set(["note-1"]))).toBe(true);
    expect(reserved(false, true, new Set())).toBe(false);
    expect(reserved(false, false, new Set(["note-1"]))).toBe(false);
    // Wide stacks the bar in the tag rail, over nothing.
    expect(reserved(true, true, new Set(["note-1"]))).toBe(false);
  });
});

describe("TagHubItemGroups — wide rows keep their own left edge (#2498)", () => {
  it("keeps the fixed day column at the left edge", () => {
    renderRows(true);
    for (const id of ["task-done", "task-undated", "note-1"]) {
      const when = row(id).querySelector("[data-taghub-when]");
      if (!when) throw new Error(`no day on ${id}`);
      expect(when.className).toContain("w-[3.25rem]");
      expect(titleColumn(id).contains(when)).toBe(false);
    }
    expect(document.querySelector("[data-taghub-meta]")).toBeNull();
  });

  it("stands the kind box between the day column and the title (#2601)", () => {
    renderRows(true);
    for (const id of ["task-done", "task-undated", "event-rep", "note-1"]) {
      const box = row(id).querySelector("[data-taghub-kind]");
      expect(box?.previousElementSibling?.hasAttribute("data-taghub-when")).toBe(
        true,
      );
      expect(box?.nextElementSibling).toBe(titleColumn(id));
    }
  });

  it("keeps the Done chip right of the title", () => {
    renderRows(true);
    const chip = within(row("task-done")).getByText("Done");
    expect(titleColumn("task-done").contains(chip)).toBe(false);
    expect(chip.parentElement?.tagName).toBe("BUTTON");
  });
});

describe("TagHubItemGroups — the wide row's “Go to …” button (#2999)", () => {
  const goButton = (id: string): HTMLElement => {
    const el = row(id).querySelector("[data-taghub-go]");
    if (!(el instanceof HTMLElement)) throw new Error(`no go button on ${id}`);
    return el;
  };

  it("prints where it goes per kind, and leads its name with those words", () => {
    renderRows(true);
    const cases = [
      ["task-done", "Go to todo"],
      ["event-rep", "Go to event"],
      ["note-1", "Go to note"],
    ] as const;
    for (const [id, words] of cases) {
      const button = goButton(id);
      const title = GROUPS.flatMap((g) => g.items).find((i) => i.id === id)!
        .title;
      expect(button.tagName).toBe("BUTTON");
      expect(button.textContent).toBe(words);
      // The name starts with the printed words, so it survives them hiding.
      expect(button.getAttribute("aria-label")).toBe(`${words}: “${title}”`);
      expect(button.getAttribute("title")).toBe(`${words}: “${title}”`);
      expect(button.querySelector("svg.lucide-arrow-right")).not.toBeNull();
      // The bare chevron is gone from the wide row.
      expect(row(id).querySelector("svg.lucide-chevron-right")).toBeNull();
    }
  });

  it("drops the words, never the arrow, in a cramped frame", () => {
    // jsdom evaluates no container query, so the rule is pinned as the class
    // on the words alone; the frame it measures is the group's @container.
    renderRows(true);
    const button = goButton("note-1");
    const words = button.querySelector("[data-taghub-go-text]");
    expect(words?.textContent).toBe("Go to note");
    expect(words?.getAttribute("class")).toContain("@max-[21rem]:hidden");
    const arrow = button.querySelector("svg.lucide-arrow-right");
    expect(arrow?.getAttribute("class") ?? "").not.toContain("hidden");
    expect(button.closest("section")?.className).toContain("@container");
  });

  it("opens the item, as the chevron did, and never selects it", () => {
    const onOpenItem = vi.fn();
    const onSelectItem = vi.fn();
    render(
      <TagHubItemGroups
        groups={[
          {
            role: "daily",
            items: [{ id: "daily-2026-08-29", role: "daily", title: "Aug 29" }],
          },
        ]}
        onOpenItem={onOpenItem}
        formatCount={formatCount}
        wide
        labels={LABELS}
        onSelectItem={onSelectItem}
      />,
    );
    // Without a formatter the name still leads with the words.
    const button = within(row("daily-2026-08-29")).getByRole("button", {
      name: "Go to daily: Aug 29",
    });
    expect(button.textContent).toBe("Go to daily");
    fireEvent.click(button);
    expect(onOpenItem).toHaveBeenCalledTimes(1);
    expect(onOpenItem.mock.calls[0]![0]).toMatchObject({
      id: "daily-2026-08-29",
    });
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it("is not drawn on narrow, which keeps its own chevron", () => {
    renderRows(false);
    expect(document.querySelector("[data-taghub-go]")).toBeNull();
  });
});
