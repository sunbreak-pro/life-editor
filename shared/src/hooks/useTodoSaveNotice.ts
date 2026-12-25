import { useCallback, useRef } from "react";
import { useToastOptional } from "../context/ToastContext";
import type { PersistSettled } from "./useTodoTreeHistory";

/*
 * #3227 — a todo write the network or the server refused used to say nothing.
 * The row stays on screen (the write is optimistic), so the change looked
 * saved until a reload took it away. This raises the red toast the Daily
 * screen raises for the same failure (web/src/daily/useDailySaveNotice.ts,
 * #3071), with the same tone and duration.
 *
 * One toast per failing streak. Every add, edit and reorder is a write, so a
 * connection that stays down would otherwise stack a toast per action — the
 * toast stack does not merge repeats. A write that lands ends the streak, and
 * the next refusal speaks again. The tree's writes run one after another on a
 * queue (useTodoTreeAPI), so they settle in the order they were made and the
 * latest settle is the tree's state; Daily's per-save sequence numbers are not
 * needed here.
 *
 * The copy comes in already translated: shared code takes its strings from
 * the host (CLAUDE.md §6.4). Without it, or without a ToastProvider, a refusal
 * is only logged (useTodoTreeAPI) — a failure path must not crash for want of
 * a Provider (#955).
 */
export function useTodoSaveNotice(message?: string): PersistSettled {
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
      if (message === undefined) return;
      // Same duration as Daily's: not a receipt, but the only notice that what
      // is on screen is not stored.
      showToast?.("danger", message, { durationMs: 8000 });
    },
    [showToast, message],
  );
}
