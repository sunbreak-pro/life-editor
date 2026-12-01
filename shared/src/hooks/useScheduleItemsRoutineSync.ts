import { useCallback, useEffect, useMemo, useRef } from "react";
import type { RoutineNode } from "../types/routine";
import type { DataService } from "../services/DataService";
import { logServiceError } from "../utils/logError";
import { todayDateKey } from "../utils/dateKey";
import {
  diffRoutineScheduleItems,
  shouldCreateRoutineItem,
  collectRoutineItemsForDates,
  DEFAULT_ROUTINE_START_TIME,
  DEFAULT_ROUTINE_END_TIME,
} from "../utils/routineScheduleSync";

/**
 * Behaviour-preserving port of
 * frontend/src/hooks/useScheduleItemsRoutineSync.ts — the
 * Routine→schedule_items generator (S4-5). The diff/collect/should
 * decisions delegate to the verbatim-ported pure functions in
 * `../utils/routineScheduleSync` + `routineFrequency`.
 *
 * DI (CLAUDE.md §6.4 — the shared hook never reaches a module
 * singleton, mirroring useScheduleItemsAPI / useRoutinesAPI):
 * - `getDataService()` singleton → `options.dataService` (call-through
 *   only — the schedule_items by-date/by-range/by-routine reads are
 *   already `.eq('is_deleted', false)` in the S4-2
 *   SupabaseScheduleItemsService, and `updateScheduleItem` is the S4-2
 *   single-whitelist-patch (Issue 020). This hook adds NO second
 *   read-then-write and NO duplicate (routine_id,date) guard — a second
 *   guard would diverge from the DataService contract.)
 * - frontend's local `setScheduleItems` / `setMonthlyScheduleItems` /
 *   `scheduleItemsRef` / `bumpVersion()` → `options.onChanged()`. Schedule
 *   rows persist as role='event' into items_meta + events_payload, both of
 *   which ARE in S8 REALTIME_TABLES — so a generation pass also propagates
 *   via Realtime (after the ~300ms debounce + round-trip). The host still
 *   wires `onChanged` to `useScheduleItemsContext().loadDate` to reflect
 *   the write immediately without waiting for that Realtime latency (a
 *   local same-domain optimisation, not a missing-subscription fallback).
 *   The persistence path (the QA-critical Issue 017/011/020 surface) is
 *   identical to the Tauri original; only the UI-refresh signal is injected.
 *
 * Issue 017 four-system guard map (SSOT 軸 3):
 *   (a) is_deleted filter on schedule_items/todos reads → enforced in
 *       S4-2 DataService (this hook calls through correctly).
 *   (b) routine soft-delete cascades child schedule_items → S4-2
 *       softDeleteRoutine; the generator never resurrects them because
 *       `shouldCreateRoutineItem` returns false for `routine.isDeleted`
 *       (and a deleted routine is absent from the live `routines` list
 *       the host passes in).
 *   (c) (routine_id,date) partial UNIQUE → migration 0006 + S4-2
 *       createScheduleItem live guard (the idempotency防波堤 under
 *       rapid month-flip; QA observes generation count).
 *   (d) collect/diff cannot infinite-loop on corrupt data → the pure
 *       functions' termination is documented in routineScheduleSync.ts
 *       (one local day per cursor step, finite range; reject-order
 *       short-circuits deleted/archived/invisible routines).
 *
 * Scope (S4-5): generator only. (CalendarTags was S4-6 at the time; that
 * domain has since been retired, so nothing replaced it here.)
 *
 * 2026-07-25 (#352 Step 4): the three never-wired members
 * (`ensureRoutineItemsForWeek` / `backfillMissedRoutineItems` /
 * `syncScheduleItemsWithRoutines`) are deleted and
 * `reconcileRoutineScheduleItems` is now wired to the frequency editor.
 * The RoutineGroup ("group" frequency) parameter is gone with the type.
 */

/*
 * #2097: one generator pass at a time per DataService.
 *
 * Every pass is read-then-write: it reads what already exists, then INSERTs
 * what is missing. Two passes over the same (routine, date) slots that overlap
 * in time both read "missing", both insert, and the loser hits the
 * `uq_events_payload_routine_date` partial UNIQUE (409 / 23505), which rolls
 * its whole batch back. The writers are separate hook instances — the
 * calendar's range fill (#2081), the always-on today generator, a repeat
 * conversion's fill, the briefing — so a per-instance guard cannot see each
 * other. Keyed on the DataService instead: they all share the app's one
 * service, and a test's stub gets a queue of its own.
 *
 * A queued pass starts after the previous one settled, so its read sees the
 * winner's rows and it writes only what is still missing. A pass that fails
 * does not stall the queue: the chain keeps a caught copy.
 */
