import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { UNTAGGED_GROUP_KEY } from "@life-editor/shared";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  useNoteTagDnd,
  flatNoteDraggableId,
  noteDraggableId,
  tagDroppableId,
  planTagMove,
  UNTAGGED_DROP_ID,
  type NoteTagMove,
} from "../src/notes/useNoteTagDnd";

/*
 * #1687 — a drop in the Notes side list MOVES the note between headings.
 *
 * The gesture itself cannot be driven here: jsdom has no layout, so @dnd-kit
 * has no rects to collide (CLAUDE.md §7.1). The two halves that DECIDE are
 * pure and are what these cover — `handleDragEnd` (which move a drop is) and
 * `planTagMove` (which writes that move comes down to). Together they are the
 * five cases the Issue lists.
 */

const NOTE = "note-a";

function endEvent(dragId: string, overId: string | null): DragEndEvent {
  return {
    active: { id: dragId },
    over: overId === null ? null : { id: overId },
  } as unknown as DragEndEvent;
}

function drop(dragId: string, overId: string | null): NoteTagMove | null {
  const onMove = vi.fn();
  const { result } = renderHook(() => useNoteTagDnd({ notes: [], onMove }));
  act(() => result.current.handleDragEnd(endEvent(dragId, overId)));
  return (onMove.mock.calls[0]?.[0] as NoteTagMove) ?? null;
}

describe("useNoteTagDnd — which move a drop is (#1687)", () => {
  it("reads the source tag off the row that was dragged", () => {
    expect(
      drop(noteDraggableId("tag-a", NOTE), tagDroppableId("tag-b")),
    ).toEqual({ noteId: NOTE, fromTagId: "tag-a", toTagId: "tag-b" });
  });

  it("treats a row dragged out of the untagged bucket as having no source", () => {
    expect(
      drop(noteDraggableId(UNTAGGED_GROUP_KEY, NOTE), tagDroppableId("tag-b")),
    ).toEqual({ noteId: NOTE, fromTagId: null, toTagId: "tag-b" });
  });

  it("accepts the untagged bucket as a target", () => {
    // Before #1687 it was not a droppable at all, which is why a note could
    // never be dragged back out of a tag.
    expect(drop(noteDraggableId("tag-a", NOTE), UNTAGGED_DROP_ID)).toEqual({
      noteId: NOTE,
      fromTagId: "tag-a",
      toTagId: null,
    });
  });

  it("does nothing when the row lands back on its own heading", () => {
    expect(drop(noteDraggableId("tag-a", NOTE), tagDroppableId("tag-a"))).toBe(
      null,
    );
    expect(
      drop(noteDraggableId(UNTAGGED_GROUP_KEY, NOTE), UNTAGGED_DROP_ID),
    ).toBe(null);
  });

  it("does nothing when the drop lands on nothing", () => {
    expect(drop(noteDraggableId("tag-a", NOTE), null)).toBe(null);
    expect(drop(noteDraggableId("tag-a", NOTE), "something-else")).toBe(null);
  });
});

describe("planTagMove — which writes a move comes down to (#1687)", () => {
  const assignment = (id: string, tagId: string, isDeleted = false) => ({
    id,
    tagId,
    isDeleted,
  });

  it("removes the source tag and adds the target one", () => {
    expect(
      planTagMove({ noteId: NOTE, fromTagId: "tag-a", toTagId: "tag-b" }, [
        assignment("asg-1", "tag-a"),
      ]),
    ).toEqual({ unassignId: "asg-1", assignTagId: "tag-b" });
  });

  it("only adds when the note came from the untagged bucket", () => {
    expect(
      planTagMove({ noteId: NOTE, fromTagId: null, toTagId: "tag-b" }, []),
    ).toEqual({ unassignId: null, assignTagId: "tag-b" });
  });

  it("only removes the source tag when dropped on untagged", () => {
    // The note's OTHER tags stay — "remove every tag" is not this gesture.
    expect(
      planTagMove({ noteId: NOTE, fromTagId: "tag-a", toTagId: null }, [
        assignment("asg-1", "tag-a"),
        assignment("asg-2", "tag-c"),
      ]),
    ).toEqual({ unassignId: "asg-1", assignTagId: null });
  });

  it("only removes when the note already carries the target tag", () => {
    expect(
      planTagMove({ noteId: NOTE, fromTagId: "tag-a", toTagId: "tag-b" }, [
        assignment("asg-1", "tag-a"),
        assignment("asg-2", "tag-b"),
      ]),
    ).toEqual({ unassignId: "asg-1", assignTagId: null });
  });

  it("still adds when the source assignment is already gone", () => {
    // A drag that outlived a sync: swallowing the add too would leave the
    // note where it was with no sign the drop happened.
    expect(
      planTagMove({ noteId: NOTE, fromTagId: "tag-a", toTagId: "tag-b" }, [
        assignment("asg-1", "tag-a", true),
      ]),
    ).toEqual({ unassignId: null, assignTagId: "tag-b" });
  });
});

