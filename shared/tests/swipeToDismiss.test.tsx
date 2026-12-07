import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useRef } from "react";
import type { ReactNode } from "react";
import {
  BottomSheet,
  MobileDrawer,
  RightSidebarPortal,
  RightSidebarToggle,
} from "../src/components";
import { RightSidebarProvider } from "../src/context";
import {
  useSwipeToDismiss,
  type SwipeDismissDirection,
} from "../src/hooks/useSwipeToDismiss";

/*
 * Swipe-to-close for the two mobile overlays (#792).
 *
 * The gesture is driven with pointer events carrying EXPLICIT clientX/clientY,
 * dispatched straight at the element. jsdom has no layout — every rect is 0
 * (CLAUDE.md §7.1) — so the hook's threshold is a fixed pixel count, and the
 * one measured position it reads (the drawer panel's box, for the band a close
 * may start in — #2925) is stubbed per test. jsdom also
 * lacks a PointerEvent constructor, so these are MouseEvents typed
 * "pointerdown"/etc.: React delegates on the event's TYPE and reads clientX /
 * clientY off the native event, which is all the hook touches.
 *
 * The two release outcomes the issue names — under the threshold springs back
 * (still open), over it closes — are pinned for both panels, plus the axis lock
 * that keeps a vertical scroll inside the drawer from being read as a dismiss.
 */

/** A pointer event jsdom can actually build, with the coordinates that matter. */
function pointerEvent(type: string, clientX: number, clientY: number): Event {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
}

/**
 * A touchmove jsdom can build. jsdom has no TouchEvent constructor either, so
 * the touch list is attached by hand — `touches.length` and `clientX/clientY`
 * are the whole surface the hook reads.
 */
