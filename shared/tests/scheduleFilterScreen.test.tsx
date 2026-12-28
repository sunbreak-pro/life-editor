import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  MobileDrawer,
  RightSidebarPortal,
  RightSidebarToggle,
} from "../src/components";
import {
  ScheduleFilterScreen,
  type ScheduleFilterConditions,
  type ScheduleFilterScreenProps,
  type TagFilterPanelProps,
} from "../src/components/schedule";
import { CARD_BTN_TAP, WRAP_BTN_TAP } from "../src/components/styleTokens";
import { RightSidebarProvider } from "../src/context";

/*
 * #3214 — every filter of the Calendar on one screen. Each control has to
 * reach its own handler, because nothing here is a draft: a press narrows the
 * calendar behind the screen at once. The tags and the groups are the panel of
 * #1173 with its own Clear and Close off (tagFilterPanel.test.tsx has the rest
 * of it), and what the frame is changes with the width.
 *
 * That the presses really move the month and the list is pinned in
 * web/tests/scheduleNarrowHost.test.tsx, with the real host.
 */

const LABELS: ScheduleFilterScreenProps["labels"] = {
  title: "表示と絞り込み",
  close: "閉じる",
  back: "戻る",
  kindHeading: "種類",
  kindLabel: "表示する種類",
  shownHeading: "表示するもの",
  holidays: "祝日を表示",
  repeats: "繰り返しを表示",
  tagsHeading: "タグ",
  hidden: "この期間の 3 件を隠しています",
  showAll: "すべて表示",
};

const PANEL_LABELS: TagFilterPanelProps["labels"] = {
  tagsLabel: "表示するタグ",
  noTags: "タグがありません",
  tagsLoading: "読み込んでいます",
  clear: "解除",
  close: "パネルを閉じる",
  groupsHeading: "保存したグループ",
  groupsEmpty: "グループはまだありません",
  saveCurrent: "このタグをグループとして保存",
  namePlaceholder: "グループ名",
  save: "保存",
  saveHint: "タグを選んでください",
  editTagsSave: "変更を保存",
  cancel: "キャンセル",
  editTagsHint: "タグを 1 つ以上選んでください",
  renameGroup: "名前",
  groupEmpty: "タグがありません",
};

function makeConditions(
  over: Partial<ScheduleFilterConditions> = {},
): ScheduleFilterConditions {
  return {
    kind: {
      value: "all",
      tabs: [
        { id: "all", label: "すべて" },
        { id: "events", label: "予定" },
        { id: "todos", label: "Todo" },
      ],
      onChange: vi.fn(),
    },
    holidaysShown: true,
    holidayCount: 2,
    onToggleHolidays: vi.fn(),
    repeatsShown: true,
    repeatCount: 5,
    onToggleRepeats: vi.fn(),
    hiddenCount: 0,
    anyHidden: false,
    onShowAll: vi.fn(),
    ...over,
  };
}

function makePanel(
  over: Partial<TagFilterPanelProps> = {},
): TagFilterPanelProps {
  return {
    tags: [
      { id: "tag-work", name: "仕事", color: null, icon: null, count: 4 },
      { id: "tag-home", name: "家", color: null, icon: null, count: 1 },
    ],
    selectedTagIds: ["tag-work"],
    onToggleTag: vi.fn(),
    onClear: vi.fn(),
    groups: [
      {
        id: "g1",
        name: "平日",
        tagNames: ["仕事"],
        tagIds: ["tag-work"],
        active: false,
        editLabel: "平日を編集",
        deleteLabel: "平日を削除",
      },
    ],
    onSaveGroup: vi.fn(),
    onApplyGroup: vi.fn(),
    onReleaseGroup: vi.fn(),
    onUpdateGroupTags: vi.fn(),
    onRenameGroup: vi.fn(),
    onDeleteGroup: vi.fn(),
    labels: PANEL_LABELS,
    ...over,
  };
}