const writeQueues = new WeakMap<DataService, Promise<unknown>>();

function serialiseWrites<T>(
  ds: DataService,
  run: () => Promise<T>,
): Promise<T> {
  const previous = writeQueues.get(ds) ?? Promise.resolve();
  const next = previous.then(run);
  writeQueues.set(
    ds,
    next.catch(() => undefined),
  );
  return next;
}

export interface UseScheduleItemsRoutineSyncOptions {
  dataService: DataService;
  /**
   * Replaces the Tauri hook's `bumpVersion()`. Fired once per
   * generation pass that wrote/deleted at least one row, so the host can
   * re-read the affected dates immediately rather than waiting for the
   * Realtime round-trip (the writes land in items_meta + events_payload,
   * which DO auto-bump `syncVersion` via S8, but with ~300ms debounce +
   * latency). Safe to omit (no-op) — persistence still happens.
   */
  onChanged?: () => void;
}

export function useScheduleItemsRoutineSync(
  options: UseScheduleItemsRoutineSyncOptions,
) {
  const ds = options.dataService;
  const onChanged = options.onChanged;

  // M4 (perf): stabilise the change signal so every returned callback keeps
  // a CONSTANT identity across renders even when the host passes a fresh
  // `onChanged` closure on each render. The live web host does exactly that
  // — RoutineScheduleSync mounts us with `onChanged: () => { if (date) void
  // loadDate(date); }`, an inline arrow that is a new function every render.
  //
  // Before this ref indirection `notifyChanged` had dep `[onChanged]`, so it
  // changed every render → each returned useCallback (dep `[ds,
  // notifyChanged]`) changed every render → the host effect
  // `[date, routines, ensure]` re-fired on EVERY render →
  // one `fetchScheduleItemsByDate` per render (a re-fetch on every unrelated
  // re-render, e.g. hover/typing/sync ticks). The ref holds the latest
  // `onChanged` without feeding it into any dep array, so `notifyChanged`
  // (empty deps) and every generator become referentially stable and the
  // host effect only re-fires on a genuine `date`/`routines`/`groups` change.
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  const notifyChanged = useCallback(() => {
    onChangedRef.current?.();
  }, []);

  const ensureForDatePass = useCallback(
    /** Resolves false when a write failed, so a host can retry (#2327). */
    async (date: string, routines: RoutineNode[]): Promise<boolean> => {
      const existing = await ds.fetchScheduleItemsByDate(date);
      const { toCreate } = diffRoutineScheduleItems(existing, routines, date);

      // #279 conflict-rule gate (tier-1 §Schedule rules 1-2): this pass is
      // creation-only. Series edits propagate explicitly — title/time via
      // updateFutureScheduleItemsByRoutine (scope dialog), frequency via
      // reconcileRoutineScheduleItems below. See the removed toUpdate
      // bucket's rationale in routineScheduleSync.ts.

      // DU-C-6 hardening (chat-main HISTORY 2026-05-23 landmine fix):
      // notifyChanged() must NOT fire when bulkCreate threw. Pre-DU-C-6
      // the call lived OUTSIDE the try/catch — on a stub-throw path
      // (loadDate → fetchScheduleItemsByDateAll returning a fresh []
      // each call → context value new ref → re-render → effect re-fires)
      // this rearmed the bulkCreate and produced an infinite render
      // loop. Now we only signal on at-least-one successful write.
      let bulkCreateOk = true;
      if (toCreate.length > 0) {
        try {
          await ds.bulkCreateScheduleItems(toCreate);
        } catch (e) {
          logServiceError("ScheduleItems", "bulkCreate", e);
          bulkCreateOk = false;
        }
      }
      if (bulkCreateOk && toCreate.length > 0) {
        notifyChanged();
      }
      return bulkCreateOk;
    },
    [ds, notifyChanged],
  );

  /**
   * Returns true when the pass fully applied, false when any write/read
   * failed (#296): callers that SEQUENCE destructive work behind this fill
   * (the scope dialog's fillUpToAnchor → detach) must abort on false — the
   * old void-swallow let a failed fill silently feed rows to the deleter.
   */
  const ensureForRangePass = useCallback(
    async (
      startDate: string,
      endDate: string,
      routines: RoutineNode[],
    ): Promise<boolean> => {
      try {
        const existing = await ds.fetchScheduleItemsByDateRange(
          startDate,
          endDate,
        );

        const routineMap = new Map(routines.map((r) => [r.id, r]));

        // Cleanup: soft-delete routine items that no longer match frequency
        // (#296: soft, NOT the hard bulkDelete — auto-cleanup must stay
        // Trash-recoverable). "today" honors the day-start-hour pref (#218)
        // so the still-running late-night day is treated as editable, not
        // past. Hand-moved rows (date drifted from the generator's
        // source_date) are user edits — they never match the frequency for
        // their new day, and deleting them was #296's unrecoverable-loss
        // path. Skip them.
        const today = todayDateKey();
        const toDeleteIds = new Set<string>();
        for (const item of existing) {
          if (!item.routineId) continue;
          if (item.completed || item.date < today) continue;
          if (item.sourceDate != null && item.sourceDate !== item.date)
            continue;
          const routine = routineMap.get(item.routineId);
          if (!routine) continue;
          if (!shouldCreateRoutineItem(routine, item.date)) {
            toDeleteIds.add(item.id);
          }
        }
        if (toDeleteIds.size > 0) {
          await ds.bulkSoftDeleteScheduleItems([...toDeleteIds]);
        }

        // Build existingSet excluding deleted items. Keyed on the CALENDAR
        // date (mirrors collectRoutineItemsForDates, which iterates by
        // calendar date and mints source_date = that date). A hand-moved
        // row's own (routine, source_date) slot is still protected from a
        // duplicate INSERT by the service-layer pre-check in
        // bulkCreateScheduleItems, so keying here on source_date instead
        // would leave the vacated calendar day free to regenerate — a
        // spurious extra occurrence.
        const existingSet = new Set<string>();
        for (const item of existing) {
          if (item.routineId && !toDeleteIds.has(item.id)) {
            existingSet.add(`${item.routineId}:${item.date}`);
          }
        }

        // Create missing items for matching dates
        const toCreate = collectRoutineItemsForDates(
          new Date(startDate + "T00:00:00"),
          new Date(endDate + "T00:00:00"),
          routines,
          existingSet,
        );

        if (toCreate.length > 0) {
          await ds.bulkCreateScheduleItems(toCreate);
        }
        if (toDeleteIds.size > 0 || toCreate.length > 0) {
          notifyChanged();
        }
        return true;
      } catch (e) {
        logServiceError("ScheduleItems", "ensureRoutineItemsForDateRange", e);
        return false;
      }
    },
    [ds, notifyChanged],
  );

  /**
   * Creation-only fill of [startDate, endDate] (#2081): the navigation-time
   * counterpart of `ensureRoutineItemsForDate`, for the window the calendar
   * shows. Before it, nothing on the navigation path generated occurrences —
   * a series only ever had today plus the window that was on screen when it
   * was created, so every week past that window came up empty.
   *
   * It deliberately has NO cleanup half, unlike
   * `ensureRoutineItemsForDateRange`: merely LOOKING at a week must not
   * soft-delete anything. Frequency edits propagate through
   * `reconcileRoutineScheduleItems`, and only there (#279 conflict rules).
   *
   * Resolves with the number of rows written, or null when the read or the
   * write failed (logged here, the caller decides whether to retry).
   */
  const fillRangePass = useCallback(
    async (
      startDate: string,
      endDate: string,
      routines: RoutineNode[],
    ): Promise<number | null> => {
      try {
        const existing = await ds.fetchScheduleItemsByDateRange(
          startDate,
          endDate,
        );
        // Same calendar-date keying as `ensureRoutineItemsForDateRange`;
        // dismissed days are not in `existing` and are dropped by the live
        // pre-check inside `bulkCreateScheduleItems`.
        const existingSet = new Set<string>();
        for (const item of existing) {
          if (item.routineId) existingSet.add(`${item.routineId}:${item.date}`);
        }
        const toCreate = collectRoutineItemsForDates(
          new Date(startDate + "T00:00:00"),
          new Date(endDate + "T00:00:00"),
          routines,
          existingSet,
        );
        if (toCreate.length > 0) {
          await ds.bulkCreateScheduleItems(toCreate);
          notifyChanged();
        }
        return toCreate.length;
      } catch (e) {
        logServiceError("ScheduleItems", "fillRoutineItemsForDateRange", e);
        return null;
      }
    },
    [ds, notifyChanged],
  );

  /**
   * Propagate a FREQUENCY change onto already-materialised occurrences
   * of one routine (#352 Step 4 — tier-1 §Schedule 競合解決ルール):
   * days that dropped out of the schedule are cleaned up, days that
   * newly fire are materialised across `dateRange`.
   *
   * Title / time propagation is NOT this function's job — that runs
   * through the scope dialog (`updateFutureScheduleItemsByRoutine`,
   * #279), which asks the user this/future/all first.
   *
   * Conflict rules, in the order the delete filter applies them:
   *   1. 実績は不可侵 — done rows are skipped here, and dismissed rows
   *      never even arrive (`fetchScheduleItemsByRoutineId` filters
   *      `is_dismissed = false`); the `isDismissed` check is kept as
   *      defence-in-depth against a future contract change.
   *      Past-dated rows are skipped wholesale ("today" honours the
   *      day-start-hour pref, #218, so the still-running late-night day
   *      counts as editable, not past).
   *   2. 手動編集は Routine 変更に勝つ — with `template` (the routine's
   *      values BEFORE this edit) supplied, only rows still matching it
   *      are touched. A row the user retitled or re-timed individually
   *      is theirs. A null template time is NOT a wildcard: a time-less
   *      routine materialises with the generator defaults, so compare
   *      against those effective values (same rule as #279's
   *      updateFutureScheduleItemsByRoutine). Hand-MOVED rows (date
   *      drifted from source_date) are user edits too — #296.
   *   3. 発火日から外れた未来行 — soft-delete (Trash-recoverable), never
   *      the hard bulkDelete.
   *
   * `dateRange` bounds BOTH halves of the pass. Cleaning outside the
   * window the same call can refill would be asymmetric: the read is
   * whole-series (`fetchScheduleItemsByRoutineId` has no date filter), so
   * an unbounded delete would sweep occurrences far past the visible
   * range while only the range got regenerated. Rows beyond it are picked
   * up by `fillRoutineItemsForDateRange` when the user navigates there
   * (wired by the calendar host since #2081 — before, this sentence
   * described a path that did not exist).
   * Omitting the range keeps the whole-series behaviour for a caller that
   * genuinely means "everything".
   *
   * `opts.sweepWholeSeries` (#2924) lifts that bound from the DELETE half
   * only. A rhythm change applied to "all" must not depend on which window
   * the editor happened to be opened over (the Desktop week, the narrow
   * month, a one-day panel), and since #2081 the days past the window that
   * are left without a row are made on demand by
   * `fillRoutineItemsForDateRange`, so sweeping them leaves no hole.
   * `opts.keepItemIds` are never deleted: the occurrence the user has open
   * stays even when the new rhythm no longer fires on its day.
   *
   * Regeneration is delegated to `collectRoutineItemsForDates`, so a
   * deleted / archived / hidden routine cannot spawn rows here either.
   * Dismissed days are absent from `existingSet` (see rule 1), so they
   * reach the INSERT — the live pre-check inside `bulkCreateScheduleItems`
   * drops them there (it matches on (routine_item_id, source_date) with
   * is_deleted_cache=false, which a dismissed row still satisfies). That
   * pre-check, NOT an upsert, is what keeps a dismissed day from coming
   * back: the payload INSERT is plain, so a (routine, date) collision
   * reaching it raises 23505 and rolls the whole batch back.
   */
  const reconcilePass = useCallback(
    async (
      routine: RoutineNode,
      dateRange?: { startDate: string; endDate: string },
      template?: {
        title: string;
        startTime: string | null;
        endTime: string | null;
      },
      opts?: { keepItemIds?: string[]; sweepWholeSeries?: boolean },
    ): Promise<boolean> => {
      try {
        const allItems = await ds.fetchScheduleItemsByRoutineId(routine.id);
        const today = todayDateKey();
        const keep = new Set(opts?.keepItemIds ?? []);

        const templateStart = template?.startTime ?? DEFAULT_ROUTINE_START_TIME;
        const templateEnd = template?.endTime ?? DEFAULT_ROUTINE_END_TIME;

        const toDeleteIds = allItems
          .filter((item) => {
            if (keep.has(item.id)) return false;
            // rule 1: the life record is untouchable.
            if (item.completed || item.isDismissed) return false;
            if (item.date < today) return false;
            // Stay inside the window this pass can also refill.
            if (
              dateRange &&
              !opts?.sweepWholeSeries &&
              (item.date < dateRange.startDate || item.date > dateRange.endDate)
            )
              return false;
            // rule 2: manual edits win over the series.
            if (item.sourceDate != null && item.sourceDate !== item.date)
              return false;
            if (
              template &&
              (item.title !== template.title ||
                item.startTime !== templateStart ||
                item.endTime !== templateEnd)
            )
              return false;
            // rule 3: only rows the new frequency no longer fires on.
            return !shouldCreateRoutineItem(routine, item.date);
          })
          .map((item) => item.id);

        if (toDeleteIds.length > 0) {
          await ds.bulkSoftDeleteScheduleItems(toDeleteIds);
        }

        let created = 0;
        if (dateRange) {
          const deleteSet = new Set(toDeleteIds);
          const existingSet = new Set(
            allItems
              .filter((i) => !deleteSet.has(i.id))
              .map((i) => `${routine.id}:${i.date}`),
          );

          // Never materialise into the past: fabricating not-done rows
          // into past days would pollute the life record (rule 1 spirit).
          const startDate =
            dateRange.startDate < today ? today : dateRange.startDate;
          if (startDate <= dateRange.endDate) {
            const toCreate = collectRoutineItemsForDates(
              new Date(startDate + "T00:00:00"),
              new Date(dateRange.endDate + "T00:00:00"),
              [routine],
              existingSet,
            );
            if (toCreate.length > 0) {
              await ds.bulkCreateScheduleItems(toCreate);
              created = toCreate.length;
            }
          }
        }

        if (toDeleteIds.length > 0 || created > 0) {
          notifyChanged();
        }
        return true;
      } catch (e) {
        logServiceError("ScheduleItems", "reconcileRoutine", e);
        // #1642 P4 (N-05): reported by the result, like
        // `ensureRoutineItemsForDateRange` above. An undo that re-shapes the
        // days has to be able to tell the manager it did not.
        return false;
      }
    },
    [ds, notifyChanged],
  );

  // #2097: every member goes through the per-DataService write queue (see
  // `serialiseWrites`). Wrapped in callbacks rather than in the memo below so
  // the queue is entered when a pass is CALLED, never while rendering.
  const ensureRoutineItemsForDate = useCallback(
    (date: string, routines: RoutineNode[]) =>
      serialiseWrites(ds, () => ensureForDatePass(date, routines)),
    [ds, ensureForDatePass],
  );
  const ensureRoutineItemsForDateRange = useCallback(
    (startDate: string, endDate: string, routines: RoutineNode[]) =>
      serialiseWrites(ds, () =>
        ensureForRangePass(startDate, endDate, routines),
      ),
    [ds, ensureForRangePass],
  );
  const fillRoutineItemsForDateRange = useCallback(
    (startDate: string, endDate: string, routines: RoutineNode[]) =>
      serialiseWrites(ds, () => fillRangePass(startDate, endDate, routines)),
    [ds, fillRangePass],
  );
  const reconcileRoutineScheduleItems = useCallback(
    (...args: Parameters<typeof reconcilePass>) =>
      serialiseWrites(ds, () => reconcilePass(...args)),
    [ds, reconcilePass],
  );

  // M4 (perf): memoise the returned container so the object identity is also
  // stable across renders (all three members are referentially stable —
  // deps are `[ds, notifyChanged]`, both constant). A consumer that depends
  // on the whole object (rather than a destructured member) therefore does
  // not re-fire its effects every render either.
  return useMemo(
    () =>
      ({
        ensureRoutineItemsForDate,
        ensureRoutineItemsForDateRange,
        fillRoutineItemsForDateRange,
        reconcileRoutineScheduleItems,
      }) as const,
    [
      ensureRoutineItemsForDate,
      ensureRoutineItemsForDateRange,
      fillRoutineItemsForDateRange,
      reconcileRoutineScheduleItems,
    ],
  );
}