function touchMove(clientX: number, clientY: number): Event {
  const event = new Event("touchmove", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", { value: [{ clientX, clientY }] });
  return event;
}

/**
 * One press-drag-release starting at (x, y). Moves in two steps so the first
 * one clears the hook's 8px axis-lock distance and the second lands where the
 * caller asked.
 */
function swipe(
  target: HTMLElement,
  {
    dx = 0,
    dy = 0,
    x = 0,
    y = 0,
  }: { dx?: number; dy?: number; x?: number; y?: number },
) {
  fireEvent(target, pointerEvent("pointerdown", x, y));
  fireEvent(
    target,
    pointerEvent(
      "pointermove",
      x + Math.sign(dx) * 10,
      y + Math.sign(dy) * 10,
    ),
  );
  fireEvent(target, pointerEvent("pointermove", x + dx, y + dy));
  fireEvent(target, pointerEvent("pointerup", x + dx, y + dy));
}

/*
 * The drawer's panel box (#2925). jsdom reports every rect as 0, which would
 * put every press "on the right edge", so the panel is given a real box: 360px
 * wide from the screen's left edge, the size it has on a phone. The band a
 * close may start in is the 44px along its right edge.
 */
const PANEL_RIGHT = 360;
const BAND_WIDTH = 44;
/** Inside the band along the panel's right edge. */
const IN_BAND_X = PANEL_RIGHT - 20;
/** Beside the panel, on the scrim. */
const SCRIM_X = PANEL_RIGHT + 20;
/** The middle of the panel — where the materials tag row sits. */
const MID_PANEL_X = PANEL_RIGHT / 2;

function boxOf(left: number, top: number, width: number, height: number) {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function givePanelBox(panel: HTMLElement): void {
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
    boxOf(0, 0, PANEL_RIGHT, 800),
  );
}

/** The sheet's drag strip — the handle + header wrapper, first child of the panel. */
function stripOf(dialog: HTMLElement): HTMLElement {
  const strip = dialog.firstElementChild;
  if (!(strip instanceof HTMLElement)) throw new Error("drag strip missing");
  return strip;
}

const DRAWER_LABELS = {
  title: "Details",
  close: "Close details",
  empty: "Nothing selected yet",
};

/** Opens the drawer and gives its panel the phone-sized box above. */
function renderOpenDrawer(content?: ReactNode) {
  render(
    <RightSidebarProvider>
      <RightSidebarToggle
        variant="hamburger"
        openLabel="Open details"
        closeLabel="Hide details"
      />
      {content && <RightSidebarPortal>{content}</RightSidebarPortal>}
      <MobileDrawer
        title={DRAWER_LABELS.title}
        closeLabel={DRAWER_LABELS.close}
        emptyLabel={DRAWER_LABELS.empty}
      />
    </RightSidebarProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open details" }));
  const dialog = screen.getByRole("dialog", { name: DRAWER_LABELS.title });
  givePanelBox(dialog);
  return dialog;
}

function drawerIsOpen(): boolean {
  return screen.queryByRole("dialog", { name: DRAWER_LABELS.title }) !== null;
}

describe("BottomSheet swipe-to-close", () => {
  function renderSheet(onClose: () => void) {
    render(
      <BottomSheet open onClose={onClose} title="Sheet" closeLabel="Close">
        <button type="button">inside</button>
      </BottomSheet>,
    );
    return screen.getByRole("dialog");
  }

  it("closes when the drag past the threshold is released", () => {
    const onClose = vi.fn();
    const dialog = renderSheet(onClose);

    swipe(stripOf(dialog), { dy: 120 });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("springs back and stays open when the drag stops short", () => {
    const onClose = vi.fn();
    const dialog = renderSheet(onClose);
    const strip = stripOf(dialog);

    fireEvent(strip, pointerEvent("pointerdown", 0, 0));
    fireEvent(strip, pointerEvent("pointermove", 0, 40));
    // Mid-drag the panel follows the finger.
    expect(dialog.style.transform).toBe("translateY(40px)");

    fireEvent(strip, pointerEvent("pointerup", 0, 40));

    expect(onClose).not.toHaveBeenCalled();
    // Released under the threshold, the panel returns to its resting place.
    expect(dialog.style.transform).toBe("");
  });

  it("ignores an upward drag — the sheet does not lift off its edge", () => {
    const onClose = vi.fn();
    const dialog = renderSheet(onClose);

    swipe(stripOf(dialog), { dy: -120 });

    expect(onClose).not.toHaveBeenCalled();
    expect(dialog.style.transform).toBe("");
  });

  it("still closes from the button after a swipe was abandoned", () => {
    const onClose = vi.fn();
    const dialog = renderSheet(onClose);

    swipe(stripOf(dialog), { dy: 20 });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog).toBeInTheDocument();
  });
});

describe("MobileDrawer swipe-to-close", () => {
  it("closes when the leftward drag past the threshold is released", () => {
    const dialog = renderOpenDrawer();

    swipe(dialog, { x: IN_BAND_X, dx: -120 });

    expect(
      screen.queryByRole("dialog", { name: DRAWER_LABELS.title }),
    ).not.toBeInTheDocument();
  });

  it("springs back and stays open when the drag stops short", () => {
    const dialog = renderOpenDrawer();

    fireEvent(dialog, pointerEvent("pointerdown", IN_BAND_X, 0));
    fireEvent(dialog, pointerEvent("pointermove", IN_BAND_X - 40, 0));
    expect(dialog.style.transform).toBe("translateX(-40px)");

    fireEvent(dialog, pointerEvent("pointerup", IN_BAND_X - 40, 0));

    expect(
      screen.getByRole("dialog", { name: DRAWER_LABELS.title }),
    ).toBeInTheDocument();
    expect(dialog.style.transform).toBe("");
  });

  it("leaves a vertical drag alone so scrolling the contents cannot close it", () => {
    const dialog = renderOpenDrawer();

    // Far past the threshold in distance, but along the axis the drawer does
    // not own — the press is handed back after the axis lock and never claimed.
    swipe(dialog, { x: IN_BAND_X, dy: 200 });

    expect(
      screen.getByRole("dialog", { name: DRAWER_LABELS.title }),
    ).toBeInTheDocument();
    expect(dialog.style.transform).toBe("");
  });

  it("ignores a rightward drag — the drawer only leaves by its own edge", () => {
    const dialog = renderOpenDrawer();

    swipe(dialog, { x: IN_BAND_X, dx: 200 });

    expect(
      screen.getByRole("dialog", { name: DRAWER_LABELS.title }),
    ).toBeInTheDocument();
  });
});


/*
 * #1402 — the dismiss gesture only lived on the panel, so a swipe that began
 * just beside the drawer did nothing and the user had to hit a moving edge with
 * a thumb. The same handlers now sit on the scrim as well.
 *
 * The bubbling case (a press INSIDE the panel, which runs both copies of the
 * handler) is covered by the suite above — those tests all fire at the panel,
 * and the events reach the scrim's copy too.
 */
describe("MobileDrawer swipe-to-close from outside the panel", () => {
  function scrimOf(dialog: HTMLElement): HTMLElement {
    const scrim = dialog.parentElement;
    if (!(scrim instanceof HTMLElement)) throw new Error("scrim missing");
    return scrim;
  }

  it("closes on a leftward drag begun beside the drawer", () => {
    const scrim = scrimOf(renderOpenDrawer());

    swipe(scrim, { x: SCRIM_X, dx: -120 });

    expect(
      screen.queryByRole("dialog", { name: DRAWER_LABELS.title }),
    ).not.toBeInTheDocument();
  });

  it("drags the panel with it, and springs back when it stops short", () => {
    const dialog = renderOpenDrawer();
    const scrim = scrimOf(dialog);

    fireEvent(scrim, pointerEvent("pointerdown", SCRIM_X, 0));
    fireEvent(scrim, pointerEvent("pointermove", SCRIM_X - 40, 0));
    expect(dialog.style.transform).toBe("translateX(-40px)");

    fireEvent(scrim, pointerEvent("pointerup", SCRIM_X - 40, 0));

    expect(
      screen.getByRole("dialog", { name: DRAWER_LABELS.title }),
    ).toBeInTheDocument();
    expect(dialog.style.transform).toBe("");
  });

  it("ignores a rightward drag on the scrim — that is not the exit axis", () => {
    const scrim = scrimOf(renderOpenDrawer());

    swipe(scrim, { x: SCRIM_X, dx: 200 });

    expect(
      screen.getByRole("dialog", { name: DRAWER_LABELS.title }),
    ).toBeInTheDocument();
  });

  it("keeps the tap-outside close it always had", () => {
    const scrim = scrimOf(renderOpenDrawer());

    fireEvent.mouseDown(scrim);

    expect(
      screen.queryByRole("dialog", { name: DRAWER_LABELS.title }),
    ).not.toBeInTheDocument();
  });
});

/*
 * #1204: on a real finger the browser claimed the pan and cancelled the pointer
 * stream at ~20px, so the 72px threshold was unreachable and the swipe closed
 * nothing. Both halves of the answer are pinned here — what the panel tells the
 * browser, and what the hook cancels when telling is not enough.
 */
describe("MobileDrawer touch defence", () => {
  it("declares its scrolling well vertical-only", () => {
    const dialog = renderOpenDrawer();

    const well = dialog.querySelector(".overflow-y-auto");

    expect(well).toHaveClass("touch-pan-y");
  });

  it("holds the browser off once the finger heads for the exit edge", () => {
    const dialog = renderOpenDrawer();

    fireEvent(dialog, pointerEvent("pointerdown", IN_BAND_X, 0));
    const move = touchMove(IN_BAND_X - 20, 2);
    fireEvent(window, move);

    expect(move.defaultPrevented).toBe(true);
  });

  it("leaves a finger scrolling the contents alone", () => {
    const dialog = renderOpenDrawer();

    fireEvent(dialog, pointerEvent("pointerdown", IN_BAND_X, 0));
    const move = touchMove(IN_BAND_X, 40);
    fireEvent(window, move);

    expect(move.defaultPrevented).toBe(false);
  });
});

/*
 * #2925 — a leftward flick along the materials tag row (a sideways scroller in
 * the middle of the panel) closed the drawer: the panel followed the finger and
 * the touch defence stopped the row from scrolling. A close may now start only
 * in the band along the panel's right edge or on the scrim beside it.
 */
describe("MobileDrawer swipe-to-close starts only at the panel's right edge", () => {
  it("leaves a leftward drag begun mid-panel to the contents", () => {
    const dialog = renderOpenDrawer();

    fireEvent(dialog, pointerEvent("pointerdown", MID_PANEL_X, 300));
    // The browser's first look at the pan comes before the pointer moves.
    const move = touchMove(MID_PANEL_X - 20, 300);
    fireEvent(window, move);
    fireEvent(dialog, pointerEvent("pointermove", MID_PANEL_X - 10, 300));
    fireEvent(dialog, pointerEvent("pointermove", MID_PANEL_X - 120, 300));
    // Mid-drag, the panel has not followed the finger.
    expect(dialog.style.transform).toBe("");
    fireEvent(dialog, pointerEvent("pointerup", MID_PANEL_X - 120, 300));

    expect(move.defaultPrevented).toBe(false);
    expect(drawerIsOpen()).toBe(true);
    expect(dialog.style.transform).toBe("");
  });

  it("lets a sideways scroller inside the panel keep its leftward flick", () => {
    const dialog = renderOpenDrawer(
      <div data-testid="tag-row" className="flex overflow-x-auto">
        <button type="button">Work</button>
      </div>,
    );
    const row = screen.getByTestId("tag-row");
    // The row really is inside the panel — otherwise this proves nothing.
    expect(dialog.contains(row)).toBe(true);

    fireEvent(row, pointerEvent("pointerdown", MID_PANEL_X, 120));
    const move = touchMove(MID_PANEL_X - 20, 120);
    fireEvent(window, move);
    fireEvent(row, pointerEvent("pointermove", MID_PANEL_X - 10, 120));
    fireEvent(row, pointerEvent("pointermove", MID_PANEL_X - 160, 120));
    expect(dialog.style.transform).toBe("");
    fireEvent(row, pointerEvent("pointerup", MID_PANEL_X - 160, 120));

    expect(move.defaultPrevented).toBe(false);
    expect(drawerIsOpen()).toBe(true);
  });

  it("starts a close from the band's innermost pixel", () => {
    const dialog = renderOpenDrawer();

    swipe(dialog, { x: PANEL_RIGHT - BAND_WIDTH, dx: -120 });

    expect(drawerIsOpen()).toBe(false);
  });

  it("does not start one a pixel further in", () => {
    const dialog = renderOpenDrawer();

    swipe(dialog, { x: PANEL_RIGHT - BAND_WIDTH - 1, dx: -120 });

    expect(drawerIsOpen()).toBe(true);
    expect(dialog.style.transform).toBe("");
  });

  it("still closes from the band and from the scrim", () => {
    const dialog = renderOpenDrawer();
    swipe(dialog, { x: IN_BAND_X, dx: -120 });
    expect(drawerIsOpen()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    const reopened = screen.getByRole("dialog", { name: DRAWER_LABELS.title });
    givePanelBox(reopened);
    const scrim = reopened.parentElement;
    if (!(scrim instanceof HTMLElement)) throw new Error("scrim missing");
    swipe(scrim, { x: SCRIM_X, dx: -120 });
    expect(drawerIsOpen()).toBe(false);
  });
});

/*
 * The band at the hook's own level: `onDismiss` is a spy here rather than the
 * drawer's close, and the sheet-shaped direction ("down") puts the band along
 * the panel's TOP edge — the one facing its scrim. No caller passes a band
 * with "down" today; this pins that the option means the same thing there.
 */
describe("useSwipeToDismiss start band", () => {
  function Harness({
    direction,
    onDismiss,
  }: {
    direction: SwipeDismissDirection;
    onDismiss: () => void;
  }) {
    const panelRef = useRef<HTMLDivElement | null>(null);
    const swipeState = useSwipeToDismiss({
      direction,
      onDismiss,
      bandPanelRef: panelRef,
    });
    return (
      <div
        ref={panelRef}
        data-testid="panel"
        data-offset={swipeState.offset}
        {...swipeState.handlers}
      />
    );
  }

  function renderHarness(direction: SwipeDismissDirection) {
    const onDismiss = vi.fn();
    render(<Harness direction={direction} onDismiss={onDismiss} />);
    const panel = screen.getByTestId("panel");
    // A sheet-like box for "down": 400px tall, its top edge 400px down.
    vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(
      direction === "down"
        ? boxOf(0, 400, 360, 400)
        : boxOf(0, 0, PANEL_RIGHT, 800),
    );
    return { panel, onDismiss };
  }

  it("does not call onDismiss for a left drag begun outside the band", () => {
    const { panel, onDismiss } = renderHarness("left");

    fireEvent(panel, pointerEvent("pointerdown", MID_PANEL_X, 0));
    fireEvent(panel, pointerEvent("pointermove", MID_PANEL_X - 40, 0));
    expect(panel.dataset.offset).toBe("0");
    fireEvent(panel, pointerEvent("pointerup", MID_PANEL_X - 120, 0));

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("calls onDismiss once for a left drag begun inside the band", () => {
    const { panel, onDismiss } = renderHarness("left");

    swipe(panel, { x: IN_BAND_X, dx: -120 });

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("puts the band along the top edge for a downward exit", () => {
    const { panel, onDismiss } = renderHarness("down");

    swipe(panel, { y: 600, dy: 120 });
    expect(onDismiss).not.toHaveBeenCalled();

    swipe(panel, { y: 420, dy: 120 });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
