import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  DailyEntriesPanel,
  LockedBodyGate,
  NoteConflictBanner,
  NoteDetailPanel,
  SidebarListControls,
  StatusFilterChips,
  TemplateApplyPanel,
  TemplateEditPanel,
  TemplateListPanel,
  TemplateSavedPanel,
} from "../src/components";
import {
  CARD_BTN_TAP,
  FRAMED_FIELD_NARROW,
  ICON_TAP_NARROW,
  WRAP_BTN_TAP,
} from "../src/components/styleTokens";

/*
 * #1560 — the phone size of the MATERIALS controls that #1512 still listed
 * after PR #1556 took the shared chrome. Rows of a list keep a 44px floor;
 * since #3215 every one-line control stands at one smaller height. This file is
 * the shared half; the web-side targets (the drawer's note rows, the tag-filter
 * chips) live in `web/tests/materialsTapTargets.test.tsx` and
 * `web/tests/notesView.test.tsx`.
 *
 * The audit read `getBoundingClientRect()` at 390px width; jsdom has no layout
 * (CLAUDE.md §7.1), so nothing here can re-measure that. Every assertion pins
 * the CLASS CONTRACT that produces the size instead — the same shape as
 * sharedTapTargets.test.tsx, which explains the reasoning at length.
 *
 * `max-md:` throughout and never a bare size: ONE panel draws both the
 * Desktop sidebar and the narrow column, so an unconditional one would change
 * the panel under a mouse too.
 */

/** The phone's size is there, and no older one is left to outrank it. */
function expectTap(el: Element, tap: string): void {
  expect(el).toHaveClass(...tap.split(" "));
  expect(el.className).not.toMatch(
    /max-md:(min-h|min-w|h|w|size)-(11|lumen-tap-touch)\b/,
  );
}

const LABELS = {
  titleLabel: "Note title",
  pinLabel: "Unpin note",
  unpinLabel: "Pin note",
  deleteLabel: "Delete note",
  moreActionsLabel: "More actions",
  registerTemplateLabel: "Save as template",
  applyTemplateLabel: "Apply a template",
};

/**
 * The panel with its kebab open. Both template entries are wired, so the menu
 * is at its longest — the two conditional rows are exactly the ones a floor
 * applied by hand can be forgotten on.
 */
function openMenu(): HTMLElement[] {
  render(
    <NoteDetailPanel
      noteId="note-a"
      title="Tap targets"
      isPinned={false}
      onTitleCommit={() => {}}
      onTogglePin={() => {}}
      onDelete={() => {}}
      onRegisterTemplate={() => {}}
      onApplyTemplate={() => {}}
      {...LABELS}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  return screen.getAllByRole("menuitem");
}

describe("#1560 — the note kebab's rows keep a 44px floor", () => {
  it("floors every row on narrow, the two conditional ones included", () => {
    const items = openMenu();
    // pin / save-as-template / apply-template / delete.
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item).toHaveClass("max-md:min-h-11");
    }
  });

  it("leaves the DESKTOP menu at its mouse size", () => {
    for (const item of openMenu()) {
      // An unprefixed floor would grow the sidebar's menu as well — the panel
      // is one component serving both widths.
      expect(item).not.toHaveClass("min-h-11");
      // And the padding the Desktop row is measured by is untouched: the floor
      // is a min-height, not a taller row (#830 — `cn` is a plain string join,
      // so a second `py-*` would be settled by Tailwind's emit order).
      expect(item).toHaveClass("py-1.5");
    }
  });
});

/*
 * #1840 — the kebab itself, not its rows. 26px draws at 32 under the icon-only
 * floor in tokens.css; the phone's square is `max-md:` only, so the detail
 * header does not change shape on Desktop.
 */
describe("#1840 — the note detail kebab is the phone's icon-only square", () => {
  function kebab(): HTMLElement {
    render(
      <NoteDetailPanel
        noteId="note-a"
        title="Tap targets"
        isPinned={false}
        onTitleCommit={() => {}}
        onTogglePin={() => {}}
        onDelete={() => {}}
        {...LABELS}
      />,
    );
    return screen.getByRole("button", { name: "More actions" });
  }

  it("squares the trigger on narrow", () => {
    expectTap(kebab(), ICON_TAP_NARROW);
  });

  it("keeps the Desktop box at its mouse size", () => {
    expect(kebab()).toHaveClass("h-[26px]", "w-[26px]");
  });
});

/*
 * #1975 — the sort row of the narrow Notes drawer (and the Daily list, which
 * mounts the same component). #1840 floored the rows and the bin; these two
 * were still 36 at 390px wide. Since #2577 the two are one button that opens
 * a chip panel; on narrow the button is the icon-only square, at the height
 * the chips and the search field beside it have (#3215).
 */
