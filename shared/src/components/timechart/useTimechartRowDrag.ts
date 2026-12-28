import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useEscapeLayer } from "../../hooks/useDialogA11y";
import {
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_MOVE_TOLERANCE_PX,
} from "../../hooks/useLongPress";
import { isImeComposing } from "../../utils/imeGuard";
import type { TimechartRow } from "./buildTimechartRows";
import { passedDragThreshold } from "./timechartDrag";
import {
  moveTimechartRow,
  timechartDropIndex,
  timechartDropLine,
  timechartRowMove,
  timechartSiblings,
  type TimechartDropLine,
  type TimechartRowMove,
} from "./timechartReorder";
import { TIMECHART_KEY_COMMIT_DELAY_MS } from "./useGoalBarMove";

/*
 * Picking up a timechart row and putting it down among its siblings (#3213):
 * by mouse on its grip, by a held finger anywhere on its label, and with
 * ↑ / ↓ while the grip has focus. One instance serves the whole chart.
 *
 * Where a row would land is read from the DOM, never from the layout: the row
 * under the pointer is the event's target, found by its `data-row-key`, and
 * `timechartReorder` turns it into a place. So the pointer is NOT captured,
 * and a touch gives up the capture the browser hands it at the press; a
 * captured pointer would name the pressed row for the whole drag. The moves
 * are heard on window instead.
 *
 * A finger lifts the row after the hold every other row uses
 * (LONG_PRESS_DELAY_MS). Moving first is a scroll, as anywhere on the chart,
 * which is why no `touch-action` is set. Once lifted, `touchmove` is
 * default-prevented, or the browser would take the first move for a scroll and
 * cancel the pointer. `useLongPress` itself does not fit: it also answers a
 * right-click, and its press ends when the finger leaves the row.
 *
 * The keys move the row at once and save when they have been still for
 * TIMECHART_KEY_COMMIT_DELAY_MS, when the grip loses focus, or when the chart
 * goes away: one save and one undo for a run of presses, as the bars do
 * (useGoalBarMove). A press anywhere and any other key save it too. Either may
 * be an Undo, which has to find this move on the history: the header's button
 * does not take the focus, and Ctrl + Z is pressed on the grip itself. A
 * re-read that changes the siblings in the meantime drops the draft, since its
 * place was counted among the old ones.
 *
 * Escape and a cancelled pointer put the row back and save nothing. The click
 * the browser sends after a drag is swallowed, so a drop picks no row. So is
 * the click Enter and Space send on the grip, whose name says it arranges the
 * row; a press with the mouse or a finger still picks it.
 */

export interface UseTimechartRowDragOptions {
  /** The rows as saved, after the filter and the folds. */
  rows: readonly TimechartRow[];
  /** Save a move. Absent, no row moves. */
  onMove?: (move: TimechartRowMove) => void;
  /**
   * The keys left the row in this place (from 1) of `total`. The grip keeps
   * its name, so the host announces it.
   */
  onKeyMove?: (key: string, place: number, total: number) => void;
}

export interface TimechartRowLabelHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onClickCapture: (e: ReactMouseEvent<HTMLElement>) => void;
}

