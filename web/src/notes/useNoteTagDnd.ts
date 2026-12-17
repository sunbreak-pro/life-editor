import { useState, useCallback, useMemo } from "react";
import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent,
} from "@dnd-kit/core";
import { UNTAGGED_GROUP_KEY, type NoteNode } from "@life-editor/shared";
import { useTagDropLanding, type TagDropFlight } from "./useTagDropLanding";

/*
 * Web-side @dnd-kit glue for the Notes tag-heading side list (life-tags
 * unification S1). Replaces the folder-move DnD (useNoteTreeDnd): the gesture
 * is "drag a note from one tag heading to another = MOVE it there". There is
 * no reorder and no move-into — the grouping is derived from tag membership,
 * not tree position, so sort_order carries no meaning across a many-to-many
 * model.
 *
 * #1687 made the drop a move. It used to only ADD the target tag, so the row
 * stayed under its old heading as well and the second drag of the same note
 * looked broken: dropping it back on the tag it already had was a no-op, and
 * the untagged bucket was not a target at all. Now the drop also removes the
 * tag of the heading the row was dragged FROM — which the draggable id carries,
 * since a note renders one row per tag it has.
 *
 * The untagged bucket IS a target now, and dropping there removes only that
 * source tag. "Remove every tag" would be a destructive gesture with no
 * affordance saying so; removing the one the user dragged out of is the same
 * move the other direction.
 *
 * The flat default list drags too since #2579. Its rows come from no heading
 * and land on the tag cards over the main area (TagDropTargets), so a drop
 * there only adds, and one onto a tag the note already has writes nothing
 * (planTagMove). Since #2882 that drop is not written at once: the row first
 * flies into the card and the write follows on the landing's clock
 * (useTagDropLanding). The grouped list's heading drop (#1687) still writes
 * on the spot.
 *
 * Lives in web/ (not shared/) so the shared package stays UI/dnd-free.
 */

const TAG_DROP_PREFIX = "note-tag-drop:";

/** Droppable id for the untagged bucket — "drop the tag you came from". */
export const UNTAGGED_DROP_ID = "note-untagged-drop";

/** Droppable id for a tag heading. Only real tag ids get a droppable. */
export const tagDroppableId = (tagId: string): string =>
  `${TAG_DROP_PREFIX}${tagId}`;

/** Marks the scroll box of the tag cards (TagDropTargets). */
export const TAG_CARDS_SCROLLER_ATTR = "data-note-tag-cards-scroller";

/*
 * `autoScroll.canScroll` of the default list's DndContext (#2882). @dnd-kit
 * auto-scrolls the scrollers around whatever the held row is over, so over a
 * card it scrolled the cards' box as well, on top of the cards' own edge
 * scroll, and they ran past at about 2.6 times the speed meant. The cards'
 * box is left to its own edge scroll alone; every other scroller is as before.
 */
export const tagCardsAutoScroll = (element: Element): boolean =>
  !element.hasAttribute(TAG_CARDS_SCROLLER_ATTR);

const parseTagDroppable = (id: string): string | null =>
  id.startsWith(TAG_DROP_PREFIX) ? id.slice(TAG_DROP_PREFIX.length) : null;

// A note appears under EVERY tag heading it has, so the same note id renders
// multiple draggable rows. @dnd-kit requires globally-unique draggable ids, so
// each row's draggable id is scoped by its group key; the real note id is
// recovered on drag start / end.
const NOTE_DRAG_SEP = "::";

/** Draggable id for a note row inside a given group (globally unique). */
export const noteDraggableId = (groupKey: string, noteId: string): string =>
  `${groupKey}${NOTE_DRAG_SEP}${noteId}`;

/*
 * The group key a row of the flat default list drags under (#2579). That list
 * has no tag headings, so a row there comes from no tag: a drop only adds,
 * like a row out of the untagged bucket (#1687). Not a tag id, so it can never
 * be read as one.
 */
const FLAT_LIST_DRAG_KEY = "note-flat-list";

/** Draggable id for a row of the flat default list (#2579). */
export const flatNoteDraggableId = (noteId: string): string =>
  noteDraggableId(FLAT_LIST_DRAG_KEY, noteId);

const isFlatListDrag = (dragId: string): boolean =>
  dragId.startsWith(`${FLAT_LIST_DRAG_KEY}${NOTE_DRAG_SEP}`);

const parseNoteId = (dragId: string): string => {
  const idx = dragId.indexOf(NOTE_DRAG_SEP);
  return idx === -1 ? dragId : dragId.slice(idx + NOTE_DRAG_SEP.length);
};

/**
 * The tag the dragged ROW belongs to (#1687) — the group key in the draggable
 * id, which is the tag id for every group but the untagged bucket. Null when
 * the row came from that bucket or the flat default list (#2579), or when the
 * id carries no group at all.
 */
const parseSourceTagId = (dragId: string): string | null => {
  const idx = dragId.indexOf(NOTE_DRAG_SEP);
  if (idx === -1) return null;
  const key = dragId.slice(0, idx);
  return key === UNTAGGED_GROUP_KEY || key === FLAT_LIST_DRAG_KEY ? null : key;
};

