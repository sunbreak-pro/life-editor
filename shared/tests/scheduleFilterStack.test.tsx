import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  ScheduleFilterStack,
  type ScheduleFilterStackProps,
} from "../src/components/schedule";

/*
 * #2990 — the top of the Schedule's side column: 「予定を追加」 and what the
 * calendar shows. It took over the toolbar's two hide buttons, the group chips
 * and the tag button, so what is pinned here is that each still reaches its
 * handler, that the two toggles read as "shown" ticks, and that 「すべて表示」
 * and the hidden line appear only while something is hidden.
 *
 * Nothing here reads a coordinate: jsdom has no layout.
 */

function setup(over: Partial<ScheduleFilterStackProps> = {}) {
  const props: ScheduleFilterStackProps = {
    onAdd: vi.fn(),
    holidaysShown: true,
    holidayCount: 2,
    onToggleHolidays: vi.fn(),
    repeatsShown: true,
    repeatCount: 5,
    onToggleRepeats: vi.fn(),
    groupChips: [],
    activeGroupId: null,
    onSelectGroup: vi.fn(),
    tagCount: 0,
    onOpenTagFilter: vi.fn(),
    hiddenCount: 0,
    anyHidden: false,
    onShowAll: vi.fn(),
    labels: {
      add: "予定を追加",
      section: "表示するもの",
      heading: "表示するもの",
      showAll: "すべて表示",
      holidays: "祝日を表示",
      repeats: "繰り返しを表示",
      groups: "グループで絞り込む",
      tagFilter: "タグで絞り込む",
      tagFilterName: "タグで絞り込む",
      hidden: "この期間の 3 件を隠しています",
    },
    ...over,
  };
  const utils = render(<ScheduleFilterStack {...props} />);
  return { ...utils, props };
}

describe("ScheduleFilterStack (#2990)", () => {
  it("leads with the add button, above the filters", () => {
    const { props } = setup();
    const add = screen.getByRole("button", { name: "予定を追加" });
    const section = screen.getByRole("region", { name: "表示するもの" });
    expect(
      add.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(add);
    expect(props.onAdd).toHaveBeenCalledTimes(1);
  });

  it("draws the holiday and repeat toggles as ticks that mean shown", () => {
    const { props } = setup({ repeatsShown: false });
    const holidays = screen.getByRole("checkbox", { name: /祝日を表示/ });
    const repeats = screen.getByRole("checkbox", { name: /繰り返しを表示/ });
    expect(holidays).toHaveAttribute("aria-checked", "true");
    expect(repeats).toHaveAttribute("aria-checked", "false");
    // The count of what the tick governs sits on the row.
    expect(holidays.textContent).toContain("2");
    expect(repeats.textContent).toContain("5");

    fireEvent.click(holidays);
    fireEvent.click(repeats);
    expect(props.onToggleHolidays).toHaveBeenCalledTimes(1);
    expect(props.onToggleRepeats).toHaveBeenCalledTimes(1);
  });

  it("toggles from the keyboard too, being a button underneath", () => {
    setup();
    const holidays = screen.getByRole("checkbox", { name: /祝日を表示/ });
    expect(holidays.tagName).toBe("BUTTON");
  });

  it("leaves the group row out when there are no saved groups", () => {
    setup();
    expect(
      screen.queryByRole("group", { name: "グループで絞り込む" }),
    ).toBeNull();
  });

  it("reports a group chip's press", () => {
    const { props } = setup({
      groupChips: [{ id: "g1", label: "仕事", count: 4 }],
    });
    const row = screen.getByRole("group", { name: "グループで絞り込む" });
    fireEvent.click(within(row).getByRole("button", { name: /仕事/ }));
    expect(props.onSelectGroup).toHaveBeenCalledWith("g1");
  });

  it("opens the tag panel, and wears the count only while tags are on", () => {
    const off = setup();
    const button = screen.getByRole("button", { name: "タグで絞り込む" });
    expect(button).toHaveAttribute("aria-haspopup", "dialog");
    expect(button.querySelector("[data-tag-filter-count]")).toBeNull();
    fireEvent.click(button);
    expect(off.props.onOpenTagFilter).toHaveBeenCalledTimes(1);
    off.unmount();

    setup({
      tagCount: 2,
      labels: {
        ...off.props.labels,
        tagFilterName: "タグで絞り込む（2 件）",
      },
    });
    const on = screen.getByRole("button", { name: "タグで絞り込む（2 件）" });
    expect(
      on.querySelector("[data-tag-filter-count]")?.textContent,
    ).toBe("2");
    expect(on.className).toContain("border-lumen-accent");
  });

  it("offers すべて表示 and the hidden line only while something is hidden", () => {
    const quiet = setup();
    expect(screen.queryByRole("button", { name: "すべて表示" })).toBeNull();
    const line = quiet.container.querySelector("[data-filter-hidden-line]")!;
    expect(line.textContent).toBe("");
    quiet.unmount();

    const { props, container } = setup({ anyHidden: true, hiddenCount: 3 });
    expect(
      container.querySelector("[data-filter-hidden-line]")?.textContent,
    ).toBe("この期間の 3 件を隠しています");
    fireEvent.click(screen.getByRole("button", { name: "すべて表示" }));
    expect(props.onShowAll).toHaveBeenCalledTimes(1);
  });

  it("keeps the hidden line a live region before it first speaks", () => {
    const { container } = setup();
    expect(
      container.querySelector("[data-filter-hidden-line]"),
    ).toHaveAttribute("aria-live", "polite");
  });

  it("floors every labelled control on narrow only (#1832)", () => {
    setup({ anyHidden: true, hiddenCount: 1 });
    for (const name of ["予定を追加", "タグで絞り込む", "すべて表示"]) {
      const cls = screen.getByRole("button", { name }).className.split(" ");
      expect(cls).toContain("max-md:min-h-11");
      expect(cls).not.toContain("min-h-11");
    }
    for (const box of screen.getAllByRole("checkbox")) {
      expect(box.className.split(" ")).toContain("max-md:min-h-11");
    }
  });
});