function setup(
  over: {
    wide?: boolean;
    conditions?: Partial<ScheduleFilterConditions>;
    tagPanel?: Partial<TagFilterPanelProps>;
  } = {},
) {
  const props: ScheduleFilterScreenProps = {
    open: true,
    onClose: vi.fn(),
    wide: over.wide ?? true,
    conditions: makeConditions(over.conditions),
    tagPanel: makePanel(over.tagPanel),
    labels: LABELS,
  };
  const utils = render(<ScheduleFilterScreen {...props} />);
  return { ...utils, props };
}

const dialog = () => screen.getByRole("dialog", { name: "表示と絞り込み" });

describe("ScheduleFilterScreen — what is on it (#3214)", () => {
  it("runs kind, what to show, tags, groups, then すべて表示", () => {
    setup();
    const order = [
      screen.getByRole("tablist", { name: "表示する種類" }),
      screen.getByRole("checkbox", { name: /祝日を表示/ }),
      screen.getByRole("checkbox", { name: /繰り返しを表示/ }),
      screen.getByRole("group", { name: "表示するタグ" }),
      screen.getByRole("heading", { name: "保存したグループ" }),
      screen.getByRole("button", { name: "すべて表示" }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    for (const name of ["種類", "表示するもの", "タグ"]) {
      screen.getByRole("region", { name });
    }
  });

  it("reports the picked kind", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("tab", { name: "予定" }));
    expect(props.conditions.kind.onChange).toHaveBeenCalledWith("events");
  });

  it("draws the two ticks as shown, each with its count", () => {
    const { props } = setup({ conditions: { repeatsShown: false } });
    const holidays = screen.getByRole("checkbox", { name: /祝日を表示/ });
    const repeats = screen.getByRole("checkbox", { name: /繰り返しを表示/ });
    expect(holidays).toHaveAttribute("aria-checked", "true");
    expect(holidays).toHaveTextContent("2");
    expect(repeats).toHaveAttribute("aria-checked", "false");
    expect(repeats).toHaveTextContent("5");

    fireEvent.click(holidays);
    expect(props.conditions.onToggleHolidays).toHaveBeenCalledTimes(1);
    expect(props.conditions.onToggleRepeats).not.toHaveBeenCalled();
    fireEvent.click(repeats);
    expect(props.conditions.onToggleRepeats).toHaveBeenCalledTimes(1);
  });

  it("carries the tag panel, without its own Clear and Close", () => {
    const { props } = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: /家/ }));
    expect(props.tagPanel.onToggleTag).toHaveBeenCalledWith("tag-home");
    fireEvent.click(screen.getByRole("button", { name: "平日を削除" }));
    expect(props.tagPanel.onDeleteGroup).toHaveBeenCalledWith("g1");
    // The foot's すべて表示 clears the tags too, so a second button would do
    // half of the same thing.
    expect(screen.queryByRole("button", { name: "解除" })).toBeNull();
    expect(screen.queryByRole("button", { name: "パネルを閉じる" })).toBeNull();
  });

  it("says how many rows are hidden, in a region that was already there", () => {
    const quiet = setup();
    let line = dialog().querySelector("[data-filter-hidden-line]");
    expect(line).toHaveAttribute("aria-live", "polite");
    expect(line).toBeEmptyDOMElement();
    quiet.unmount();

    setup({ conditions: { hiddenCount: 3, anyHidden: true } });
    line = dialog().querySelector("[data-filter-hidden-line]");
    expect(line).toHaveTextContent("この期間の 3 件を隠しています");
  });
});

