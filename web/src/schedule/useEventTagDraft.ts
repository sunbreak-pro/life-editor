import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  pickDisplayAssignment,
  WikiTagsUnifiedContext,
} from "@life-editor/shared";

/**
 * How long a save waits for the render that holds a tag it just put on, before
 * writing the colour anyway. The render normally follows the write within a
 * frame or two; a second is far past that and still short enough that a Save
 * press does not look frozen.
 */
const COMMIT_WAIT_MS = 1000;

/*
 * The event editor's staged tags (#2447).
 *
 * The tag picker used to write each pick on the spot, while every other field
 * waited for 「保存」. So 「キャンセル」 and the discard answer took back the
 * title and left the tag on the event — and its colour on the calendar. The
 * create panel's tag field (#2220) already stages, so this brings the edit
 * panel in line with it: picks are held here per write target and written as
 * one diff from the pane's save press.
 *
 * #3013 adds the colour choice to the same draft: which of the tags paints the
 * event is picked on the chips now, and a cancelled edit has to throw that
 * away with the rest.
 *
 * Keyed by the target id, not by the open item: a host that moves the write
 * target must not see a change staged for one land on the other. An id is
 * unique across roles (CLAUDE.md §4), so the id alone is the key.
 *
 * Optional on the Provider. The Schedule always mounts it, but a host that
 * does not (the editor's own wiring suite) gets a draft that is never dirty
 * and a picker left to write on its own, which is what it had before.
 */
