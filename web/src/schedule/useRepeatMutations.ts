import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  runSeriesEdit,
  planRepeatScopeChoice,
  type FrequencyEditorValue,
  type RepeatScope,
  type RepeatScopePlan,
  type RepeatScopeRequest,
  type RoutineNode,
  type ScheduleItem,
  type SeriesFillRange,
  type UndoRedoLike,
} from "@life-editor/shared";
import {
  useRepeatEditorMutations,
  type RepeatOffPressPlan,
  type RepeatPressPlan,
} from "./useRepeatEditorMutations";
import {
  deleteRepeatSeries,
  detachRepeatSeries,
  type DeleteRepeatSeriesArgs,
  type DetachRepeatSeriesArgs,
  type SeriesReversal,
} from "./repeatSeriesWrites";
import type { RepeatFailureReason } from "./useScheduleWriteErrors";

export type {
  RepeatSaveFields,
  ConvertSavedToRepeat,
} from "./useRepeatEditorMutations";

/*
 * Schedule's repeat / scope machinery (#675, extracted from
 * useScheduleMutations).
 *
 * Everything here is about a row belonging to a SERIES rather than standing on
 * its own: turning a repeat on or off, editing the rhythm, and answering the
 * this / future / all question a routine-derived occurrence raises before any
 * edit or delete may proceed. The plain CRUD layer next door never reasons
 * about routines — it only recognises that a row has one and hands the
 * decision over through `requestScope`.
 *
 * That handover is the whole seam. `useScheduleMutations` owns the writes that
 * touch ONE occurrence (`applyOccurrencePatch`, `dismissOccurrence`) and passes
 * them in, because a chosen scope of "this" is exactly the same write the CRUD
 * path would have made unasked. Nothing else crosses.
 *
 * #1642 P3 split the two flows this file held. The event editor's repeat field
 * (turn a repeat on, change its rhythm, turn it off) lives in
 * useRepeatEditorMutations. What stays here is the input contract both halves
 * read, the scope dialog — its parked request and the runners that carry out
 * the answer — and the one hook the mutation layer calls, which hands the
 * editor half its share of the inputs.
 *
 * The async chains on both sides keep the same discipline: sequence the
 * writes rather than firing them in parallel, report a failure the reload
 * would otherwise disguise as "the click did nothing", and reload in a
 * `finally` so the editor never keeps optimistic state the server did not
 * confirm.
 */

