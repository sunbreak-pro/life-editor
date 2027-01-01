import { useCallback } from "react";
import { useTranslation, type TranslationKey } from "@life-editor/shared";

/*
 * The Calendar host's failure toasts (#1642 P2, extracted from CalendarTab).
 *
 * Five writes report their own failure through the host rather than through
 * the Provider: the note the creation panel attaches, the repeat writes, the
 * duplicate, the create (#1642 P6) and the edit of one event (#3181). Each one
 * lands after the surface that started it has closed, so a toast is the only
 * place left to say it. They live together because they are one decision —
 * which sentence a failure gets — and the host only has to hand each writer
 * the function that says it.
 */

/** Every way a repeat write can fail to land (see useRepeatMutations). */
export type RepeatFailureReason =
  | "attach"
  | "materialise"
  | "update"
  | "series"
  | "series-partial"
  | "delete"
  | "delete-future"
  | "detach"
  /**
   * #2924: the old series was split off (ended or skipped for the day), but
   * the new one could not be started from the open row.
   */
  | "split-partial"
  /**
   * #2924: a split failed part-way and could not be put back, so what is on
   * the server is neither the old series nor the one asked for.
   */
  | "split-rollback-failed"
  /**
   * #3181: undoing a conversion took the repeat off, but the event's end date
   * could not go back with it — the event has been moved to that day or past
   * it, or is no longer one of the repeat's.
   */
  | "end-date"
  /**
   * #2934: an Event → Todo conversion could not take the row out of its
   * series. Nothing was split and nothing was converted.
   */
  | "convert";

/*
 * What each repeat-write failure says (#434 → #469 → #504). A table rather
 * than a nested ternary: the reasons only ever grow, and each new one has to
 * be given words deliberately — a chain quietly files the newcomer under
 * whatever sits in the final `else`, which is how a "nothing was saved" case
 * ends up telling the user their change went through.
 */
const REPEAT_FAILURE_COPY_KEY: Record<RepeatFailureReason, TranslationKey> = {
  attach: "scheduleScreen.repeatConvertFailed",
  materialise: "scheduleScreen.repeatMaterialiseFailed",
  update: "scheduleScreen.repeatUpdateFailed",
  series: "scheduleScreen.repeatSeriesUpdateFailed",
  // Deliberately NOT the same words as `series`: that one promises nothing
  // changed, and this one cannot — the rhythm from here on is already the new
  // one.
  "series-partial": "scheduleScreen.repeatSeriesPartialFailed",
  /*
   * #1642 P5 (N-02 / N-04): the series delete and the two splits. The
   * sidebar's delete already said "couldn't delete this repeat"; the scope
   * dialog's "all" said nothing, and neither split said anything at all. The
   * splits get their own words because they do not delete the same thing:
   * "this and following" drops days, the editor's "none" only stops the
   * repeat and keeps the event the user has open.
   */
  delete: "scheduleScreen.repeatDeleteFailed",
  "delete-future": "scheduleScreen.repeatDeleteFutureFailed",
  detach: "scheduleScreen.repeatDetachFailed",
  // Not "attach": that one says nothing changed, and the old series has.
  "split-partial": "scheduleScreen.repeatSplitPartialFailed",
  // Neither "unchanged" nor "a new series is missing" can be promised: which
  // writes landed is not known, so the words send the user to look.
  "split-rollback-failed": "scheduleScreen.repeatSplitRollbackFailed",
  // Says the repeat IS off: the "undone" notice comes up beside this one.
  "end-date": "scheduleScreen.repeatEndDateNotRestored",
  // The words the plain conversion says when it fails: the user asked for a
  // Todo, and neither the Todo nor the split happened.
  convert: "itemConvert.failed",
};

export interface ScheduleWriteErrors {
  /** A note the creation panel could not attach (the row never landed). */
  handleAttachError: () => void;
  handleRepeatConvertError: (reason: RepeatFailureReason) => void;
  handleDuplicateError: () => void;
  /** #2005: the copy landed, but not every tag it was to carry. */
  handleDuplicateTagsError: () => void;
  handleCreateError: () => void;
  /** #3181: an edit, move or resize of one event that did not all land. */
  handleUpdateError: () => void;
}

export function useScheduleWriteErrors(
  showToast: (kind: "danger", message: string) => void,
): ScheduleWriteErrors {
  const { t } = useTranslation();

  // #376: the link lands after the panel has closed, so a failure has to be
  // said out loud — there is nothing left on screen to show it.
  const handleAttachError = useCallback(
    () => showToast("danger", t("scheduleScreen.noteAttachFailed")),
    [showToast, t],
  );
  // #434: an Event→Repeats conversion that did not fully land. Without this
  // the editor just snaps back on the reload, which reads as the click having
  // been ignored. "materialise" is a partial success — the repeat is on, so
  // saying "couldn't turn on repeat" there would be a lie.
  // "update" (#469 小粒) is a THIRD outcome: the repeat was already on and
  // stays on — only the new rhythm failed to save — so neither of the other
  // two sentences fits.
  const handleRepeatConvertError = useCallback(
    (reason: RepeatFailureReason) =>
      showToast("danger", t(REPEAT_FAILURE_COPY_KEY[reason])),
    [showToast, t],
  );
  /*
   * #1642 W16 / K-10: a duplicate whose INSERT was refused. The mutation layer
   * has already taken the optimistic copy back off the grid by the time this
   * runs, so the sentence is about what did NOT happen, not about repairing
   * anything.
   */
  const handleDuplicateError = useCallback(
    () => showToast("danger", t("scheduleScreen.duplicateFailed")),
    [showToast, t],
  );

  /*
   * #2005: the tags a "duplicate with tags" was to carry. The copy is on the
   * grid by now, so this is not the duplicate failing — it says which part
   * of it is missing, so the user knows to look at the copy's tags.
   */
  const handleDuplicateTagsError = useCallback(
    () => showToast("danger", t("scheduleScreen.duplicateTagsFailed")),
    [showToast, t],
  );

  /*
   * #1642 P6 (N-07): a create whose INSERT was refused, on the duplicate's
   * terms — the row is already off the grid, so the sentence says nothing was
   * added. With a note staged it used to say "couldn't attach the note",
   * which names a write that never got the chance to run.
   */
  const handleCreateError = useCallback(
    () => showToast("danger", t("scheduleScreen.createFailed")),
    [showToast, t],
  );

  /*
   * #3181: an edit is two writes, the title first and the day and times after
   * it. The second can be refused on its own, so the sentence cannot promise
   * that nothing was saved; it sends the user to look at the event.
   */
  const handleUpdateError = useCallback(
    () => showToast("danger", t("scheduleScreen.updateFailed")),
    [showToast, t],
  );

  return {
    handleAttachError,
    handleRepeatConvertError,
    handleDuplicateError,
    handleDuplicateTagsError,
    handleCreateError,
    handleUpdateError,
  };
}
