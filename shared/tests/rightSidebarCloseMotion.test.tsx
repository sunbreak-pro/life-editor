import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  RightSidebar,
  RightSidebarPortal,
  RightSidebarToggle,
} from "../src/components";
import { RightSidebarProvider } from "../src/context";

/*
 * #2997 — the wide detail panel slides out instead of vanishing.
 *
 * jsdom runs no animations and has no layout, so what is pinned here is what
 * the component decides: the panel stays mounted (with its portalled content)
 * for the exit, leaves on the exit's own `animationend` or the backstop timer,
 * comes back from a reopen mid-exit, and skips the exit entirely wherever
 * motion is off. The motion itself is in panelEnterMotion.test.ts.
 */

const PANEL = { name: "Details" };

function renderPanel(): void {
  render(
    <RightSidebarProvider>
      <RightSidebarToggle
        variant="panel"
        openLabel="Open details"
        closeLabel="Hide details"
      />
      <RightSidebar
        title="Details"
        emptyLabel="Nothing selected yet"
        resizeLabel="Resize details panel"
      />
      <RightSidebarPortal>
        <p>todo detail body</p>
      </RightSidebarPortal>
    </RightSidebarProvider>,
  );
}

const open = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Open details" }));
};
const hide = (): void => {
  fireEvent.click(screen.getByRole("button", { name: "Hide details" }));
};
const panel = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('aside[aria-label="Details"]');

/** React's onAnimationEnd reads `animationName` off the native event. */
function endAnimation(target: Element, animationName: string): void {
  const event = new Event("animationend", { bubbles: true });
  Object.defineProperty(event, "animationName", { value: animationName });
  act(() => {
    target.dispatchEvent(event);
  });
}

function stubReducedMotion(reduce: boolean): void {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reduce : true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-reduce-motion");
  // @ts-expect-error — back to jsdom's default, which has no matchMedia.
  delete window.matchMedia;
  localStorage.clear();
});

describe("RightSidebar close motion, with motion on (#2997)", () => {
  beforeEach(() => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
  });

  it("keeps the panel and its portalled content drawn while it slides out", () => {
    renderPanel();
    open();
    const aside = panel();
    expect(aside).toHaveClass("lumen-panel-in-right");
    expect(aside).not.toHaveAttribute("data-panel-closing");

    hide();
    // Closed for the user at once: the toggle offers to open again.
    expect(
      screen.getByRole("button", { name: "Open details" }),
    ).toHaveAttribute("aria-expanded", "false");
    // …but the same panel is still there, running the exit.
    expect(panel()).toBe(aside);
    expect(aside).toHaveClass("lumen-panel-out-right");
    expect(aside).not.toHaveClass("lumen-panel-in-right");
    expect(aside).toHaveAttribute("data-panel-closing", "yes");
    expect(aside).toHaveAttribute("inert");
    // The portal target is still registered, so the section's body is intact.
    expect(screen.getByTestId("right-sidebar-portal-target")).toContainElement(
      screen.getByText("todo detail body"),
    );
  });

  it("unmounts when the exit's own animation ends", () => {
    renderPanel();
    open();
    hide();
    const aside = panel()!;

    endAnimation(aside, "lumen-panel-out-right");
    expect(panel()).toBeNull();
    expect(screen.queryByText("todo detail body")).not.toBeInTheDocument();
  });

  it("ignores the entrance's end and animations bubbling from inside", () => {
    renderPanel();
    open();
    hide();
    const aside = panel()!;

    endAnimation(aside, "lumen-panel-in-right");
    endAnimation(
      screen.getByTestId("right-sidebar-well"),
      "lumen-panel-out-right",
    );
    expect(panel()).toBe(aside);
  });

  it("unmounts on the backstop timer when no animationend arrives", () => {
    renderPanel();
    open();
    hide();
    act(() => {
      vi.advanceTimersByTime(399);
    });
    // Still mid-exit at the length of the animation itself.
    expect(panel()).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(panel()).toBeNull();
    expect(screen.queryByText("todo detail body")).not.toBeInTheDocument();
  });

  it("returns to opening when reopened mid-exit, and stays open", () => {
    renderPanel();
    open();
    const aside = panel();
    hide();
    act(() => {
      vi.advanceTimersByTime(200);
    });

    open();
    expect(panel()).toBe(aside);
    expect(aside).toHaveClass("lumen-panel-in-right");
    expect(aside).not.toHaveAttribute("data-panel-closing");
    expect(aside).not.toHaveAttribute("inert");

    // Neither the cancelled timer nor a late exit end may close it now.
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    endAnimation(aside!, "lumen-panel-out-right");
    expect(panel()).toBe(aside);
    expect(screen.getByText("todo detail body")).toBeInTheDocument();
  });

  it("animates under system when the OS does not ask to reduce motion", () => {
    document.documentElement.removeAttribute("data-reduce-motion");
    stubReducedMotion(false);
    renderPanel();
    open();
    hide();
    expect(panel()).toHaveAttribute("data-panel-closing", "yes");
  });
});

describe("RightSidebar close without motion (#2997)", () => {
  it.each([
    [
      "the app's reduce setting",
      () => {
        document.documentElement.setAttribute("data-reduce-motion", "reduce");
        stubReducedMotion(false);
      },
    ],
    [
      "system, when the OS asks to reduce motion",
      () => {
        stubReducedMotion(true);
      },
    ],
    ["no matchMedia (nothing to see the motion with)", () => {}],
  ])("closes at once under %s", (_name, setup) => {
    setup();
    renderPanel();
    open();
    expect(panel()).not.toBeNull();
    hide();
    expect(panel()).toBeNull();
    expect(screen.queryByText("todo detail body")).not.toBeInTheDocument();
  });

  it("keeps animating under the app's off setting even when the OS reduces", () => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
    stubReducedMotion(true);
    renderPanel();
    open();
    hide();
    expect(panel()).toHaveAttribute("data-panel-closing", "yes");
  });
});

describe("RightSidebar entrance is unchanged by the exit (#2997)", () => {
  it("opens with the entrance class and no closing marker", () => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
    renderPanel();
    expect(screen.queryByRole("complementary", PANEL)).not.toBeInTheDocument();
    open();
    const aside = screen.getByRole("complementary", PANEL);
    expect(aside).toHaveClass("lumen-panel-in-right");
    expect(aside).not.toHaveAttribute("inert");
  });
});
