import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Dot } from "lucide-react";
import { BottomTabBar } from "../src/components";

/*
 * #3215 — the phone's bottom tabs are icons only, one control high. The names
 * leave the screen and not the accessibility tree. jsdom has no layout, so the
 * height is pinned as the class that sets it (rules/frontend.md §テスト環境の制約).
 */

const SECTIONS = [
  { id: "briefing", label: "Briefing", icon: <Dot /> },
  { id: "schedule", label: "Schedule", icon: <Dot /> },
  { id: "materials", label: "Materials", icon: <Dot /> },
  { id: "tags", label: "Tags", icon: <Dot /> },
  { id: "settings", label: "Settings", icon: <Dot /> },
  { id: "trash", label: "Trash", icon: <Dot /> },
];

const FIXED = ["Briefing", "Schedule", "Materials", "Tags"];

function renderBar(activeSection = "briefing") {
  const onNavigate = vi.fn();
  render(
    <BottomTabBar
      sections={SECTIONS}
      activeSection={activeSection}
      onNavigate={onNavigate}
      labels={{ more: "More", moreTitle: "Life Editor", moreClose: "Close" }}
    />,
  );
  const bar = screen.getByRole("navigation", { name: "Life Editor" });
  return { bar, onNavigate };
}

describe("BottomTabBar tabs (#3215)", () => {
  it("draws no text in the bar", () => {
    const { bar } = renderBar();
    expect(bar.textContent).toBe("");
    expect(bar.querySelectorAll("svg")).toHaveLength(FIXED.length + 1);
  });

  it.each([...FIXED, "More"])("still answers to its name: %s", (name) => {
    const { bar } = renderBar();
    expect(within(bar).getByRole("button", { name })).toBeInTheDocument();
  });

  it("is one control high, in a row and not a column", () => {
    const { bar } = renderBar();
    for (const tab of within(bar).getAllByRole("button")) {
      expect(tab).toHaveClass(
        "h-lumen-control-narrow",
        "items-center",
        "justify-center",
      );
      expect(tab).not.toHaveClass("flex-col");
      expect(tab.className).not.toMatch(/(^|\s)p[ytb]?-/);
    }
  });

  it("takes off the inset only the room already under a centred icon", () => {
    const { bar } = renderBar();
    expect(bar).toHaveClass(
      "pb-[max(0px,calc(env(safe-area-inset-bottom)_-_0.375rem))]",
    );
  });

  it("marks the current section, and More when it is in the sheet", () => {
    const { bar } = renderBar("trash");
    const current = within(bar)
      .getAllByRole("button")
      .filter((tab) => tab.getAttribute("aria-current") === "page");
    expect(current.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "More",
    ]);
  });

  it("goes to the section that was pressed", () => {
    const { bar, onNavigate } = renderBar();
    fireEvent.click(within(bar).getByRole("button", { name: "Tags" }));
    expect(onNavigate).toHaveBeenCalledWith("tags");
  });

  it("keeps the names in the More sheet, whose rows are a list", () => {
    const { bar } = renderBar();
    fireEvent.click(within(bar).getByRole("button", { name: "More" }));
    for (const name of ["Settings", "Trash"]) {
      expect(screen.getByText(name)).toBeInTheDocument();
      expect(screen.getByRole("button", { name })).toHaveClass("py-2.5");
    }
  });
});
