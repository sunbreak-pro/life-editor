import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  ScheduleSidebarTabs,
  type ScheduleSidebarTab,
} from "../src/components";

/*
 * ScheduleSidebarTabs — the kind tabs at the top of the Schedule's side column
 * (#3007; #2990 retired the page tabs it used to carry). It owns two decisions
 * worth pinning: whether the switcher shows at all, and how its labels are
 * allowed to break.
 *
 * The labels are the real ja ones. #1343 is why the label rule exists: at the
 * panel's default 320px the old page tabs broke mid-label, so they stopped
 * reading as one control. jsdom has no layout (CLAUDE.md §7.1) — the widths
 * are not observable here, only the contract that fixes them.
 */

const TABS: ScheduleSidebarTab[] = [
  { id: "all", label: "すべて" },
  { id: "events", label: "予定" },
  { id: "todos", label: "Todo" },
];

function renderTabs(tabs: ScheduleSidebarTab[] = TABS) {
  const onChange = vi.fn();
  render(
    <ScheduleSidebarTabs
      tabs={tabs}
      value={tabs[0]?.id ?? ""}
      onChange={onChange}
      label="表示する種類"
    >
      <p>body</p>
    </ScheduleSidebarTabs>,
  );
  return { onChange };
}

describe("ScheduleSidebarTabs", () => {
  it("keeps the three tabs on one row and cuts a label that will not fit (#2281)", () => {
    // #1343 wrapped the track instead, and at the panel's minimum width the
    // last tab still ran past the edge. One row, equal shares, "…" on overrun.
    renderTabs();
    expect(screen.getByRole("tablist")).not.toHaveClass("flex-wrap");
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("min-w-0");
      expect(tab.querySelector("span.truncate")).not.toBeNull();
      expect(tab).toHaveAttribute("title", tab.textContent ?? "");
    }
  });

  it("gives the labels the room that takes", () => {
    renderTabs();
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveClass("px-1");
      expect(tab).not.toHaveClass("px-1.5");
      expect(tab).toHaveClass("text-xs");
    }
  });

  it("drops the switcher entirely with a single tab", () => {
    // A one-segment track would be a control with nothing to choose between.
    renderTabs([TABS[0]!]);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(screen.getByText("body")).toBeTruthy();
  });

  it("names the panel after the tab that is showing", () => {
    renderTabs();
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "aria-label",
      "すべて",
    );
  });

  it("moves the choice with the arrow keys, wrapping at the ends (#3007)", () => {
    const { onChange } = renderTabs();
    const [first] = screen.getAllByRole("tab");
    fireEvent.keyDown(first!, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("events");
    fireEvent.keyDown(first!, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("todos");
  });
});
