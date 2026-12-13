import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import {
  useLongPress,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
} from "../src/hooks/useLongPress";

/*
 * #3006 — the day list's long press, and its right-click, as one gesture.
 *
 * jsdom has no PointerEvent, so a finger is a MouseEvent typed "pointerdown"
 * with real coordinates (the workaround web/tests/notesSidebarLongPress uses).
 * Its `pointerType` is then undefined, which the hook reads as touch. Only the
 * timers are faked, so what is asserted is the time and the travel, never a
 * layout.
 */

function Rows({
  onLongPress,
  onClick,
}: {
  onLongPress: (key: string, el: HTMLElement) => void;
  onClick: (key: string) => void;
}) {
  const bind = useLongPress<string>(onLongPress);
  return (
    <ul>
      {["a", "b"].map((key) => (
        <li key={key} data-row={key} {...bind(key)}>
          <button type="button" onClick={() => onClick(key)}>
            row {key}
          </button>
        </li>
      ))}
    </ul>
  );
}

function setup() {
  const onLongPress = vi.fn();
  const onClick = vi.fn();
  render(<Rows onLongPress={onLongPress} onClick={onClick} />);
  const button = (key: string) =>
    screen.getByRole("button", { name: `row ${key}` });
  const row = (key: string) => button(key).closest("li") as HTMLElement;
  return { onLongPress, onClick, button, row };
}

function pointer(
  el: Element,
  type: string,
  x = 20,
  y = 20,
  extra: { pointerType?: string; button?: number } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    button: extra.button ?? 0,
    clientX: x,
    clientY: y,
  });
  if (extra.pointerType)
    Object.defineProperty(event, "pointerType", { value: extra.pointerType });
  act(() => {
    el.dispatchEvent(event);
  });
}

/** A finger's click: detail 1. A keyboard click (detail 0) is never swallowed. */
const TAP = { detail: 1 };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("useLongPress — the hold (#3006)", () => {
  it(`fires after ${LONG_PRESS_DELAY_MS}ms with the key and the bound element`, () => {
    const { onLongPress, button, row } = setup();
    pointer(button("b"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS - 1));
    expect(onLongPress).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress).toHaveBeenCalledWith("b", row("b"));
  });

  it("is a tap when the finger lifts early: the row's click runs", () => {
    const { onLongPress, onClick, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS / 2));
    pointer(button("a"), "pointerup");
    fireEvent.click(button("a"), TAP);
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledWith("a");
  });

  it("swallows the click the lifted finger sends after a hold", () => {
    const { onLongPress, onClick, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    pointer(button("a"), "pointerup");
    fireEvent.click(button("a"), TAP);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("prevents the touchend after a hold, so no compatibility click follows", () => {
    const { button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    const notCancelled = fireEvent.touchEnd(button("a"));
    expect(notCancelled).toBe(false);
  });

  it("swallows the click of a finger that stayed down long after the hold fired", () => {
    const { onLongPress, onClick, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    // The user watches the sheet open before letting go: far past the tail.
    act(() => void vi.advanceTimersByTime(3000));
    pointer(button("a"), "pointerup");
    const notCancelled = fireEvent.touchEnd(button("a"));
    fireEvent.click(button("a"), TAP);
    expect(notCancelled).toBe(false);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("does not open twice when a contextmenu arrives while the finger is still down", () => {
    const { onLongPress, row } = setup();
    pointer(row("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS + 3000));
    fireEvent.contextMenu(row("a"));
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("lets the next tap through after a hold", () => {
    const { onClick, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    pointer(button("a"), "pointerup");
    // No click followed the hold. The next press starts afresh.
    pointer(button("b"), "pointerdown");
    pointer(button("b"), "pointerup");
    fireEvent.click(button("b"), TAP);
    expect(onClick).toHaveBeenCalledWith("b");
  });

  it("never swallows a keyboard click (detail 0)", () => {
    const { onClick, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    fireEvent.click(button("a"), { detail: 0 });
    expect(onClick).toHaveBeenCalledWith("a");
  });
});

describe("useLongPress — what cancels a hold (#3006)", () => {
  it(`cancels when the finger travels more than ${LONG_PRESS_MOVE_TOLERANCE_PX}px`, () => {
    const { onLongPress, button } = setup();
    pointer(button("a"), "pointerdown", 20, 20);
    pointer(button("a"), "pointermove", 20, 20 + LONG_PRESS_MOVE_TOLERANCE_PX + 1);
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS * 2));
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("keeps the hold through a small wobble", () => {
    const { onLongPress, button } = setup();
    pointer(button("a"), "pointerdown", 20, 20);
    pointer(button("a"), "pointermove", 26, 26); // ~8.5px
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("cancels on pointercancel (the browser took the touch for a scroll)", () => {
    const { onLongPress, button } = setup();
    pointer(button("a"), "pointerdown");
    pointer(button("a"), "pointercancel");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS * 2));
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("cancels when something starts to scroll", () => {
    const { onLongPress, button } = setup();
    pointer(button("a"), "pointerdown");
    fireEvent.scroll(document.body);
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS * 2));
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it("does not time a mouse: a slow click stays a click", () => {
    const { onLongPress, onClick, button } = setup();
    pointer(button("a"), "pointerdown", 20, 20, { pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS * 2));
    pointer(button("a"), "pointerup", 20, 20, { pointerType: "mouse" });
    fireEvent.click(button("a"), TAP);
    expect(onLongPress).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledWith("a");
  });

  it("does not time a secondary button", () => {
    const { onLongPress, button } = setup();
    pointer(button("a"), "pointerdown", 20, 20, { button: 2 });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS * 2));
    expect(onLongPress).not.toHaveBeenCalled();
  });
});

describe("useLongPress — the right-click (#3006)", () => {
  it("answers a right-click at once and keeps the browser's menu off", () => {
    const { onLongPress, button, row } = setup();
    const notCancelled = fireEvent.contextMenu(button("a"));
    expect(notCancelled).toBe(false);
    expect(onLongPress).toHaveBeenCalledWith("a", row("a"));
  });

  it("does not open twice when Android's contextmenu follows the timer", () => {
    const { onLongPress, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    fireEvent.contextMenu(button("a"));
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it("does not open twice when Android's contextmenu comes before the timer", () => {
    const { onLongPress, onClick, button } = setup();
    pointer(button("a"), "pointerdown");
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS - 100));
    fireEvent.contextMenu(button("a"));
    act(() => void vi.advanceTimersByTime(LONG_PRESS_DELAY_MS));
    expect(onLongPress).toHaveBeenCalledTimes(1);
    // And the lifted finger's click is its tail.
    fireEvent.click(button("a"), TAP);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("leaves the next left click alone after a mouse right-click", () => {
    const { onClick, button } = setup();
    fireEvent.contextMenu(button("a"));
    fireEvent.click(button("a"), TAP);
    expect(onClick).toHaveBeenCalledWith("a");
  });
});
