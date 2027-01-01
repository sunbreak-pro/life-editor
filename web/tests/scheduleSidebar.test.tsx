import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  agendaRowHeightPx,
  CARD_BTN_TAP,
  i18n,
  type AgendaItem,
} from "@life-editor/shared";
import { ScheduleSidebar } from "../src/schedule/ScheduleSidebar";
import type { ScheduleSidebarProps } from "../src/schedule/ScheduleSidebar";
import { formatFilterSummary } from "../src/schedule/scheduleCopy";
import type { FilterSummaryInput } from "../src/schedule/scheduleCopy";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";

/*
 * #889 → #2990 — the Schedule's side column.
 *
 * #2990 took its three tabs away. What is pinned here is the order and the
 * rules the column carries, each of which fails silently:
 *
 *   - one run top to bottom: the add button and the filter row, the kind tabs
 *     (#3007), the day's list. The kind tabs are a real tablist, arrow keys
 *     included, and the list sits in their tabpanel. On narrow the add button
 *     is pinned to the other end (#3214).
 *   - 「その他の Todo」 shows under the Todo kind and nowhere else (the
 *     2026-12-13 decision), with the link's todo card above it.
 *   - the list is TODAY on Desktop and the PICKED DAY on narrow (#1148), which
 *     is three separate forwards — the now-line, the `dayflow` row shape and
 *     the free-gap label.
 *
 * `useTranslation` is stubbed to echo its key, so the queries read as the key
 * that produced them. <TagDotNames> is stubbed because it talks to
 * WikiTagsUnifiedContext, which this component neither owns nor needs.
 *
 * No jest-dom in web/: presence comes from getBy* throwing, absence from
 * queryBy* being null. Nothing here reads a coordinate (jsdom has no layout).
 */

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("../src/wikitag/TagDotNames", () => ({
  TagDotNames: ({ itemId }: { itemId: string }) => <span>tag:{itemId}</span>,
}));

const KIND_TABS: ScheduleSidebarProps["kind"]["tabs"] = [
  { id: "all", label: "All" },
  { id: "events", label: "Events" },
  { id: "todos", label: "Todos" },
];

function makeProps(
  over: {
    isWide?: boolean;
    kind?: Partial<ScheduleSidebarProps["kind"]>;
    filters?: Partial<ScheduleSidebarProps["filters"]>;
    flow?: Partial<ScheduleSidebarProps["flow"]>;
    todo?: Partial<ScheduleSidebarProps["todo"]>;
  } = {},
): ScheduleSidebarProps {
  return {
    isWide: over.isWide ?? true,
    filters: {
      onAdd: vi.fn(),
      holidaysShown: true,
      holidayCount: 0,
      onToggleHolidays: vi.fn(),
      repeatsShown: true,
      repeatCount: 0,
      onToggleRepeats: vi.fn(),
      hiddenCount: 0,
      anyHidden: false,
      onShowAll: vi.fn(),
      onOpen: vi.fn(),
      activeCount: 0,
      groupName: null,
      tagCount: 0,
      ...over.filters,
    },
    kind: {
      value: "all",
      tabs: KIND_TABS,
      onChange: vi.fn(),
      ...over.kind,
    },
    flow: {
      todayLabel: "Mon, Aug 16",
      agenda: [],
      agendaLabels: {
        allDay: "All-day",
        empty: "Nothing today",
        nowLabel: "09:00",
        todoStatus: "Status",
        todoStatusLabels: {
          statusNotStarted: "Not started",
          statusDone: "Done",
        },
      },
      nowMinutes: 540,
      selectedId: null,
      skipped: [],
      onToggleComplete: vi.fn(),
      onSelectItem: vi.fn(),
      onItemActivate: vi.fn(),
      onItemContextMenu: vi.fn(),
      onRestoreSkipped: vi.fn(),
      ...over.flow,
    },
    todo: {
      addable: [],
      onToggleComplete: vi.fn(),
      onAddCandidate: vi.fn(),
      onOpenAddable: vi.fn(),
      onDelete: vi.fn(),
      onAdd: vi.fn(),
      ...over.todo,
    },
  };
}

/** `useTranslation` echoes its keys here, so the button's name is its key. */
const ADD = "scheduleScreen.addEvent";