export interface TimechartGripHandlers {
  onClick: (e: ReactMouseEvent<HTMLElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  onBlur: () => void;
}

export interface TimechartRowDrag {
  /** `rows` with the keys' move drawn before it is saved. */
  rows: readonly TimechartRow[];
  /** The row has a sibling to trade places with. */
  isMovable: (key: string) => boolean;
  /** The row being dragged. */
  heldKey: string | null;
  /** Where it would land; null when a drop there moves nothing. */
  dropLine: TimechartDropLine | null;
  /** For the label cell, which holds the `data-timechart-grip` element. */
  labelHandlers: (key: string) => TimechartRowLabelHandlers;
  gripHandlers: (key: string) => TimechartGripHandlers;
}

interface PointerDrag {
  pointerId: number;
  key: string;
  startX: number;
  startY: number;
  /** A finger or a pen, which lifts the row by holding still. */
  touch: boolean;
  lifted: boolean;
  /** The row last under the pointer: where the line is, and the drop goes. */
  overKey: string | null;
}

interface KeyDraft {
  key: string;
  to: number;
  /** The siblings `to` was counted among. */
  siblings: readonly string[];
}

const NO_SIBLINGS: ReadonlyMap<string, readonly string[]> = new Map();

function sameKeys(
  a: readonly string[] | undefined,
  b: readonly string[],
): boolean {
  return (
    a !== undefined && a.length === b.length && a.every((k, i) => k === b[i])
  );
}

function rowKeyAt(target: EventTarget | null): string | null {
  return target instanceof Element
    ? (target.closest("[data-row-key]")?.getAttribute("data-row-key") ?? null)
    : null;
}

export function useTimechartRowDrag({
  rows,
  onMove,
  onKeyMove,
}: UseTimechartRowDragOptions): TimechartRowDrag {
  const enabled = onMove !== undefined;
  const siblings = useMemo(
    () => (enabled ? timechartSiblings(rows) : NO_SIBLINGS),
    [enabled, rows],
  );
  // The lifted row and the row under the pointer. The place is worked out
  // from them on each render, so a re-read mid-drag cannot leave it stale.
  const [held, setHeld] = useState<{
    key: string;
    overKey: string | null;
  } | null>(null);
  const [draft, setDraftState] = useState<KeyDraft | null>(null);

  const latest = useRef({ rows, siblings, onMove, onKeyMove });
  useLayoutEffect(() => {
    latest.current = { rows, siblings, onMove, onKeyMove };
  });
  const dragRef = useRef<PointerDrag | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swallowClick = useRef(false);
  const draftRef = useRef<KeyDraft | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The row the keys are moving, to keep on screen.
  const keyRow = useRef<Element | null>(null);

  const setDraft = useCallback((next: KeyDraft | null): void => {
    if (keyTimer.current !== null) clearTimeout(keyTimer.current);
    keyTimer.current = null;
    draftRef.current = next;
    setDraftState(next);
  }, []);

  /** Save the keys' move now, unless its siblings are no longer the same. */
  const commitKeys = useCallback((): void => {
    const pending = draftRef.current;
    if (!pending) return;
    setDraft(null);
    const { rows: saved, siblings: now, onMove: save } = latest.current;
    if (!sameKeys(now.get(pending.key), pending.siblings)) return;
    const move = timechartRowMove(saved, pending.key, pending.to);
    if (move) save?.(move);
  }, [setDraft]);

  // A chart that goes away still saves the move its keys made.
  useEffect(() => commitKeys, [commitKeys]);

  /** The drag is over, however it ended; the row is drawn where it is saved. */
  const endDrag = useCallback((): void => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    dragRef.current = null;
    setHeld(null);
  }, []);

  const lift = useCallback((): void => {
    const drag = dragRef.current;
    if (!drag) return;
    drag.lifted = true;
    setHeld({ key: drag.key, overKey: null });
  }, []);

  useEscapeLayer({
    open: held !== null,
    onEscape: useCallback(() => {
      // The button is still down: its release sends a click, which belongs to
      // the drag just dropped.
      swallowClick.current = true;
      endDrag();
    }, [endDrag]),
  });