export interface UseRepeatMutationsArgs {
  // Visible-range optimistic store (useVisibleRangeItems)
  setRangeItems: Dispatch<SetStateAction<ScheduleItem[]>>;
  patchRange: (id: string, patch: Partial<ScheduleItem>) => void;
  reload: () => void;
  // Visible range window (#279 repeat materialiser clamp)
  rangeStart: string;
  rangeEnd: string;
  today: string;
  // Selection (owned by the host)
  selected: ScheduleItem | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  // Routines provider
  routines: RoutineNode[];
  // #296: Event→Repeats conversion — attaches the seed event in place
  // (id/memo/completion survive) instead of delete-and-recreate. Awaited:
  // resolves only once the routine + attach landed in the DB.
  convertEventToRoutine: (
    eventId: string,
    init: {
      title: string;
      startTime?: string;
      endTime?: string;
      frequencyType?: RoutineNode["frequencyType"];
      frequencyDays?: number[];
      frequencyInterval?: number | null;
      frequencyStartDate?: string | null;
      /** #2082: last day of the series, inclusive. Absent / null = no end. */
      frequencyEndDate?: string | null;
      /** #1642 P7: the seed's reminder. Absent / null = no reminder. */
      reminderOffset?: number | null;
      sourceDate: string;
    },
  ) => Promise<string>;
  updateRoutine: (
    id: string,
    updates: Partial<
      Pick<
        RoutineNode,
        | "title"
        | "startTime"
        | "endTime"
        | "frequencyType"
        | "frequencyDays"
        | "frequencyInterval"
        | "frequencyStartDate"
        | "frequencyEndDate"
      >
    >,
    // `skipUndo` (#1638): a series edit is several writes that the user made
    // as ONE act, so the layer below stays quiet and this file pushes the one
    // command that reverses all of them together.
    opts?: { skipUndo?: boolean },
    // Resolves false when the template write did NOT land, so the caller can
    // abort work it sequenced behind it (#352 reconcile).
  ) => Promise<boolean>;
  deleteRoutine: DeleteRepeatSeriesArgs["deleteRoutine"];
  // `reversible` (#1801): opt-in, because the two detach entries want
  // different inverses — see detachRepeatSeries (repeatSeriesWrites).
  detachRoutine: DetachRepeatSeriesArgs["detachRoutine"];
  /*
   * #2924: the two splits a repeat change or "none" can ask for. Each resolves
   * its reversal instead of recording one: one press may write the split, the
   * row and a new series, and this layer records them as ONE command. Both
   * reject when the write did not land.
   */
  /** End the series the day before `fromDate`; the series stays live. */
  endRoutineSeries: (
    id: string,
    fromDate: string,
    opts?: { keepItemIds?: string[] },
  ) => Promise<{
    deletedScheduleItemIds: string[];
    detachedItems: Array<{ id: string; sourceDate: string | null }>;
    reversal: { undo: () => Promise<void>; redo: () => Promise<void> };
  }>;
  /** Take one row out of its series; the series skips that day. */
  releaseRoutineOccurrence: (itemId: string) => Promise<{
    routineId: string;
    sourceDate: string;
    placeholderId: string;
    reversal: { undo: () => Promise<void>; redo: () => Promise<void> };
  } | null>;
  updateFutureOccurrences: (
    routineId: string,
    updates: { title?: string; startTime?: string; endTime?: string },
    fromDate: string,
    template?: {
      title: string;
      startTime: string | null;
      endTime: string | null;
    },
  ) => Promise<number>;
  // Range materialiser (#279 — see CalendarTab's useScheduleItemsRoutineSync).
  // Resolves false when the pass failed (#296): destructive follow-ups
  // (scope-dialog detach) must abort on false.
  ensureRoutineItemsForDateRange: (
    startDate: string,
    endDate: string,
    routines: RoutineNode[],
  ) => Promise<boolean>;
  // Frequency-change propagation (#352 Step 4). Re-shapes the already
  // materialised future of ONE routine after its frequency changed: days
  // that stopped firing are soft-deleted, days that started firing are
  // created. `template` = the routine's PRE-edit title/times, so rows the
  // user edited individually keep their edit (tier-1 §Schedule rule 2).
  reconcileRoutineScheduleItems: (
    routine: RoutineNode,
    dateRange?: { startDate: string; endDate: string },
    template?: {
      title: string;
      startTime: string | null;
      endTime: string | null;
    },
    // #2924: keep the open row, and sweep the whole series rather than the
    // visible window (the delete half only).
    opts?: { keepItemIds?: string[]; sweepWholeSeries?: boolean },
  ) => Promise<boolean>;
  // #434: an Event→Repeats conversion did not fully land. The editor snaps
  // back on reload(), which on its own looks like the click did nothing, so
  // the host says it out loud (toast). Same contract as the create panel's
  // note-attach failure (#376). The two reasons need different words:
  //   "attach"      — nothing landed; the event is still a plain event
  //                   (most often the #407 conditional attach refusing a
  //                   seed another conversion already owns).
  //   "materialise" — the repeat IS on, but filling the rest of the visible
  //                   range failed, so the calendar shows fewer occurrences
  //                   than the rhythm implies until the next pass.
  //   "update"      — an EXISTING series' frequency edit did not land. #434
  //                   wired the conversion paths only, so this one used to
  //                   return in silence and the reload snapped the editor back
  //                   to the old rhythm — indistinguishable from a click that
  //                   never registered (#469 小粒).
  //   "series"      — a series-wide edit (this-and-future / all) did not land.
  //                   Reported BEFORE any occurrence is touched (#504), so the
  //                   promise it makes is "nothing changed", not "half of it
  //                   did".
  //   "series-partial" — the same edit, but the template landed and the
  //                   occurrences did not. This one CANNOT say "nothing
  //                   changed": the rhythm from here on is new while the days
  //                   already on the calendar keep the old values, and the
  //                   reload shows exactly that — so the words have to point at
  //                   the existing days rather than at the edit as a whole.
  //   "delete" / "delete-future" / "detach" — a series delete or split that
  //                   did not land (#1642 P5). See useScheduleWriteErrors.
  onRepeatConvertFailed: (reason: RepeatFailureReason) => void;
  /**
   * Apply a patch to ONE occurrence, provider first (#568 order invariant).
   * Injected from the CRUD layer: a "this" scope is that same single-row
   * write, so the two must not drift apart.
   */
  applyOccurrencePatch: (
    id: string,
    patch: Partial<ScheduleItem>,
    opts?: { skipUndo?: boolean },
  ) => void;
  /**
   * Dismiss ONE occurrence. Also injected — "delete / this" is a dismiss and
   * NOT a delete: a plain delete would be revived by the generator (Issue
   * 017), and that rule belongs to whichever layer performs the write.
   */
  dismissOccurrence: (id: string) => void;
  /**
   * The global undo stack's push (#1638). Optional, like every other consumer
   * of `useUndoRedoOptional`: a host with no provider simply records no
   * history. Every command pushed from this file carries a `confirm` spec —
   * these writes reach days that are not on screen, so the host asks before
   * reversing one.
   */
  push?: UndoRedoLike["push"];
}

