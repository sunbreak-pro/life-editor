import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { BottomSheet } from "../src/components";

/*
 * BottomSheet's `avoidKeyboard` (#3212).
 *
 * The soft keyboard shrinks the VISUAL viewport and leaves `fixed inset-0` at
 * full height, so a sheet pinned to the bottom edge keeps its buttons under the
 * keys. With the prop the sheet is raised by the covered strip and capped at
 * what is still visible.
 *
 * jsdom has neither visualViewport nor layout, so the viewport is stubbed and
 * the inline styles that do the raising are what is pinned. Whether the last
 * button can really be reached is a check on a phone.
 */

const SCREEN_HEIGHT = 844;
const realInnerHeight = window.innerHeight;

/** Stands in for the phone's viewport; `set` plays the keyboard. */
function mockVisualViewport() {
  const listeners = new Set<() => void>();
  const vv = {
    width: 390,
    height: SCREEN_HEIGHT,
    offsetTop: 0,
    offsetLeft: 0,
    addEventListener: (_type: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) =>
      listeners.delete(fn),
  };
  Object.defineProperty(window, "visualViewport", {
    value: vv,
    configurable: true,
  });
  return {
    listeners,
    set(next: Partial<Pick<typeof vv, "height" | "offsetTop">>) {
      act(() => {
        Object.assign(vv, next);
        listeners.forEach((fn) => fn());
      });
    },
  };
}

function sheet(props?: Partial<Parameters<typeof BottomSheet>[0]>) {
  return (
    <BottomSheet
      open
      onClose={() => {}}
      title="Quick add"
      closeLabel="Close"
      avoidKeyboard
      {...props}
    >
      <input aria-label="Title" />
      <button type="button">Add</button>
    </BottomSheet>
  );
}

const panel = () => screen.getByRole("dialog");
const lift = () => panel().parentElement?.style.paddingBottom;
const cap = () => panel().style.maxHeight;

beforeEach(() => {
  window.innerHeight = SCREEN_HEIGHT;
});

afterEach(() => {
  // @ts-expect-error — clear the stub between tests.
  delete window.visualViewport;
  window.innerHeight = realInnerHeight;
});

describe("BottomSheet avoidKeyboard", () => {
  it("rises by the keyboard and lowers its cap, then goes back", () => {
    const viewport = mockVisualViewport();
    render(sheet());
    expect(lift()).toBe("");
    expect(cap()).toBe("");

    viewport.set({ height: 508 });
    expect(lift()).toBe("336px");
    // The class's cap with the visible height in place of the full 100dvh.
    expect(cap()).toBe("calc(508px - 2rem - env(safe-area-inset-top))");

    viewport.set({ height: SCREEN_HEIGHT });
    expect(lift()).toBe("");
    expect(cap()).toBe("");
  });

  it("counts what iOS has already scrolled as part of the lift", () => {
    const viewport = mockVisualViewport();
    render(sheet());

    viewport.set({ height: 508, offsetTop: 100 });
    expect(lift()).toBe("236px");
    // The room above the keyboard is the same wherever it was scrolled to.
    expect(cap()).toContain("508px");

    // Scrolled all the way: the sheet's foot is already on the keyboard.
    viewport.set({ offsetTop: 336 });
    expect(lift()).toBe("");
    expect(cap()).toContain("508px");
  });

  it("does not move for a shrink the size of a browser toolbar", () => {
    const viewport = mockVisualViewport();
    render(sheet());
    viewport.set({ height: SCREEN_HEIGHT - 60 });
    expect(lift()).toBe("");
    expect(cap()).toBe("");
  });

  it("is opt-in: another sheet neither moves nor listens", () => {
    const viewport = mockVisualViewport();
    render(sheet({ avoidKeyboard: undefined }));
    expect(viewport.listeners.size).toBe(0);
    viewport.set({ height: 508 });
    expect(lift()).toBe("");
    expect(cap()).toBe("");
  });

  it("leaves a full-screen panel alone", () => {
    const viewport = mockVisualViewport();
    render(sheet({ fullScreen: true }));
    viewport.set({ height: 508 });
    expect(lift()).toBe("");
    expect(cap()).toBe("");
  });

  it("stops listening once it closes", () => {
    const viewport = mockVisualViewport();
    const { rerender } = render(sheet());
    expect(viewport.listeners.size).toBeGreaterThan(0);
    rerender(sheet({ open: false }));
    expect(viewport.listeners.size).toBe(0);
  });

  it("keeps its usual place where the platform has no visualViewport", () => {
    render(sheet());
    expect(lift()).toBe("");
    expect(cap()).toBe("");
  });
});
