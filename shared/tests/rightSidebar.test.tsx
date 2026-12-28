import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  RightSidebar,
  RightSidebarPortal,
  RightSidebarToggle,
} from "../src/components";
import { RightSidebarProvider } from "../src/context";

/*
 * App Shell Turn 2 — Desktop push-in detail panel + portal plumbing. The panel
 * is hidden while closed, shows on open, the header toggle closes it (#1284
 * retired the in-panel X on Desktop), and the empty state gives way to
 * portalled content once a RightSidebarPortal registers (contentCount).
 */

const LABELS = {
  title: "Details",
  empty: "Nothing selected yet",
  resize: "Resize details panel",
};

function renderPanel(children?: React.ReactNode) {
  return render(
    <RightSidebarProvider>
      {/* The toggle opens AND closes the panel — since #1284 it is the
          panel's only close affordance on Desktop, so the cases below drive it
          in both directions. */}
      <RightSidebarToggle
        variant="panel"
        openLabel="Open details"
        closeLabel="Hide details"
      />
      <RightSidebar
        title={LABELS.title}
        emptyLabel={LABELS.empty}
        resizeLabel={LABELS.resize}
      />
      {children}
    </RightSidebarProvider>,
  );
}

describe("RightSidebar (Desktop panel)", () => {
  it("is hidden while closed and appears once opened", () => {
    renderPanel();
    // Closed: no panel landmark.
    expect(
      screen.queryByRole("complementary", { name: "Details" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    expect(
      screen.getByRole("complementary", { name: "Details" }),
    ).toBeInTheDocument();
  });

  /*
   * #2279 — the panel opened with a "Details" row that said nothing the open
   * panel did not and pushed each section's first row down. The name stays
   * for assistive tech (the landmark's aria-label) and the well is the first
   * thing after the resize handle, 12px on its sides (top and bottom since
   * #2966 on the portal target, below).
   */
  it("draws no Details header row and starts with the well (#2279)", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    const panel = screen.getByRole("complementary", { name: "Details" });
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
    const well = screen.getByTestId("right-sidebar-well");
    // [resize handle, well] — nothing sits between the handle and the well.
    expect(panel.children[1]).toBe(well);
    expect(well).toHaveClass("px-3");
  });

  /*
   * #2966 — a sticky row stops at its scroller's padding edge, so vertical
   * padding on the well left a 12px strip above and below every pinned row
   * with the list showing through it. The well keeps only its sides; the top
   * and bottom 12px live on the portal target, and only while it has content.
   * jsdom has no layout, so the classes are what can be pinned.
   */
  it("keeps the well's padding to the sides (#2966)", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    const well = screen.getByTestId("right-sidebar-well");
    expect(well).toHaveClass("px-3");
    for (const cls of ["p-3", "py-3", "pt-3", "pb-3"]) {
      expect(well).not.toHaveClass(cls);
    }
  });

  it("pads the portal target top and bottom while content is registered (#2966)", () => {
    renderPanel(
      <RightSidebarPortal>
        <p>todo detail body</p>
      </RightSidebarPortal>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    const target = screen.getByTestId("right-sidebar-portal-target");
    expect(target).toHaveClass("py-3");
    // The portalled content lands inside the padded target, in the well.
    expect(target).toContainElement(screen.getByText("todo detail body"));
    expect(screen.getByTestId("right-sidebar-well")).toContainElement(target);
  });

  /*
   * #3214 — a section can ask for the well's whole height, so a bar at its
   * end reaches the bottom under a short list. Every other section shares this
   * target, so each rule beyond the padding has to hang on the asking: one
   * that applied on its own would turn Materials, Connect and the Briefing
   * into a flex column too (margins stop collapsing, inline children stretch).
   */
  it("stretches the portal target only for a section that asks (#3214)", () => {
    renderPanel(
      <RightSidebarPortal>
        <p>todo detail body</p>
      </RightSidebarPortal>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    const target = screen.getByTestId("right-sidebar-portal-target");
    const asked = "has-[>[data-fill-well]]:";
    const classes = target.className.split(" ");
    expect(classes.filter((c) => !c.startsWith(asked))).toEqual(["py-3"]);
    expect(
      classes.filter((c) => c.startsWith(asked)).map((c) => c.slice(asked.length)),
    ).toEqual(["flex", "min-h-full", "flex-col"]);
  });

  it("adds no height under the empty state, so an empty panel cannot scroll (#2966)", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    expect(screen.getByText("Nothing selected yet")).toBeInTheDocument();
    const target = screen.getByTestId("right-sidebar-portal-target");
    expect(target.className).toBe("");
    expect(target).toBeEmptyDOMElement();
  });

  it("draws no close button of its own — the header toggle owns closing (#1284)", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    // With the panel open the header toggle is the ONLY button in the tree;
    // an in-panel X would be a second control for the same job. (The resize
    // handle is role=separator, so it is not counted here.)
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
    // Gone at once: with no matchMedia (jsdom) the panel takes the no-motion
    // close. The animated exit is pinned in rightSidebarCloseMotion (#2997).
    expect(
      screen.queryByRole("complementary", { name: "Details" }),
    ).not.toBeInTheDocument();
  });

  it("shows the empty state when no content is registered", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    expect(screen.getByText("Nothing selected yet")).toBeInTheDocument();
  });

  it("replaces the empty state with portalled content and restores it after unmount", () => {
    const { rerender } = renderPanel(
      <RightSidebarPortal>
        <p>todo detail body</p>
      </RightSidebarPortal>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    // Content registered → empty state gone, portalled body shown.
    expect(screen.queryByText("Nothing selected yet")).not.toBeInTheDocument();
    expect(screen.getByText("todo detail body")).toBeInTheDocument();
    const target = screen.getByTestId("right-sidebar-portal-target");

    // Removing the portal cleans up registerContent (contentCount → 0). The
    // Provider stays mounted (panel still open), so the empty state returns
    // without re-toggling.
    rerender(
      <RightSidebarProvider>
        <RightSidebarToggle
          variant="panel"
          openLabel="Open details"
          closeLabel="Hide details"
        />
        <RightSidebar
          title={LABELS.title}
          emptyLabel={LABELS.empty}
          resizeLabel={LABELS.resize}
        />
      </RightSidebarProvider>,
    );
    expect(screen.getByText("Nothing selected yet")).toBeInTheDocument();
    expect(screen.queryByText("todo detail body")).not.toBeInTheDocument();
    // The target's padding follows contentCount (#2966), but the node itself
    // must survive the switch: a remounted target would drop whatever the
    // sections had portalled into it.
    expect(screen.getByTestId("right-sidebar-portal-target")).toBe(target);
  });
});

describe("RightSidebarPortal (no Provider)", () => {
  it("renders nothing and does not throw when used outside a Provider", () => {
    render(
      <RightSidebarPortal>
        <p>orphan detail</p>
      </RightSidebarPortal>,
    );
    expect(screen.queryByText("orphan detail")).not.toBeInTheDocument();
  });
});
