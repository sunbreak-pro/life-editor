import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import type { Goal } from "../../types/goal";
import { isImeComposing } from "../../utils/imeGuard";
import {
  dragDayDelta,
  moveDaySpan,
  passedDragThreshold,
  sameDaySpan,
  type TimechartDayBounds,
  type TimechartDaySpan,
  type TimechartDragMode,
} from "./timechartDrag";

/*
 * Moving one goal's bar on the Schedule timechart (#3067), by pointer and by
 * keyboard. The draft lives here, inside the one bar, so a drag redraws that
 * bar and nothing else in the chart.
 *
 * Every date decision is `timechartDrag`'s; this hook only measures a px
 * difference (`clientX` now minus `clientX` at the press) and hands it over
 * with the px a day takes. Nothing reads the layout, so a test can drive it
 * with its own `clientX` (jsdom has no layout — CLAUDE.md §7.1).
 *
 * The keyboard saves once per burst, not once per press: ← / → move the draft,
 * and the save goes out when the keys have been still for
 * `TIMECHART_KEY_COMMIT_DELAY_MS`, or when the bar loses focus. Saving on each
 * press would put ten writes and ten undo steps behind a ten-day move.
 *
 * While a pointer drag is live, and while a save is waiting on the host, the
 * bar takes no second move: a second write racing the first could land in
 * either order.
 *
 * A press picks the bar's goal (#3068): the bar is a button, so a click, Enter
 * and Space all reach `onPress`. A drag past the threshold is not a press,
 * though the browser still sends a click after its pointerup; that one click
 * is swallowed.
 */

/** A goal's new first and last day, both `YYYY-MM-DD`. */
export interface TimechartGoalMove {
  goal: Goal;
  startDate: string;
  endDate: string;
}

/** How long the arrow keys have to be still before their move is saved. */
export const TIMECHART_KEY_COMMIT_DELAY_MS = 600;

export interface UseGoalBarMoveOptions {
  goal: Goal;
  /** The bar's first and last day as saved. */
  span: TimechartDaySpan;
  /** The track's px per day — a pointer's travel is divided by it. */
  pxPerDay: number;
  /** The shown days; a move never takes the bar wholly out of them. */
  bounds: TimechartDayBounds;
  /**
   * Save the move. The host draws it at once and puts it back itself when the
   * write fails; the bar only waits for it to settle.
   */
  onMove: (move: TimechartGoalMove) => Promise<void>;
  /** The bar was pressed, not dragged. */
  onPress?: () => void;
}

export interface GoalBarMoveHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (e: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  onBlur: () => void;
  onClick: () => void;
}

export interface GoalBarMove {
  /** Where the bar is drawn while it is being moved or saved; null otherwise. */
  draft: TimechartDaySpan | null;
  /** A pointer is dragging the bar. */
  dragging: boolean;
  /** A save is out and the bar takes no other move. */
  busy: boolean;
  handlers: GoalBarMoveHandlers;
}

interface PointerDrag {
  pointerId: number;
  mode: TimechartDragMode;
  startX: number;
  origin: TimechartDaySpan;
  moved: boolean;
}

