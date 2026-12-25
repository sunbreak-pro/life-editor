import { useCallback, useRef } from "react";
import { useToastOptional, useTranslation } from "@life-editor/shared";

/*
 * #3228 — a note body save the network refused used to say nothing: the
 * session (useBodySyncSession) keeps the text on screen and only logged the
 * error, so the note looked saved until a reload took the text away. This
 * raises the red toast the Daily screen raises for the same failure
 * (web/src/daily/useDailySaveNotice.ts, #3071), with the same tone and
 * duration.
 *
 * One toast per failing streak. The editor saves on every debounce, so a
 * connection that stays down would otherwise stack a toast per pause in the
 * typing — the toast stack does not merge repeats. A save that lands ends the
 * streak, and the next refusal speaks again. The session runs its saves one
 * after another, so they settle in the order they were made and the latest
 * settle is the body's state; Daily's per-save sequence numbers are not needed
 * here. The hook lives under the editor's key, so another note starts its own
 * streak: that is another text the reader has not been told about.
 */

/** Call with whether a body save landed. */
export type NoteBodySaveSettled = (landed: boolean) => void;

export function useNoteBodySaveNotice(): NoteBodySaveSettled {
  const { t } = useTranslation();
  // Optional: the editor renders without a ToastProvider in tests and
  // standalone, and a failure path must not crash for want of one (#955).
  const showToast = useToastOptional()?.showToast;
  const failingRef = useRef(false);

  return useCallback(
    (landed: boolean): void => {
      if (landed) {
        failingRef.current = false;
        return;
      }
      if (failingRef.current) return;
      failingRef.current = true;
      // Same duration as Daily's: not a receipt, but the only notice that what
      // is on screen is not stored.
      showToast?.("danger", t("materials.notes.bodySaveFailed"), {
        durationMs: 8000,
      });
    },
    [showToast, t],
  );
}