/**
 * #2924: one save press of the editor on a row that already repeats, whose
 * repeat moved (`repeat` null = "none"). Parked whole until the user answers.
 */
export interface RepeatSeriesPress {
  repeat: Partial<FrequencyEditorValue> | null;
  fields: Partial<ScheduleItem>;
  /** Resolves once the tag writes are done; the split waits for it. */
  commitTags?: () => Promise<void> | void;
}

/** What waits on the this / following / all dialog. */
export type ParkedScopeRequest =
  | {
      mode: "edit" | "delete";
      item: ScheduleItem;
      patch?: Partial<ScheduleItem>;
    }
  | {
      mode: "repeat";
      item: ScheduleItem;
      patch: Partial<ScheduleItem>;
      repeat: Partial<FrequencyEditorValue> | null;
      commitTags?: () => Promise<void> | void;
      /** The choices the dialog offers — "future" is dropped where it is "all". */
      scopes: RepeatScope[];
    }
  /**
   * #2934: an occurrence about to become a Todo. The answer goes back to the
   * conversion, which writes; this layer only asks and, once told, splits.
   */
  | {
      mode: "convert";
      item: ScheduleItem;
      scopes: RepeatScope[];
    };

/**
 * #2934: what the Event → Todo conversion needs from the repeat layer for an
 * occurrence that still belongs to a series. A Todo has no repeat, so the row
 * leaves its series first — with the scope the user picks — and only then
 * goes through the plain conversion, which still refuses a linked row.
 */
export interface SeriesConversion {
  /** Ask this / following / all once. Writes nothing; null = cancelled. */
  askScope: (item: ScheduleItem) => Promise<RepeatScope | null>;
  /**
   * Take the row out of its series as "none" would for that scope. Resolves
   * the reversal for the conversion's one history entry, or null when
   * nothing landed — said with a toast by then.
   */
  release: (
    item: ScheduleItem,
    scope: RepeatScope,
  ) => Promise<SeriesReversal | null>;
}

/*
 * #2934: how the conversion hook reaches this layer. Each host (CalendarTab,
 * the app-wide ItemPanelHost) calls the repeat layer and the conversion hook
 * side by side with its own `reload`, so that callback names the host. Keyed
 * on it, two hosts mounted at once each reach their own scope dialog, and the
 * hosts do not hand the pair across themselves.
 */
const seriesConversions = new WeakMap<() => void, SeriesConversion>();

/**
 * Offer `conversion` to the conversion hook of the host whose `reload` this
 * is. Registered in an effect, so it is in place before a press can read it.
 */
export function useOfferSeriesConversion(
  reload: () => void,
  conversion: SeriesConversion,
): void {
  useEffect(() => {
    seriesConversions.set(reload, conversion);
    return () => {
      // A newer offer for the same host may already have replaced this one.
      if (seriesConversions.get(reload) === conversion) {
        seriesConversions.delete(reload);
      }
    };
  }, [reload, conversion]);
}

/** The repeat layer's half for the host whose `reload` this is, if mounted. */
export function seriesConversionFor(
  reload: () => void,
): SeriesConversion | undefined {
  return seriesConversions.get(reload);
}

