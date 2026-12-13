import { useCallback, useState } from "react";
import { isTodoChip, unwrapTodoChipId } from "@life-editor/shared";
import { itemTapRoute } from "./todoChipPanel";
import type { SchedulePopover } from "./useScheduleOverlays";

/*
 * What the Calendar has PICKED, and the four gestures that pick it (#889,
 * extracted from CalendarTab). #3006 added a fifth for the side column's day
 * list, which places its panel against the row (handleAgendaRowContextMenu).
 *
 * The selection and the tap / activate / open-detail / context-menu handlers were spread across three hundred lines of the host with
 * the mutation layer, the filters and the creation flow interleaved between
 * them — and the four handlers answer ONE question with three near-identical
 * bodies:
 *
 *   1. Is this id even a schedule item? A todo chip's id is not, so it resolves
 *      none of the event surfaces (the grid ring, the narrow editor sheet) and
 *      must be routed to the chip's own panel instead (#564 / #626 / #761).
 *   2. Is this layout wide? The bubble is a Desktop surface; narrow answers the
 *      same press with the sheet the selection alone opens.
 *   3. Does the bubble open at all, and on which gesture (#355 / #1608)?
 *
 * Each of the three had drifted at least once — #564 left the chip answering a
 * drag but not a click, and #761 had to fix the long press separately from the
 * tap beside it because they were written twenty lines apart. `itemTapRoute` is
 * shared by the tap and the long press for exactly that reason, and having the
 * pair in one file is what keeps the next rule from landing on only one of them.
 *
 * Deliberately NOT here: the `pendingSelectEvent` effect (#503). It needs the
 * grid filters' `revealOnGrid`, and useScheduleGridFilters already takes this
 * hook's `setSelectedId` — so pulling it in would be a cycle. It stays at the
 * call site, where the prop it consumes is.
 *
 * Pure UI state and routing: no writes, no data, nothing to fetch. Which is why
 * it can be lifted at all.
 *
 * The lift itself changed nothing (#889) — every branch below was the code
 * that stood inline in CalendarTab. The one behaviour change since is #1608:
 * the bubble no longer waits for a possible double-click.
 */

/** Width of the panel a side-column row opens with a right-click (#3006). */
export const AGENDA_ROW_PANEL_WIDTH = 360;

/** Room between that panel and the column it stands beside. */
const AGENDA_ROW_PANEL_GAP = 8;

/**
 * The bubble's state, plus the width a row's panel asks for (#3006). Left
 * out, the bubble keeps the Schedule's own width (SCHEDULE_ITEM_PANEL_WIDTH).
 * Declared here, beside the one gesture that sets it, so the overlay state
 * (useScheduleOverlays) stays the plain anchor it was.
 */
export interface ScheduleRowPopover extends SchedulePopover {
  width?: number;
}

/**
 * Where a side-column row's panel opens on Desktop (#3006): to the LEFT of
 * the column, over the calendar, its top level with the row. Viewport rects
 * in, the panel's top-left out. Running off the bottom of the screen is the
 * popover's to fix — ItemActionPopover measures itself and moves up
 * (clampToViewport), as it does for every other anchor.
 */
export function agendaRowPanelAnchor(
  row: { top: number },
  column: { left: number },
  width: number = AGENDA_ROW_PANEL_WIDTH,
): { x: number; y: number } {
  return { x: column.left - width - AGENDA_ROW_PANEL_GAP, y: row.top };
}

export interface UseScheduleSelectionArgs {
  isWide: boolean;
  /**
   * Opens / closes the bubble. #1608 made this the ONLY timing there is —
   * every gesture below writes it synchronously (see handleItemActivate).
   */
  setPopover: (popover: ScheduleRowPopover | null) => void;
  /** Desktop's detail-edit overlay flag (narrow opens on the selection). */
  setOverlayOpen: (open: boolean) => void;
  /** The todo chip's own detail surface (#626 / #761 — useScheduleTodoChips). */
  setTodoDetailId: (id: string | null) => void;
}

