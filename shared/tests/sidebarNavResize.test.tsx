import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  SidebarNav,
  clampSidebarWidth,
  resolveSidebarWidth,
  sidebarDragResult,
  sidebarKeyResult,
  sidebarWidthLimits,
  type SidebarNavResize,
} from "../src/components/SidebarNav";

/*
 * #2987 — the Desktop sidebar's width handle. jsdom has no layout, so the
 * width arithmetic is pinned through the exported pure functions, and the
 * handle through what it asks the host to store (`onResize`). How the drag
 * feels in a real window is left to the browser check.
 */

const LIMITS_18 = sidebarWidthLimits(18);

describe("sidebarWidthLimits (#2987)", () => {
  it("gives the Issue's numbers at the default 18px root", () => {
    expect(LIMITS_18).toEqual({ rail: 72, close: 81, min: 137, max: 270 });
  });

  it("follows the root font size", () => {
    // 6.625rem + 18px and 3.5rem + 18px: the icon is px, the rest rem.
    expect(sidebarWidthLimits(16)).toEqual({
      rail: 64,
      close: 74,
      min: 124,
      max: 240,
    });
  });
});

describe("resolveSidebarWidth (#2987)", () => {
  it.each([
    [null, 270],
    [undefined, 270],
    ["200", 270],
    [Number.NaN, 270],
    [200, 200],
    [50, 137],
    [999, 270],
    [200.4, 200],
  ])("draws %s as %spx", (stored, px) => {
    expect(resolveSidebarWidth(stored, LIMITS_18)).toBe(px);
  });

  it("re-clamps a stored width against the current root", () => {
    // Saved at 18px (137 = the floor there), drawn after the font step went
    // up to 25px, where the floor is wider.
    const limits25 = sidebarWidthLimits(25);
    expect(resolveSidebarWidth(137, limits25)).toBe(limits25.min);
    expect(clampSidebarWidth(137, limits25)).toBe(limits25.min);
  });
});

describe("sidebarDragResult (#2987)", () => {
  it.each([
    [40, { collapsed: true }],
    [80, { collapsed: true }],
    [81, { collapsed: false, width: 137 }],
    [120, { collapsed: false, width: 137 }],
    [200, { collapsed: false, width: 200 }],
    [400, { collapsed: false, width: 270 }],
  ])("a drag to %spx ends as %o", (width, result) => {
    expect(sidebarDragResult(width, LIMITS_18)).toEqual(result);
  });
});

describe("sidebarKeyResult (#2987)", () => {
  const open = (width: number) => ({ collapsed: false, width });
  const closed = { collapsed: true, width: 200 };

  it("steps 8px with the arrows and 32px with Shift", () => {
    expect(sidebarKeyResult("ArrowLeft", false, open(200), LIMITS_18)).toEqual({
      collapsed: false,
      width: 192,
    });
    expect(sidebarKeyResult("ArrowLeft", true, open(200), LIMITS_18)).toEqual({
      collapsed: false,
      width: 168,
    });
    expect(sidebarKeyResult("ArrowRight", false, open(200), LIMITS_18)).toEqual(
      { collapsed: false, width: 208 },
    );
    expect(sidebarKeyResult("ArrowRight", true, open(200), LIMITS_18)).toEqual({
      collapsed: false,
      width: 232,
    });
  });

  it("closes when Left goes under the floor", () => {
    expect(sidebarKeyResult("ArrowLeft", false, open(140), LIMITS_18)).toEqual({
      collapsed: true,
    });
  });

  it("stops Right at the widest width", () => {
    expect(sidebarKeyResult("ArrowRight", false, open(266), LIMITS_18)).toEqual(
      { collapsed: false, width: 270 },
    );
  });

  it("does nothing on Left while closed, and opens at the floor on Right", () => {
    expect(sidebarKeyResult("ArrowLeft", false, closed, LIMITS_18)).toBeNull();
    expect(sidebarKeyResult("ArrowRight", false, closed, LIMITS_18)).toEqual({
      collapsed: false,
      width: 137,
    });
  });

  it("jumps to the floor on Home and the widest on End", () => {
    expect(sidebarKeyResult("Home", false, open(200), LIMITS_18)).toEqual({
      collapsed: false,
      width: 137,
    });
    expect(sidebarKeyResult("End", false, closed, LIMITS_18)).toEqual({
      collapsed: false,
      width: 270,
    });
  });

  it("ignores other keys", () => {
    expect(sidebarKeyResult("Enter", false, open(200), LIMITS_18)).toBeNull();
  });
});

const LABELS = {
  appName: "Life Editor",
  collapse: "Collapse sidebar",
  expand: "Expand sidebar",
  signOut: "Sign out",
  resize: "Sidebar width",
};

