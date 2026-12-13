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
 * One toast per failing streak. The editor saves on every debounce, so a
 * server that keeps refusing would otherwise stack a toast per pause in the
 * typing — the toast stack does not merge repeats. Any save that lands (or is
 * held) ends the streak, for both kinds: a body save carries the mood line
 * too, so it has saved the stars as well.
 */

export type DailySaveKind = "body" | "mood";

export interface DailySaveNotice {
  /** A save of this kind landed or was held: the next refusal speaks again. */
  saved: () => void;
  /** A save of this kind was refused. Speaks once until something saves. */
  failed: (kind: DailySaveKind) => void;
}

export function useDailySaveNotice(): DailySaveNotice {
  const { t } = useTranslation();
  // Optional: the screen renders without a ToastProvider in tests and
  // standalone, and a failure path must not crash for want of one.
  const showToast = useToastOptional()?.showToast;
  const failingRef = useRef(new Set<DailySaveKind>());

  const saved = useCallback(() => {
    failingRef.current.clear();
  }, []);

  const failed = useCallback(
    (kind: DailySaveKind) => {
      if (failingRef.current.has(kind)) return;
      failingRef.current.add(kind);
      // Same duration as the paper's: not a receipt, but the only notice that
      // what is on screen is not stored.
      // One literal key per branch: the typed `t` does not take a union of keys.
      const message =
        kind === "body"
          ? t("materials.daily.saveFailed")
          : t("materials.daily.moodSaveFailed");
      showToast?.("danger", message, { durationMs: 8000 });
    },
    [showToast, t],
  );

  return useMemo(() => ({ saved, failed }), [saved, failed]);
}