export function useRepeatMutations(args: UseRepeatMutationsArgs) {
  const {
    setRangeItems,
    reload,
    today,
    selected,
    setSelectedId,
    routines,
    updateRoutine,
    deleteRoutine,
    detachRoutine,
    updateFutureOccurrences,
    ensureRoutineItemsForDateRange,
    onRepeatConvertFailed,
    applyOccurrencePatch,
    dismissOccurrence,
    push,
  } = args;
  // #279: pending this/future/all chooser. Edits/deletes of a routine-derived
  // occurrence are parked here until the user picks a scope in the dialog.
  const [scopeRequest, setScopeRequest] = useState<ParkedScopeRequest | null>(
    null,
  );
  /*
   * #2934: the conversion waits on its answer as a promise. Held apart from
   * the request so every way the dialog goes away — an answer, a cancel, or
   * another request taking its place — settles it exactly once, and a
   * conversion is never left waiting on a dialog that is gone.
   */
  const convertAnswerRef = useRef<((scope: RepeatScope | null) => void) | null>(
    null,
  );
  const settleConvert = useCallback((scope: RepeatScope | null) => {
    const answer = convertAnswerRef.current;
    convertAnswerRef.current = null;
    answer?.(scope);
  }, []);
  const park = useCallback(
    (next: ParkedScopeRequest | null) => {
      settleConvert(null);
      setScopeRequest(next);
    },
    [settleConvert],
  );

  // The editor's repeat field (turn on / rhythm / turn off) — #1642 P3.
  // #2406: and the creation panel's repeat, applied to the row it saved.
  // #2924: and the runners for a series' repeat change, once it is answered.
  const {
    handleChangeRepeat,
    handleDetachRepeat,
    convertSavedToRepeat,
    runRepeatPlan,
    releaseFromSeries,
    repeatConverting,
  } = useRepeatEditorMutations(args);

  /**
   * The choices the dialog offers for a repeat request: "this and following"
   * is left out where the planner reads it as "all" (the series' first day),
   * so the two cannot disagree.
   */
  const scopesFor = useCallback(
    (request: Extract<RepeatScopeRequest, { mode: "repeat" }>): RepeatScope[] => {
      const future = planRepeatScopeChoice({
        request,
        scope: "future",
        routine: routines.find((r) => r.id === request.item.routineId),
        today,
      });
      const futureIsAll =
        future.kind === "repeat-off-all" || future.kind === "repeat-change-all";
      return futureIsAll ? ["this", "all"] : ["this", "future", "all"];
    },
    [routines, today],
  );

  /*
   * #279: apply the scope the user picked in the RepeatScopeDialog.
   * Edit — this: single-row patch (the manual edit then wins over any later
   * series propagation, tier-1 §Schedule rule 2); future/all: patch the
   * routine template + the still-unedited, not-done, not-dismissed
   * materialised rows from the anchor date (all = from the epoch).
   * Delete — this: Dismiss (a plain delete would be revived by the
   * generator, Issue 017); future: detach the series from this occurrence's
   * date (past/completed survive as detached records); all: soft-delete the
   * routine with full cascade (Trash-restorable).
   *
   * #1642 W7: the DECISION is planRepeatScopeChoice (shared/utils) — which of
   * those six branches a scope means, and the pre-anchor fill arithmetic, are
   * pure and can be read without a host. What is left below is the writing:
   * one runner per plan that needs more than a single call, and a dispatcher
   * that owns neither.
   */

  /**
   * The pre-anchor fill, as a step or nothing.
   *
   * A FUTURE-dated anchor needs the days between today and it materialised
   * BEFORE the series is mutated: those occurrences only exist on demand, and
   * both a detach and a template update would otherwise erase / rewrite days
   * the user did not select. The fresh rows carry the PRE-edit template, so
   * they survive a "future" edit (fromDate filter) and a "future" delete
   * (start_at < anchor, so they become detached survivors) alike.
   *
   * The step resolves false when the fill did not fully land (#296) — the
   * caller must then ABORT its destructive follow-up.
   */
  const fillStep = useCallback(
    (
      fill: SeriesFillRange | null,
      routine: RoutineNode | undefined,
    ): (() => Promise<boolean>) | undefined =>
      fill && routine
        ? () =>
            ensureRoutineItemsForDateRange(fill.startDate, fill.endDate, [
              routine,
            ])
        : undefined,
    [ensureRoutineItemsForDateRange],
  );

  const runSeriesScopeEdit = useCallback(
    (
      plan: Extract<RepeatScopePlan, { kind: "edit-series" }>,
      // The occurrence as it was before the press, for the undo below.
      before: ScheduleItem,
    ) => {
      // Optimistic: the edited occurrence itself reflects the change now.
      // `skipUndo` (#1638 B-05): this write used to push its own command, so
      // the first Ctrl+Z after a series edit reversed the one row and left the
      // template and the other days on the new values.
      applyOccurrencePatch(plan.id, plan.patch, { skipUndo: true });
      const routine = routines.find((r) => r.id === plan.routineId);
      void (async () => {
        try {
          /*
           * #504: template BEFORE occurrences, and a lost template write
           * aborts. The old order did the reverse and did not even await the
           * template — so when that write lost, the screen was entirely right
           * (every future row carried the new values) while the template kept
           * the old ones, and the divergence only surfaced days later as newly
           * generated occurrences quietly reverting. A reload could not reveal
           * it either: the rows really were correct.
           *
           * plan.template is the routine's PRE-edit title/times, so writing the
           * routine first does not change what updateFutureOccurrences treats
           * as "edited by hand".
           */
          const outcome = await runSeriesEdit({
            prepare: fillStep(plan.fill, routine),
            writeTemplate: () =>
              updateRoutine(plan.routineId, plan.updates, { skipUndo: true }),
            // updateFutureOccurrences reports failure by THROWING (it
            // re-raises after logServiceError). Converting that to false here
            // is the whole point: left as a throw it landed in the outer
            // catch, which cannot tell "the template already landed" from
            // "nothing ran", and so said nothing at all.
            propagate: async () => {
              try {
                await updateFutureOccurrences(
                  plan.routineId,
                  plan.updates,
                  plan.fromDate,
                  plan.template,
                );
                return true;
              } catch {
                return false;
              }
            },
          });
          // A partial fill stays silent, as it was: it is reported by the
          // generator's own path and nothing was changed. A lost template
          // write is the new case — and because nothing downstream ran, the
          // toast can honestly say the edit did not happen.
          if (outcome === "template-failed") onRepeatConvertFailed("series");
          // Template in, occurrences out. The reload shows the truth (old
          // values on the days already there), but on its own that reads as
          // "the edit did nothing" — while the NEXT generated day would
          // quietly disagree. Naming it is the difference.
          else if (outcome === "propagate-failed")
            onRepeatConvertFailed("series-partial");
          /*
           * #1638 (A-05): the propagation itself is on the stack now, as ONE
           * command covering the occurrence, the template and the days it
           * rewrote.
           *
           * The inverse is the same edit run backwards: write the old values
           * onto the template, then propagate them with the POST-edit template
           * as the rule-2 yardstick — the rows this edit just touched are the
           * ones still matching it, so exactly they are put back and a row the
           * user had edited by hand stays untouched in both directions.
           */
          if (outcome === "ok") {
            const previousUpdates: typeof plan.updates = {};
            for (const key of Object.keys(plan.updates) as Array<
              keyof typeof plan.updates
            >) {
              const value = plan.template[key];
              if (value != null) previousUpdates[key] = value;
            }
            const previousPatch: Partial<ScheduleItem> = {};
            for (const key of Object.keys(plan.patch) as Array<
              keyof ScheduleItem
            >) {
              (previousPatch as Record<string, unknown>)[key] = before[key];
            }
            const editedTemplate = { ...plan.template, ...plan.updates };
            /*
             * #1642 P4 (K-16): a lost write re-throws. The forward pass
             * names its failure with a toast; here the manager does — it
             * reads the throw as "did not happen", keeps the command where it
             * was, and the host raises the one `undoFailed` toast. The old
             * body swallowed both failures, so a reversal that never landed
             * moved to redo under "Undid: ...". The reload still shows
             * whatever did land.
             */
            const run = async (
              occurrencePatch: Partial<ScheduleItem>,
              updates: typeof plan.updates,
              template: typeof plan.template,
            ) => {
              try {
                applyOccurrencePatch(plan.id, occurrencePatch, {
                  skipUndo: true,
                });
                const landed = await updateRoutine(plan.routineId, updates, {
                  skipUndo: true,
                });
                if (!landed) {
                  throw new Error(
                    `series template write did not land (${plan.routineId})`,
                  );
                }
                await updateFutureOccurrences(
                  plan.routineId,
                  updates,
                  plan.fromDate,
                  template,
                );
              } finally {
                reload();
              }
            };
            push?.("routine", {
              label: "updateRoutine",
              confirm: {
                kind: "repeat",
                // "all" reaches back past today, which is the part the user
                // cannot see; the plan's own anchor is what says which.
                scope: plan.fromDate === "0000-01-01" ? "all" : "future",
              },
              undo: () => run(previousPatch, previousUpdates, editedTemplate),
              redo: () => run(plan.patch, plan.updates, plan.template),
            });
          }
        } catch {
          // The fill is the only step that still reaches here by throwing, and
          // it runs before anything is written — the reload below restores the
          // DB truth.
        } finally {
          reload();
        }
      })();
    },
    [
      applyOccurrencePatch,
      routines,
      fillStep,
      updateRoutine,
      updateFutureOccurrences,
      onRepeatConvertFailed,
      push,
      reload,
    ],
  );

  const runSeriesDetach = useCallback(
    (plan: Extract<RepeatScopePlan, { kind: "detach-series" }>) => {
      const routine = routines.find((r) => r.id === plan.routineId);
      const fill = fillStep(plan.fill, routine);
      void (async () => {
        try {
          if (fill) {
            const ok = await fill();
            if (!ok) {
              // Detaching now would erase the un-materialised days between
              // today and the anchor (#296). Abort and re-read.
              reload();
              return;
            }
          }
        } catch {
          reload();
          return;
        }
        /*
         * #1801 (K-01 / K-02, D-20260919-sched-2 = B): the third delete scope
         * is undoable. "This one" (dismiss) and "all" (the routine with its
         * cascade) always were, and a middle choice that silently was not is
         * the shape the user cannot learn — they find out by pressing Ctrl+Z
         * and watching nothing happen.
         *
         * What comes back is the repeat and the occurrences this split
         * trashed. What does NOT is the tags: the split hands them to the
         * survivors it unlinks and soft-deletes the series' own rows, and no
         * write puts those back. The scope dialog says so before the press
         * rather than leaving the user to discover it after — that wording is
         * the condition the decision was granted on.
         */
        await detachRepeatSeries({
          routineId: plan.routineId,
          fromDate: plan.anchor,
          detachRoutine,
          setRangeItems,
          reload,
          onFailed: () => onRepeatConvertFailed("delete-future"),
          push,
          inverse: "restore",
        });
      })();
    },
    [
      routines,
      fillStep,
      detachRoutine,
      setRangeItems,
      reload,
      onRepeatConvertFailed,
      push,
    ],
  );

  const runSeriesDelete = useCallback(
    (plan: Extract<RepeatScopePlan, { kind: "delete-series" }>) => {
      // The same delete the sidebar's repeat list runs (#1642 P5). This entry
      // can take the cascade straight off the grid; the list re-reads.
      void deleteRepeatSeries({
        routineId: plan.routineId,
        deleteRoutine,
        reload,
        onFailed: () => onRepeatConvertFailed("delete"),
        dropFromRange: (removed) =>
          setRangeItems((prev) => prev.filter((i) => !removed.has(i.id))),
      });
    },
    [deleteRoutine, setRangeItems, reload, onRepeatConvertFailed],
  );

  const handleScopeChoose = useCallback(
    (scope: RepeatScope) => {
      const req = scopeRequest;
      setScopeRequest(null);
      if (!req) return;
      if (req.mode === "convert") {
        settleConvert(scope);
        return;
      }
      if (req.mode === "repeat") {
        const plan = planRepeatScopeChoice({
          request: req,
          scope,
          routine: routines.find((r) => r.id === req.item.routineId),
          today,
        });
        if (plan.kind.startsWith("repeat-")) {
          runRepeatPlan(plan as RepeatPressPlan, req.item, req.commitTags);
        }
        return;
      }
      const plan = planRepeatScopeChoice({
        request: req,
        scope,
        routine: routines.find((r) => r.id === req.item.routineId),
        today,
      });
      switch (plan.kind) {
        case "none":
          return;
        case "patch-occurrence":
          applyOccurrencePatch(plan.id, plan.patch);
          return;
        case "dismiss-occurrence":
          dismissOccurrence(plan.id);
          return;
        case "edit-series":
          runSeriesScopeEdit(plan, req.item);
          return;
        case "detach-series":
        case "delete-series":
          // Both destructive scopes drop the selection first: the row the
          // dialog was opened on is about to leave the calendar.
          setSelectedId((cur) => (cur === plan.id ? null : cur));
          if (plan.kind === "detach-series") runSeriesDetach(plan);
          else runSeriesDelete(plan);
          return;
        default:
          // The repeat plans answer a "repeat" request only (above).
          return;
      }
    },
    [
      scopeRequest,
      settleConvert,
      routines,
      today,
      applyOccurrencePatch,
      dismissOccurrence,
      setSelectedId,
      runSeriesScopeEdit,
      runSeriesDetach,
      runSeriesDelete,
      runRepeatPlan,
    ],
  );

  /**
   * #2924: the editor's save press on a row that already repeats, with its
   * repeat changed or set to "none". Parked whole — the fields and the staged
   * tags with it — so the question is asked once and a cancel writes nothing.
   * The dialog leaves "this and following" out where the planner reads it as
   * "all" (the series' first day), so the two cannot disagree.
   */
  const handleSeriesSave = useCallback(
    (press: RepeatSeriesPress) => {
      // The row left its series (or the panel its row) after the press: the
      // repeat is as it was, and a silent return would read as saved.
      if (!selected || selected.routineId == null) {
        onRepeatConvertFailed("update");
        return;
      }
      const request = {
        mode: "repeat" as const,
        item: selected,
        patch: press.fields,
        repeat: press.repeat,
        commitTags: press.commitTags,
      };
      park({ ...request, scopes: scopesFor(request) });
    },
    [selected, park, scopesFor, onRepeatConvertFailed],
  );

  const closeScopeRequest = useCallback(() => park(null), [park]);
  /**
   * Park a routine-derived occurrence's edit / delete until the user picks a
   * scope. Called by the CRUD layer, which decides only THAT a row belongs to
   * a series — everything about answering the question lives here.
   */
  const requestScope = useCallback(
    (request: {
      mode: "edit" | "delete";
      item: ScheduleItem;
      patch?: Partial<ScheduleItem>;
    }) => park(request),
    [park],
  );

  /*
   * #2934: Event → Todo on an occurrence of a series. The row leaves its
   * series the way "none" would — the same three plans and the same split
   * runner as the editor's — and the conversion does the rest. Asking and
   * splitting are two calls because the conversion claims its in-flight
   * guard and closes the editor in between.
   */
  const askConvertScope = useCallback(
    (item: ScheduleItem): Promise<RepeatScope | null> =>
      new Promise<RepeatScope | null>((resolve) => {
        park({
          mode: "convert",
          item,
          scopes: scopesFor(offRequest(item)),
        });
        convertAnswerRef.current = resolve;
      }),
    [park, scopesFor],
  );

  const releaseForConversion = useCallback(
    async (
      item: ScheduleItem,
      scope: RepeatScope,
    ): Promise<SeriesReversal | null> => {
      const plan = planRepeatScopeChoice({
        request: offRequest(item),
        scope,
        routine: routines.find((r) => r.id === item.routineId),
        today,
      });
      // "none": the row is in no series, so there is nothing to take out.
      if (!plan.kind.startsWith("repeat-off-")) {
        return { undo: async () => {}, redo: async () => {} };
      }
      return releaseFromSeries(plan as RepeatOffPressPlan, "convert");
    },
    [routines, today, releaseFromSeries],
  );

  const seriesConversion = useMemo<SeriesConversion>(
    () => ({ askScope: askConvertScope, release: releaseForConversion }),
    [askConvertScope, releaseForConversion],
  );
  useOfferSeriesConversion(reload, seriesConversion);

  return {
    scopeRequest,
    requestScope,
    closeScopeRequest,
    handleScopeChoose,
    handleChangeRepeat,
    handleDetachRepeat,
    handleSeriesSave,
    convertSavedToRepeat,
    repeatConverting,
  };
}

/** #2934: a conversion reads as "none" with no field edits. */
function offRequest(
  item: ScheduleItem,
): Extract<RepeatScopeRequest, { mode: "repeat" }> {
  return { mode: "repeat", item, patch: {}, repeat: null };
}