describe("ScheduleFilterScreen — すべて表示", () => {
  it("puts everything back while something is filtered", () => {
    const { props } = setup({ conditions: { anyHidden: true } });
    const button = screen.getByRole("button", { name: "すべて表示" });
    expect(button).not.toHaveAttribute("aria-disabled");
    fireEvent.click(button);
    expect(props.conditions.onShowAll).toHaveBeenCalledTimes(1);
  });

  it("is dead with nothing filtered, but keeps the focus it was pressed with", () => {
    // The press that clears the filters is what turns it off. A `disabled`
    // button cannot hold the focus, and it would fall out of the dialog.
    const { props } = setup();
    const button = screen.getByRole("button", { name: "すべて表示" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    fireEvent.click(button);
    expect(props.conditions.onShowAll).not.toHaveBeenCalled();
  });
});

describe("ScheduleFilterScreen — the frame", () => {
  it("is a 30rem panel held to the viewport on Desktop", () => {
    const { props } = setup();
    expect(dialog()).toHaveStyle({ maxWidth: "30rem" });
    expect(dialog()).toHaveClass("max-h-[calc(100dvh-2rem)]");
    // The corner × and the foot's button.
    const closers = within(dialog()).getAllByRole("button", { name: "閉じる" });
    expect(closers).toHaveLength(2);
    const foot = dialog().querySelector("[data-filter-screen-foot]");
    expect(foot).toContainElement(closers[1]);
    fireEvent.click(closers[1]);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("is a whole screen with a back arrow first on a phone", () => {
    const { props } = setup({ wide: false });
    expect(dialog()).toHaveClass("h-full", "w-full");
    const [first] = within(dialog()).getAllByRole("button");
    expect(first).toHaveAccessibleName("戻る");
    expect(screen.queryByRole("button", { name: "閉じる" })).toBeNull();
    fireEvent.click(first);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the foot in sight, and a focused row out from under it (#3176)", () => {
    setup({ wide: false });
    const foot = dialog().querySelector("[data-filter-screen-foot]")!;
    expect(foot).toHaveClass("sticky", "bottom-0", "bg-lumen-bg");
    expect(foot.previousElementSibling).toHaveClass("[&_*]:scroll-mb-16");
  });

  it("keeps its rows at 2.75rem and its button at the one height, on a phone only (#1832, #3215)", () => {
    setup({ wide: false, conditions: { anyHidden: true } });
    for (const el of [
      screen.getByRole("checkbox", { name: /祝日を表示/ }),
      screen.getByRole("checkbox", { name: /繰り返しを表示/ }),
    ]) {
      const cls = el.className.split(" ");
      expect(cls).toContain("max-md:min-h-11");
      expect(cls).not.toContain("min-h-11");
    }
    const showAll = screen.getByRole("button", { name: "すべて表示" });
    expect(showAll).toHaveClass("min-h-9", ...CARD_BTN_TAP.split(" "));
    expect(showAll).not.toHaveClass("max-md:min-h-11");
    // The tabs are SegmentedControl's, at its own phone height (#3215).
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass(...WRAP_BTN_TAP.split(" "));
    }
  });
});

/** Runs the pending rAF callback, which is when a dialog moves the focus. */
async function afterFrame() {
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
}

describe("ScheduleFilterScreen — over the phone's drawer", () => {
  /* The host's arrangement: the row is in the drawer, the screen beside it. */
  function Host() {
    const [open, setOpen] = useState(false);
    return (
      <RightSidebarProvider>
        <RightSidebarToggle
          variant="hamburger"
          openLabel="メニューを開く"
          closeLabel="メニューを隠す"
        />
        <MobileDrawer title="詳細" closeLabel="詳細を閉じる" emptyLabel="" />
        <RightSidebarPortal>
          <button type="button" onClick={() => setOpen(true)}>
            絞り込みの行
          </button>
        </RightSidebarPortal>
        <ScheduleFilterScreen
          open={open}
          onClose={() => setOpen(false)}
          wide={false}
          conditions={makeConditions()}
          tagPanel={makePanel()}
          labels={LABELS}
        />
      </RightSidebarProvider>
    );
  }

  it("gives Escape to the screen first, and the focus back to the row", async () => {
    render(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "メニューを開く" }));
    await afterFrame();
    const row = screen.getByRole("button", { name: "絞り込みの行" });
    row.focus();
    fireEvent.click(row);
    await afterFrame();
    expect(dialog()).toContainElement(document.activeElement as HTMLElement);

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await afterFrame();
    expect(screen.queryByRole("dialog", { name: "表示と絞り込み" })).toBeNull();
    screen.getByRole("dialog", { name: "詳細" });
    expect(row).toHaveFocus();

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
