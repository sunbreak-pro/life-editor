import { useCallback, useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { isImeComposing } from "../../utils/imeGuard";
import { cn } from "../cn";
import {
  TIMECHART_LABEL_WIDTH,
  timechartLabelWidthKey,
} from "./timechartLabelWidth";
import type { TimechartLabelWidth } from "./useTimechartLabelWidth";

export interface TimechartLabelWidthHandleProps {
  resize: TimechartLabelWidth;
  /** Names the handle ("目標と Todo の列の幅"). */
  label: string;
  /** The tooltip: how to drag it and how to put it back. */
  title: string;
}

interface LabelDrag {
  pointerId: number;
  startX: number;
  startWidth: number;
}

/*
 * The label column's width handle (#3117), on the right edge of the column's
 * heading only: on the rows it would sit over every title's last letters.
 *
 * It straddles the column's edge, half over the dates' heading. The heading
 * cell is above that layer (z-[4] over the today tag's z-[2]), so the handle
 * is never hidden under a date or the 今日 tag.
 *
 * The drag's state is held here rather than in the width hook: the chart
 * turning narrow mid-drag unmounts the handle, and a drag left behind in the
 * hook would refuse every later press (a mouse's pointerId never changes).
 *
 * A drag measures from the press (the drawn width then plus how far the
 * pointer has moved), so it reads no layout and a test can drive it with its
 * own `clientX`. Every write goes to localStorage, so moves are committed once
 * per frame and the last one is flushed when the gesture ends or the handle
 * goes (RightSidebar #1103).
 */
export function TimechartLabelWidthHandle({
  resize,
  label,
  title,
}: TimechartLabelWidthHandleProps): React.JSX.Element {
  const { width, setWidth, resetWidth } = resize;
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
    if (queued !== null) setWidth(queued);
  }, [setWidth]);

  // The width a drag was about to write is kept when the handle goes.
  useEffect(() => flush, [flush]);

  const queue = (next: number): void => {
    pendingRef.current = next;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const queued = pendingRef.current;
      pendingRef.current = null;
      if (queued !== null) setWidth(queued);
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

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>): void => {
    // Ctrl + click is the context menu on macOS: its press arrives as button
    // 0 and the release may never follow.
    if (e.button !== 0 || e.ctrlKey || dragRef.current) return;
    // A drag across the titles would otherwise select their text.
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // An already-released pointer cannot be captured; the drag still works
      // while the pointer stays over the handle.
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startWidth: width,
    };
    setDragging(true);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    // A mouse moving with no button down lost its release somewhere (a menu,
    // a dialog): end the drag rather than follow a free cursor.
    if (e.pointerType === "mouse" && e.buttons === 0) {
      endDrag(e);
      return;
    }
    queue(drag.startWidth + (e.clientX - drag.startX));
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>): void => {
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
    setWidth(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-valuemin={TIMECHART_LABEL_WIDTH.min}
      aria-valuemax={TIMECHART_LABEL_WIDTH.max}
      aria-valuenow={width}
      aria-label={label}
      title={title}
      tabIndex={0}
      data-timechart-label-resize
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      // The browser can take the pointer without a pointerup (a menu); left
      // alone, the stale drag would refuse every later press.
      onLostPointerCapture={endDrag}
      onKeyDown={onKeyDown}
      onDoubleClick={() => {
        flush();
        resetWidth();
      }}
      // touch-none: a finger on the handle resizes the column instead of
      // scrolling the chart.
      className="group absolute inset-y-0 right-[-4px] z-[1] w-[8px] cursor-col-resize touch-none focus-visible:outline-none"
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-[3px] w-[2px]",
          // Two background classes cannot override each other through `cn`
          // (rules/frontend.md §Gotchas), so dragging picks one outright.
          dragging
            ? "bg-lumen-accent"
            : "bg-lumen-border-strong group-focus-visible:bg-lumen-accent",
        )}
      />
    </div>
  );
}
