import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import {
  minutesFromMidnight,
  minutesToTime,
  resolveDrag,
  type HourRange,
} from "../../utils/scheduleGridLayout";
import type { WeekTimeGridItem } from "./WeekTimeGrid";

/*
 * WeekTimeGrid's pointer machinery (#675, extracted from the component).
 *
 * The grid is otherwise presentational — axis, header, lane, blocks — and this
 * was the one part of it that thinks. It came out whole because it talks to the
 * rest through exactly three things: the items it previews onto, two DOM refs
 * it measures, and the host callbacks it fires. Nothing else in the render
 * touches drag state.
 *
 * The DECISION stays where it was: `resolveDrag` in scheduleGridLayout.ts, pure
 * and pinned in shared/tests/scheduleGridLayout.test.ts. Everything read from
 * the DOM is measured here and handed over as numbers, which is what lets the
 * rules be tested at all — jsdom reports every rect as zero.
 *
 * Behaviour is pinned end to end by shared/tests/weekTimeGrid.test.tsx (which
 * stubs the rects); shared/tests/useWeekTimeGridDrag.test.tsx covers the entry
 * guards, which need no geometry at all.
 */

/**
 * One drawn row. The item's id alone for anything on a single day; the days of
 * a longer event add which of them they are, so two can stand in one column
 * while one of them is being dragged over the other.
 */
export function weekItemRowKey(
  item: Pick<WeekTimeGridItem, "id" | "daySpan">,
): string {
  return item.daySpan ? `${item.id}#${item.daySpan.day}` : item.id;
}

/**
 * Live drag state held in a ref so the window listeners read fresh values.
 *
 * "place" (schedule redesign A-3 / #298): an all-day todo chip is dragged out
 * of the all-day lane into the time body to gain a start time. Unlike "move"
 * (delta from the block's own time origin) it has no time origin, so the drop
 * time is read from the ABSOLUTE pointer Y over the scroll body; the day comes
 * from the horizontal travel exactly as a "move" 's does (#1831), and the
 * write reuses `onMoveItem`.
 *
 * "shift" (#3181): the same lane, for a whole-day chip of an event of several
 * days. It only changes days, and the event moves as one.
 */
interface DragState {
  id: string;
  /** The one row that was grabbed: the event's other days stay put. */
  rowKey: string;
  /** That row's own day, set only for an event of several days. */
  spanDate: string | undefined;
  edge: "start" | "end" | undefined;
  mode: WeekTimeGridDragMode;
  startX: number;
  startY: number;
  /** Width of one day column in px (move = horizontal day mapping). */
  colWidth: number;
  /** Index of the dragged item's day within `dayKeys`. */
  origDayIdx: number;
  origStartMin: number;
  durationMin: number;
  moved: boolean;
  /** Latest snapped result, persisted on pointer-up. `allDay` = the pointer
   *  sits over the all-day lane/header (#562): "move" commits via
   *  onDropAllDay, "place" commits nothing (the chip never left the lane). */
  final: {
    dateISO: string;
    startMin: number;
    endMin: number;
    allDay: boolean;
    shift?: { days: number; minutes: number };
  } | null;
}

/** Optimistic preview applied to one item during a live drag. */
interface DragPreview {
  rowKey: string;
  date: string;
  startTime: string;
  endTime: string;
  /** "place" flips the previewed chip to timed so it leaves the all-day lane. */
  isAllDay?: boolean;
}

export type WeekTimeGridDragMode = "move" | "resize" | "place" | "shift";

export interface UseWeekTimeGridDragParams {
  items: WeekTimeGridItem[];
  /** The rendered day columns, left to right — a drag maps X onto this. */
  dayKeys: string[];
  hourHeight: number;
  hourRange: HourRange;
  snapMinutesStep: number;
  /** Seed length for a "place" drag, which has no duration of its own. */
  defaultCreateDuration: number;
  onMoveItem?: (
    id: string,
    dateISO: string,
    startISO: string,
    endISO: string,
  ) => void;
  /** See WeekTimeGridHandlers, whose members these are. */
  onShiftItem?: (id: string, by: { days: number; minutes: number }) => void;
  onResizeItem?: (id: string, endISO: string, rowDateISO?: string) => void;
  onDropAllDay?: (id: string, dateISO: string, fromDateISO?: string) => void;
  onSelectItem?: (id: string) => void;
  onItemActivate?: (id: string, pos: { x: number; y: number }) => void;
}