function renderNav(options: {
  collapsed?: boolean;
  width?: number | null;
  labels?: Partial<typeof LABELS>;
  withResize?: boolean;
}) {
  const onResize = vi.fn();
  const resize: SidebarNavResize = {
    width: options.width ?? null,
    rootFontPx: 18,
    onResize,
  };
  render(
    <SidebarNav
      sections={[{ id: "connect", label: "Connect", icon: <span /> }]}
      activeSection="connect"
      onNavigate={vi.fn()}
      collapsed={options.collapsed ?? false}
      onToggleCollapsed={vi.fn()}
      userEmail="user@example.com"
      onSignOut={vi.fn()}
      labels={{ ...LABELS, ...options.labels }}
      resize={options.withResize === false ? undefined : resize}
    />,
  );
  const aside = screen.getByRole("complementary", { name: "Life Editor" });
  return { onResize, aside };
}

describe("SidebarNav width handle (#2987)", () => {
  it("needs both the label and the resize prop", () => {
    renderNav({ withResize: false });
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it("stays out without the label, and keeps the fixed width", () => {
    const { aside } = renderNav({
      width: 200,
      labels: { resize: undefined },
    });
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
    expect(aside.style.width).toBe("");
  });

  it("reads as a named vertical separator, placed after the header row", () => {
    const { aside } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    expect(handle).toHaveAttribute("aria-orientation", "vertical");
    expect(handle).toHaveAttribute("tabindex", "0");
    expect(handle).toHaveAttribute("aria-valuenow", "200");
    expect(handle).toHaveAttribute("aria-valuemin", "72");
    expect(handle).toHaveAttribute("aria-valuemax", "270");
    // The header row is found as the aside's first child elsewhere.
    expect(aside.lastElementChild).toBe(handle);
  });

  it("draws a narrower stored width inline over the w-60 class", () => {
    const { aside } = renderNav({ width: 200 });
    expect(aside).toHaveClass("w-60");
    expect(aside.style.width).toBe("200px");
  });

  it("leaves the widest width to the class", () => {
    const { aside } = renderNav({ width: null });
    expect(aside).toHaveClass("w-60");
    expect(aside.style.width).toBe("");
  });

  it("keeps the handle on the closed rail, valued at the rail", () => {
    const { aside } = renderNav({ collapsed: true, width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    expect(handle).toHaveAttribute("aria-valuenow", "72");
    expect(aside).toHaveClass("w-16");
    expect(aside.style.width).toBe("");
  });

  it("asks the host for each key step", () => {
    const { onResize } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: false, width: 192 });
    fireEvent.keyDown(handle, { key: "End" });
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: false, width: 270 });
    fireEvent.keyDown(handle, { key: "Tab" });
    expect(onResize).toHaveBeenCalledTimes(2);
  });

  it("opens the closed rail from the keyboard at the floor", () => {
    const { onResize } = renderNav({ collapsed: true, width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: false, width: 137 });
  });
});

/*
 * jsdom has no PointerEvent: `fireEvent.pointerMove(el, { clientX })` drops
 * clientX, so a real MouseEvent is dispatched under the pointer event's name
 * (the same workaround as rightSidebarResizeThrottle.test.tsx), and the
 * pointer-capture methods jsdom lacks are stubbed.
 */
function firePointer(el: Element, type: string, clientX: number): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 0 }),
    );
  });
}

describe("SidebarNav width handle drag (#2987)", () => {
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    Element.prototype.hasPointerCapture = vi.fn(() => true);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(Element.prototype, "setPointerCapture");
    Reflect.deleteProperty(Element.prototype, "releasePointerCapture");
    Reflect.deleteProperty(Element.prototype, "hasPointerCapture");
  });

  it("measures from the width the drag started at, once per frame", () => {
    const { onResize } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    firePointer(handle, "pointerdown", 500);
    firePointer(handle, "pointermove", 480);
    firePointer(handle, "pointermove", 470);
    expect(onResize).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: false, width: 170 });
  });

  it("closes past the close line and flushes the release position", () => {
    const { onResize } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    firePointer(handle, "pointerdown", 500);
    // 200 - 120 = 80px, under the 81px line.
    firePointer(handle, "pointermove", 380);
    firePointer(handle, "pointerup", 380);
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: true });
  });

  it("holds at the floor between the floor and the close line", () => {
    const { onResize } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    firePointer(handle, "pointerdown", 500);
    firePointer(handle, "pointermove", 400);
    firePointer(handle, "pointerup", 400);
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: false, width: 137 });
  });

  it("starts a drag on the closed rail from the rail's width", () => {
    const { onResize } = renderNav({ collapsed: true, width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    firePointer(handle, "pointerdown", 72);
    firePointer(handle, "pointermove", 172);
    firePointer(handle, "pointerup", 172);
    expect(onResize).toHaveBeenLastCalledWith({ collapsed: false, width: 172 });
  });

  it("drops the width easing only while dragging", () => {
    const { aside } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    expect(aside).toHaveClass("transition-[width]");
    firePointer(handle, "pointerdown", 500);
    expect(aside).not.toHaveClass("transition-[width]");
    firePointer(handle, "pointerup", 500);
    expect(aside).toHaveClass("transition-[width]");
  });

  it("ignores moves with no drag in progress", () => {
    const { onResize } = renderNav({ width: 200 });
    const handle = screen.getByRole("separator", { name: "Sidebar width" });
    firePointer(handle, "pointermove", 300);
    firePointer(handle, "pointerup", 300);
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(onResize).not.toHaveBeenCalled();
  });
});
