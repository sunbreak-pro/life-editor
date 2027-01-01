import { useCallback } from "react";
import {
  isRoutineSplitPartial,
  seedFrequencyPatch,
  seriesPropagatableFields,
  useInFlightGuard,
  type DetachRoutineOptions,
  type FrequencyEditorValue,
  type RepeatScopePlan,
  type RoutineNode,
  type ScheduleItem,
} from "@life-editor/shared";
import type { UseRepeatMutationsArgs } from "./useRepeatMutations";
import { detachRepeatSeries, type SeriesReversal } from "./repeatSeriesWrites";
import type { RepeatFailureReason } from "./useScheduleWriteErrors";

/** #2924: the six answers to a repeat change or "none" (see the planner). */
export type RepeatPressPlan = Extract<
  RepeatScopePlan,
  { kind: `repeat-${string}` }
>;
export type RepeatOffPressPlan = Exclude<RepeatPressPlan, { repeat: unknown }>;
type RepeatChangePressPlan = Extract<RepeatPressPlan, { repeat: unknown }>;

/** A split that wrote nothing has nothing to take back. */
const NO_REVERSAL: SeriesReversal = {
  undo: async () => {},
  redo: async () => {},
};

/** #2406: turn a just-saved row into a series; resolves its reversal. */
export type ConvertSavedToRepeat = (
  saved: ScheduleItem,
  repeat: Partial<FrequencyEditorValue>,
) => Promise<SeriesReversal | null>;

/*
 * The event editor's repeat field (#1642 P3, split out of useRepeatMutations):
 * turn a manual event INTO a repeat (a conversion, #296), change an existing
 * series' rhythm, and turn the repeat off again ("なし"). Each is one press in
 * the editor, and each records its own undo command (#1638).
 *
 * The other flow the file used to hold — the scope dialog's parked request
 * and the runners that carry out its this / future / all answer — stays in
 * useRepeatMutations, which also owns the input contract both halves read and
 * calls this hook. The two share inputs but no code path, which is why they
 * could come apart.
 *
 * The three async chains below keep the discipline the whole repeat layer
 * follows: sequence the writes rather than firing them in parallel, report a
 * failure the reload would otherwise disguise as "the click did nothing", and
 * reload in a `finally` so the editor never keeps optimistic state the server
 * did not confirm.
 */

export type RepeatEditorMutationsArgs = Pick<
  UseRepeatMutationsArgs,
  | "setRangeItems"
  | "patchRange"
  | "reload"
  | "rangeStart"
  | "rangeEnd"
  | "today"
  | "selected"
  | "routines"
  | "convertEventToRoutine"
  | "updateRoutine"
  | "detachRoutine"
  | "endRoutineSeries"
  | "releaseRoutineOccurrence"
  | "updateFutureOccurrences"
  | "ensureRoutineItemsForDateRange"
  | "reconcileRoutineScheduleItems"
  | "onRepeatConvertFailed"
  | "applyOccurrencePatch"
  | "push"
>;

/**
 * The field edits committed by the same save press as a frequency change
 * (#870). Only the ones the routine template is built from: the editor sends
 * its whole patch, but `isAllDay` and `memo` describe the one occurrence and
 * have no template field to land on. The reminder does (#1642 P7, N-10): a
 * reminder set or cleared in the same press is the series' reminder.
 */
export type RepeatSaveFields = Partial<
  Pick<
    ScheduleItem,
    "title" | "date" | "endDate" | "startTime" | "endTime" | "reminderOffset"
  >
>;

/**
 * Keep only the keys the press actually moved. Spreading the patch whole would
 * lay `title: undefined` over a title the seed has — "not edited" and "cleared"
 * are the same shape in an optional-field patch, and the seed row must read as
 * the former.
 */
function definedSeedFields(fields?: RepeatSaveFields): RepeatSaveFields {
  const out: RepeatSaveFields = {};
  if (!fields) return out;
  if (fields.title !== undefined) out.title = fields.title;
  if (fields.date !== undefined) out.date = fields.date;
  // #3181: undefined is an edit here. The same press moved the first day, so
  // the old last one may be before it, and an undo must not write it back.
  if ("endDate" in fields) out.endDate = fields.endDate;
  if (fields.startTime !== undefined) out.startTime = fields.startTime;
  if (fields.endTime !== undefined) out.endTime = fields.endTime;
  // null is an edit here (the press cleared the reminder), not "untouched".
  if (fields.reminderOffset !== undefined)
    out.reminderOffset = fields.reminderOffset;
  return out;
}

/**
 * The "nothing known yet" base `seedFrequencyPatch` fills from when there is
 * no routine to read defaults off — a brand-new conversion, or a series whose
 * routine is not loaded. Spelled once: seeding the two paths differently is
 * how a malformed frequency (weekdays with no day) used to reach the DB.
 */
const UNSEEDED_FREQUENCY = {
  frequencyDays: [] as number[],
  frequencyInterval: null as number | null,
  frequencyStartDate: null as string | null,
  frequencyEndDate: null as string | null,
};

/**
 * The routine the range materialiser needs before the store has the real one.
 *
 * Nothing here is invented: #296 attaches the seed row in place, so the seed's
 * own title, times and reminder ARE the template, and the frequency is what
 * the conversion just wrote. The reminder has to be here too (#1642 P7): this
 * node is what fills the visible range, so without it the days on screen would
 * be generated with no reminder.
 */