export interface WeekTimeGridDrag {
  /** True while a pointer is down on a draggable block. */
  dragging: boolean;
  /** Whether any drag is possible at all — drives cursors and touchAction. */
  dragInteractive: boolean;
  /** `items` with the live preview merged in, for bucketing and layout. */
  effectiveItems: WeekTimeGridItem[];
  beginDrag: (
    e: ReactPointerEvent,
    item: WeekTimeGridItem,
    mode: WeekTimeGridDragMode,
  ) => void;
  /**
   * The all-day lane's own bottom edge is the "dropped on the lane" boundary
   * (#563 put the lane inside the scroll box, so the scroll container's top is
   * no longer that edge). Must be attached by the component.
   */
  allDayLaneRef: RefObject<HTMLDivElement | null>;
  /**
   * The 00:00 origin for the absolute pointer→minutes mapping of a "place"
   * drag. Must be attached by the component.
   */
  timeGridRef: RefObject<HTMLDivElement | null>;
}

export function useWeekTimeGridDrag({
  items,
  dayKeys,
  hourHeight,
  hourRange,
  snapMinutesStep,
  defaultCreateDuration,
  onMoveItem,
  onShiftItem,
  onResizeItem,
  onDropAllDay,
  onSelectItem,
  onItemActivate,
}: UseWeekTimeGridDragParams): WeekTimeGridDrag {
  const [startHour, endHour] = hourRange;
  const allDayLaneRef = useRef<HTMLDivElement | null>(null);
  const timeGridRef = useRef<HTMLDivElement | null>(null);

  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const dragInteractive = !!(onMoveItem || onShiftItem || onResizeItem);

  // Merge any live drag preview onto the source items so both the bucketing and
  // the absolute layout reflect the optimistic position during a drag.
  const effectiveItems = useMemo(() => {
    if (!dragPreview) return items;
    return items.map((it) =>
      weekItemRowKey(it) === dragPreview.rowKey
        ? {
            ...it,
            date: dragPreview.date,
            startTime: dragPreview.startTime,
            endTime: dragPreview.endTime,
            // "place" flips an all-day chip to timed so it moves from the
            // all-day lane into the positioned time body during the drag.
            isAllDay: dragPreview.isAllDay ?? it.isAllDay,
          }
        : it,
    );
  }, [items, dragPreview]);

  const beginDrag = (
    e: ReactPointerEvent,
    item: WeekTimeGridItem,
    mode: WeekTimeGridDragMode,
  ) => {
    if (e.button !== 0) return;
    // move/resize act on timed blocks only; "place" is the sole path allowed to
    // start on an all-day chip (it gives it a time — A-3 / #298), beside
    // "shift", which starts nowhere else.
    if (mode !== "place" && mode !== "shift" && item.isAllDay) return;
    // An event of several days always moves as one, so its rows answer to
    // `onShiftItem` and never to the one-day write.
    const span = item.daySpan;
    if (mode === "shift" && !span) return;
    if (mode === "move" || mode === "shift" || mode === "place") {
      if (span ? !onShiftItem : !onMoveItem) return;
    }
    if (mode === "resize" && !onResizeItem) return;
    e.stopPropagation();
    /*
     * For a timed block ("move"/"resize") the offsetParent is its day column,
     * and that column's width maps a horizontal drag to a whole-day offset.
     *
     * For "place" the drag starts on an all-day chip, whose offsetParent is
     * the sticky header/lane wrapper (#563) — the width of the WHOLE week, not
     * of one day. That was harmless while a place kept its day; since #1831 it
     * would make every sideways drop resolve to an offset of zero, so the lane
     * CELL is measured instead. It is found by `closest()` rather than by
     * coordinates (rules/frontend.md §テスト環境の制約), and the lane shares
     * the time body's column template, so its width is a day's on both.
     *
     * "resize" ignores width either way.
     */
    const target = e.currentTarget as HTMLElement;
    const col =
      mode === "place" || mode === "shift"
        ? target.closest<HTMLElement>("[data-week-grid-allday]")
        : (target.offsetParent as HTMLElement | null);
    // "place": an all-day chip has no time origin — seed a default block anchored
    // at the top of the visible window; the real start comes from the absolute
    // pointer Y over the time body (onMove), and the day from the travel
    // across the lane cell measured above.
    const startMin =
      mode === "place" ? startHour * 60 : minutesFromMidnight(item.startTime);
    const durationMin =
      mode === "place"
        ? defaultCreateDuration
        : Math.max(
            minutesFromMidnight(item.endTime),
            startMin + snapMinutesStep,
          ) - startMin;
    dragRef.current = {
      id: item.id,
      rowKey: weekItemRowKey(item),
      spanDate: span ? item.date : undefined,
      // A last day shows the end; every other timed row is the first one.
      edge: span ? (span.day === 1 ? "start" : "end") : undefined,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      colWidth: col ? col.getBoundingClientRect().width : 0,
      origDayIdx: dayKeys.indexOf(item.date),
      origStartMin: startMin,
      durationMin,
      moved: false,
      final: null,
    };
    setDragging(true);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      // The decision itself is pure (`resolveDrag`, pinned in
      // shared/tests/scheduleGridLayout.test.ts). Everything read from the DOM
      // is measured here and handed over as numbers — which is what lets the
      // rules be tested at all, since jsdom reports every rect as zero.
      const laneEl = allDayLaneRef.current;
      const gridEl = timeGridRef.current;
      const next = resolveDrag(
        d,
        { x: ev.clientX, y: ev.clientY },
        {
          dayKeys,
          hourHeight,
          hourRange,
          snapStep: snapMinutesStep,
          allDayLaneBottom: laneEl
            ? laneEl.getBoundingClientRect().bottom
            : null,
          timeGridTop: gridEl ? gridEl.getBoundingClientRect().top : null,
          canDropAllDay: !!onDropAllDay,
        },
      );
      if (!next) return;
      d.moved = true;
      d.final = {
        dateISO: next.dateISO,
        startMin: next.startMin,
        endMin: next.endMin,
        allDay: next.allDay,
        shift: next.shift,
      };
      setDragPreview({
        rowKey: d.rowKey,
        date: next.dateISO,
        startTime: minutesToTime(next.startMin),
        endTime: minutesToTime(next.endMin),
        isAllDay: next.previewIsAllDay,
      });
    };
    const onUp = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (d) {
        if (d.moved && d.final) {
          if (d.final.allDay) {
            // #562: released over the all-day lane. "move" hands the item to
            // the host to flip back to all-day; "place" writes nothing — the
            // chip never stopped being all-day.
            if (d.mode === "move") {
              if (d.spanDate === undefined)
                onDropAllDay?.(d.id, d.final.dateISO);
              else onDropAllDay?.(d.id, d.final.dateISO, d.spanDate);
            }
          } else if (d.final.shift) {
            const { days, minutes } = d.final.shift;
            // Back where it was picked up: nothing to write, and nothing for
            // an undo to take back.
            if (days !== 0 || minutes !== 0)
              onShiftItem?.(d.id, { days, minutes });
          } else if (d.mode === "move" || d.mode === "place") {
            // "place" writes through the same host callback as move — the host
            // routes a todo chip to updateNode(scheduledAt/…, isAllDay:false),
            // turning the all-day candidate into a timed block (A-3 / #298).
            onMoveItem?.(
              d.id,
              d.final.dateISO,
              minutesToTime(d.final.startMin),
              minutesToTime(d.final.endMin),
            );
          } else {
            const endISO = minutesToTime(d.final.endMin);
            if (d.spanDate === undefined) onResizeItem?.(d.id, endISO);
            else onResizeItem?.(d.id, endISO, d.spanDate);
          }
        } else {
          // Non-drag pointer-up = a click on a movable block (#297 guard). Open
          // the bubble anchored at the pointer, not the old rightSidebar select
          // (#299). This is the ONLY click route a draggable item has — an
          // all-day todo chip included — since a drag handler leaves no onClick
          // to fall back on (#564).
          if (onItemActivate)
            onItemActivate(d.id, { x: ev.clientX, y: ev.clientY });
          else onSelectItem?.(d.id);
        }
      }
      dragRef.current = null;
      setDragPreview(null);
      setDragging(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [
    dragging,
    dayKeys,
    hourHeight,
    hourRange,
    startHour,
    endHour,
    snapMinutesStep,
    onMoveItem,
    onShiftItem,
    onResizeItem,
    onDropAllDay,
    onSelectItem,
    onItemActivate,
  ]);

  return {
    dragging,
    dragInteractive,
    effectiveItems,
    beginDrag,
    allDayLaneRef,
    timeGridRef,
  };
}
