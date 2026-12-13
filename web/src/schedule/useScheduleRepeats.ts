import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  nextRoutineOccurrence,
  todayCalendarKey,
  useTranslation,
  type FrequencyEditorValue,
  type RoutineNode,
  type ScheduleItem,
} from "@life-editor/shared";
import { pickRepeatOccurrence } from "./repeatOccurrence";

/*
 * The Calendar host's REPEAT half (#889, extracted from CalendarTab).
 *
 * Everything here answers one question — what the routine behind the selected
 * occurrence is, and how to reach a routine's next day. Two things read it:
 * the editor's frequency field (`repeatValue`) and Settings' 「次の回を表示」
 * (`requestReveal`, #3040). The side column's repeat tab, its row panel and
 * its series delete went with #2990: the list lives in Settings now
 * (repeatRows.ts builds its rows, useSettingsRepeats deletes).
 *
 * Everything is injected (§3.1 / §6.4): provider callbacks and the host's own
 * navigation helpers. The hook owns no state — the routines live in
 * RoutineContext and the selection in the host.
 *
 * Two rules with teeth, neither visible in the markup: `handleOpenRepeat`
 * materialises the destination day BEFORE navigating (nothing on the nav path
 * generates occurrences, so a jump onto a future-dated repeat would otherwise
 * land on an empty day — the exact unreachability #408 exists to fix), and it
 * clears the filters first (#520).
 */

export interface UseScheduleRepeatsArgs {
  /** Every routine, archived and hidden ones included. */
  routines: RoutineNode[];
  /** The selected occurrence, for resolving its source routine. */
  selected: ScheduleItem | null;
  /**
   * The minute ticker. `listDate` rides it rather than the mount-time `today`
   * — a stale key here is a jump to the wrong day.
   */
  now: Date;
  nav: {
    setAnchorDate: (key: string) => void;
    /** #520: clears the filters that would hide the row being jumped to. */
    revealOnGrid: () => void;
    isWide: boolean;
    /** #467: narrow's side column is a drawer that covers the calendar. */
    closeSidebar: (() => void) | undefined;
  };
  writes: {
    /** Resolves false when the pass did not land (it logs, never throws). */
    ensureRoutineItemsForDateRange: (
      from: string,
      to: string,
      routines: RoutineNode[],
    ) => Promise<boolean>;
    reload: () => void;
    showToast: (kind: "danger" | "info", message: string) => void;
  };
  /**
   * Where a jump lands (#1830). The jump only FETCHES the day, so the
   * occurrence's id arrives with the range: the hook watches `rangeItems` on
   * `anchorDate` for a row of the requested series, then selects it.
   */
  landing: {
    rangeItems: readonly ScheduleItem[];
    anchorDate: string;
    select: (id: string) => void;
  };
}