function optimisticSeedRoutine(
  id: string,
  seed: ScheduleItem,
  frequency: {
    frequencyType: RoutineNode["frequencyType"];
    frequencyDays: number[];
    frequencyInterval: number | null;
    frequencyStartDate: string | null;
    frequencyEndDate?: string | null;
  },
): RoutineNode {
  const now = new Date().toISOString();
  return {
    id,
    title: seed.title,
    startTime: seed.startTime,
    endTime: seed.endTime,
    isArchived: false,
    isVisible: true,
    isDeleted: false,
    deletedAt: null,
    order: 0,
    ...frequency,
    reminderEnabled: seed.reminderOffset != null,
    reminderOffset: seed.reminderOffset ?? undefined,
    createdAt: now,
    updatedAt: now,
  };
}

/** The values `patch` is about to replace on `item` — what an undo puts back. */
function previousValues(
  item: ScheduleItem,
  patch: Partial<ScheduleItem>,
): Partial<ScheduleItem> {
  const previous: Partial<ScheduleItem> = {};
  for (const key of Object.keys(patch) as Array<keyof ScheduleItem>) {
    (previous as Record<string, unknown>)[key] = item[key];
  }
  return previous;
}

/**
 * The row a new series is grown from when one is split off (#2924, "this and
 * following" / "this one only"). The series it leaves is the template — its
 * title, times and reminder, not whatever this one row was hand-edited to —
 * with the same press's field edits on top.
 */
function seedForNewSeries(
  item: ScheduleItem,
  routine: RoutineNode | undefined,
  fields: RepeatSaveFields,
): ScheduleItem {
  const fromSeries: Partial<ScheduleItem> = routine
    ? {
        title: routine.title,
        startTime: routine.startTime ?? item.startTime,
        endTime: routine.endTime ?? item.endTime,
        reminderOffset: routine.reminderEnabled
          ? routine.reminderOffset
          : undefined,
      }
    : {};
  return { ...item, ...fromSeries, ...definedSeedFields(fields) };
}

/**
 * The new series' rhythm: the old one with the press's changes on top. The
 * start date is left to the conversion (the seed's own day, #2098) unless the
 * press set one; the end date carries over unless the press changed it.
 */
function frequencyForNewSeries(
  routine: RoutineNode | undefined,
  repeat: Partial<FrequencyEditorValue>,
): Partial<FrequencyEditorValue> {
  return {
    ...(routine
      ? {
          frequencyType: routine.frequencyType,
          frequencyDays: routine.frequencyDays,
          frequencyInterval: routine.frequencyInterval,
          frequencyEndDate: routine.frequencyEndDate ?? null,
        }
      : {}),
    frequencyStartDate: null,
    ...repeat,
  };
}

