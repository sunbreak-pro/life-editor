import { useCallback, useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { isImeComposing } from "../../utils/imeGuard";
import {
  clampTimechartLabelWidth,
  drawnTimechartLabelWidth,
  resolveTimechartLabelWidth,
  TIMECHART_LABEL_WIDTH,
  TIMECHART_LABEL_WIDTH_STORAGE_KEY,
  timechartLabelWidthKey,
} from "./timechartLabelWidth";

/*
 * The label column's width handle (#3117), the same gestures as SidebarNav's
 * and RightSidebar's handles.
 *
 * A drag measures from the press (the drawn width then plus how far the
 * pointer has moved), so it reads no layout and a test can drive it with its
 * own `clientX`. A press that does not move writes nothing: a column drawn
 * narrower than its stored width would otherwise lose the stored one.
 *
 * Every write goes to localStorage, so moves are committed once per frame and
 * the last one is flushed when the gesture ends (RightSidebar #1103).
 */

export interface TimechartLabelWidthHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (e: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void;
  onDoubleClick: () => void;
}

export interface TimechartLabelWidth {
  /** The column's drawn width in px. */
  width: number;
  /** A pointer holds the handle. */
  dragging: boolean;
  handlers: TimechartLabelWidthHandlers;
}

interface LabelDrag {
  pointerId: number;
  startX: number;
  startWidth: number;
  moved: boolean;
}

/** `viewWidth`: the chart frame's measured width, 0 until it is measured. */
export function useTimechartLabelWidth(viewWidth: number): TimechartLabelWidth {
  const [stored, setStored] = useLocalStorage<number | null>(
    TIMECHART_LABEL_WIDTH_STORAGE_KEY,
    null,
  );
  const width = drawnTimechartLabelWidth(
    resolveTimechartLabelWidth(stored),
    viewWidth,
  );
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<LabelDrag | null>(null);
  const pendingRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const flush = useCallback((): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const queued = pendingRef.current;
    pendingRef.current = null;
    if (queued !== null) setStored(queued);
  }, [setStored]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const queue = (next: number): void => {
    pendingRef.current = next;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const queued = pendingRef.current;
      pendingRef.current = null;
      if (queued !== null) setStored(queued);
    });
  };

  const endDrag = (e: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    flush();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Released already (the pointer left the window): nothing to undo.
    }
  };

  return {
    width,
    dragging,
    handlers: {
      onPointerDown: (e) => {
        // Ctrl + click is the context menu on macOS: its press arrives as
        // button 0 and the release may never follow.
        if (e.button !== 0 || e.ctrlKey || dragRef.current) return;
        // A drag across the titles would otherwise select their text.
        e.preventDefault();
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // An already-released pointer cannot be captured; the drag still
          // works while the pointer stays over the handle.
        }
        dragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startWidth: width,
          moved: false,
        };
        setDragging(true);
      },
      onPointerMove: (e) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        // A mouse moving with no button down lost its release somewhere (a
        // menu, a dialog): end the drag rather than follow a free cursor.
        if (e.pointerType === "mouse" && e.buttons === 0) {
          endDrag(e);
          return;
        }
        const dx = e.clientX - drag.startX;
        if (!drag.moved) {
          if (dx === 0) return;
          drag.moved = true;
        }
        queue(clampTimechartLabelWidth(drag.startWidth + dx));
      },
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      // The browser can take the pointer without a pointerup (a menu); left
      // alone, the stale drag would refuse every later press.
      onLostPointerCapture: endDrag,
      onKeyDown: (e) => {
        if (isImeComposing(e)) return;
        // Alt / Ctrl / Meta keys belong to the browser and the system.
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        const next = timechartLabelWidthKey(e.key, e.shiftKey, width);
        if (next === null) return;
        // The handle sits in the chart's scroll box, which would otherwise
        // scroll sideways on the same key.
        e.preventDefault();
        // Keys step from the drawn width, so a frame queued by a drag must not
        // land after this press and undo it.
        flush();
        setStored(next);
      },
      onDoubleClick: () => {
        flush();
        setStored(TIMECHART_LABEL_WIDTH.default);
      },
    },
  };
}