export function useEventTagDraft(onWriteFailed: () => void) {
  const wiki = useContext(WikiTagsUnifiedContext);
  const [edits, setEdits] = useState<Record<string, string[]>>({});
  // #3013: the tag picked to colour each target, staged like the tags.
  const [colors, setColors] = useState<Record<string, string>>({});
  // One save at a time: the edits stay staged until the writes land, so a
  // second press in between would send the same diff twice. The second press
  // gets the running save instead, so whoever waits on it waits for the
  // writes that are actually going.
  const savingRef = useRef<Promise<void> | null>(null);

  /*
   * #3013: the context as of the latest commit, and the saves waiting for one.
   * `setDisplayColorTag` finds the assignment in the cache its own render saw,
   * so a colour picked on a tag this same save has just put on can only be
   * written once a render holds that assignment.
   */
  const wikiRef = useRef(wiki);
  const commitWaitersRef = useRef<Array<() => void>>([]);
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    wikiRef.current = wiki;
    const waiters = commitWaitersRef.current;
    commitWaitersRef.current = [];
    for (const resolve of waiters) resolve();
  });
  // Unmounted, no commit is coming; a waiting save must not wait forever.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const waiters = commitWaitersRef.current;
      commitWaitersRef.current = [];
      for (const resolve of waiters) resolve();
    };
  }, []);

  const liveTagIds = useCallback(
    (targetId: string) =>
      wiki ? wiki.getTagsForItem(targetId).map((a) => a.tagId) : [],
    [wiki],
  );
  const liveColorTagId = useCallback(
    (targetId: string) =>
      wiki
        ? (pickDisplayAssignment(wiki.getTagsForItem(targetId), targetId)
            ?.tagId ?? null)
        : null,
    [wiki],
  );
  const tagIdsFor = (targetId: string) =>
    edits[targetId] ?? liveTagIds(targetId);

  /*
   * The tag that colours `targetId` once the draft is saved: the staged pick
   * while that tag is still on, else the live one, else the first tag left.
   */
  const colorTagFor = (targetId: string): string | null => {
    const tagIds = tagIdsFor(targetId);
    const picked = colors[targetId];
    if (picked !== undefined && tagIds.includes(picked)) return picked;
    const live = liveColorTagId(targetId);
    if (live !== null && tagIds.includes(live)) return live;
    return tagIds[0] ?? null;
  };

  // A pick that still names a tag on the item and differs from what the
  // calendar draws now. Shared by `dirty` and `save`, so a change the save
  // would skip never holds the discard question open.
  const colorChangeFor = (targetId: string): string | null => {
    const picked = colors[targetId];
    if (picked === undefined) return null;
    if (!tagIdsFor(targetId).includes(picked)) return null;
    return picked === liveColorTagId(targetId) ? null : picked;
  };

  const dirty =
    wiki !== null &&
    (Object.entries(edits).some(([targetId, staged]) => {
      const live = liveTagIds(targetId);
      return (
        staged.length !== live.length || staged.some((id) => !live.includes(id))
      );
    }) ||
      Object.keys(colors).some((targetId) => colorChangeFor(targetId) !== null));

  /** What the picker for `targetId` should show and report into. */
  const stagedFor = (targetId: string) =>
    wiki
      ? {
          tagIds: tagIdsFor(targetId),
          onChange: (tagIds: string[]) =>
            setEdits((prev) => ({ ...prev, [targetId]: tagIds })),
          colorTagId: colorTagFor(targetId),
          onColorChange: (tagId: string) =>
            setColors((prev) => ({ ...prev, [targetId]: tagId })),
        }
      : undefined;

  /** Drop everything staged — the panel moved to another row. */
  const reset = useCallback(() => {
    setEdits({});
    setColors({});
  }, []);

  /**
   * Resolves after the next commit of this component, at `deadline`, or at
   * once unmounted. The waiter clears its own timer however it is woken, so
   * the unmount cleanup above stops the timer along with the wait.
   */
  const nextCommit = (deadline: number) =>
    new Promise<void>((resolve) => {
      if (!mountedRef.current) {
        resolve();
        return;
      }
      const wake = () => {
        clearTimeout(timer);
        commitWaitersRef.current = commitWaitersRef.current.filter(
          (w) => w !== wake,
        );
        resolve();
      };
      const timer = setTimeout(wake, Math.max(0, deadline - Date.now()));
      commitWaitersRef.current.push(wake);
    });

  /**
   * Write the staged diff. Resolves once every write has finished, landed or
   * not, and never rejects: a failure is reported here, through
   * `onWriteFailed`, so a caller waiting on it only needs the "done".
   */
  const save = (): Promise<void> => {
    if (!wiki) return Promise.resolve();
    if (savingRef.current) return savingRef.current;
    const targets = new Set([...Object.keys(edits), ...Object.keys(colors)]);
    const pending = [...targets].map((targetId) => ({
      targetId,
      staged: edits[targetId],
      color: colorChangeFor(targetId),
    }));
    const writeAll = async (): Promise<void> => {
      for (const { targetId, staged, color } of pending) {
        const live = wiki.getTagsForItem(targetId);
        let added = false;
        if (staged) {
          for (const a of live) {
            if (!staged.includes(a.tagId))
              await wiki.unassignTagFromItem(a.id);
          }
          // In the staged order, one at a time: the earliest-assigned tag is
          // the one that colours the event until someone picks (#1580).
          for (const tagId of staged) {
            if (!live.some((a) => a.tagId === tagId)) {
              await wiki.assignTagToItem(targetId, tagId);
              added = true;
            }
          }
        }
        // #3013: the colour goes last, onto tags already in place.
        if (color === null) continue;
        let current = wikiRef.current ?? wiki;
        if (added) {
          // A few commits at most: an unrelated render can land first, and a
          // write that never shows up is reported rather than waited on.
          // The time cap covers the other way to never show up: no render at
          // all, which would leave the save, and the Save button, hanging.
          // Past it the colour is written from what is known, like the commit
          // cap, so a still-missing tag ends in the same reported failure. The
          // tags themselves are already written by then.
          const deadline = Date.now() + COMMIT_WAIT_MS;
          for (
            let i = 0;
            i < 5 && mountedRef.current && Date.now() < deadline;
            i += 1
          ) {
            if (current.getTagsForItem(targetId).some((a) => a.tagId === color))
              break;
            await nextCommit(deadline);
            current = wikiRef.current ?? wiki;
          }
        }
        await current.setDisplayColorTag(targetId, color);
      }
    };
    // Chained rather than try/finally inside one async body: with nothing to
    // write that body finishes synchronously, and its finally would clear the
    // ref before the line below sets it, pinning a settled promise there.
    const running = writeAll()
      .catch((err: unknown) => {
        console.error("event tag save failed", err);
        onWriteFailed();
      })
      .finally(() => {
        savingRef.current = null;
        // Cleared after the writes, not before: the cache the picker falls
        // back to only holds the new tags once they have landed, and clearing
        // early would flash the old chips back for the length of the request.
        setEdits({});
        setColors({});
      });
    savingRef.current = running;
    return running;
  };

  return { dirty, stagedFor, colorTagFor, reset, save };
}