describe("#1975 — the sidebar sort controls on a phone", () => {
  function controls(): {
    trigger: HTMLElement;
    chips: HTMLElement[];
    search: HTMLElement;
  } {
    render(
      <SidebarListControls
        modes={[
          { id: "updated", label: "Updated" },
          { id: "created", label: "Created" },
        ]}
        activeModeId="updated"
        onModeChange={() => {}}
        sortLabel="Sort"
        modeGroupLabel="Sort by"
        directionGroupLabel="Order"
        directions={[
          { id: "desc", label: "Newest first" },
          { id: "asc", label: "Oldest first" },
        ]}
        direction="desc"
        onDirectionChange={() => {}}
        filter={{
          value: "",
          onChange: () => {},
          placeholder: "Search",
          ariaLabel: "Search entries",
        }}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Sort" });
    fireEvent.click(trigger);
    const panel = screen.getByRole("group", { name: "Sort" });
    return {
      trigger,
      chips: Array.from(panel.querySelectorAll("button")),
      search: screen.getByRole("textbox", { name: "Search entries" }),
    };
  }

  it("draws the button as the icon-only square on narrow", () => {
    const { trigger } = controls();
    expectTap(trigger, ICON_TAP_NARROW);
    expect(trigger).toHaveClass("items-center", "max-md:justify-center");
  });

  it("stands every chip and the search field at the same height", () => {
    const { chips, search } = controls();
    expect(chips).toHaveLength(4);
    for (const chip of chips) expectTap(chip, CARD_BTN_TAP);
    expectTap(search.parentElement as HTMLElement, CARD_BTN_TAP);
    expectTap(search, FRAMED_FIELD_NARROW);
  });

  it("keeps the Desktop button and chips at their mouse height", () => {
    const { trigger, chips } = controls();
    expect(trigger).toHaveClass("h-8");
    for (const button of [trigger, ...chips]) {
      expect(button.classList.contains("min-h-11")).toBe(false);
    }
  });
});

describe("#3215 — the rest of the materials panels at the phone's one height", () => {
  it("sizes the Daily list's actions and month arrows, not its days", () => {
    render(
      <DailyEntriesPanel
        calendar={{
          selectedDate: "2026-07-05",
          today: "2026-07-06",
          markedDates: new Set(),
          onSelectDate: () => {},
          weekdayLabels: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
          formatMonthLabel: (year, month) => `${year}-${month}`,
          formatDayLabel: (date) => date,
          label: "Calendar",
          prevMonthLabel: "Previous month",
          nextMonthLabel: "Next month",
        }}
        actions={{
          todayLabel: "Today",
          onToday: () => {},
          isToday: false,
          filterLabel: "Search and sort",
          filterActiveLabel: "filters on",
          filterActive: false,
          filterPanel: <p>controls</p>,
        }}
        entries={[]}
        onSelectEntry={() => {}}
        entriesHeading="Entries (0)"
        pinnedLabel="Pinned"
      />,
    );
    for (const name of ["Today", "Search and sort"]) {
      const button = screen.getByRole("button", { name });
      expectTap(button, CARD_BTN_TAP);
      expect(button).toHaveClass("h-8");
    }
    for (const name of ["Previous month", "Next month"]) {
      const arrow = screen.getByRole("button", { name });
      expectTap(arrow, ICON_TAP_NARROW);
      expect(arrow).toHaveClass("size-8", "items-center", "justify-center");
    }
    // A day of a calendar keeps a height of its own.
    expect(screen.getByRole("button", { name: "2026-07-05" })).toHaveClass(
      "max-md:h-11",
    );
  });

  it("sizes the unlock button on a locked note", () => {
    render(
      <LockedBodyGate locked hint="Locked" unlockLabel="Unlock" onUnlock={() => {}}>
        <p>body</p>
      </LockedBodyGate>,
    );
    const unlock = screen.getByRole("button", { name: "Unlock" });
    expectTap(unlock, CARD_BTN_TAP);
    expect(unlock).toHaveClass("py-1.5");
  });

  it("sizes the conflict banner's answers and its difference toggle", () => {
    render(
      <NoteConflictBanner
        hunks={[]}
        labels={{
          message: "Changed elsewhere",
          showDiff: "Show the difference",
          hideDiff: "Hide the difference",
          keepMine: "Keep mine",
          takeTheirs: "Take theirs",
          keepBoth: "Keep both",
          mineHeading: "Mine",
          theirsHeading: "Theirs",
          changedByMine: "Changed here",
          changedByTheirs: "Changed there",
          changedByBoth: "Changed in both",
          changedAlike: "Changed alike",
          emptyBlock: "No text",
          noTextDiff: "Same text",
        }}
        onKeepMine={() => {}}
        onTakeTheirs={() => {}}
        onKeepBoth={() => {}}
      />,
    );
    // <Button> carries its own, for a label that may wrap.
    for (const name of ["Keep mine", "Take theirs", "Keep both"]) {
      expectTap(screen.getByRole("button", { name }), WRAP_BTN_TAP);
    }
    expectTap(
      screen.getByRole("button", { name: "Show the difference" }),
      CARD_BTN_TAP,
    );
  });

  it("sizes both presets of the filter chips", () => {
    render(
      <>
        <StatusFilterChips
          chips={[{ id: "a", label: "Medium" }]}
          value={null}
          onChange={() => {}}
        />
        <StatusFilterChips
          chips={[{ id: "b", label: "Small" }]}
          value={null}
          onChange={() => {}}
          size="sm"
        />
      </>,
    );
    const medium = screen.getByRole("button", { name: "Medium" });
    expectTap(medium, CARD_BTN_TAP);
    expect(medium).toHaveClass("py-1");
    const small = screen.getByRole("button", { name: "Small" });
    expectTap(small, CARD_BTN_TAP);
    expect(small).toHaveClass("py-0.5");
  });

  it("squares the template rows' pencil and bin, and keeps the row", () => {
    render(
      <TemplateListPanel
        templates={[{ id: "tpl-a", title: "Weekly review" }]}
        open
        onToggle={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
        onApply={() => {}}
        labels={{
          heading: "Templates",
          empty: "No templates yet",
          untitled: "(untitled)",
          edit: "Edit",
          delete: "Delete",
          loading: "Loading",
          apply: "Apply",
        }}
      />,
    );
    const edit = screen.getByRole("button", { name: "Edit: Weekly review" });
    expectTap(edit, ICON_TAP_NARROW);
    expectTap(
      screen.getByRole("button", { name: "Delete: Weekly review" }),
      ICON_TAP_NARROW,
    );
    // Two squares meet on a phone, as every pair of icon buttons does.
    expect(edit.parentElement).toHaveClass("gap-2", "max-md:gap-0");
    expect(
      screen.getByRole("button", { name: "Apply: Weekly review" }),
    ).toHaveClass("max-md:min-h-11");
  });

  it("sizes the template dialogs' answers", () => {
    const applyLabels = {
      pickTitle: "Apply a template",
      confirmTitle: "Replace the body?",
      pickHint: "Pick one",
      empty: "No templates yet",
      untitled: "(untitled)",
      loading: "Loading",
      confirmBody: (name: string) => `Replace with ${name}`,
      cancel: "Cancel",
      apply: "Replace",
    };
    const { unmount } = render(
      <TemplateApplyPanel
        open
        templates={[]}
        pending={{ id: "tpl-a", title: "Weekly review" }}
        onPick={() => {}}
        onConfirm={() => {}}
        onCancel={() => {}}
        labels={applyLabels}
      />,
    );
    for (const name of ["Cancel", "Replace"]) {
      const answer = screen.getByRole("button", { name });
      expectTap(answer, CARD_BTN_TAP);
      expect(answer).toHaveClass("py-1.5");
    }
    unmount();

    render(
      <TemplateEditPanel
        open
        name="Weekly review"
        onNameChange={() => {}}
        onCancel={() => {}}
        onSave={() => {}}
        bodyEditor={<div>body</div>}
        labels={{
          panelTitle: "Edit template",
          nameLabel: "Name",
          namePlaceholder: "Template name",
          cancel: "Cancel",
          save: "Save",
        }}
      />,
    );
    for (const name of ["Cancel", "Save"]) {
      const answer = screen.getByRole("button", { name });
      expectTap(answer, CARD_BTN_TAP);
      expect(answer).toHaveClass("py-1.5");
    }
  });
});

describe("#3252 — the panel shown once a template is saved", () => {
  it("stands the name field and the done button at one height", () => {
    render(
      <TemplateSavedPanel
        open
        name="Weekly review"
        onNameChange={() => {}}
        onNameCommit={() => {}}
        onClose={() => {}}
        labels={{
          title: "Saved as a template",
          hint: "Find it in the sidebar.",
          nameLabel: "Name",
          namePlaceholder: "Template name",
          done: "Done",
        }}
      />,
    );
    const done = screen.getByRole("button", { name: "Done" });
    // Exactly the one constant. Off className, because classList would fold a
    // repeat away.
    expect(
      done.className.split(/\s+/).filter((c) => c.startsWith("max-md:")),
    ).toEqual(CARD_BTN_TAP.split(" "));
    // The Desktop height still comes from the padding.
    expect(done).toHaveClass("py-1.5");
    expectTap(screen.getByRole("textbox", { name: "Name" }), CARD_BTN_TAP);
  });
});