export function useRepeatEditorMutations({
  setRangeItems,
  patchRange,
  reload,
  rangeStart,
  rangeEnd,
  today,
  selected,
  routines,
  convertEventToRoutine,
  updateRoutine,
  detachRoutine,
  endRoutineSeries,
  releaseRoutineOccurrence,
  updateFutureOccurrences,
  ensureRoutineItemsForDateRange,
  reconcileRoutineScheduleItems,
  onRepeatConvertFailed,
  applyOccurrencePatch,
  push,
}: RepeatEditorMutationsArgs) {
  // #407: seed ids whose Event→Repeats conversion is still in flight. The
  // manual branch of handleChangeRepeat decides on `selected.routineId ==
  // null`, but the conversion and its optimistic routineId patch land
  // asynchronously — a second frequency click inside that window would
  // convert the SAME seed again, minting a second routine whose loser twin
  // survives unreferenced and keeps generating occurrences (the #407
  // zombie). Clicks for a converting seed are ignored; the editor snaps to
  // the landed frequency via the final reload(). The service-layer
  // conditional attach backstops the windows this guard cannot see (e.g. a
  // range refetch clobbering the optimistic routineId after it cleared).
  // #434 moved the claim itself into shared/useInFlightGuard so vitest can
  // pin it (web ships no test runner). `begin` claims synchronously and
  // returns false when the seed is already converting; `inFlightIds` is the
  // render-visible mirror that drives the editor's locked / "converting…"
  // look and may lag by one render — never branch a write on it.
  const {
    begin: beginConversion,
    end: endConversion,
    inFlightIds: convertingSeedIds,
  } = useInFlightGuard();

  /**
   * Fill the rest of the visible range for a series that has just been minted
   * (#279).
   *
   * The always-on generator only covers today and `rangeItems` only reloads on
   * navigation, so without this pass a fresh repeat shows exactly one
   * occurrence. Passing ONLY the new routine keeps the range-ensure's
   * frequency-mismatch cleanup away from other routines' occurrences.
   *
   * The window is clamped: never BEFORE today or before the seed — a repeat
   * conceptually starts at the converted occurrence, and fabricating not-done
   * rows into past days would pollute the life record (tier-1 rule 1 spirit).
   * The seed's own day needs no pass: the seed row IS that day's occurrence now
   * (source_date claims the slot).
   *
   * Resolves false when the fill did not land, and says nothing itself
   * (#1642 P4, N-14). The forward press turns that into the "materialise"
   * toast; an undo or redo turns it into a throw, so the manager's one
   * `undoFailed` toast is the only word — before, the two toasts landed
   * together with "Undid: ..." on top.
   */
  const materialiseNewSeries = useCallback(
    async (routine: RoutineNode, seedDate: string): Promise<boolean> => {
      const windowStart = [rangeStart, seedDate, today].reduce((a, b) =>
        a >= b ? a : b,
      );
      if (windowStart > rangeEnd) return true;
      try {
        const first = await ensureRoutineItemsForDateRange(
          windowStart,
          rangeEnd,
          [routine],
        );
        // Second idempotent pass: the always-on today generator can race the
        // first batch on today's row (23505 leads to a whole-batch rollback
        // inside ensure). The re-run's pre-check sees the winner and fills in
        // the remaining days.
        const second = await ensureRoutineItemsForDateRange(
          windowStart,
          rangeEnd,
          [routine],
        );
        /*
         * #1771 (K-12): read the RESULT, not an exception. `ensure` reports a
         * failed pass by returning false — it catches and logs its own error
         * (useScheduleItemsRoutineSync) — so the catch below never fired and
         * this report was dead code. The user was left with a routine in the
         * Repeats tab, no occurrences on the calendar, and one console
         * warning.
         *
         * Only when BOTH passes fail. The second exists because the first can
         * lose today's row to the always-on generator and roll its whole
         * batch back; a first pass that failed and a second that filled the
         * range is the case that retry is FOR, and reporting it would cry off
         * a repeat that is on screen and correct.
         */
        return first || second;
      } catch {
        // The repeat itself IS on (convert + attach landed); only filling the
        // visible range failed. Pre-#434 this threw out of the void-ed promise:
        // an unhandled rejection that also skipped the reload, leaving the
        // optimistic band on screen over data that never arrived. `ensure`
        // swallows its own errors today, so this is the belt to #1771's
        // braces rather than the live path.
        return false;
      }
    },
    [rangeStart, rangeEnd, today, ensureRoutineItemsForDateRange],
  );

  /**
   * The same fill, inside an undo or redo body: a fill that did not land is a
   * reversal that did not either, so it throws for the manager to report.
   */
  const materialiseOrThrow = useCallback(
    async (routine: RoutineNode, seedDate: string): Promise<void> => {
      if (!(await materialiseNewSeries(routine, seedDate))) {
        throw new Error(`series fill did not land (${routine.id})`);
      }
    },
    [materialiseNewSeries],
  );

  /**
   * Turn a manual event INTO a repeat (#296): the seed row itself is attached
   * to a new routine as that day's occurrence, so its id, memo, completion
   * state and the current selection all survive, and a failed conversion leaves
   * a plain manual event. The old delete-then-recreate flow soft-deleted the
   * seed BEFORE the replacement was durable, so any failure in the chain
   * vanished the event beyond a reload.
   *
   * The writes and their reversal, without the guard, the history entry or
   * the closing reload — the two callers below wrap those differently (#2406).
   * Resolves the reversal once the conversion landed, null when it did not
   * (the failure has been reported by then).
   */
  const convertSeed = useCallback(
    async (
      seed: ScheduleItem,
      type: NonNullable<FrequencyEditorValue["frequencyType"]>,
      patch: Partial<FrequencyEditorValue>,
      // #2924: a series split off an old one has already ended or skipped
      // the old one, so "nothing changed" would no longer be true.
      attachFailure: RepeatFailureReason = "attach",
    ): Promise<{
      /** The routine the seed belongs to now — a redo replaces it. */
      liveRoutineId: () => string;
      reversal: SeriesReversal;
    } | null> => {
      // #712: the patch may carry the type-specific fields too — the editor
      // drafts the whole repeat and hands it over in ONE press, so a weekday the
      // user picked before saving arrives here rather than in a follow-up click.
      // Absent fields fall back to the seed day / every-1-day defaults.
      const seeded = seedFrequencyPatch(
        { ...patch, frequencyType: type },
        UNSEEDED_FREQUENCY,
        seed.date,
      );
      const frequencyDays = seeded.frequencyDays ?? [];
      const frequencyInterval = seeded.frequencyInterval ?? null;
      // #2098: the series begins on the event it was made from, whatever the
      // rhythm. seedFrequencyPatch only seeds a start for "interval", so a
      // daily / weekdays conversion used to land with none, and the range fill
      // then put occurrences on the days before the seed (today included).
      const frequencyStartDate = seeded.frequencyStartDate || seed.date;
      // #2082: picked in the same draft as the rhythm, so it rides the
      // conversion rather than a follow-up write.
      const frequencyEndDate = seeded.frequencyEndDate ?? null;
      let routineId: string;
      try {
        routineId = await convertEventToRoutine(seed.id, {
          title: seed.title,
          startTime: seed.startTime,
          endTime: seed.endTime,
          frequencyType: type,
          frequencyDays,
          frequencyInterval,
          frequencyStartDate,
          frequencyEndDate,
          reminderOffset: seed.reminderOffset ?? null,
          sourceDate: seed.date,
        });
      } catch {
        // Conversion did not land — the seed is untouched server-side (or
        // already owned by a routine: the #407 conditional attach). Say so
        // (#434): the snap-back the caller's reload() causes is
        // indistinguishable from "the click did nothing".
        onRepeatConvertFailed(attachFailure);
        return null;
      }
      // #3181: an occurrence has one day. The write above cleared the column,
      // and a range row still holding its last day would draw the others.
      patchRange(seed.id, {
        routineId,
        sourceDate: seed.date,
        endDate: undefined,
      });
      const frequency = {
        frequencyType: type,
        frequencyDays,
        frequencyInterval,
        frequencyStartDate,
        frequencyEndDate,
      };
      const filled = await materialiseNewSeries(
        optimisticSeedRoutine(routineId, seed, frequency),
        seed.date,
      );
      if (!filled) onRepeatConvertFailed("materialise");
      /*
       * #1638 (A-03): turning a repeat ON is undoable. The inverse is the one
       * the editor already offers as "なし" — detach with the seed pinned,
       * which trashes the generated days and leaves the row the user started
       * from (useRoutinesAPI.detachRoutine's own doc-comment names this as the
       * inverse).
       *
       * A redo mints a NEW routine (a conversion always does), so the id is
       * kept in a closure rather than captured once — otherwise a second undo
       * would detach a routine that no longer exists.
       *
       * #3181: the conversion took the seed's end date off, since an
       * occurrence has one day. It goes back in the same call, so a detach
       * that lands never leaves the event short of its last days, unless the
       * event has been moved since to where they do not fit. The undo did
       * happen then, so it is said as a notice and not thrown.
       */
      const backToOneOff: DetachRoutineOptions = {
        keepItemIds: [seed.id],
        ...(seed.endDate !== undefined
          ? { restoreEndDate: { itemId: seed.id, endDate: seed.endDate } }
          : {}),
      };
      let liveRoutineId = routineId;
      return {
        liveRoutineId: () => liveRoutineId,
        reversal: {
          undo: async () => {
            const { endDateNotRestored } = await detachRoutine(
              liveRoutineId,
              undefined,
              backToOneOff,
            );
            if (endDateNotRestored) onRepeatConvertFailed("end-date");
          },
          redo: async () => {
            liveRoutineId = await convertEventToRoutine(seed.id, {
              title: seed.title,
              startTime: seed.startTime,
              endTime: seed.endTime,
              ...frequency,
              reminderOffset: seed.reminderOffset ?? null,
              sourceDate: seed.date,
            });
            await materialiseOrThrow(
              optimisticSeedRoutine(liveRoutineId, seed, frequency),
              seed.date,
            );
          },
        },
      };
    },
    [
      convertEventToRoutine,
      detachRoutine,
      patchRange,
      materialiseNewSeries,
      materialiseOrThrow,
      onRepeatConvertFailed,
    ],
  );

  /** The editor's conversion: its own history entry, re-read after each. */
  const runRepeatConversion = useCallback(
    (
      seed: ScheduleItem,
      type: NonNullable<FrequencyEditorValue["frequencyType"]>,
      patch: Partial<FrequencyEditorValue>,
    ) => {
      // #407: one conversion per seed at a time. Check-and-claim is a single
      // call so the two cannot drift apart (#434).
      if (!beginConversion(seed.id)) return;
      void (async () => {
        // Single release point for the #407 guard: the whole chain runs inside
        // this try so no exit path — success, failed conversion, or a future
        // throw slipped into the tail — can leave the seed locked for the rest
        // of the session.
        try {
          const converted = await convertSeed(seed, type, patch);
          if (!converted) return;
          const { reversal } = converted;
          push?.("routine", {
            label: "createRoutine",
            confirm: { kind: "repeat", scope: "all" },
            undo: async () => {
              try {
                await reversal.undo();
              } finally {
                reload();
              }
            },
            redo: async () => {
              try {
                await reversal.redo();
              } finally {
                reload();
              }
            },
          });
        } finally {
          // reload() lives here so every exit — landed, refused attach,
          // half-materialised — re-reads exactly once and the editor stops
          // showing optimistic state the server never confirmed.
          reload();
          // Released only after the routineId patch + reload settle: from here
          // `selected.routineId` is set, so the next frequency click routes to
          // the series-edit branch instead of a second conversion.
          endConversion(seed.id);
        }
      })();
    },
    [beginConversion, endConversion, convertSeed, push, reload],
  );

  /**
   * #2406: a repeat picked in the creation panel, applied to the row that
   * panel just saved. It cannot go through `handleChangeRepeat` — that one
   * acts on the SELECTION, and a plain create selects nothing on narrow (and
   * the row is not in `selected` yet on Desktop either).
   *
   * Pushes no history entry of its own: it resolves the reversal, and the
   * caller folds it into the create's ONE command (the companion of
   * createScheduleItem, N-08). One press made "an event that repeats", so one
   * Ctrl+Z takes both back — and the order is fixed, where two entries pushed
   * from two async chains could land either way round.
   *
   * The undo half re-shapes the range itself instead of re-reading it: the
   * create's own undo trashes the seed right after, and a re-read started in
   * between could bring the seed back on screen. The redo half re-reads, as
   * the editor's does — it runs after the create's redo has restored the seed.
   */
  const convertSavedToRepeat = useCallback<ConvertSavedToRepeat>(
    async (saved, repeat) => {
      const type = repeat.frequencyType;
      if (!type) return null;
      if (!beginConversion(saved.id)) return null;
      try {
        const converted = await convertSeed(saved, type, repeat);
        if (!converted) return null;
        const { reversal, liveRoutineId } = converted;
        return {
          undo: async () => {
            // Read before the detach: a redo mints a new routine, so the id
            // the generated days carry is the one live right now.
            const routineId = liveRoutineId();
            await reversal.undo();
            // The detach trashed the generated days; take them off the range.
            setRangeItems((prev) =>
              prev.filter(
                (i) => i.id === saved.id || i.routineId !== routineId,
              ),
            );
          },
          redo: async () => {
            try {
              await reversal.redo();
            } finally {
              reload();
            }
          },
        };
      } finally {
        reload();
        endConversion(saved.id);
      }
    },
    [beginConversion, endConversion, convertSeed, setRangeItems, reload],
  );

  /** Write the press's field edits onto the open row, outside the history. */
  const applyFields = useCallback(
    (id: string, patch: Partial<ScheduleItem>) => {
      if (Object.keys(patch).length > 0) {
        applyOccurrencePatch(id, patch, { skipUndo: true });
      }
    },
    [applyOccurrencePatch],
  );

  /**
   * A new rhythm for the WHOLE series — the editor's rhythm change on a row
   * that already repeats, and the scope dialog's "all" for it (#2924).
   *
   * A bare type switch carries none of the new type's own fields, so it would
   * read as "fires never" (weekdays with no day, and since #407 also interval
   * with no interval — malformed configs fail closed). `seedFrequencyPatch`
   * fills them the same way the conversion above does.
   *
   * With the routine not loaded (or gone) the template is patched anyway, but
   * the reconcile is SKIPPED: without the pre-edit routine there is no rule-2
   * template and no reliable "does the new frequency fire here" answer. The
   * awaited write + the finally-reload are what #504 added — a fire-and-forget
   * failure put the OLD frequency back in the editor, which reads as the
   * control being broken rather than the save having failed.
   *
   * #2924: the reconcile keeps the open row and sweeps the whole series, so the
   * result no longer depends on which window the editor was opened over, and
   * the same press's title / times go to the template and the untouched rows
   * as an "all" title edit does — after the reconcile, which still has to
   * recognise the untouched rows by their OLD values.
   */
  const runChangeAll = useCallback(
    (
      item: ScheduleItem,
      repeat: Partial<FrequencyEditorValue>,
      fields: Partial<ScheduleItem>,
    ) => {
      const routineId = item.routineId;
      if (routineId == null) return;
      const routine = routines.find((r) => r.id === routineId);
      const seededPatch = seedFrequencyPatch(
        repeat,
        routine ?? UNSEEDED_FREQUENCY,
        item.date,
      );
      const updates = seriesPropagatableFields(fields);
      const template = routine
        ? {
            title: routine.title,
            startTime: routine.startTime,
            endTime: routine.endTime,
          }
        : null;
      const keep = { keepItemIds: [item.id], sweepWholeSeries: true };
      /*
       * #1638 (A-06 / B-07): the rhythm change and the re-shaping of the days
       * already on the calendar are ONE act, so they go on the stack as one
       * command — with the same press's fields on the open row (#2924).
       *
       * #1642 P4 (N-05): the body throws when either half did not land, so
       * the manager keeps the command and the host says it once.
       */
      const apply = async (
        frequency: Partial<FrequencyEditorValue>,
        seriesFields: typeof updates,
        base: RoutineNode,
        yardstick: NonNullable<typeof template>,
        occurrencePatch: Partial<ScheduleItem>,
        halfWritten: NonNullable<typeof template> | null = null,
      ): Promise<void> => {
        const landed = await updateRoutine(
          routineId,
          { ...frequency, ...seriesFields },
          { skipUndo: true },
        );
        if (!landed) {
          throw new Error(`repeat rhythm write did not land (${routineId})`);
        }
        const reshaped = await reconcileRoutineScheduleItems(
          { ...base, ...frequency, ...seriesFields },
          { startDate: rangeStart, endDate: rangeEnd },
          yardstick,
          keep,
        );
        if (!reshaped) {
          throw new Error(`repeat days were not re-shaped (${routineId})`);
        }
        if (Object.keys(seriesFields).length > 0) {
          await updateFutureOccurrences(
            routineId,
            seriesFields,
            "0000-01-01",
            yardstick,
          );
        }
        // Before the open row's own patch, which has the last word on that row.
        if (halfWritten) {
          await updateFutureOccurrences(
            routineId,
            seriesFields,
            "0000-01-01",
            halfWritten,
          );
        }
        applyFields(item.id, occurrencePatch);
      };
      void (async () => {
        try {
          // Sequenced, not fired in parallel: reshaping occurrences to a
          // frequency the routine itself never took would leave template and
          // series contradicting each other, and the always-on generators would
          // then fight over every day.
          const landed = await updateRoutine(
            routineId,
            { ...seededPatch, ...updates },
            { skipUndo: true },
          );
          if (!landed) {
            // #469 小粒: reconcile is skipped on purpose, and the editor
            // snaps back to the OLD frequency — not because of the
            // finally-reload (that refetches schedule ITEMS; routines are not
            // in it), but because updateRoutine rolls its own optimistic patch
            // back when the write does not land (#1769). Without a word, the
            // snap-back reads as the frequency control being broken rather
            // than the write having failed.
            onRepeatConvertFailed("update");
            return;
          }
          if (!routine || !template) {
            applyFields(item.id, fields);
            return;
          }
          // #352 Step 4: the template update alone only steers FUTURE
          // generation — occurrences already materialised keep the old rhythm
          // (rows on days that no longer fire, gaps on days that now do).
          // Reconcile re-shapes them, skipping done / dismissed / hand-edited
          // rows (tier-1 §Schedule 競合解決ルール 1-3). The routine as it
          // exists BEFORE this patch is the rule-2 template.
          const reshaped = await reconcileRoutineScheduleItems(
            { ...routine, ...seededPatch, ...updates },
            { startDate: rangeStart, endDate: rangeEnd },
            template,
            keep,
          );
          let propagated = true;
          if (Object.keys(updates).length > 0) {
            try {
              await updateFutureOccurrences(
                routineId,
                updates,
                "0000-01-01",
                template,
              );
            } catch {
              propagated = false;
            }
          }
          applyFields(item.id, fields);
          // The rhythm is in; the days already on the calendar are not all
          // in line with it. Same words as a series edit that half landed.
          if (!reshaped || !propagated) onRepeatConvertFailed("series-partial");
          const previousFrequency = {
            frequencyType: routine.frequencyType,
            frequencyDays: routine.frequencyDays,
            frequencyInterval: routine.frequencyInterval,
            frequencyStartDate: routine.frequencyStartDate,
            frequencyEndDate: routine.frequencyEndDate ?? null,
          };
          const previousUpdates: typeof updates = {};
          for (const key of Object.keys(updates) as Array<
            keyof typeof updates
          >) {
            const value = template[key];
            if (value != null) previousUpdates[key] = value;
          }
          const edited = { ...routine, ...seededPatch, ...updates };
          const editedTemplate = { ...template, ...updates };
          const previousPatch = previousValues(item, fields);
          /*
           * #3219: a press that half landed still records its undo, because
           * the undo puts it back. A row the reconcile or the propagation
           * never reached still has its old values and an old day, so the undo
           * passes it by; a row that was reached matches `editedTemplate`.
           *
           * The one row matching neither: the propagation writes the times
           * and the title as separate requests, so losing the second leaves
           * new times under the old title. The undo would take that for a
           * hand edit and leave it, so it is named here. A row hand-moved to
           * exactly the new times looks the same and goes back too — accepted,
           * and only after a propagation that failed.
           */
          const halfWritten =
            !propagated &&
            updates.title !== undefined &&
            (updates.startTime !== undefined || updates.endTime !== undefined)
              ? { ...editedTemplate, title: template.title }
              : null;
          push?.("routine", {
            label: "updateRoutine",
            confirm: { kind: "repeat", scope: "all" },
            undo: async () => {
              try {
                await apply(
                  previousFrequency,
                  previousUpdates,
                  edited,
                  editedTemplate,
                  previousPatch,
                  halfWritten,
                );
              } finally {
                reload();
              }
            },
            redo: async () => {
              try {
                await apply(seededPatch, updates, routine, template, fields);
              } finally {
                reload();
              }
            },
          });
        } finally {
          reload();
        }
      })();
    },
    [
      routines,
      updateRoutine,
      reconcileRoutineScheduleItems,
      updateFutureOccurrences,
      applyFields,
      rangeStart,
      rangeEnd,
      push,
      reload,
      onRepeatConvertFailed,
    ],
  );

  // Frequency change from the editor. A routine occurrence is a series edit
  // (patch the source routine); a manual event converts IN PLACE (#296). The
  // dispatcher owns neither chain — it only decides which one the selection is
  // asking for, and refuses the two no-ops (#1642 W7). Since #2924 the editor
  // sends a series' change through the scope dialog (`runRepeatPlan`); this
  // entry stays for a host that does not wire it.
  const handleChangeRepeat = useCallback(
    (patch: Partial<FrequencyEditorValue>, fields?: RepeatSaveFields) => {
      if (!selected) return;
      if (selected.routineId != null) {
        if (Object.keys(patch).length === 0) return;
        runChangeAll(selected, patch, {});
        return;
      }
      // Only a concrete daily/weekdays/interval type can reach the manual
      // branch (the editor offers nothing else).
      const type = patch.frequencyType;
      if (!type) return;
      // #870: the seed is the selected row with the SAME save's field edits laid
      // over it. `selected` is the committed item and the field patch is written
      // after this call returns (the pane sends the repeat first), so reading the
      // times straight off `selected` would template the series on the values the
      // user just replaced — the seed day showing the new time and every
      // generated day the old one.
      runRepeatConversion(
        { ...selected, ...definedSeedFields(fields) },
        type,
        patch,
      );
    },
    [selected, runChangeAll, runRepeatConversion],
  );

  /*
   * Turn the repeat off for the WHOLE series — the editor's "なし", and the
   * scope dialog's "all" for it (#2924): detach the series from today on.
   * #296: the occurrence the user is editing is PINNED as a survivor
   * (keepItemIds) — it stays on the calendar as a detached one-off and the
   * selection stays on it. Only the OTHER today/future incomplete generated
   * rows are trashed. Pre-fix, the detach deleted the very item the user
   * had open, so a repeat ON→OFF round-trip erased everything.
   */
  const runOffAll = useCallback(
    (item: ScheduleItem, fields: Partial<ScheduleItem>) => {
      if (item.routineId == null) return; // manual = no-op
      const routineId = item.routineId;
      const occurrenceId = item.id;
      // Captured BEFORE the detach: the routine leaves the live list as its
      // first step, so an undo reading it afterwards would find nothing to
      // rebuild the rhythm from.
      const previous = routines.find((r) => r.id === routineId);
      const survivor = item;
      const previousPatch = previousValues(item, fields);
      /*
       * #1638 (A-04): turning the repeat OFF is undoable — it is the other
       * half of the ON above, and the pair being half-reversible was the
       * worst shape of all (the user cannot tell which way is safe).
       *
       * The inverse is a fresh conversion of the survivor the detach pinned,
       * with the rhythm the routine had. What it does NOT bring back are the
       * occurrences that were trashed (they are restorable from Trash) or the
       * past rows the detach unlinked — the undo re-materialises the future
       * from the rhythm instead, which is the same series by every rule the
       * generator follows, but not the same rows.
       *
       * Built here, pushed by detachRepeatSeries (#1642 P5, M-03) — the one
       * place either split records its undo, and only once the split landed.
       */
      let reconvert: SeriesReversal | null = null;
      if (previous) {
        const frequency = {
          frequencyType: previous.frequencyType,
          frequencyDays: previous.frequencyDays,
          frequencyInterval: previous.frequencyInterval,
          frequencyStartDate: previous.frequencyStartDate,
          frequencyEndDate: previous.frequencyEndDate ?? null,
        };
        // #1642 P7: the series this undo rebuilds had a reminder of its own,
        // and the template and the range fill must both get it.
        const reminderOffset = previous.reminderEnabled
          ? (previous.reminderOffset ?? null)
          : null;
        let liveRoutineId = routineId;
        reconvert = {
          undo: async () => {
            liveRoutineId = await convertEventToRoutine(occurrenceId, {
              title: previous.title,
              startTime: previous.startTime ?? undefined,
              endTime: previous.endTime ?? undefined,
              ...frequency,
              reminderOffset,
              sourceDate: survivor.date,
            });
            await materialiseOrThrow(
              optimisticSeedRoutine(
                liveRoutineId,
                { ...survivor, reminderOffset },
                frequency,
              ),
              survivor.date,
            );
            applyFields(occurrenceId, previousPatch);
          },
          redo: async () => {
            await detachRoutine(liveRoutineId, undefined, {
              keepItemIds: [occurrenceId],
            });
            applyFields(occurrenceId, fields);
          },
        };
      }
      void (async () => {
        const landed = await detachRepeatSeries({
          routineId,
          keepItemIds: [occurrenceId],
          detachRoutine,
          setRangeItems,
          reload,
          onFailed: () => onRepeatConvertFailed("detach"),
          push,
          inverse: reconvert,
        });
        if (landed) applyFields(occurrenceId, fields);
      })();
    },
    [
      routines,
      convertEventToRoutine,
      detachRoutine,
      materialiseOrThrow,
      applyFields,
      push,
      setRangeItems,
      reload,
      onRepeatConvertFailed,
    ],
  );

  const handleDetachRepeat = useCallback(() => {
    if (selected) runOffAll(selected, {});
  }, [selected, runOffAll]);

  /*
   * #2924 — the other four answers. Each one writes the structure first and
   * the press's field edits after it, so a first write that does not land
   * leaves everything as it was and the toast can say so. Each records ONE
   * command, whose undo runs the parts backwards.
   */

  /** Take the rows a split trashed or unlinked off / out of the range. */
  const reshapeRange = useCallback(
    (removed: readonly string[], unlinked: readonly string[]) => {
      const gone = new Set(removed);
      const loose = new Set(unlinked);
      setRangeItems((prev) =>
        prev
          .filter((i) => !gone.has(i.id))
          .map((i) =>
            loose.has(i.id) ? { ...i, routineId: null, sourceDate: null } : i,
          ),
      );
    },
    [setRangeItems],
  );

  /** One history entry over the parts that landed, re-read after each body. */
  const pushSplit = useCallback(
    (
      label: "detachRoutine" | "updateRoutine",
      scope: "this" | "future",
      parts: SeriesReversal[],
      item: ScheduleItem,
      fields: Partial<ScheduleItem>,
    ) => {
      const previousPatch = previousValues(item, fields);
      push?.("routine", {
        label,
        confirm: { kind: "repeat", scope },
        undo: async () => {
          try {
            for (const part of [...parts].reverse()) await part.undo();
            applyFields(item.id, previousPatch);
          } finally {
            reload();
          }
        },
        redo: async () => {
          try {
            for (const part of parts) await part.redo();
            applyFields(item.id, fields);
          } finally {
            reload();
          }
        },
      });
    },
    [push, applyFields, reload],
  );

  /**
   * End the old series before `anchor` ("this and following") or take the
   * open row out of it ("this one only"). Resolves the reversal, or null when
   * nothing landed — reported with `failure` by then.
   *
   * #2934: "all" is here too, for the Event → Todo conversion, which needs
   * the open row out of its series whatever the scope and records the
   * reversal in its own command. The editor's "none / all" keeps `runOffAll`,
   * whose undo re-converts; this one asks the routine hook for the restoring
   * undo, so the trashed days and the series come back as they were.
   */
  const splitOff = useCallback(
    async (
      plan: Pick<RepeatPressPlan, "kind" | "routineId" | "id" | "anchor">,
      failure: RepeatFailureReason,
    ): Promise<SeriesReversal | null> => {
      try {
        if (plan.kind.endsWith("-all")) {
          // From today, as the editor's "none" detaches: past days stay as
          // one-offs, the other days from today on go to Trash.
          const detached = await detachRoutine(plan.routineId, undefined, {
            keepItemIds: [plan.id],
            reversible: true,
          });
          const gone = new Set(detached.deletedScheduleItemIds);
          setRangeItems((prev) =>
            prev
              .filter((i) => !gone.has(i.id))
              .map((i) =>
                i.routineId === plan.routineId
                  ? { ...i, routineId: null, sourceDate: null }
                  : i,
              ),
          );
          // No routine in the list to rebuild from: the row is out of the
          // series all the same, and the undo can only bring the row back.
          return detached.reversal ?? NO_REVERSAL;
        }
        if (plan.kind.endsWith("-future")) {
          const ended = await endRoutineSeries(plan.routineId, plan.anchor, {
            keepItemIds: [plan.id],
          });
          reshapeRange(
            ended.deletedScheduleItemIds,
            ended.detachedItems.map((d) => d.id),
          );
          return ended.reversal;
        }
        const released = await releaseRoutineOccurrence(plan.id);
        // A row already out of its series has nothing to take back.
        if (!released) return NO_REVERSAL;
        reshapeRange([], [plan.id]);
        return released.reversal;
      } catch (e) {
        // A split that half landed and could not be put back is not "nothing
        // changed", whatever the act was.
        onRepeatConvertFailed(
          isRoutineSplitPartial(e) ? "split-rollback-failed" : failure,
        );
        return null;
      }
    },
    [
      detachRoutine,
      endRoutineSeries,
      releaseRoutineOccurrence,
      setRangeItems,
      reshapeRange,
      onRepeatConvertFailed,
    ],
  );

  /** "なし" for this one only, or for it and the following days. */
  const runOffSplit = useCallback(
    (plan: RepeatOffPressPlan, item: ScheduleItem) => {
      void (async () => {
        try {
          const split = await splitOff(plan, "detach");
          if (!split) return;
          applyFields(item.id, plan.patch);
          pushSplit(
            "detachRoutine",
            plan.kind === "repeat-off-future" ? "future" : "this",
            [split],
            item,
            plan.patch,
          );
        } finally {
          reload();
        }
      })();
    },
    [splitOff, applyFields, pushSplit, reload],
  );

  /**
   * A new rhythm for this one only, or for it and the following days: split
   * the old series off as "なし" would, then grow a new series out of the
   * open row. The conversion holds the #407 guard on that row meanwhile, so
   * the editor reads as busy rather than starting a second one.
   */
  const runChangeSplit = useCallback(
    (plan: RepeatChangePressPlan, item: ScheduleItem) => {
      // The row is still converting from an earlier press; dropping this one
      // without a word would read as the save having gone through.
      if (!beginConversion(item.id)) {
        onRepeatConvertFailed("update");
        return;
      }
      const routine = routines.find((r) => r.id === plan.routineId);
      void (async () => {
        try {
          const split = await splitOff(plan, "update");
          if (!split) return;
          const frequency = frequencyForNewSeries(routine, plan.repeat);
          const type = frequency.frequencyType;
          const converted = type
            ? await convertSeed(
                seedForNewSeries(item, routine, plan.patch),
                type,
                frequency,
                "split-partial",
              )
            : null;
          if (!type) onRepeatConvertFailed("split-partial");
          applyFields(item.id, plan.patch);
          // What landed is recorded either way: a split whose new series did
          // not start can still be undone back to the old series.
          // A new rhythm, not a repeat turned off: the undo toast names it so.
          pushSplit(
            "updateRoutine",
            plan.kind === "repeat-change-future" ? "future" : "this",
            converted ? [split, converted.reversal] : [split],
            item,
            plan.patch,
          );
        } finally {
          reload();
          endConversion(item.id);
        }
      })();
    },
    [
      beginConversion,
      endConversion,
      routines,
      splitOff,
      convertSeed,
      onRepeatConvertFailed,
      applyFields,
      pushSplit,
      reload,
    ],
  );

  /**
   * #2924: carry out the scope the user picked for a repeat change or "なし".
   * The staged tags go first, once the question is answered, and the structure
   * waits for their writes to finish — the splits copy the series' tags onto
   * the rows they cut loose, so those rows get the tags as the press left them.
   *
   * A tag write that fails does not stop the split. The tag layer has already
   * said so in its own words, and the repeat answer is a separate act: holding
   * it back would leave the user told only about the tags while the repeat
   * they changed quietly stayed as it was. The rows cut loose then copy the
   * tags the server actually has.
   */
  const runRepeatPlan = useCallback(
    (
      plan: RepeatPressPlan,
      item: ScheduleItem,
      commitTags?: () => Promise<void> | void,
    ) => {
      const run = () => {
        switch (plan.kind) {
          case "repeat-off-all":
            runOffAll(item, plan.patch);
            return;
          case "repeat-change-all":
            runChangeAll(item, plan.repeat, plan.patch);
            return;
          case "repeat-off-future":
          case "repeat-off-this":
            runOffSplit(plan, item);
            return;
          case "repeat-change-future":
          case "repeat-change-this":
            runChangeSplit(plan, item);
            return;
        }
      };
      if (!commitTags) {
        run();
        return;
      }
      void (async () => {
        try {
          await commitTags();
        } catch {
          // The tag layer reports its own failures; see above for why the
          // split still runs.
        }
        run();
      })();
    },
    [runOffAll, runChangeAll, runOffSplit, runChangeSplit],
  );

  return {
    handleChangeRepeat,
    handleDetachRepeat,
    convertSavedToRepeat,
    runRepeatPlan,
    // #2934: the open row out of its series, for the Event → Todo conversion.
    releaseFromSeries: splitOff,
    // #434: the selected item's Event→Repeats conversion is still in flight,
    // so the repeat editor should read as busy rather than swallow clicks.
    repeatConverting:
      selected != null && convertingSeedIds.includes(selected.id),
  };
}
