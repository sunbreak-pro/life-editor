import { useCallback, useMemo, useRef } from "react";
import { useToastOptional, useTranslation } from "@life-editor/shared";

/*
 * #3071 — a Daily save the server refused used to say nothing: `upsertDaily`
 * logs the rejection and resolves null, and the screen carried on as if the
 * text were stored. This raises the same red toast the evening paper raises
 * for its own failures (web/src/briefing/hooks/useSaveFailureReport.ts). That
 * hook's copy is keyed by the paper's write targets, and the Daily screen
 * needs its own words, so the toast is raised here with the same tone and
 * duration rather than through it.
 *
 * A held save (`queued`, a network failure that went into the send-later box)
 * is NOT a failure here: the connection band already counts it, and a toast
 * on top would say the same thing twice.
 *
 * One toast per failing streak OF A DAY. The editor saves on every debounce,
 * so a server that keeps refusing would otherwise stack a toast per pause in
 * the typing — the toast stack does not merge repeats. The streak is per day
 * because the text at risk is: a refusal on another day is another text the
 * reader has not been told about. A save of the day that lands (or is held)
 * ends its streak for both kinds: a body save carries the mood line too, so it
 * has saved the stars as well.
 *
 * Only the newest save of a day says whether that day is stored. Saves of one
 * day run side by side and each writes the whole day, so an older one that
 * fails after a newer one landed has lost nothing (speaking would be a false
 * alarm), and an older one that lands after a newer one failed has not stored
 * the newer text (ending the streak would silence the next refusal's toast
 * for the wrong reason).
 *
 * An undo or redo of the stars is a save of the day too (#3084), so it takes
 * its place as the newest. It is `quiet`: its refusal is reported by the undo
 * manager, and a toast from here would say it twice.
 *
 * The publish stamp a star sets (#3084) has its own failure, worded as the
 * evening paper's (the mood line did save; only the stamp did not). A stamp
 * is written once per tap, never per debounce, so each failure speaks.
 */

export type DailySaveKind = "body" | "mood";

export interface DailySaveNotice {
  /**
   * Call as a save of `date` starts, and call what it returns with whether
   * that save landed (a held one counts as landed).
   */
  track: (
    kind: DailySaveKind,
    date: string,
    opts?: { quiet?: boolean },
  ) => (landed: boolean) => void;
  /** The ★'s publish stamp could not be written, though the mood line was. */
  publishFailed: () => void;
}

export function useDailySaveNotice(): DailySaveNotice {
  const { t } = useTranslation();
  // Optional: the screen renders without a ToastProvider in tests and
  // standalone, and a failure path must not crash for want of one.
  const showToast = useToastOptional()?.showToast;
  const seqRef = useRef(0);
  const newestRef = useRef(new Map<string, number>());
  const failingRef = useRef(new Set<string>());

  const track = useCallback(
    (kind: DailySaveKind, date: string, opts?: { quiet?: boolean }) => {
      const seq = ++seqRef.current;
      newestRef.current.set(date, seq);
      return (landed: boolean): void => {
        if (newestRef.current.get(date) !== seq) return;
        const failing = failingRef.current;
        if (landed) {
          failing.delete(`body:${date}`);
          failing.delete(`mood:${date}`);
          return;
        }
        if (opts?.quiet) return;
        const key = `${kind}:${date}`;
        if (failing.has(key)) return;
        failing.add(key);
        // Same duration as the paper's: not a receipt, but the only notice
        // that what is on screen is not stored.
        // One literal key per branch: the typed `t` does not take a union of
        // keys.
        const message =
          kind === "body"
            ? t("materials.daily.saveFailed")
            : t("materials.daily.moodSaveFailed");
        showToast?.("danger", message, { durationMs: 8000 });
      };
    },
    [showToast, t],
  );

  const publishFailed = useCallback((): void => {
    // The evening paper's copy for the same stamp, so the two screens say
    // the same thing about it.
    showToast?.("danger", t("briefing.saveFailed.publish"), {
      durationMs: 8000,
    });
  }, [showToast, t]);

  return useMemo(() => ({ track, publishFailed }), [track, publishFailed]);
}