  // Inert unless a press is being followed. On window: the pointer leaves the
  // pressed row, and `touchmove` has to be registered non-passive, and before
  // the touch begins, for its default to be prevented at all.
  useEffect(() => {
    const following = (e: PointerEvent): PointerDrag | null =>
      dragRef.current?.pointerId === e.pointerId ? dragRef.current : null;

    const onPointerMove = (e: PointerEvent): void => {
      const drag = following(e);
      if (!drag) return;
      // A mouse moving with no button down lost its release somewhere.
      if (e.pointerType === "mouse" && e.buttons === 0) {
        endDrag();
        return;
      }
      if (!drag.lifted) {
        const dx = e.clientX - drag.startX;
        const dy = e.clientY - drag.startY;
        if (drag.touch) {
          if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE_PX) endDrag();
          return;
        }
        if (!passedDragThreshold(dx) && !passedDragThreshold(dy)) return;
        lift();
      }
      const overKey = rowKeyAt(e.target);
      if (overKey === drag.overKey) return;
      drag.overKey = overKey;
      setHeld({ key: drag.key, overKey });
    };
    const onPointerUp = (e: PointerEvent): void => {
      const drag = following(e);
      if (!drag) return;
      endDrag();
      if (!drag.lifted) return;
      swallowClick.current = true;
      const { rows: saved, onMove: save } = latest.current;
      const to =
        drag.overKey === null
          ? null
          : timechartDropIndex(saved, drag.key, drag.overKey);
      const move = to === null ? null : timechartRowMove(saved, drag.key, to);
      if (move) save?.(move);
    };
    const onPointerCancel = (e: PointerEvent): void => {
      if (following(e)) endDrag();
    };
    const onScroll = (): void => {
      if (dragRef.current?.touch && !dragRef.current.lifted) endDrag();
    };
    const onTouchMove = (e: TouchEvent): void => {
      if (dragRef.current?.lifted && e.cancelable) e.preventDefault();
    };
    // Android raises this for the same hold, and its menu would take the touch.
    const onContextMenu = (e: MouseEvent): void => {
      if (dragRef.current?.touch) e.preventDefault();
    };

    // Capture, so the keys' move is saved before what was pressed acts. The
    // click is for a press that sends no pointer, as assistive tech may.
    window.addEventListener("pointerdown", commitKeys, true);
    window.addEventListener("click", commitKeys, true);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("pointerdown", commitKeys, true);
      window.removeEventListener("click", commitKeys, true);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("contextmenu", onContextMenu);
      endDrag();
    };
  }, [commitKeys, endDrag, lift]);

  // A row the keys carry off the edge of the chart is brought back into view.
  useLayoutEffect(() => {
    if (draft) keyRow.current?.scrollIntoView?.({ block: "nearest" });
  }, [draft]);

  const isMovable = (key: string): boolean =>
    (siblings.get(key)?.length ?? 0) > 1;

  const labelHandlers = (key: string): TimechartRowLabelHandlers => ({
    onPointerDown: (e) => {
      // A drag that sent no click must not eat the next press.
      swallowClick.current = false;
      // Ctrl + click is the context menu on macOS.
      if (e.button !== 0 || e.ctrlKey || dragRef.current) return;
      if (!isMovable(key)) return;
      const touch = e.pointerType === "touch" || e.pointerType === "pen";
      const target = e.target as Element;
      if (!touch && !target.closest("[data-timechart-grip]")) return;
      dragRef.current = {
        pointerId: e.pointerId,
        key,
        startX: e.clientX,
        startY: e.clientY,
        touch,
        lifted: false,
        overKey: null,
      };
      if (!touch) return;
      if (target.hasPointerCapture?.(e.pointerId)) {
        target.releasePointerCapture(e.pointerId);
      }
      holdTimer.current = setTimeout(lift, LONG_PRESS_DELAY_MS);
    },
    onClickCapture: (e) => {
      // `detail` is 0 for a click made with a key, which no drag sent.
      if (!swallowClick.current || e.detail === 0) return;
      swallowClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  });

  const gripHandlers = (key: string): TimechartGripHandlers => ({
    onClick: (e) => {
      if (e.detail === 0) e.stopPropagation();
    },
    onKeyDown: (e) => {
      if (isImeComposing(e)) return;
      const { siblings: now, onKeyMove: announce } = latest.current;
      const list = now.get(key);
      if (!list) return;
      const pending = draftRef.current;
      const current =
        pending?.key === key && sameKeys(list, pending.siblings)
          ? pending.to
          : list.indexOf(key);
      if (e.key === "Escape") {
        if (!pending) return;
        setDraft(null);
        announce?.(key, list.indexOf(key) + 1, list.length);
        // Only an Escape that undid a move is ours.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") {
        commitKeys();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // The arrows would otherwise scroll the chart under the row.
      e.preventDefault();
      if (dragRef.current) return;
      const to = current + (e.key === "ArrowUp" ? -1 : 1);
      if (to < 0 || to >= list.length) return;
      keyRow.current = e.currentTarget.closest("[data-row-key]");
      setDraft({ key, to, siblings: list });
      keyTimer.current = setTimeout(commitKeys, TIMECHART_KEY_COMMIT_DELAY_MS);
      announce?.(key, to + 1, list.length);
    },
    onBlur: commitKeys,
  });

  const shown = useMemo(
    () =>
      draft && sameKeys(siblings.get(draft.key), draft.siblings)
        ? moveTimechartRow(rows, draft.key, draft.to)
        : rows,
    [rows, siblings, draft],
  );
  const dropAt =
    held && held.overKey !== null
      ? timechartDropIndex(rows, held.key, held.overKey)
      : null;

  return {
    rows: shown,
    isMovable,
    heldKey: held?.key ?? null,
    dropLine:
      held && dropAt !== null ? timechartDropLine(rows, held.key, dropAt) : null,
    labelHandlers,
    gripHandlers,
  };
}