/** True when `b` comes after `a` in document order. */
const follows = (a: Node, b: Node): boolean =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe("ScheduleSidebar — one run, top to bottom (#2990)", () => {
  it("puts the add button and the filter row, then the kind tabs, then the day", () => {
    const { container } = render(<ScheduleSidebar {...makeProps()} />);
    const stack = container.querySelector("[data-schedule-filter-stack]")!;
    expect(stack.contains(screen.getByRole("button", { name: ADD }))).toBe(
      true,
    );
    const tabs = screen.getByRole("tablist", {
      name: "scheduleScreen.kindTabsLabel",
    });
    const day = screen.getByText("Mon, Aug 16");
    expect(follows(stack, tabs)).toBe(true);
    expect(follows(tabs, day)).toBe(true);
    // The day's list is what the kind tabs control.
    expect(screen.getByRole("tabpanel").contains(day)).toBe(true);
  });

  it("has no page tabs left (今日の流れ / Todo / 繰り返し)", () => {
    render(<ScheduleSidebar {...makeProps()} />);
    expect(screen.getAllByRole("tablist")).toHaveLength(1);
    expect(screen.queryByText("scheduleScreen.todayFlow")).toBeNull();
    expect(screen.queryByText("scheduleScreen.repeatListTitle")).toBeNull();
  });

  it("hands the add button to the host's create flow", () => {
    const onAdd = vi.fn();
    const view = render(
      <ScheduleSidebar {...makeProps({ filters: { onAdd } })} />,
    );
    fireEvent.click(screen.getByRole("button", { name: ADD }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    view.unmount();

    render(
      <ScheduleSidebar {...makeProps({ isWide: false, filters: { onAdd } })} />,
    );
    fireEvent.click(screen.getByRole("button", { name: ADD }));
    expect(onAdd).toHaveBeenCalledTimes(2);
  });

  it("draws the same run on narrow, without a second add pill (#2990)", () => {
    // Narrow's day row used to carry its own 「追加」 pill; the column's
    // 「予定を追加」 does the same thing now.
    render(<ScheduleSidebar {...makeProps({ isWide: false })} />);
    expect(screen.getAllByRole("button", { name: ADD })).toHaveLength(1);
    expect(screen.queryByText("scheduleScreen.addCta")).toBeNull();
    screen.getByRole("tablist", { name: "scheduleScreen.kindTabsLabel" });
  });
});

/*
 * #3214 — on a phone 「予定を追加」 is within the thumb's reach whatever the
 * day holds. jsdom has no layout, so what is pinned is what puts it there: the
 * column asks the drawer for its whole height, the bar takes what is left over
 * above it, and it sticks once the list is longer than the drawer. That it
 * really lands on the bottom edge is checked in a browser.
 */
describe("ScheduleSidebar — the add button's place (#3214)", () => {
  const LONG_DAY: AgendaItem[] = Array.from({ length: 30 }, (_, i) => ({
    id: `row-${i}`,
    title: `Row ${i}`,
    startTime: "09:00",
    endTime: "09:30",
    variant: "event",
    completed: false,
  }));

  it.each([
    ["an empty day", []],
    ["a long day", LONG_DAY],
  ])("is the last thing in the drawer on %s", (_name, agenda) => {
    const { container } = render(
      <ScheduleSidebar {...makeProps({ isWide: false, flow: { agenda } })} />,
    );
    const root = container.firstElementChild!;
    expect(root.hasAttribute("data-fill-well")).toBe(true);
    expect(root.className.split(" ")).toEqual(
      expect.arrayContaining(["flex", "flex-1", "flex-col"]),
    );
    const bar = root.lastElementChild!;
    expect(bar.contains(screen.getByRole("button", { name: ADD }))).toBe(true);
    expect(bar.className.split(" ")).toEqual(
      expect.arrayContaining(["sticky", "bottom-0", "mt-auto"]),
    );
    // Opaque, since the rows scroll under it.
    expect(bar.className).toContain("bg-lumen-bg-subsidebar");
    // A focused row stops above the bar instead of behind it (#3176).
    expect(bar.previousElementSibling!.className).toContain(
      "[&_*]:scroll-mb-[calc(var(--spacing-lumen-control-narrow)+1.75rem)]",
    );
  });

  it("stays at the top on Desktop, which asks for no height", () => {
    const { container } = render(<ScheduleSidebar {...makeProps()} />);
    expect(container.querySelector("[data-fill-well]")).toBeNull();
    expect(container.querySelector("[data-schedule-add-bar]")).toBeNull();
    const stack = container.querySelector("[data-schedule-filter-stack]")!;
    expect(stack.querySelector("button")).toBe(
      screen.getByRole("button", { name: ADD }),
    );
  });
});

/*
 * #3214 — the one row in place of the ticks, the group chips and the tag
 * button. What it says is checked against the real catalogs, because the parts
 * are put together here and a wrong separator or a missing key would still
 * read as a plausible line of keys.
 */
describe("ScheduleSidebar — the filter row (#3214)", () => {
  const rowButton = () =>
    screen.getByRole("button", { name: "scheduleScreen.filterRowName" });

  it.each([true, false])("opens the filter screen (wide: %s)", (isWide) => {
    const onOpen = vi.fn();
    render(<ScheduleSidebar {...makeProps({ isWide, filters: { onOpen } })} />);
    fireEvent.click(rowButton());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("wears the count only while something is filtered", () => {
    const quiet = render(<ScheduleSidebar {...makeProps()} />);
    expect(rowButton().textContent).toContain("scheduleScreen.filterSummaryAll");
    expect(rowButton().querySelector("[data-filter-row-count]")).toBeNull();
    quiet.unmount();

    render(
      <ScheduleSidebar
        {...makeProps({
          kind: { value: "events" },
          filters: { holidaysShown: false, activeCount: 2 },
        })}
      />,
    );
    const said = rowButton().textContent;
    expect(said).toContain("scheduleScreen.filterSummaryEvents");
    expect(said).toContain("scheduleScreen.filterSummaryHolidays");
    expect(said).not.toContain("scheduleScreen.filterSummaryAll");
    expect(
      rowButton().querySelector("[data-filter-row-count]")?.textContent,
    ).toBe("2");
  });

  const NOTHING: FilterSummaryInput = {
    kind: "all",
    holidaysShown: true,
    repeatsShown: true,
    groupName: null,
    tagCount: 0,
  };
  const EVERYTHING: FilterSummaryInput = {
    kind: "events",
    holidaysShown: false,
    repeatsShown: false,
    groupName: null,
    tagCount: 2,
  };

  it.each<[string, Partial<FilterSummaryInput>, string]>([
    ["nothing", {}, "すべて表示しています"],
    ["the events kind", { kind: "events" }, "予定だけ"],
    ["the Todo kind", { kind: "todos" }, "Todo だけ"],
    ["hidden holidays", { holidaysShown: false }, "祝日を隠す"],
    ["hidden repeats", { repeatsShown: false }, "繰り返しを隠す"],
    ["tags", { tagCount: 3 }, "タグ 3 件"],
    // The group is the name of those same tags, so they are not said twice.
    ["a saved group", { groupName: "平日", tagCount: 3 }, "グループ「平日」"],
    [
      "all of it",
      EVERYTHING,
      "予定だけ・祝日を隠す・繰り返しを隠す・タグ 2 件",
    ],
  ])("says %s in Japanese", (_name, over, text) => {
    const t = i18n.getFixedT("ja");
    expect(formatFilterSummary(t, { ...NOTHING, ...over }).text).toBe(text);
  });

  it("joins the parts with a comma for the ear", () => {
    expect(formatFilterSummary(i18n.getFixedT("ja"), EVERYTHING).spoken).toBe(
      "予定だけ、祝日を隠す、繰り返しを隠す、タグ 2 件",
    );
  });

  it("says one tag and several in English", () => {
    const t = i18n.getFixedT("en");
    expect(formatFilterSummary(t, { ...NOTHING, tagCount: 1 }).text).toBe(
      "1 tag",
    );
    expect(formatFilterSummary(t, EVERYTHING)).toEqual({
      text: "Events only · Holidays hidden · Repeats hidden · 2 tags",
      spoken: "Events only, Holidays hidden, Repeats hidden, 2 tags",
    });
  });
});

describe("ScheduleSidebar — the kind tabs (#3007)", () => {
  it("is a tablist with the current kind selected", () => {
    render(<ScheduleSidebar {...makeProps({ kind: { value: "events" } })} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["All", "Events", "Todos"]);
    expect(
      tabs.map((t) => t.getAttribute("aria-selected")),
    ).toEqual(["false", "true", "false"]);
    // Roving tabindex: only the selected tab is in the Tab order.
    expect(tabs.map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
  });

  it("moves between the kinds with the arrow keys", () => {
    const onChange = vi.fn();
    render(
      <ScheduleSidebar
        {...makeProps({ kind: { value: "all", onChange } })}
      />,
    );
    const [all] = screen.getAllByRole("tab");
    fireEvent.keyDown(all, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("events");
    fireEvent.keyDown(all, { key: "ArrowLeft" });
    // Wraps from the first to the last.
    expect(onChange).toHaveBeenLastCalledWith("todos");
  });

  it("reports a click as the kind's id", () => {
    const onChange = vi.fn();
    render(<ScheduleSidebar {...makeProps({ kind: { onChange } })} />);
    fireEvent.click(screen.getByRole("tab", { name: "Todos" }));
    expect(onChange).toHaveBeenCalledWith("todos");
  });

  it("makes the kind tabs one control high on narrow, by their box (#3215)", () => {
    // A 2.75rem ::after would hang past the track onto the filter stack above
    // and the day's caption below.
    render(<ScheduleSidebar {...makeProps({ isWide: false })} />);
    for (const tab of screen.getAllByRole("tab")) {
      const cls = tab.className.split(" ");
      expect(cls).toContain("max-md:min-h-lumen-control-narrow");
      expect(cls).not.toContain("max-md:min-h-11");
      expect(cls).not.toContain("after:h-11");
    }
  });
});

/*
 * 「その他の Todo」 under the Todo kind only. The rows are the ones a todo is
 * dragged onto the calendar from (#1627), so the rest of their behaviour came
 * across from the retired Todo tab unchanged.
 */
describe("ScheduleSidebar — 「その他の Todo」 (#2990)", () => {
  const OTHER = [{ id: "t2", title: "Book the dentist", meta: "11/8" }];

  it.each(["all", "events"] as const)(
    "is not drawn under the %s kind",
    (value) => {
      render(
        <ScheduleSidebar
          {...makeProps({ kind: { value }, todo: { addable: OTHER } })}
        />,
      );
      expect(screen.queryByText("scheduleScreen.todoOthersHeading")).toBeNull();
      expect(screen.queryByText("Book the dentist")).toBeNull();
    },
  );

  it("is drawn under the Todo kind, after the day's list", () => {
    const { container } = render(
      <ScheduleSidebar
        {...makeProps({ kind: { value: "todos" }, todo: { addable: OTHER } })}
      />,
    );
    const heading = screen.getByText("scheduleScreen.todoOthersHeading");
    expect(follows(screen.getByText("Mon, Aug 16"), heading)).toBe(true);
    expect(screen.getByText("Book the dentist")).toBeTruthy();
    // Only the "other" group: today's todos are rows of the day's list.
    expect(screen.queryByText("scheduleScreen.todoTodayHeading")).toBeNull();
    expect(container.querySelector("[data-schedule-filter-stack]")).not.toBe(
      null,
    );
  });

  const withTodos = (
    over: Partial<ScheduleSidebarProps["todo"]> = {},
    isWide = true,
  ): ScheduleSidebarProps =>
    makeProps({
      isWide,
      kind: { value: "todos" },
      todo: { addable: OTHER, ...over },
    });

  it("opens a row's detail without placing it", () => {
    // The title reads the row, the move puts it on today — conflating the two
    // would schedule a todo the user only meant to look at.
    const onOpenAddable = vi.fn();
    const onAddCandidate = vi.fn();
    render(<ScheduleSidebar {...withTodos({ onOpenAddable, onAddCandidate })} />);
    fireEvent.click(screen.getByText("Book the dentist"));
    expect(onOpenAddable).toHaveBeenCalledWith("t2");
    expect(onAddCandidate).not.toHaveBeenCalled();
  });

  it("still moves a row to today from the same row", () => {
    const onOpenAddable = vi.fn();
    const onAddCandidate = vi.fn();
    render(<ScheduleSidebar {...withTodos({ onOpenAddable, onAddCandidate })} />);
    fireEvent.click(
      screen.getByRole("button", { name: "scheduleScreen.todoMoveToToday" }),
    );
    expect(onAddCandidate).toHaveBeenCalledWith("t2");
    expect(onOpenAddable).not.toHaveBeenCalled();
  });

  const rowNames = (title: string): (string | null)[] =>
    within(screen.getByText(title).closest("li")!)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"))
      .filter((name) => name !== null);

  it("gives a Desktop row move, edit and delete, with their hints (#2408)", () => {
    const onOpenAddable = vi.fn();
    const onDelete = vi.fn();
    render(<ScheduleSidebar {...withTodos({ onOpenAddable, onDelete })} />);
    expect(rowNames("Book the dentist")).toEqual([
      "scheduleScreen.todoMoveToToday",
      "scheduleScreen.todoRowEdit",
      "todoDetail.todoDelete",
    ]);
    const edit = screen.getByRole("button", {
      name: "scheduleScreen.todoRowEdit",
    });
    fireEvent.pointerEnter(edit);
    expect(screen.getByRole("tooltip").textContent).toBe(
      "scheduleScreen.todoRowEditHint",
    );
    fireEvent.pointerLeave(edit);
    fireEvent.click(edit);
    expect(onOpenAddable).toHaveBeenCalledWith("t2");
    fireEvent.click(screen.getByLabelText("todoDetail.todoDelete"));
    expect(onDelete).toHaveBeenCalledWith("t2");
  });

  it("keeps narrow's buttons, with no edit icon and no tooltip", () => {
    render(<ScheduleSidebar {...withTodos({}, false)} />);
    expect(rowNames("Book the dentist")).toEqual([
      "scheduleScreen.todoMoveToToday",
      "todoDetail.todoDelete",
    ]);
    fireEvent.pointerEnter(
      screen.getByRole("button", { name: "scheduleScreen.todoMoveToToday" }),
    );
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("gives the rows the date and the tag line (#2568)", () => {
    render(<ScheduleSidebar {...withTodos()} />);
    const line = document.querySelector("[data-addable-meta-line]")!;
    expect(line.textContent).toContain("11/8");
    expect(line.textContent).toContain("tag:t2");
  });

  it("makes a todo with no day from the heading's quiet button", () => {
    const onAdd = vi.fn();
    render(<ScheduleSidebar {...withTodos({ onAdd })} />);
    const button = screen.getByRole("button", {
      name: "scheduleScreen.todoAddLink",
    });
    expect(button.className).not.toContain("bg-lumen-accent");
    fireEvent.click(button);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("draws the heading's button at the height it is pressed at on narrow (#3215)", () => {
    render(<ScheduleSidebar {...withTodos()} />);
    const cls = screen
      .getByRole("button", { name: "scheduleScreen.todoAddLink" })
      .className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(CARD_BTN_TAP.split(" ")));
    // No larger area hung over it (#2010 had one).
    expect(cls.filter((c) => c.includes("after:"))).toEqual([]);
  });

  it("says so when there are no other todos", () => {
    render(<ScheduleSidebar {...withTodos({ addable: [] })} />);
    expect(screen.getByText("scheduleScreen.todoEmptyOthers")).toBeTruthy();
  });

  /*
   * #3254: the todo just made, while the tag filter hides it. When it is handed
   * over is todoAddHiddenNotice.test.tsx's; here is what the column draws.
   */
  describe("the new todo the tag filter hides (#3254)", () => {
    const hidden = (onClearFilter = vi.fn()) => ({
      hiddenNew: { title: "Buy milk", onClearFilter },
    });
    const CLEAR = { name: "scheduleScreen.todoHiddenClearTags" };

    it.each([
      ["rows", OTHER, "Book the dentist"],
      ["no rows", [], "scheduleScreen.todoEmptyOthers"],
    ])("is said between the heading and a list with %s", (_name, addable, first) => {
      render(<ScheduleSidebar {...withTodos({ addable, ...hidden() })} />);
      const line = screen.getByText("scheduleScreen.todoHiddenByTags");
      expect(
        follows(screen.getByText("scheduleScreen.todoOthersHeading"), line),
      ).toBe(true);
      expect(follows(line, screen.getByText(first))).toBe(true);
    });

    it.each([true, false])("drops the filter from its button (wide: %s)", (isWide) => {
      const onClearFilter = vi.fn();
      render(
        <ScheduleSidebar {...withTodos(hidden(onClearFilter), isWide)} />,
      );
      const button = screen.getByRole("button", CLEAR);
      expect(button.className.split(" ")).toEqual(
        expect.arrayContaining(CARD_BTN_TAP.split(" ")),
      );
      fireEvent.click(button);
      expect(onClearFilter).toHaveBeenCalledTimes(1);
    });

    it("arrives in a live region that was already there", () => {
      const view = render(<ScheduleSidebar {...withTodos()} />);
      const region = screen.getByRole("status");
      expect(region.textContent).toBe("");

      view.rerender(<ScheduleSidebar {...withTodos(hidden())} />);
      expect(screen.getByRole("status")).toBe(region);
      expect(region.textContent).toContain("scheduleScreen.todoHiddenByTags");

      view.rerender(<ScheduleSidebar {...withTodos({ hiddenNew: null })} />);
      expect(region.textContent).toBe("");
    });

    it.each(["all", "events"] as const)(
      "is not drawn under the %s kind, like the list it is about",
      (value) => {
        render(
          <ScheduleSidebar
            {...makeProps({ kind: { value }, todo: hidden() })}
          />,
        );
        expect(screen.queryByText("scheduleScreen.todoHiddenByTags")).toBeNull();
      },
    );

    it.each([
      [
        "ja",
        "「牛乳を買う」は、タグの絞り込みで隠れています。",
        "絞り込みを外す",
      ],
      [
        "en",
        "“牛乳を買う” is hidden by the tag filter.",
        "Clear tag filter",
      ],
    ])("reads as a sentence in %s", (lng, line, button) => {
      const t = i18n.getFixedT(lng);
      expect(t("scheduleScreen.todoHiddenByTags", { title: "牛乳を買う" })).toBe(
        line,
      );
      expect(t("scheduleScreen.todoHiddenClearTags")).toBe(button);
    });
  });

  // #2393: the todo a link pointed at, above the list, whatever the tag
  // filter left of the rows.
  it("shows the todo a link pointed at above the list", () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    const { container } = render(
      <ScheduleSidebar
        {...withTodos({
          addable: [],
          focus: {
            todo: {
              title: "Someday",
              statusText: "Not started",
              scheduleText: "No day",
            },
            onOpen,
            onDismiss,
          },
        })}
      />,
    );
    const card = container.querySelector<HTMLElement>(
      "[data-todo-focus-card]",
    )!;
    expect(card.textContent).toContain("Someday");
    expect(
      follows(card, screen.getByText("scheduleScreen.todoOthersHeading")),
    ).toBe(true);
    fireEvent.click(
      within(card).getByRole("button", {
        name: "scheduleScreen.todoOpenDetail",
      }),
    );
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(within(card).getByRole("button", { name: "common.close" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("draws no card outside the Todo kind", () => {
    const { container } = render(
      <ScheduleSidebar
        {...makeProps({
          todo: {
            focus: {
              todo: { title: "Someday", statusText: "", scheduleText: "" },
              onOpen: vi.fn(),
              onDismiss: vi.fn(),
            },
          },
        })}
      />,
    );
    expect(container.querySelector("[data-todo-focus-card]")).toBeNull();
  });
});

describe("ScheduleSidebar — the day's list", () => {
  const skipped = [
    { id: "s1", title: "Standup", startTime: "09:00", isAllDay: false },
  ];

  it("restores a skipped occurrence by id (#296)", () => {
    const onRestoreSkipped = vi.fn();
    render(
      <ScheduleSidebar
        {...makeProps({ flow: { skipped, onRestoreSkipped } })}
      />,
    );
    fireEvent.click(screen.getByText("scheduleScreen.restoreSkipped"));
    expect(onRestoreSkipped).toHaveBeenCalledWith("s1");
  });

  it("renders no restore surface when nothing was skipped", () => {
    render(<ScheduleSidebar {...makeProps()} />);
    expect(screen.queryByText("scheduleScreen.restoreSkipped")).toBeNull();
  });

  it("draws Restore at the one control height on narrow only (#1832, #3215)", () => {
    render(<ScheduleSidebar {...makeProps({ flow: { skipped } })} />);
    const cls = screen
      .getByRole("button", { name: "scheduleScreen.restoreSkipped" })
      .className.split(" ");
    expect(cls).toEqual(expect.arrayContaining(CARD_BTN_TAP.split(" ")));
    expect(cls).not.toContain("max-md:min-h-11");
    expect(cls).not.toContain("min-h-11");
  });
});

/*
 * #1148 — the list is narrow's day list too. Three capabilities came across
 * with it, and each is a forwarded prop rather than a shape: lose it and the
 * list still renders every row, it just stops being the thing it replaced.
 */
describe("ScheduleSidebar — the list as narrow's day list (#1148)", () => {
  /** Three hours, so the height is nowhere near the floor a short row lands on. */
  const LONG: AgendaItem = {
    id: "event-long",
    title: "長い予定",
    startTime: "13:00",
    endTime: "16:00",
  };

  const rowOf = (title: string) =>
    screen.getByText(title).closest("button") as HTMLElement;

  it("draws the now-line for today and drops it for any other day", () => {
    const withLine = render(
      <ScheduleSidebar {...makeProps({ flow: { agenda: [LONG] } })} />,
    );
    expect(screen.getByText("09:00")).toBeTruthy();
    withLine.unmount();

    render(
      <ScheduleSidebar
        {...makeProps({ flow: { agenda: [LONG], nowMinutes: null } })}
      />,
    );
    expect(screen.queryByText("09:00")).toBeNull();
  });

  it("prints the end time and sizes the row by its duration when dayflow is on", () => {
    render(
      <ScheduleSidebar
        {...makeProps({ flow: { agenda: [LONG], dayflow: true } })}
      />,
    );
    expect(screen.getByText(LONG.endTime)).toBeTruthy();
    expect(rowOf(LONG.title).style.minHeight).toBe(
      `${agendaRowHeightPx(180)}px`,
    );
  });

  it("leaves Desktop's rows one line tall", () => {
    render(<ScheduleSidebar {...makeProps({ flow: { agenda: [LONG] } })} />);
    expect(rowOf(LONG.title).style.minHeight).toBe("");
  });

  it("calls out the free stretch between two rows", () => {
    render(
      <ScheduleSidebar
        {...makeProps({
          flow: {
            dayflow: true,
            formatGapLabel: (m: number) => `gap:${m}`,
            agenda: [
              { ...LONG, id: "event-am", startTime: "09:00", endTime: "10:00" },
              { ...LONG, id: "event-pm", startTime: "11:00", endTime: "12:00" },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText("gap:60")).toBeTruthy();
  });
});

/*
 * #3006 — the day's rows: a todo completes on a press, an event only selects
 * on Desktop and still opens its editor on a narrow tap, and the edit is the
 * right-click / long press. The hint line says which, by width.
 */
describe("ScheduleSidebar — pressing a row of the day (#3006)", () => {
  const EVENT: AgendaItem = {
    id: "event-1",
    title: "会議",
    startTime: "10:00",
    endTime: "11:00",
    variant: "event",
  };
  const TODO: AgendaItem = {
    id: "todochip-task-1",
    title: "資料をまとめる",
    startTime: "13:00",
    endTime: "14:00",
    variant: "task",
  };
  const AGENDA = [EVENT, TODO];
  const rowButton = (title: string) =>
    screen.getByText(title).closest("button") as HTMLElement;

  it("completes a todo row on a click, at both widths", () => {
    for (const isWide of [true, false]) {
      const onToggleComplete = vi.fn();
      const onItemActivate = vi.fn();
      const view = render(
        <ScheduleSidebar
          {...makeProps({
            isWide,
            flow: { agenda: AGENDA, onToggleComplete, onItemActivate },
          })}
        />,
      );
      fireEvent.click(rowButton(TODO.title), { detail: 1 });
      expect(onToggleComplete).toHaveBeenCalledWith(TODO.id);
      expect(onItemActivate).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it("only selects an event row on a Desktop click — nothing opens", () => {
    const onSelectItem = vi.fn();
    const onItemActivate = vi.fn();
    const onItemContextMenu = vi.fn();
    render(
      <ScheduleSidebar
        {...makeProps({
          flow: {
            agenda: AGENDA,
            onSelectItem,
            onItemActivate,
            onItemContextMenu,
          },
        })}
      />,
    );
    fireEvent.click(rowButton(EVENT.title), { detail: 1 });
    expect(onSelectItem).toHaveBeenCalledWith(EVENT.id);
    expect(onItemActivate).not.toHaveBeenCalled();
    expect(onItemContextMenu).not.toHaveBeenCalled();
  });

  it("opens an event row's editor on a narrow tap, as before (the 2026-12-13 answer)", () => {
    const onSelectItem = vi.fn();
    const onItemActivate = vi.fn();
    render(
      <ScheduleSidebar
        {...makeProps({
          isWide: false,
          flow: { agenda: AGENDA, onSelectItem, onItemActivate },
        })}
      />,
    );
    fireEvent.click(rowButton(EVENT.title), { detail: 1 });
    expect(onItemActivate).toHaveBeenCalledTimes(1);
    expect(onItemActivate.mock.calls[0][0]).toBe(EVENT.id);
    expect(onSelectItem).not.toHaveBeenCalled();
  });

  it("hands a right-click to the host with the row's element", () => {
    const onItemContextMenu = vi.fn();
    render(
      <ScheduleSidebar
        {...makeProps({ flow: { agenda: AGENDA, onItemContextMenu } })}
      />,
    );
    fireEvent.contextMenu(rowButton(EVENT.title));
    expect(onItemContextMenu).toHaveBeenCalledWith(
      EVENT.id,
      screen.getByText(EVENT.title).closest("li"),
    );
  });

  it.each([
    [true, "scheduleScreen.agendaPressHint"],
    [false, "scheduleScreen.agendaPressHintTouch"],
  ])("says how a row answers a press (wide: %s)", (isWide, key) => {
    render(
      <ScheduleSidebar
        {...makeProps({ isWide, flow: { agenda: AGENDA } })}
      />,
    );
    const hint = screen.getByText(key);
    // Above the list, and read with every row's name.
    expect(follows(hint, rowButton(EVENT.title))).toBe(true);
    expect(rowButton(EVENT.title).getAttribute("aria-describedby")).toBe(
      hint.id,
    );
    expect(rowButton(TODO.title).getAttribute("aria-describedby")).toBe(
      hint.id,
    );
  });

  /*
   * #3053 (the 2026-12-13 comment): an event row has nothing to complete, so a
   * day of events alone is told only how to edit. Desktop edits on the
   * right-click; narrow's tap opens the editor (onItemActivate above).
   */
  it.each([
    [true, "scheduleScreen.agendaPressHintEditOnly"],
    [false, "scheduleScreen.agendaPressHintEditOnlyTouch"],
  ])(
    "leaves completing out of the hint on a day of events only (wide: %s)",
    (isWide, key) => {
      render(
        <ScheduleSidebar {...makeProps({ isWide, flow: { agenda: [EVENT] } })} />,
      );
      const hint = screen.getByText(key);
      expect(rowButton(EVENT.title).getAttribute("aria-describedby")).toBe(
        hint.id,
      );
      expect(screen.queryByText("scheduleScreen.agendaPressHint")).toBeNull();
      expect(
        screen.queryByText("scheduleScreen.agendaPressHintTouch"),
      ).toBeNull();
    },
  );

  it("keeps completing in the hint on a day of todos only", () => {
    render(<ScheduleSidebar {...makeProps({ flow: { agenda: [TODO] } })} />);
    expect(screen.getByText("scheduleScreen.agendaPressHint")).toBeTruthy();
    expect(
      screen.queryByText("scheduleScreen.agendaPressHintEditOnly"),
    ).toBeNull();
  });

  it("draws no hint over an empty day", () => {
    render(<ScheduleSidebar {...makeProps()} />);
    expect(screen.queryByText("scheduleScreen.agendaPressHint")).toBeNull();
    expect(
      screen.queryByText("scheduleScreen.agendaPressHintTouch"),
    ).toBeNull();
  });

  it.each([
    ["todos", false],
    ["all", true],
    ["events", true],
  ] as const)(
    "draws the todo glyph on a row under the %s kind: %s",
    (value, shown) => {
      render(
        <ScheduleSidebar
          {...makeProps({ kind: { value }, flow: { agenda: [TODO] } })}
        />,
      );
      const glyph = screen
        .getByText(TODO.title)
        .closest("li")!
        .querySelector("svg.lucide-square-check-big, svg.lucide-check-square");
      expect(glyph !== null).toBe(shown);
    },
  );
});

describe("ScheduleSidebar — the kind words in both catalogs (#3007)", () => {
  it.each([
    ["ja", ja],
    ["en", en],
  ])("names the three kinds and the tablist in %s", (_, cat) => {
    const s = cat.scheduleScreen;
    for (const key of [
      "kindAll",
      "kindEvents",
      "kindTodos",
      "kindTabsLabel",
    ] as const) {
      expect(s[key].length).toBeGreaterThan(0);
    }
  });

  it.each([
    ["ja", ja],
    ["en", en],
  ])("says how a row answers a press in %s (#3006)", (_, cat) => {
    expect(cat.scheduleScreen.agendaPressHint.length).toBeGreaterThan(0);
    expect(cat.scheduleScreen.agendaPressHintTouch.length).toBeGreaterThan(0);
  });

  it.each([
    ["ja", ja],
    ["en", en],
  ])("has the edit-only hints and the filtered empty line in %s (#3053)", (_, cat) => {
    const s = cat.scheduleScreen;
    expect(s.agendaPressHintEditOnly.length).toBeGreaterThan(0);
    expect(s.agendaPressHintEditOnlyTouch.length).toBeGreaterThan(0);
    expect(s.emptyFiltered.length).toBeGreaterThan(0);
    // The edit-only lines must not promise a completion.
    expect(s.agendaPressHintEditOnly).not.toBe(s.agendaPressHint);
    expect(s.agendaPressHintEditOnlyTouch).not.toBe(s.agendaPressHintTouch);
  });

  it.each([
    ["ja", ja],
    ["en", en],
  ])("keeps the filter row's visible word at the start of its %s name", (_, cat) => {
    // Label-in-name: a voice user says what they see.
    const s = cat.scheduleScreen;
    expect(s.filterRowName.startsWith(s.filterTitle)).toBe(true);
  });
});