export function useGoalBarMove({
  goal,
  span,
  pxPerDay,
  bounds,
  onMove,
  onPress,
}: UseGoalBarMoveOptions): GoalBarMove {
  const [draft, setDraftState] = useState<TimechartDaySpan | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  // The handlers and the timer read these, so a callback made in an earlier
  // render never acts on an earlier goal, span or host.
  const latest = useRef({ goal, span, pxPerDay, bounds, onMove, onPress });
  useLayoutEffect(() => {
    latest.current = { goal, span, pxPerDay, bounds, onMove, onPress };
  });
  // Set when a drag ends: the click the browser sends after its pointerup.
  const swallowClick = useRef(false);
  const draftRef = useRef<TimechartDaySpan | null>(null);
  const dragRef = useRef<PointerDrag | null>(null);
  const busyRef = useRef(false);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(false);

  const setDraft = useCallback((next: TimechartDaySpan | null): void => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const clearKeyTimer = useCallback((): void => {
    if (keyTimer.current !== null) {
      clearTimeout(keyTimer.current);
      keyTimer.current = null;
    }
  }, []);

  /** Save `next` once, unless it is where the bar already is. */
  const commit = useCallback(
    (next: TimechartDaySpan): void => {
      clearKeyTimer();
      const { goal: current, span: saved, onMove: save } = latest.current;
      if (sameDaySpan(next, saved)) {
        if (mounted.current) setDraft(null);
        return;
      }
      busyRef.current = true;
      if (mounted.current) {
        setBusy(true);
        setDraft(next);
      }
      void Promise.resolve()
        .then(() =>
          save({ goal: current, startDate: next.start, endDate: next.end }),
        )
        // The host reports a failed write and puts the bar back itself; a
        // throw that still reaches here must not leave the bar locked.
        .catch(() => undefined)
        .finally(() => {
          busyRef.current = false;
          if (!mounted.current) return;
          setBusy(false);
          setDraft(null);
        });
    },
    [clearKeyTimer, setDraft],
  );

  /** Save a keyboard draft now rather than after the pause. */
  const flushKeys = useCallback((): void => {
    if (keyTimer.current === null) return;
    const pending = draftRef.current;
    clearKeyTimer();
    if (pending) commit(pending);
  }, [clearKeyTimer, commit]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // A bar that leaves the screen (the tab closed, its parent folded) still
      // saves the move its keys made.
      flushKeys();
    };
  }, [flushKeys]);

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>): void => {
    // Ctrl + click is the context menu on macOS: its press arrives as button
    // 0 and the release may never follow.
    // A drag that sent no click (a touch) must not eat the next press.
    swallowClick.current = false;
    if (e.button !== 0 || e.ctrlKey || busyRef.current || dragRef.current) {
      return;
    }
    if (keyTimer.current !== null) {
      // The keys' move goes out first; this press then waits for it.
      flushKeys();
      return;
    }
    const edge = (e.target as Element | null)
      ?.closest?.("[data-edge]")
      ?.getAttribute("data-edge");
    const mode: TimechartDragMode =
      edge === "start" || edge === "end" ? edge : "move";
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // An already-released pointer cannot be captured; the drag still works
      // while the pointer stays over the bar.
    }
    dragRef.current = {
      pointerId: e.pointerId,
      mode,
      startX: e.clientX,
      origin: { ...latest.current.span },
      moved: false,
    };
  };

  /** Drop a drag whose release will not come, and put the bar back. */
  const abandonDrag = (): void => {
    dragRef.current = null;
    setDragging(false);
    setDraft(null);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    // A mouse moving with no button down lost its release somewhere (a menu,
    // a dialog): end the drag rather than follow a free cursor.
    if (e.pointerType === "mouse" && e.buttons === 0) {
      abandonDrag();
      return;
    }
    const dx = e.clientX - drag.startX;
    if (!drag.moved) {
      if (!passedDragThreshold(dx)) return;
      drag.moved = true;
      setDragging(true);
    }
    const { pxPerDay: perDay, bounds: shown } = latest.current;
    const next = moveDaySpan(
      drag.origin,
      drag.mode,
      dragDayDelta(dx, perDay),
      shown,
    );
    const now = draftRef.current ?? drag.origin;
    if (!sameDaySpan(next, now)) setDraft(next);
  };

  const endDrag = (e: ReactPointerEvent<HTMLElement>): PointerDrag | null => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return null;
    dragRef.current = null;
    setDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Released already (the pointer left the window): nothing to undo.
    }
    return drag;
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLElement>): void => {
    const drag = endDrag(e);
    // Not past the threshold: a press, which moves nothing.
    if (!drag || !drag.moved) return;
    swallowClick.current = true;
    const final = draftRef.current;
    if (final) commit(final);
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLElement>): void => {
    if (endDrag(e)) setDraft(null);
  };

  // The capture can go without a pointerup or a pointercancel (the browser
  // took the pointer for a menu). Left alone, the stale drag would refuse
  // every later press on this bar. A normal release has cleared the drag by
  // the time this fires, so it is then a no-op.
  const onLostPointerCapture = (e: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    abandonDrag();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>): void => {
    // Enter and Space after a drag are presses of their own.
    swallowClick.current = false;
    if (isImeComposing(e)) return;
    if (e.key === "Escape") {
      if (dragRef.current) {
        // The button is still down: its release sends a click, which belongs
        // to the drag just dropped and must not pick the bar.
        swallowClick.current = dragRef.current.moved;
        abandonDrag();
      } else if (keyTimer.current !== null) {
        clearKeyTimer();
        setDraft(null);
      } else {
        return;
      }
      // Only an Escape that undid a move is ours; any other one is left to
      // whatever is open around the chart.
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    // Alt / Ctrl / Meta arrows belong to the browser and the system.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    // The arrows would otherwise scroll the chart sideways under the bar.
    e.preventDefault();
    if (busyRef.current || dragRef.current) return;
    const { span: saved, bounds: shown } = latest.current;
    const from = draftRef.current ?? saved;
    const step = e.key === "ArrowLeft" ? -1 : 1;
    const next = moveDaySpan(from, e.shiftKey ? "end" : "move", step, shown);
    setDraft(next);
    clearKeyTimer();
    keyTimer.current = setTimeout(() => {
      keyTimer.current = null;
      commit(next);
    }, TIMECHART_KEY_COMMIT_DELAY_MS);
  };

  return {
    draft,
    dragging,
    busy,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onLostPointerCapture,
      onKeyDown,
      onBlur: flushKeys,
      onClick: () => {
        if (swallowClick.current) {
          swallowClick.current = false;
          return;
        }
        latest.current.onPress?.();
      },
    },
  };
}