export function useScheduleSelection({
  isWide,
  setPopover,
  setOverlayOpen,
  setTodoDetailId,
}: UseScheduleSelectionArgs) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Selection = highlight only (#299). The grid ring follows selectedId; the
  // duplicate handler re-selects the copy. Bubble / overlay opening is handled
  // by the activate/open-detail handlers below.
  const handleSelectItem = useCallback((id: string) => {
    // A chip id is not a ScheduleItem id, and this path exists to point the
    // schedule-item surfaces (editor pane / mutation layer) at a row. Todo
    // chips DO answer a click since #564 — through handleItemActivate, which
    // opens their own panel — so this guard is about the id's shape, not about
    // chips being read-only.
    if (isTodoChip(id)) return;
    setSelectedId(id);
  }, []);

  // #299 single-click: open the bubble popover next to the item (Desktop). On
  // Mobile a single tap opens the BottomSheet editor directly (selectedId →
  // editorPane → sheet), matching the existing lean-drawer flow.
  //
  // #355 → #1608: the bubble opens AT ONCE. It used to wait 350ms for a
  // possible double-click, because a double-click fires `click` on its first
  // press and only announces itself afterwards — an eager bubble flashed open
  // and shut before the detail overlay took over. But every single click paid
  // that 350ms, and a single click is the gesture people actually make: the
  // fix for the rare gesture had become the cost of the common one (measured
  // click → bubble in the DOM, median of 5: 369ms before, 0.8ms after).
  //
  // What replaces the wait is a REPLACEMENT rather than a race.
  // `handleItemOpenDetail` closes the bubble and opens the overlay in the same
  // callback, so React commits both in one paint — there is no frame showing
  // neither, and no fade to catch the eye (ItemActionPopover has no entry
  // animation). A slow double-click therefore reads as two deliberate steps —
  // the bubble stands still for the whole gap, then the overlay covers it —
  // and a fast one shows the bubble for the press-to-press interval only.
  // That brief showing is the accepted cost; a 350ms tax on every click is
  // the one that was being complained about.
  //
  // #564: todo chips come through here too. They used to be dropped on the
  // spot (the A-1 "read-only display" rule), which by now was only true of the
  // click — #297/#298/#569 had made the same chip draggable, so the all-day
  // lane ended up with chips that answered a drag but not a click. They open
  // the same bubble with the todo action set (see todoChipPanel.ts).
  //
  // #761: on NARROW they used to be dropped instead, selection included, for
  // want of a surface to send them to. They now open the todo detail sheet —
  // see itemTapRoute.
  // `opts.focus` (#2049): the bubble takes focus — the "他 N 件" panel's
  // keyboard press. Every other caller passes two arguments and gets the
  // bubble exactly as before.
  const handleItemActivate = useCallback(
    (id: string, pos: { x: number; y: number }, opts?: { focus?: boolean }) => {
      if (itemTapRoute(id, isWide) === "todoSheet") {
        // Deliberately not selected on the way in: `selectedId` drives the
        // EVENT surfaces (the ring, the narrow editor sheet), and a chip id
        // resolves none of them.
        setTodoDetailId(unwrapTodoChipId(id));
        return;
      }
      setSelectedId(id);
      if (isWide)
        setPopover(
          opts?.focus
            ? { id, x: pos.x, y: pos.y, focus: true }
            : { id, x: pos.x, y: pos.y },
        );
    },
    [isWide, setPopover, setTodoDetailId],
  );

  // #299 "詳細を編集" (bubble) / double-click: open the detail-edit surface —
  // the body-level overlay on Desktop, the BottomSheet on Mobile (selectedId
  // drives it). Closes the bubble in the same callback that opens the overlay
  // — one commit, so the swap costs no intermediate frame (#1608). A bubble
  // opened by some OTHER route is dropped by the "another surface opened"
  // effect in the host (useClosePopoverOnOtherSurface).
  //
  // #564: a todo chip's detail is not this overlay — EventEditorPane edits a
  // schedule_item, and a todo has none. #626 gives the chip its own in-place
  // surface on Desktop (TodoDetailPanel in an ItemDetailOverlay), so tags are
  // editable without leaving Schedule.
  //
  // #761: narrow gets the same panel in a BottomSheet, so it no longer answers
  // with a jump to another section. The Todos hand-off is still there — as a
  // button inside the panel, where it is the user's choice rather than the only
  // thing the row can do.
  const handleItemOpenDetail = useCallback(
    (id: string) => {
      setPopover(null);
      if (isTodoChip(id)) {
        setTodoDetailId(unwrapTodoChipId(id));
        return;
      }
      setSelectedId(id);
      if (isWide) setOverlayOpen(true);
    },
    [isWide, setOverlayOpen, setPopover, setTodoDetailId],
  );

  // #551: right-click opens the SAME bubble as a left-click — one panel for
  // both gestures (the separate ScheduleItemContextMenu is retired). Since
  // #1608 that is literally the same call, with no delay on either side; what
  // is left here is the narrow routing and the explicit close on the chip
  // branch, which has no bubble of its own to overwrite. On narrow the
  // selection alone opens the BottomSheet editor, same as a tap.
  //
  // Rename / duplicate / delete are NOT here — they are writes, and they live
  // in the mutation layer. Only where the menu opens is a selection concern.
  const handleItemContextMenu = useCallback(
    (id: string, pos: { x: number; y: number }) => {
      // Same narrow routing as handleItemActivate — a long press is the
      // gesture that produces this on a phone, and it must not land somewhere
      // the tap beside it does not (#761).
      if (itemTapRoute(id, isWide) === "todoSheet") {
        setPopover(null);
        setTodoDetailId(unwrapTodoChipId(id));
        return;
      }
      setSelectedId(id);
      // Wide overwrites the bubble in place — one write, so a right-click on
      // an item that already has one cannot make it blink. Narrow has no
      // bubble surface at all, and says so rather than leaving whatever a
      // layout swap left behind (this is where the old cancel() stood).
      setPopover(isWide ? { id, x: pos.x, y: pos.y } : null);
    },
    [isWide, setPopover, setTodoDetailId],
  );

  /*
   * #3006: the side column's day list edits on a right-click (a long press on
   * touch), and its left click completes a todo or only selects an event.
   *
   * Desktop opens the same bubble as the grid's right-click, but placed
   * against the ROW rather than at the pointer: the keyboard's menu key has
   * no pointer, and a panel at the cursor would cover the column it was
   * opened from. The column is the RightSidebar's <aside>; outside it (a test,
   * a standalone render) the row stands in. It takes focus, because a panel
   * opened from Shift+F10 is otherwise out of the Tab order (it portals to
   * the end of <body>).
   *
   * Narrow is exactly handleItemContextMenu: the todo sheet for a todo, the
   * editor sheet for an event — the same place the grid's long press goes.
   */
  const handleAgendaRowContextMenu = useCallback(
    (id: string, row: HTMLElement) => {
      if (!isWide) {
        handleItemContextMenu(id, { x: 0, y: 0 });
        return;
      }
      const column = row.closest("aside") ?? row;
      const at = agendaRowPanelAnchor(
        row.getBoundingClientRect(),
        column.getBoundingClientRect(),
      );
      setSelectedId(id);
      const popover: ScheduleRowPopover = {
        id,
        ...at,
        focus: true,
        width: AGENDA_ROW_PANEL_WIDTH,
      };
      setPopover(popover);
    },
    [isWide, handleItemContextMenu, setPopover],
  );

  return {
    selectedId,
    setSelectedId,
    handleSelectItem,
    handleItemActivate,
    handleItemOpenDetail,
    handleItemContextMenu,
    handleAgendaRowContextMenu,
  };
}
