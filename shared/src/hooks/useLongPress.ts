import {
  useCallback,
  useEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type TouchEvent,
} from "react";

/*
 * A row's long press on touch, and its right-click, as one gesture (#3006).
 *
 * One hook for a whole list: it hands back `bind(key)`, so the rows of a list
 * rendered by a loop share one timer instead of each calling a hook. One
 * finger presses at a time, so one timer is enough.
 *
 * WHY a timer and not `contextmenu` alone: iOS Safari raises no `contextmenu`
 * for a held finger on an ordinary element. Android Chrome does, at its own
 * threshold, which can land before or after the timer — whichever comes first
 * opens, and the other is dropped (the same rule as TagHubItemGroups, #2224).
 * A mouse never starts the timer: Desktop has the right-click, and a slow
 * click there must stay a click.
 *
 * A press stops being a press when the finger travels more than
 * LONG_PRESS_MOVE_TOLERANCE_PX, when anything starts to scroll, or on
 * `pointercancel` (which the browser sends when it takes the touch over for a
 * scroll). Lifting early is a tap: the row's own click runs as it always has.
 *
 * What follows a press that fired is its tail, and is swallowed for
 * LONG_PRESS_TAIL_MS so one press is one open:
 *   - `touchend` is default-prevented. That stops the compatibility mousedown
 *     and click the browser sends next, which would otherwise land on the
 *     backdrop of the sheet that just opened under the finger and close it.
 *   - a click that still gets through (capture phase, so the row's own
 *     onClick never sees it). A keyboard click has detail 0 and never follows
 *     a hold, so it is left alone.
 *   - Android's `contextmenu` for the same hold.
 * The tail is timed from the LIFT, not from the moment the press fired: a
 * user watches the sheet open before letting go, and a finger that stays down
 * a second longer would otherwise send its click after the tail had run out —
 * onto the row (completing the todo) or onto the sheet's backdrop (closing
 * it). While the finger that fired is still down, everything belongs to it.
 * The tail is reset on the next press, so a quick tap after a hold is a tap.
 *
 * jsdom has no PointerEvent, so tests send MouseEvents typed "pointerdown":
 * `pointerType` is then undefined and reads as touch, which is what the tests
 * mean by it.
 */

/** How long a finger has to stay down — about the platform's own hold. */
export const LONG_PRESS_DELAY_MS = 500;

/** Travel that turns a press into a scroll or a drag and cancels it. */
export const LONG_PRESS_MOVE_TOLERANCE_PX = 10;

/** How long after the lift the events that follow still belong to the press. */
const LONG_PRESS_TAIL_MS = 800;

export interface LongPressBinding {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onTouchEnd: (event: TouchEvent<HTMLElement>) => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
}

/**
 * `onLongPress(key, element)` runs for a held finger and for a right-click
 * (Shift+F10 and the menu key raise the same event). `element` is the one the
 * binding is spread on, so a host can place a panel against it. The browser's
 * own menu is never shown on a bound element.
 */
export function useLongPress<K>(
  onLongPress: (key: K, element: HTMLElement) => void,
): (key: K) => LongPressBinding {
  // The latest callback, read when the press fires rather than when it began.
  const callback = useRef(onLongPress);
  useEffect(() => {
    callback.current = onLongPress;
  }, [onLongPress]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const firedAt = useRef(Number.NEGATIVE_INFINITY);
  // The finger that fired is still on the glass.
  const held = useRef(false);
  const stopWatchingScroll = useRef<(() => void) | null>(null);

  const cancel = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
    stopWatchingScroll.current?.();
    stopWatchingScroll.current = null;
  }, []);

  // A row that unmounts mid-press (the list re-sorts under the finger) must
  // not open anything half a second later.
  useEffect(() => cancel, [cancel]);

  const inTail = (): boolean =>
    held.current || Date.now() - firedAt.current < LONG_PRESS_TAIL_MS;

  const fire = (key: K, element: HTMLElement): void => {
    cancel();
    firedAt.current = Date.now();
    held.current = true;
    callback.current(key, element);
  };

  // The end of a press, however it ends. One that fired starts its tail here.
  const lift = (): void => {
    if (held.current) firedAt.current = Date.now();
    held.current = false;
    cancel();
  };

  return (key: K): LongPressBinding => ({
    onPointerDown: (event) => {
      cancel();
      held.current = false;
      firedAt.current = Number.NEGATIVE_INFINITY;
      // A mouse has the right-click; a secondary button is that right-click.
      if (event.pointerType === "mouse" || event.button > 0) return;
      const element = event.currentTarget;
      origin.current = { x: event.clientX, y: event.clientY };
      // Capture, because `scroll` does not bubble: any scroller that starts
      // moving under the finger ends the press.
      const onScroll = (): void => cancel();
      document.addEventListener("scroll", onScroll, true);
      stopWatchingScroll.current = () =>
        document.removeEventListener("scroll", onScroll, true);
      timer.current = setTimeout(() => fire(key, element), LONG_PRESS_DELAY_MS);
    },
    onPointerMove: (event) => {
      const from = origin.current;
      if (!from) return;
      const travel = Math.hypot(event.clientX - from.x, event.clientY - from.y);
      if (travel > LONG_PRESS_MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: lift,
    onPointerCancel: lift,
    onPointerLeave: lift,
    onTouchEnd: (event) => {
      if (inTail() && event.cancelable) event.preventDefault();
    },
    onClickCapture: (event) => {
      if (!inTail() || event.detail === 0) return;
      firedAt.current = Number.NEGATIVE_INFINITY;
      event.preventDefault();
      event.stopPropagation();
    },
    onContextMenu: (event) => {
      event.preventDefault();
      // The same hold the timer already served.
      if (inTail()) return;
      // Android got there before the timer: the press is answered here, and
      // what the lifted finger sends next is its tail. A mouse right-click or
      // the keyboard's menu key has no press in progress and so no tail.
      if (origin.current !== null) {
        fire(key, event.currentTarget);
        return;
      }
      callback.current(key, event.currentTarget);
    },
  });
}