export function useScheduleRepeats({
  routines,
  selected,
  now,
  nav,
  writes,
  landing,
}: UseScheduleRepeatsArgs) {
  const { t } = useTranslation();
  const { setAnchorDate, revealOnGrid, isWide, closeSidebar } = nav;
  const { ensureRoutineItemsForDateRange, reload, showToast } = writes;
  const { rangeItems, anchorDate, select } = landing;

  // The source routine of the selected occurrence (null for a manual event).
  const selectedRoutine = useMemo(() => {
    if (!selected || selected.routineId == null) return null;
    return routines.find((r) => r.id === selected.routineId) ?? null;
  }, [selected, routines]);

  // The frequency the <FrequencyEditor> edits. null = "なし" (manual event).
  const repeatValue = useMemo<FrequencyEditorValue | null>(() => {
    if (!selectedRoutine) return null;
    return {
      frequencyType: selectedRoutine.frequencyType,
      frequencyDays: selectedRoutine.frequencyDays,
      frequencyInterval: selectedRoutine.frequencyInterval,
      frequencyStartDate: selectedRoutine.frequencyStartDate,
      frequencyEndDate: selectedRoutine.frequencyEndDate ?? null,
    };
  }, [selectedRoutine]);

  const listDate = useMemo(() => todayCalendarKey(now), [now]);

  const handleOpenRepeat = useCallback(
    (id: string) => {
      const routine = routines.find((r) => r.id === id);
      if (!routine) return;
      const next = nextRoutineOccurrence(routine, listDate);
      // Settings disables 「次の回を表示」 on a row with no occurrence, so this
      // guard is belt-and-braces against a routine edited out from under it.
      if (!next) return;
      // #520: the same reveal the palette needs, and here the first filter is
      // not even a suspect — it is a certainty. The destination is by
      // definition repeat-generated, so with #466 on it is folded away the
      // moment it is fetched, and the lens hides it too unless the SERIES
      // carries that calendar's tag. Jumping to a day where the thing jumped
      // to is filtered out is exactly the unreachability this panel exists to
      // fix (#408).
      revealOnGrid();
      setAnchorDate(next);
      // #467: on Mobile the side column is a drawer that covers the calendar,
      // so a jump with the drawer left open lands on a day the user cannot see.
      // Desktop's panel sits beside the grid, and `close` there would collapse
      // a panel the user deliberately opened — hence the layout guard.
      if (!isWide) closeSidebar?.();
      void (async () => {
        // Navigating only FETCHES a range — nothing on the nav path
        // materialises occurrences (the generator covers today, and reconcile
        // covers whatever range was visible at the time). So a jump onto a
        // future-dated repeat would land on an empty day with nothing to open,
        // which is exactly the reachability hole this panel exists to close.
        //
        // #1642 P8 (N-16): read the RESULT. `ensure` reports a failed pass by
        // returning false — it catches and logs its own error — so the catch
        // below was all this used to have, and it never fired: the jump
        // landed on an empty day with nothing said (the #1771 shape, K-14's
        // missed twin). The catch stays for a throw from anywhere else.
        let filled = false;
        try {
          filled = await ensureRoutineItemsForDateRange(next, next, [routine]);
        } catch {
          // Logged at the API layer; the reload below still returns the view
          // to whatever the server actually has.
        }
        reload();
        if (!filled) showToast("danger", t("scheduleScreen.repeatJumpFailed"));
      })();
    },
    [
      routines,
      listDate,
      setAnchorDate,
      isWide,
      closeSidebar,
      ensureRoutineItemsForDateRange,
      reload,
      revealOnGrid,
      showToast,
      t,
    ],
  );

  /*
   * #1830: "show the next one". What it does with the id is the whole fix: it
   * SELECTS that one occurrence. The week used to move with nothing else
   * happening, which left the block wherever the body's scroll already was (a
   * morning repeat lands above the top of an afternoon scroll) and left the
   * ring on whatever had been selected before. Selecting the row rings exactly
   * the occurrence that was asked for, and the grid scrolls to a newly
   * selected block on its own (WeekTimeGrid, #1830).
   *
   * A REF, not state: it decides nothing about what is rendered, and writing
   * state from the effect below would cost an extra render pass for every
   * range update (react-hooks/set-state-in-effect). One shot — a request that
   * never resolves (the user navigated away) simply never fires.
   */
  const pendingRevealRef = useRef<string | null>(null);
  useEffect(() => {
    const pending = pendingRevealRef.current;
    if (!pending) return;
    const match = pickRepeatOccurrence(rangeItems, pending, anchorDate);
    if (!match) return;
    pendingRevealRef.current = null;
    select(match.id);
  }, [rangeItems, anchorDate, select]);

  const requestReveal = useCallback(
    (id: string) => {
      handleOpenRepeat(id);
      pendingRevealRef.current = id;
    },
    [handleOpenRepeat],
  );

  return {
    repeatValue,
    /** Today's key off the minute ticker — also the conversion path's day. */
    listDate,
    handleOpenRepeat,
    /** Settings' "show the next one" (#1830 / #3040). */
    requestReveal,
  };
}