/** Where a drop landed: a tag id, null for the untagged bucket, undefined for nowhere. */
const parseDropTarget = (overId: string): string | null | undefined => {
  if (overId === UNTAGGED_DROP_ID) return null;
  return parseTagDroppable(overId) ?? undefined;
};

/** One drop, as the host has to carry it out (#1687). */
export interface NoteTagMove {
  noteId: string;
  /** The heading the row was dragged out of; null = the untagged bucket. */
  fromTagId: string | null;
  /** The heading it was dropped on; null = the untagged bucket. */
  toTagId: string | null;
}

/** The assignment rows a move is planned against (the tags context shape). */
export interface NoteTagAssignmentRow {
  id: string;
  tagId: string;
  isDeleted?: boolean;
}

/** The two writes a drop comes down to. Either half can be null. */
export interface NoteTagMovePlan {
  /** Assignment id to remove, or null (came from untagged / already gone). */
  unassignId: string | null;
  /** Tag id to add, or null (dropped on untagged / the note already has it). */
  assignTagId: string | null;
}

/**
 * What a drop should write (#1687), as a pure function of the move and the
 * note's current assignments — so the five cases in the Issue are pinned
 * without a pointer. jsdom has no layout, which is why the gesture itself
 * cannot be driven in a test (CLAUDE.md §7.1); this is the half that decides.
 *
 * The remove is by ASSIGNMENT id because that is all +BT+unassignTagFromItem+BT+
 * takes. A source tag whose row is already gone yields null and the add still
 * happens — a stale drag must not swallow the half that is still valid.
 */
export function planTagMove(
  move: NoteTagMove,
  assignments: readonly NoteTagAssignmentRow[],
): NoteTagMovePlan {
  const live = assignments.filter((row) => !row.isDeleted);
  const source =
    move.fromTagId === null
      ? undefined
      : live.find((row) => row.tagId === move.fromTagId);
  const alreadyHasTarget =
    move.toTagId !== null && live.some((row) => row.tagId === move.toTagId);
  return {
    unassignId: source?.id ?? null,
    assignTagId:
      move.toTagId !== null && !alreadyHasTarget ? move.toTagId : null,
  };
}

interface UseNoteTagDndParams {
  notes: NoteNode[];
  /**
   * Carry out a drop: remove `fromTagId`, add `toTagId` (the host owns both
   * writes and de-dupes an assignment the note already has).
   */
  onMove: (move: NoteTagMove) => void;
}

export function useNoteTagDnd({ notes, onMove }: UseNoteTagDndParams) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overTagId, setOverTagId] = useState<string | null>(null);

  const commitLanding = useCallback(
    (noteId: string, tagId: string) =>
      onMove({ noteId, fromTagId: null, toTagId: tagId }),
    [onMove],
  );
  const { landing, land, flush } = useTagDropLanding(commitLanding);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      // A row picked up while the last one is still landing: that write
      // goes out now rather than under the new drag's cards.
      flush();
      setActiveId(parseNoteId(event.active.id as string));
    },
    [flush],
  );

  const handleDragOver = useCallback((event: DragOverEvent) => {
    const overId = event.over?.id as string | undefined;
    setOverTagId(overId ? parseTagDroppable(overId) : null);
  }, []);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const dragId = event.active.id as string;
      const noteId = parseNoteId(dragId);
      const fromTagId = parseSourceTagId(dragId);
      const overId = event.over?.id as string | undefined;
      setActiveId(null);
      setOverTagId(null);
      if (!overId) return;
      const toTagId = parseDropTarget(overId);
      if (toTagId === undefined) return; // not a heading at all
      // Dropping a row back on its own heading is the gesture cancelled.
      if (toTagId === fromTagId) return;
      if (isFlatListDrag(dragId) && toTagId !== null) {
        land({
          noteId,
          noteTitle: notes.find((n) => n.id === noteId)?.title ?? "",
          tagId: toTagId,
          flight: flightOf(event),
        });
        return;
      }
      onMove({ noteId, fromTagId, toTagId });
    },
    [onMove, land, notes],
  );

  const handleDragCancel = useCallback(() => {
    setActiveId(null);
    setOverTagId(null);
  }, []);

  const activeNote = useMemo(
    () => (activeId ? (notes.find((n) => n.id === activeId) ?? null) : null),
    [activeId, notes],
  );

  return {
    sensors,
    activeId,
    activeNote,
    overTagId,
    /** The flat list's drop on its way into a tag card (#2882), or null. */
    landing,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
  };
}

/**
 * Where the held row was let go and how far it is to the card's centre.
 * Null when @dnd-kit has no rect for either (jsdom has no layout).
 */
function flightOf(event: DragEndEvent): TagDropFlight | null {
  const from = event.active.rect?.current?.translated;
  const to = event.over?.rect;
  if (!from || !to) return null;
  return {
    left: from.left,
    top: from.top,
    width: from.width,
    height: from.height,
    dx: to.left + to.width / 2 - (from.left + from.width / 2),
    dy: to.top + to.height / 2 - (from.top + from.height / 2),
  };
}

/** The wiring the host hands to the side list (sensors + drag handlers). */
export type NoteTagDnd = ReturnType<typeof useNoteTagDnd>;