/*
 * #2579 — the flat default list drags onto a panel of every tag. Its rows
 * come from no heading, so the drop only adds: the note's other tags stay,
 * and a tag it already carries writes nothing at all.
 */
describe("a drop from the flat default list (#2579)", () => {
  const assignment = (id: string, tagId: string) => ({
    id,
    tagId,
    isDeleted: false,
  });

  it("reads a flat row as coming from no tag", () => {
    expect(drop(flatNoteDraggableId(NOTE), tagDroppableId("tag-b"))).toEqual({
      noteId: NOTE,
      fromTagId: null,
      toTagId: "tag-b",
    });
  });

  it("only adds, leaving the tags the note already has", () => {
    const move = drop(flatNoteDraggableId(NOTE), tagDroppableId("tag-b"));
    expect(
      planTagMove(move!, [
        assignment("asg-1", "tag-a"),
        assignment("asg-2", "tag-c"),
      ]),
    ).toEqual({ unassignId: null, assignTagId: "tag-b" });
  });

  it("writes nothing when the note already carries the tag", () => {
    const move = drop(flatNoteDraggableId(NOTE), tagDroppableId("tag-b"));
    expect(planTagMove(move!, [assignment("asg-2", "tag-b")])).toEqual({
      unassignId: null,
      assignTagId: null,
    });
  });

  it("does nothing when the drop lands on nothing", () => {
    expect(drop(flatNoteDraggableId(NOTE), null)).toBe(null);
  });

  it("keeps the grouped list's move as it was", () => {
    expect(
      drop(noteDraggableId("tag-a", NOTE), tagDroppableId("tag-b")),
    ).toEqual({ noteId: NOTE, fromTagId: "tag-a", toTagId: "tag-b" });
  });
});

/*
 * #2882 — a drop on a tag card lands on a clock (useTagDropLanding): with
 * motion the write waits for the row to reach the card at 180ms. Whatever
 * ends the landing early must still write it once, and a timer must not
 * write it again.
 */
describe("a drop from the flat default list lands on a clock (#2882)", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute("data-reduce-motion");
  });

  function landWithMotion() {
    vi.useFakeTimers();
    document.documentElement.setAttribute("data-reduce-motion", "off");
    const onMove = vi.fn();
    const hook = renderHook(() => useNoteTagDnd({ notes: [], onMove }));
    act(() =>
      hook.result.current.handleDragEnd(
        endEvent(flatNoteDraggableId(NOTE), tagDroppableId("tag-b")),
      ),
    );
    return { onMove, hook };
  }

  it("writes when the row reaches the card, and ends at 400ms", () => {
    const { onMove, hook } = landWithMotion();
    expect(hook.result.current.landing?.phase).toBe("fly");
    expect(onMove).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(180));
    expect(onMove).toHaveBeenCalledExactlyOnceWith({
      noteId: NOTE,
      fromTagId: null,
      toTagId: "tag-b",
    });
    expect(hook.result.current.landing?.phase).toBe("landed");
    act(() => vi.advanceTimersByTime(120));
    expect(hook.result.current.landing?.phase).toBe("fading");
    act(() => vi.advanceTimersByTime(100));
    expect(hook.result.current.landing).toBeNull();
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it("writes a landing cut short by unmounting, once", () => {
    const { onMove, hook } = landWithMotion();
    hook.unmount();
    expect(onMove).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(500));
    expect(onMove).toHaveBeenCalledTimes(1);
  });

  it("leaves the grouped list's heading drop immediate", () => {
    vi.useFakeTimers();
    document.documentElement.setAttribute("data-reduce-motion", "off");
    expect(
      drop(noteDraggableId("tag-a", NOTE), tagDroppableId("tag-b")),
    ).toEqual({ noteId: NOTE, fromTagId: "tag-a", toTagId: "tag-b" });
  });
});
