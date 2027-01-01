import { type SupabaseClient } from "@supabase/supabase-js";
import type {
  DetachedOccurrence,
  DetachRoutineOptions,
  RoutinesDataService,
} from "./DataService";
import { isRoutinePairViolation } from "./scheduleRestoreConflict";
import { RoutineSplitPartialError } from "./routineSplitPartial";
import type { RoutineNode } from "../types/routine";
import {
  // DU-C-3: 2-row API (items_meta + routines_payload)
  ITEMS_META_ROUTINE_COLUMNS,
  ROUTINES_PAYLOAD_COLUMNS,
  rowsToRoutineNode,
  routineNodeToRows,
  routineUpdatesToPatches,
  type ItemsMetaRoutineRow,
  type RoutinesPayloadRow,
} from "./routineMapper";
import {
  POSTGREST_IN_CHUNK_SIZE,
  fetchAllPages,
  forEachIdChunk,
  forEachIdChunkReturning,
} from "./postgrestFetchAll";
import { requireSingleRow, requireRowPair } from "./postgrestSingle";
import { fetchMetaFirstJoin } from "./itemsMetaJoin";
import { getAuthedUserId } from "./supabaseServiceHelpers";
import { logServiceError } from "../utils/logError";
import { generateId } from "../utils/generateId";
import { todayDateKey } from "../utils/dateKey";
import { addDaysKey } from "../utils/scheduleGridLayout";
import { laterEndDate } from "../utils/scheduleSpan";
import {
  DEFAULT_ROUTINE_END_TIME,
  DEFAULT_ROUTINE_START_TIME,
} from "../utils/routineScheduleSync";
import { scheduleItemToRows } from "./scheduleItemMapper";
import type { ScheduleItem } from "../types/schedule";

/*
 * DU-C-3: SupabaseRoutinesService over items_meta (role='routine') +
 * routines_payload. Same pattern as SupabaseTodosService — pure mapping
 * lives in routineMapper.ts; this class is the I/O layer.
 *
 * NOT MODELLED HERE:
 *   - Routine-generated event materialisation lives in
 *     SupabaseScheduleItemsService.bulkCreateScheduleItems (DU-C-5);
 *     softDeleteRoutine here only cascades soft-deletes to the events
 *     items_meta rows and returns the affected ids so the Schedule UI
 *     can reconcile in-memory state.
 */
// Exported for unit testing (detachRoutine / softDeleteRoutine cascade
// semantics — #185). The Proxy in createSupabaseDataService remains the
// production entry point; tests construct this class with a mock client.
export class SupabaseRoutinesService implements RoutinesDataService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  /**
   * Live routines. Two SELECTs (items_meta WHERE role='routine' +
   * routines_payload) joined in-app. Missing payload (R2 orphan) skipped.
   */
  async fetchAllRoutines(): Promise<RoutineNode[]> {
    return fetchMetaFirstJoin<
      ItemsMetaRoutineRow,
      RoutinesPayloadRow,
      RoutineNode
    >({
      client: this.client,
      role: "routine",
      isDeleted: false,
      metaColumns: ITEMS_META_ROUTINE_COLUMNS,
      metaLabel: "fetchAllRoutines items_meta",
      payloadTable: "routines_payload",
      payloadColumns: ROUTINES_PAYLOAD_COLUMNS,
      payloadLabel: "fetchAllRoutines routines_payload",
      toDomain: rowsToRoutineNode,
    });
  }

  /** Trashed counterpart (Trash UI). */
  async fetchDeletedRoutines(): Promise<RoutineNode[]> {
    return fetchMetaFirstJoin<
      ItemsMetaRoutineRow,
      RoutinesPayloadRow,
      RoutineNode
    >({
      client: this.client,
      role: "routine",
      isDeleted: true,
      metaColumns: ITEMS_META_ROUTINE_COLUMNS,
      metaLabel: "fetchDeletedRoutines items_meta",
      payloadTable: "routines_payload",
      payloadColumns: ROUTINES_PAYLOAD_COLUMNS,
      payloadLabel: "fetchDeletedRoutines routines_payload",
      toDomain: rowsToRoutineNode,
    });
  }

  /**
   * INSERT items_meta + routines_payload with R2 hard-delete recovery.
   * Mirrors createTodo (DU-B-3): if the payload INSERT fails, the meta
   * orphan is hard-deleted to keep the 1:1 invariant.
   *
   * The frontend signature is (id, title, optional schedule + frequency
   * fields). Optional fields default to a "daily, always visible, no
   * reminder" routine — the Tauri / Phase 2 default.
   */
  async createRoutine(
    id: string,
    title: string,
    startTime?: string,
    endTime?: string,
    frequencyType?: string,
    frequencyDays?: number[],
    frequencyInterval?: number | null,
    frequencyStartDate?: string | null,
    reminderEnabled?: boolean,
    reminderOffset?: number,
    frequencyEndDate?: string | null,
  ): Promise<RoutineNode> {
    const userId = await getAuthedUserId(this.client);
    const now = new Date().toISOString();
    // Build a RoutineNode shape so the mapper handles the 2-row split.
    const node: RoutineNode = {
      id,
      title,
      startTime: startTime ?? null,
      endTime: endTime ?? null,
      isArchived: false,
      isVisible: true,
      isDeleted: false,
      deletedAt: null,
      order: 0,
      frequencyType: (frequencyType ?? "daily") as RoutineNode["frequencyType"],
      frequencyDays: frequencyDays ?? [],
      frequencyInterval: frequencyInterval ?? null,
      frequencyStartDate: frequencyStartDate ?? null,
      frequencyEndDate: frequencyEndDate ?? null,
      reminderEnabled: reminderEnabled ?? false,
      reminderOffset: reminderOffset,
      createdAt: now,
      updatedAt: now,
    };
    const { meta, payload } = routineNodeToRows(node, userId);

    const metaRow = await requireSingleRow<ItemsMetaRoutineRow>(
      this.client
        .from("items_meta")
        .insert(meta)
        .select(ITEMS_META_ROUTINE_COLUMNS)
        .single(),
      "createRoutine items_meta",
    );

    try {
      const payloadRow = await requireSingleRow<RoutinesPayloadRow>(
        this.client
          .from("routines_payload")
          .insert(payload)
          .select(ROUTINES_PAYLOAD_COLUMNS)
          .single(),
        "createRoutine routines_payload",
      );
      return rowsToRoutineNode(metaRow, payloadRow);
    } catch (err) {
      // R2 orphan recovery — same pattern as createTodo. The role filter is
      // the #1098 census guard, not a fix: this removes the row the INSERT
      // above just created, which `routineNodeToRows` stamped role='routine'
      // and whose id no caller holds yet.
      await this.client
        .from("items_meta")
        .delete()
        .eq("id", meta.id)
        .eq("role", "routine");
      throw err;
    }
  }

  /**
   * Event→Repeats conversion (#185 / #296). Sequenced stages:
   *   1. createRoutine — AWAITED, so the attach below can never lose the
   *      0011 composite-FK race (the old UI flow fired the routine INSERT
   *      and the occurrence writes as unordered promises).
   *   2. claimSeedCursor — bump the seed's items_meta.updated_at FIRST
   *      (DB-Q2 — payload rows carry no own LWW cursor). It is also the role
   *      gate for the whole conversion (#1140); see the stage itself.
   *   3. attachSeed — events_payload.routine_item_id + source_date := the
   *      seed's own day (the (routine, source_date) partial UNIQUE then treats
   *      the seed as that day's occurrence, so the generator will not mint a
   *      duplicate).
   *   4. moveTagAssignments — the seed's tags go to the series (#1632).
   * The ORDER of 2 and 3 matters for clean rollback: while the seed's
   * events_payload.routine_item_id is still null, the routine has no inbound
   * composite FK (0011, ON DELETE NO ACTION), so a rollback delete of the
   * routine is unblocked. Attaching first and failing the bump would wedge the
   * rollback behind that FK, leaving a half-converted routine+seed pair. A
   * pre-attach bump that never reaches the attach is a harmless spurious
   * cursor advance (the seed's payload is unchanged).
   * The seed row is NEVER deleted. If stage 2 or 3 fails, the seed is let go
   * of first (releaseSeed — a failed attach may still have landed), then the
   * just-created routine is rolled back (hard delete) and the error is
   * re-thrown: the conversion simply did not happen, the seed event keeps its
   * data (routine link null, end date as it was).
   *
   * #1642 P11 (M-09): the stages used to be one 142-line method. Stages 2 and
   * 3 are their own methods now, with their comments beside them; this one
   * sequences them and owns the rollback. The rollback stays here, not in a
   * helper, because it is the one items_meta DELETE on this path and the
   * #1098 census (scheduleMetaRoleGuard.test.ts) pins it to this method.
   */
  async convertEventToRoutine(
    eventId: string,
    routineId: string,
    init: {
      title: string;
      startTime?: string;
      endTime?: string;
      frequencyType?: string;
      frequencyDays?: number[];
      frequencyInterval?: number | null;
      frequencyStartDate?: string | null;
      /** #2082: last day of the series, inclusive. Absent / null = no end. */
      frequencyEndDate?: string | null;
      /** #1642 P7: the seed's reminder. Absent / null = no reminder. */
      reminderOffset?: number | null;
      sourceDate: string;
    },
  ): Promise<RoutineNode> {
    // #1642 P7 (N-10): the seed's reminder becomes the template's. This used
    // to pass `undefined, undefined`, so the routine was created with no
    // reminder and every generated day after the seed rang never — while the
    // seed itself, attached in place, kept its own.
    const reminderOffset = init.reminderOffset ?? undefined;
    const routine = await this.createRoutine(
      routineId,
      init.title,
      init.startTime,
      init.endTime,
      init.frequencyType,
      init.frequencyDays,
      init.frequencyInterval,
      init.frequencyStartDate,
      reminderOffset !== undefined,
      reminderOffset,
      init.frequencyEndDate,
    );
    // Set as the attach goes out: from then on the seed may reference this
    // routine, whatever the answer says.
    let attached: { endDate: string | null } | null = null;
    try {
      const endDate = await this.readSeedEndDate(eventId);
      await this.claimSeedCursor(eventId);
      attached = { endDate };
      await this.attachSeed(eventId, routineId, init.sourceDate);
    } catch (err) {
      // Roll the routine back so a half-converted state cannot survive. The
      // seed is unlinked first: while it references this routine, the 0011
      // composite FK (NO ACTION) refuses the delete. Best-effort: a rollback
      // failure must not mask the original error.
      if (attached)
        await this.releaseSeed(eventId, routineId, attached.endDate);
      try {
        // #1098 census guard, and the one DELETE on this path that reads its
        // own result — so be precise about what a miss would cost. It is not
        // a false alarm: under the miss-not-error contract a filtered-out row
        // comes back `error: null` and the branch below stays QUIET. That is
        // the expensive direction, because the log line is this site's whole
        // product — it is what makes a #407 zombie findable at all. Suppress
        // it and the zombie is created in silence. The only reason that is an
        // acceptable trade is that the filter cannot miss here: `routineId`
        // was minted by the createRoutine call above, and 'routine' is not a
        // #625 conversion endpoint (conversion only re-roles task ⇄ event), so
        // nothing can have moved this row out from under the rollback.
        const { error: rollbackErr } = await this.client
          .from("items_meta")
          .delete()
          .eq("id", routineId)
          .eq("role", "routine");
        // supabase-js reports failures via the result, not by throwing —
        // the old unchecked call made a failed rollback silent, and what a
        // failed rollback leaves behind is exactly the #407 zombie: a live
        // routine no seed references. Log it so the strand is diagnosable.
        if (rollbackErr)
          logServiceError(
            "Routines",
            `convertEventToRoutine rollback (${routineId})`,
            rollbackErr,
          );
      } catch (rollbackErr) {
        // swallow — rethrow the original err below
        logServiceError(
          "Routines",
          `convertEventToRoutine rollback (${routineId})`,
          rollbackErr,
        );
      }
      throw err;
    }
    /*
     * #1632: hand the seed's tags to the series.
     *
     * The seed keeps its id through the conversion (#296), but the editor's
     * tag field switches its read to the ROUTINE id the moment one exists
     * (ScheduleEventEditor's `routineId ?? item.id`). So a conversion that
     * leaves the assignments on the seed empties the field while the tag side
     * still lists the seed — the two halves of #1632.
     *
     * AFTER the try/catch, and that position is the whole safety argument:
     * `wiki_tag_assignments.item_id` references items_meta ON DELETE CASCADE
     * (0008 §12), so a rollback firing after a landed move would not just undo
     * the conversion — it would destroy the user's tags. Nothing runs after
     * this line, so nothing can roll back over it. Its own failure is logged
     * and swallowed inside the helper: the conversion HAS landed by then
     * (rolling it back is impossible anyway — the seed's payload now
     * references the routine and the 0011 composite FK is NO ACTION), and
     * leaving the assignments where they are keeps them reachable from the
     * tag side rather than losing them from both.
     */
    await this.moveTagAssignments(
      eventId,
      routineId,
      `convertEventToRoutine tags (${eventId} -> ${routineId})`,
    );
    return routine;
  }

  /**
   * Conversion stage 2: bump the seed's LWW cursor, and check that it is
   * still a live event while doing so. Throws when it is not.
   *
   * #1140: the bump reads its own row count, which makes this write the ROLE
   * GATE for the whole conversion — the attach (stage 3) filters on item_id +
   * `.is("routine_item_id", null)` and never looks at the role, so nothing
   * downstream can tell an event from a former event. Checking `mErr` alone
   * let a zero-row match fall through silently: a seed already re-roled to
   * 'task' by convertEventToTodo missed the bump, and the attach then bound
   * the routine to the stray events_payload row that a half-finished
   * conversion leaves behind (§10.5). The conversion reported SUCCESS and
   * produced a routine no purge could ever remove — the 0011 composite FK is
   * NO ACTION, and permanentDeleteRoutine's step 2 deletes `role='event'`
   * rows, so it can never clear a reference held by a role='task' row. Same
   * shape as SupabaseItemConversionService.reRole.
   */
  private async claimSeedCursor(eventId: string): Promise<void> {
    const now = new Date().toISOString();
    const { data: bumped, error: mErr } = await this.client
      .from("items_meta")
      .update({ updated_at: now })
      .eq("id", eventId)
      .eq("role", "event")
      .select("id");
    if (mErr)
      throw new Error(`convertEventToRoutine meta bump: ${mErr.message}`);
    if (!bumped || bumped.length === 0)
      throw new Error(
        `convertEventToRoutine meta bump: seed ${eventId} is not a live "event" item (already converted to a Todo, or removed)`,
      );
  }

  /** The end date the attach is about to take off the seed (#3181). */
  private async readSeedEndDate(eventId: string): Promise<string | null> {
    const { data, error } = await this.client
      .from("events_payload")
      .select("end_date")
      .eq("item_id", eventId);
    if (error)
      throw new Error(`convertEventToRoutine read seed: ${error.message}`);
    return (data?.[0]?.end_date as string | null | undefined) ?? null;
  }

  /**
   * Conversion stage 3: point the seed at the routine as its `sourceDate`
   * occurrence. Throws when the seed is missing or already attached.
   *
   * #407 double-conversion guard: attach ONLY while the seed is still
   * unattached. The host decides manual-vs-series on its (async, clobberable)
   * optimistic routineId, so a second conversion for the same seed can reach
   * here after the first one already landed — the old unconditional UPDATE
   * then re-pointed the seed at the new routine and stranded the first one
   * LIVE with no referencing seed: a zombie that kept generating occurrences.
   * With the `.is()` filter the late conversion matches zero rows, rolls its
   * routine back and surfaces as a plain failed conversion.
   *
   * #3181: `end_date` goes in the same UPDATE. An occurrence stands for one day
   * of its series, and the 0049 CHECK refuses a row that has both.
   */
  private async attachSeed(
    eventId: string,
    routineId: string,
    sourceDate: string,
  ): Promise<void> {
    const { data: attached, error: pErr } = await this.client
      .from("events_payload")
      .update({
        routine_item_id: routineId,
        source_date: sourceDate,
        end_date: null,
      })
      .eq("item_id", eventId)
      .is("routine_item_id", null)
      .select("item_id");
    if (pErr) throw new Error(`convertEventToRoutine attach: ${pErr.message}`);
    if (!attached || attached.length === 0)
      throw new Error(
        `convertEventToRoutine attach: seed ${eventId} is missing or already belongs to a routine (#407 double-conversion guard)`,
      );
  }

  /**
   * Take back an attach whose answer was an error (#3181).
   *
   * An UPDATE can land while its response is lost, and then the seed IS linked
   * and its end date IS gone, while the host is told that nothing changed. The
   * filter on THIS routine makes it a no-op when the attach did not land, or
   * when the seed belongs to another routine (#407).
   *
   * Logged, never thrown: the caller is already reporting the failure that
   * brought it here, and still has the routine to delete.
   */
  private async releaseSeed(
    eventId: string,
    routineId: string,
    endDate: string | null,
  ): Promise<void> {
    try {
      const { data: released, error } = await this.client
        .from("events_payload")
        .update({ routine_item_id: null, source_date: null, end_date: endDate })
        .eq("item_id", eventId)
        .eq("routine_item_id", routineId)
        .select("item_id");
      if (error) throw new Error(error.message);
      // Another device may have read the linked row in the meantime.
      if (released && released.length > 0) await this.claimSeedCursor(eventId);
    } catch (releaseErr) {
      logServiceError(
        "Routines",
        `convertEventToRoutine release seed (${eventId})`,
        releaseErr,
      );
    }
  }

  /**
   * Move every LIVE tag assignment from one item to another (#1632).
   *
   * Moved, not copied: an assignment left behind would make the tag side count
   * the seed AND the series for one thing the user tagged once.
   *
   * Three groups, because two partial UNIQUEs constrain the destination:
   *
   *   - a tag the target already carries LIVE would break `uq_wta_item_tag`
   *     (item_id, tag_id) WHERE NOT is_deleted, so the source row is
   *     soft-deleted instead of moved — the target already says what it says;
   *   - the display-colour pick (#1580) travels with its row, unless the
   *     target already has one: `uq_wta_display_color` (item_id) WHERE
   *     is_display_color AND NOT is_deleted allows exactly one, and the
   *     target's own pick is the one the user made most recently for it;
   *   - everything else moves as it is.
   *
   * `updated_at` is bumped on every write so delta sync carries the move (the
   * relation table has no version column — Issue 008 pattern).
   *
   * Best-effort by contract: callers are conversion paths that have already
   * landed, and an error here must not fail them. Logged, never thrown.
   */
  private async moveTagAssignments(
    fromItemId: string,
    toItemId: string,
    context: string,
  ): Promise<void> {
    try {
      // Un-paginated on purpose: both reads are bounded by how many tags one
      // item carries, which is a handful (postgrestFetchAll's "structurally
      // bounded by their input" case).
      const { data: sourceData, error: sourceErr } = await this.client
        .from("wiki_tag_assignments")
        .select("id, tag_id, is_display_color")
        .eq("item_id", fromItemId)
        .eq("is_deleted", false);
      if (sourceErr) throw new Error(sourceErr.message);
      const source = (sourceData ?? []) as Array<{
        id: string;
        tag_id: string;
        is_display_color: boolean;
      }>;
      if (source.length === 0) return;

      const { data: targetData, error: targetErr } = await this.client
        .from("wiki_tag_assignments")
        .select("tag_id, is_display_color")
        .eq("item_id", toItemId)
        .eq("is_deleted", false);
      if (targetErr) throw new Error(targetErr.message);
      const target = (targetData ?? []) as Array<{
        tag_id: string;
        is_display_color: boolean;
      }>;
      const taken = new Set(target.map((r) => r.tag_id));
      const targetHasColour = target.some((r) => r.is_display_color);

      const now = new Date().toISOString();
      const duplicates = source
        .filter((r) => taken.has(r.tag_id))
        .map((r) => r.id);
      const movable = source.filter((r) => !taken.has(r.tag_id));
      const withColour = movable
        .filter((r) => r.is_display_color && !targetHasColour)
        .map((r) => r.id);
      const withoutColour = movable
        .filter((r) => !(r.is_display_color && !targetHasColour))
        .map((r) => r.id);

      if (duplicates.length > 0) {
        const { error } = await this.client
          .from("wiki_tag_assignments")
          .update({ is_deleted: true, deleted_at: now, updated_at: now })
          .in("id", duplicates);
        if (error) throw new Error(error.message);
      }
      // Colour cleared BEFORE the row that keeps one arrives, mirroring
      // setDisplayColorTag's "clear, then mark" order — the reverse is
      // rejected outright by uq_wta_display_color.
      if (withoutColour.length > 0) {
        const { error } = await this.client
          .from("wiki_tag_assignments")
          .update({
            item_id: toItemId,
            is_display_color: false,
            updated_at: now,
          })
          .in("id", withoutColour);
        if (error) throw new Error(error.message);
      }
      if (withColour.length > 0) {
        const { error } = await this.client
          .from("wiki_tag_assignments")
          .update({ item_id: toItemId, updated_at: now })
          .in("id", withColour);
        if (error) throw new Error(error.message);
      }
    } catch (e) {
      logServiceError("Routines", context, e);
    }
  }

  /**
   * Give every LIVE tag assignment on `fromItemId` to EACH of `toItemIds`
   * (#1770). The detach counterpart of {@link moveTagAssignments}, which is
   * the 1:1 case and stays as it is — a conversion has exactly one
   * destination, and re-pointing the row there keeps its id.
   *
   * Copied and then soft-deleted on the source rather than re-pointed,
   * because one row cannot be in two places: a series' tags are shown by
   * every one of its occurrences, so handing them to a single survivor is
   * what stripped the rest. The source rows still go, for the reason the 1:1
   * move has always taken them — an assignment left behind would count the
   * series AND its survivors for one thing the user tagged once.
   *
   * The same two partial UNIQUEs shape the copies as shape the move:
   *
   *   - `uq_wta_item_tag` (item_id, tag_id) WHERE NOT is_deleted — a tag a
   *     destination already carries LIVE is skipped. It already says that,
   *     and a second row would be rejected outright;
   *   - `uq_wta_display_color` (item_id) WHERE is_display_color AND NOT
   *     is_deleted — the source's colour pick travels only to destinations
   *     with no pick of their own, and at most once for each.
   *
   * Best-effort by contract, like the move: the detach has already landed by
   * the time this runs, and an error here must not fail it. Logged, never
   * thrown.
   */
  private async handOverTagAssignments(
    fromItemId: string,
    toItemIds: readonly string[],
    context: string,
    /*
     * #2924: the series stays live when it is only ended or skipped for a
     * day, and it still shows its tags on every day it keeps — so the source
     * rows are copied and left where they are.
     */
    opts?: { keepSource?: boolean },
  ): Promise<void> {
    try {
      if (toItemIds.length === 0) return;
      // Un-paginated: bounded by how many tags ONE item carries (a handful).
      const { data: sourceData, error: sourceErr } = await this.client
        .from("wiki_tag_assignments")
        .select("id, tag_id, is_display_color")
        .eq("item_id", fromItemId)
        .eq("is_deleted", false);
      if (sourceErr) throw new Error(sourceErr.message);
      const source = (sourceData ?? []) as Array<{
        id: string;
        tag_id: string;
        is_display_color: boolean;
      }>;
      if (source.length === 0) return;

      // What the destinations already carry. Chunked, unlike the source read:
      // this one is bounded by the number of survivors, and a long-lived
      // routine has one per past day.
      const existing = await forEachIdChunkReturning<{
        item_id: string;
        tag_id: string;
        is_display_color: boolean;
      }>(
        toItemIds,
        (chunk) =>
          this.client
            .from("wiki_tag_assignments")
            .select("item_id, tag_id, is_display_color")
            .in("item_id", chunk)
            .eq("is_deleted", false),
        `${context} destinations`,
      );
      const key = (itemId: string, tagId: string) => `${itemId}::${tagId}`;
      const taken = new Set(existing.map((r) => key(r.item_id, r.tag_id)));
      const hasColour = new Set(
        existing.filter((r) => r.is_display_color).map((r) => r.item_id),
      );

      const copies: Array<{
        id: string;
        item_id: string;
        tag_id: string;
        is_display_color: boolean;
        is_deleted: boolean;
        deleted_at: null;
      }> = [];
      for (const target of toItemIds) {
        for (const row of source) {
          if (taken.has(key(target, row.tag_id))) continue;
          const colour = row.is_display_color && !hasColour.has(target);
          if (colour) hasColour.add(target);
          copies.push({
            id: generateId("tag_assign"),
            item_id: target,
            tag_id: row.tag_id,
            is_display_color: colour,
            is_deleted: false,
            deleted_at: null,
          });
        }
      }
      for (let i = 0; i < copies.length; i += POSTGREST_IN_CHUNK_SIZE) {
        const { error } = await this.client
          .from("wiki_tag_assignments")
          .insert(copies.slice(i, i + POSTGREST_IN_CHUNK_SIZE));
        if (error) throw new Error(error.message);
      }

      if (opts?.keepSource) return;
      // Last, and only once the copies are in: a source row dropped first
      // would take the tag with it if an insert then failed.
      const now = new Date().toISOString();
      const { error: dropErr } = await this.client
        .from("wiki_tag_assignments")
        .update({ is_deleted: true, deleted_at: now, updated_at: now })
        .in(
          "id",
          source.map((r) => r.id),
        );
      if (dropErr) throw new Error(dropErr.message);
    } catch (e) {
      logServiceError("Routines", context, e);
    }
  }

  /**
   * Mapper-driven dual UPDATE. metaPatch ALWAYS carries updated_at
   * (DB-Q2 enforcement is in routineUpdatesToPatches). Empty payload
   * patch skips the no-op write.
   */
  async updateRoutine(
    id: string,
    updates: Partial<
      Pick<
        RoutineNode,
        | "title"
        | "startTime"
        | "endTime"
        | "isArchived"
        | "isVisible"
        | "order"
        | "frequencyType"
        | "frequencyDays"
        | "frequencyInterval"
        | "frequencyStartDate"
        | "frequencyEndDate"
        | "reminderEnabled"
        | "reminderOffset"
      >
    >,
  ): Promise<RoutineNode> {
    const userId = await getAuthedUserId(this.client);
    const now = new Date().toISOString();
    const { metaPatch, payloadPatch } = routineUpdatesToPatches(
      updates,
      userId,
      now,
    );

    const { error: metaErr } = await this.client
      .from("items_meta")
      .update(metaPatch)
      .eq("id", id)
      .eq("role", "routine");
    if (metaErr)
      throw new Error(`updateRoutine items_meta: ${metaErr.message}`);

    if (Object.keys(payloadPatch).length > 0) {
      const { error: pErr } = await this.client
        .from("routines_payload")
        .update(payloadPatch)
        .eq("item_id", id);
      if (pErr)
        throw new Error(`updateRoutine routines_payload: ${pErr.message}`);
    }

    const [metaRow, payloadRow] = await requireRowPair<
      ItemsMetaRoutineRow,
      RoutinesPayloadRow
    >(
      this.client
        .from("items_meta")
        .select(ITEMS_META_ROUTINE_COLUMNS)
        .eq("id", id)
        .single(),
      "updateRoutine read items_meta",
      this.client
        .from("routines_payload")
        .select(ROUTINES_PAYLOAD_COLUMNS)
        .eq("item_id", id)
        .single(),
      "updateRoutine read routines_payload",
    );
    return rowsToRoutineNode(metaRow, payloadRow);
  }

  /**
   * Hard-delete via items_meta (payload cascades via 0008 FK ON DELETE
   * CASCADE). Legacy API kept for the DataService interface; the
   * normal user-facing path is softDeleteRoutine -> restoreRoutine ->
   * permanentDeleteRoutine.
   */
  async deleteRoutine(id: string): Promise<void> {
    // #1098: a caller-supplied id with no read-back, structurally the same
    // exposure as deleteScheduleItem. It is not a live hole today — 'routine'
    // is not a #625 conversion endpoint, which only re-roles between 'event'
    // and 'task' — so this is the census rule holding rather than a bug being
    // fixed. Said plainly here so nobody reads the filter as evidence of one.
    const { error } = await this.client
      .from("items_meta")
      .delete()
      .eq("id", id)
      .eq("role", "routine");
    if (error) throw new Error(`deleteRoutine: ${error.message}`);
  }

  /**
   * Soft-delete the routine AND cascade soft-delete to all routine-
   * generated events that reference it. Returns the deleted event ids
   * so the Schedule UI can reconcile in-memory state without re-
   * fetching.
   *
   * Why aren't the 0008/0011 triggers enough? `trg_sync_event_deleted_
   * cache` fires on items_meta UPDATE OF is_deleted WHERE the row's id
   * == events_payload.item_id — i.e. it mirrors a single event's own
   * meta-deletion into the partial-UNIQUE filter mirror. It does NOT
   * cascade from a routine row to its generated events; that's a
   * many-to-one structural deletion the app layer owns.
   */
  async softDeleteRoutine(
    id: string,
  ): Promise<{ deletedScheduleItemIds: string[] }> {
    const now = new Date().toISOString();

    // 1. Find live routine-generated events (items_meta ids) that
    //    point at this routine. Paged: a long-lived routine accumulates
    //    events past the max-rows cap, and a truncated id list here
    //    would leave live events pointing at a trashed routine.
    const eventRows = await fetchAllPages<{ item_id: string }>(
      (from, to) =>
        this.client
          .from("events_payload")
          .select("item_id")
          .eq("routine_item_id", id)
          .eq("is_deleted_cache", false)
          .order("item_id")
          .range(from, to),
      "softDeleteRoutine find events",
    );
    const eventIds = eventRows.map((r) => r.item_id);

    // 2. Soft-delete the routine itself (items_meta).
    const { error: routineErr } = await this.client
      .from("items_meta")
      .update({ is_deleted: true, deleted_at: now, updated_at: now })
      .eq("id", id)
      .eq("role", "routine");
    if (routineErr)
      throw new Error(`softDeleteRoutine routine: ${routineErr.message}`);

    // 3. Soft-delete all derived events. The 0008 UPDATE-side trigger
    //    propagates each row's is_deleted into events_payload.is_
    //    deleted_cache so the partial-UNIQUE generator filter is in
    //    sync. version bump is implicit via metaPatch on items_meta —
    //    but here we're doing a direct UPDATE so we bump updated_at
    //    explicitly.
    if (eventIds.length > 0) {
      await forEachIdChunk(
        eventIds,
        (chunk) =>
          this.client
            .from("items_meta")
            .update({ is_deleted: true, deleted_at: now, updated_at: now })
            .in("id", chunk)
            .eq("role", "event"),
        "softDeleteRoutine events",
      );
    }

    return { deletedScheduleItemIds: eventIds };
  }

  /**
   * "Turn the repeat off" (#185 Step 3): detach a routine series from
   * today onward. Unlike softDeleteRoutine — which trashes EVERY live
   * occurrence regardless of date/completion — this keeps the user's life
   * record intact: only future, still-incomplete, still-live occurrences
   * are soft-deleted; past occurrences (completed or not) and any already
   * completed future one stay. The routine itself is then soft-deleted
   * WITHOUT cascading to those survivors.
   *
   * Survivor detach (QA #185, data-preservation): the survivors must NOT
   * keep pointing at the now-trashed routine, or a later
   * `permanentDeleteRoutine` — which hard-deletes EVERY event referencing
   * the routine (composite-FK ordering) before dropping it — would silently
   * purge the very life record this method set out to preserve ("detach →
   * empty the trash" data loss). So every LIVE survivor has its
   * events_payload.routine_item_id + source_date NULLed (truly cut loose),
   * with its items_meta.updated_at bumped (payload has no own updated_at —
   * DB-Q2 LWW). routine_item_role is a 0011 generated-stored column ('event'
   * / 'routine') so it is never written; the composite FK is MATCH SIMPLE so
   * a NULL routine_item_id is unenforced; the partial UNIQUE
   * uq_events_payload_routine_date is `WHERE routine_item_id IS NOT NULL` so
   * a NULLed row drops out of the index (no violation). Trashed referencing
   * rows are left untouched — purge removing an already-binned occurrence is
   * expected. Accepted trade-offs: survivors lose their routine variant
   * (indigo band), and a detach → restore-from-trash can re-generate a
   * duplicate on view — both judged lighter than losing the record to purge.
   *
   * Why the routine can be trashed without reviving the survivors: the
   * generator (RoutineScheduleSync) drives off the LIVE routine list, and
   * `shouldCreateRoutineItem` returns false for a deleted routine — a
   * trashed routine is simply absent, so no occurrence is ever regenerated.
   *
   * `today` honours the day-start-hour pref (#218/#242) via todayDateKey()
   * so a still-running late-night day is treated as editable, not past.
   * Paging (#243) mirrors softDeleteRoutine: a long-lived routine can
   * accumulate occurrences past the max-rows cap, and a truncated id list
   * would leave rows either alive (future) or still bound (survivors).
   */
  async detachRoutine(
    id: string,
    today: string = todayDateKey(),
    opts?: DetachRoutineOptions,
  ): Promise<{
    deletedScheduleItemIds: string[];
    detachedItems: DetachedOccurrence[];
    endDateNotRestored?: boolean;
  }> {
    const now = new Date().toISOString();
    // #296: ids the caller pins as survivors (the occurrence the user is
    // editing when they turn the repeat off). They move from the delete
    // partition to the detach partition below.
    const keep = new Set(opts?.keepItemIds ?? []);

    // 1. Read ALL live occurrences of this routine (item_id + the two fields
    //    that decide the partition, + source_date so an undo can put the
    //    survivors back as the days they were — #2319). Paged so the id list
    //    is never silently truncated past the max-rows cap.
    const rows = await fetchAllPages<{
      item_id: string;
      start_at: string;
      done: boolean;
      source_date?: string | null;
    }>(
      (from, to) =>
        this.client
          .from("events_payload")
          .select("item_id, start_at, done, source_date")
          .eq("routine_item_id", id)
          .eq("is_deleted_cache", false)
          .order("item_id")
          .range(from, to),
      "detachRoutine find events",
    );

    // Partition: future (start_at >= today) AND incomplete → soft-delete;
    // everything else live (past, completed, or caller-pinned keepItemIds)
    // → detach (NULL the link).
    const isFutureIncomplete = (r: {
      item_id: string;
      start_at: string;
      done: boolean;
    }) => r.start_at >= today && !r.done && !keep.has(r.item_id);
    const deleteIds = rows.filter(isFutureIncomplete).map((r) => r.item_id);
    const detachedItems: DetachedOccurrence[] = rows
      .filter((r) => !isFutureIncomplete(r))
      .map((r) => ({ id: r.item_id, sourceDate: r.source_date ?? null }));
    const detachIds = detachedItems.map((r) => r.id);

    // #3181: the end date that goes back, if it still fits the survivor it is
    // for. Undefined is also the answer when that row is not a survivor.
    const restore = opts?.restoreEndDate;
    const endDate = laterEndDate(
      rows.find((r) => r.item_id === restore?.itemId && !isFutureIncomplete(r))
        ?.start_at ?? "",
      restore?.endDate,
    );

    // 2. Soft-delete the future/incomplete occurrences (items_meta). The
    //    0008 UPDATE-side trigger mirrors is_deleted into events_payload.
    //    is_deleted_cache so the partial-UNIQUE generator filter stays in
    //    sync. updated_at is bumped for every row (DB-Q2 LWW cursor).
    if (deleteIds.length > 0) {
      await forEachIdChunk(
        deleteIds,
        (chunk) =>
          this.client
            .from("items_meta")
            .update({ is_deleted: true, deleted_at: now, updated_at: now })
            .in("id", chunk)
            .eq("role", "event"),
        "detachRoutine events",
      );
    }

    // 3. Detach the survivors: NULL the routine link on events_payload, then
    //    bump each survivor's items_meta.updated_at (payload carries no own
    //    updated_at — the meta bump is the LWW signal for the payload edit).
    //    #3181: the row that gets its end date back has a patch of its own, so
    //    the date lands with the unlink or not at all.
    if (detachIds.length > 0) {
      const unlink = { routine_item_id: null, source_date: null };
      const regains = (itemId: string) =>
        endDate !== undefined && itemId === restore?.itemId;
      for (const { ids, patch } of [
        {
          ids: detachIds.filter(regains),
          patch: { ...unlink, end_date: endDate },
        },
        { ids: detachIds.filter((i) => !regains(i)), patch: unlink },
      ]) {
        await forEachIdChunk(
          ids,
          (chunk) =>
            this.client
              .from("events_payload")
              .update(patch)
              .in("item_id", chunk),
          "detachRoutine survivors payload",
        );
      }
      await forEachIdChunk(
        detachIds,
        (chunk) =>
          this.client
            .from("items_meta")
            .update({ updated_at: now })
            .in("id", chunk)
            .eq("role", "event"),
        "detachRoutine survivors meta",
      );
    }

    // 3.5 #1632, widened by #1770: the tags the series carries go to the
    //     occurrences that OUTLIVE it — all of them, not one.
    //
    //     Every occurrence displayed those tags while the link existed: the
    //     editor reads them off `routineId ?? item.id` (ScheduleEventEditor),
    //     and the conversion that made the repeat moved the seed's tags onto
    //     the routine. So a row that keeps its place on the calendar and
    //     loses only its link has to be given them, or the split strips a tag
    //     the user can still see the row under.
    //
    //     Both entries land here, which is what stops them drifting apart
    //     again: the editor's Repeat = None pins one survivor, the scope
    //     dialog's "this and following" pins none and leaves the past rows.
    //     Pre-#1770 only the pinned shape handed anything over, so the second
    //     entry silently cleared the survivors' tag field.
    //     Before step 4 so the destinations are still live items.
    await this.handOverTagAssignments(
      id,
      detachIds,
      `detachRoutine tags (${id})`,
    );

    // 4. Soft-delete the routine itself — NO cascade to the survivors (that
    //    is what makes this different from softDeleteRoutine). Bump
    //    updated_at so Cloud Sync's LWW cursor advances (DB-Q2).
    const { error: routineErr } = await this.client
      .from("items_meta")
      .update({ is_deleted: true, deleted_at: now, updated_at: now })
      .eq("id", id)
      .eq("role", "routine");
    if (routineErr)
      throw new Error(`detachRoutine routine: ${routineErr.message}`);

    return {
      deletedScheduleItemIds: deleteIds,
      detachedItems,
      ...(restore && endDate === undefined ? { endDateNotRestored: true } : {}),
    };
  }

  /**
   * Undo half of detachRoutine's step 3 (#2319): link the survivors back to
   * the routine, each with the `source_date` it had, and bump their meta.
   * An end date the row was given while it was on its own goes (#3181): the
   * occurrence it was had none, and the 0049 CHECK refuses the pair.
   *
   * One UPDATE per row because each row restores its own `source_date`;
   * PostgREST has no per-row values in a single filtered UPDATE. A row whose
   * (routine, source_date) pair is already held by a live row hits the
   * partial UNIQUE and is reported back instead of stopping the rest — the
   * same contract as bulkRestoreScheduleItems (#932). The caller runs this
   * before restoreRoutine, so the generator cannot be racing it.
   *
   * The tags detachRoutine handed the survivors are not touched: those copies
   * stay on the rows (see handOverTagAssignments), which is the cost the
   * scope dialog states before the press.
   */
  async reattachRoutineOccurrences(
    routineId: string,
    items: DetachedOccurrence[],
  ): Promise<{ reattachedIds: string[]; conflictedIds: string[] }> {
    const reattachedIds: string[] = [];
    const conflictedIds: string[] = [];
    for (const item of items) {
      // Only a row that is still unlinked: one the user has since grown into
      // a repeat of its own is not taken back from it.
      const { data, error } = await this.client
        .from("events_payload")
        .update({
          routine_item_id: routineId,
          source_date: item.sourceDate,
          end_date: null,
        })
        .eq("item_id", item.id)
        .is("routine_item_id", null)
        .select("item_id");
      if (!error) {
        if ((data ?? []).length > 0) reattachedIds.push(item.id);
      } else if (isRoutinePairViolation(error)) {
        conflictedIds.push(item.id);
      } else {
        throw new Error(`reattachRoutineOccurrences: ${error.message}`);
      }
    }
    if (reattachedIds.length > 0) {
      const now = new Date().toISOString();
      await forEachIdChunk(
        reattachedIds,
        (chunk) =>
          this.client
            .from("items_meta")
            .update({ updated_at: now })
            .in("id", chunk)
            .eq("role", "event"),
        "reattachRoutineOccurrences meta",
      );
    }
    return { reattachedIds, conflictedIds };
  }

  /**
   * End a series the day before `fromDate` (#2924, "this and following" for a
   * repeat change or "none"). Unlike detachRoutine the routine stays live, so
   * every day before `fromDate` keeps being that series — both the rows
   * already there and the ones generated on demand later (#2081).
   *
   * The end date is written FIRST: from then on no generator pass creates a
   * day on or after `fromDate`, so the rows trashed below cannot be made
   * again in between. A lost end-date write therefore leaves nothing else
   * changed, and a later write that is lost is rolled back, end date
   * included, before the throw (rollBackEndSeries). An end date that already
   * falls earlier is kept, never extended.
   *
   * Rows on or after `fromDate`: incomplete ones not in `keepItemIds` are
   * soft-deleted; completed ones and the kept ones are unlinked, with their
   * meta bumped (DB-Q2), and given a COPY of the series' tags — the series
   * goes on showing its tags on the days it keeps. Rows before `fromDate`
   * are not touched.
   *
   * `previousEndDate` is what an undo writes back.
   */
  async endRoutineSeries(
    id: string,
    fromDate: string,
    opts?: { keepItemIds?: string[] },
  ): Promise<{
    deletedScheduleItemIds: string[];
    detachedItems: DetachedOccurrence[];
    previousEndDate: string | null;
  }> {
    const keep = new Set(opts?.keepItemIds ?? []);
    const { data: current, error: readErr } = await this.client
      .from("routines_payload")
      .select("frequency_end_date")
      .eq("item_id", id);
    if (readErr) throw new Error(`endRoutineSeries read: ${readErr.message}`);
    const currentRow = (
      (current ?? []) as Array<{
        frequency_end_date: string | null;
      }>
    )[0];
    if (!currentRow) throw new Error(`endRoutineSeries: routine ${id} missing`);
    const previousEndDate = currentRow.frequency_end_date ?? null;
    const lastDay = addDaysKey(fromDate, -1);
    const movesEnd = previousEndDate === null || previousEndDate > lastDay;
    if (movesEnd) {
      await this.updateRoutine(id, { frequencyEndDate: lastDay });
    }

    let deleteIds: string[] = [];
    let detachedItems: DetachedOccurrence[] = [];
    const now = new Date().toISOString();
    try {
      const rows = await fetchAllPages<{
        item_id: string;
        start_at: string;
        done: boolean;
        source_date?: string | null;
      }>(
        (from, to) =>
          this.client
            .from("events_payload")
            .select("item_id, start_at, done, source_date")
            .eq("routine_item_id", id)
            .eq("is_deleted_cache", false)
            .gte("start_at", fromDate)
            .order("item_id")
            .range(from, to),
        "endRoutineSeries find events",
      );
      const trashed = (r: { item_id: string; done: boolean }) =>
        !r.done && !keep.has(r.item_id);
      deleteIds = rows.filter(trashed).map((r) => r.item_id);
      detachedItems = rows
        .filter((r) => !trashed(r))
        .map((r) => ({ id: r.item_id, sourceDate: r.source_date ?? null }));

      if (deleteIds.length > 0) {
        await forEachIdChunk(
          deleteIds,
          (chunk) =>
            this.client
              .from("items_meta")
              .update({ is_deleted: true, deleted_at: now, updated_at: now })
              .in("id", chunk)
              .eq("role", "event"),
          "endRoutineSeries events",
        );
      }
      await this.unlinkOccurrences(
        id,
        detachedItems.map((r) => r.id),
        now,
        "endRoutineSeries",
      );
    } catch (cause) {
      await this.rollBackEndSeries(id, {
        endDate: movesEnd ? previousEndDate : undefined,
        trashedIds: deleteIds,
        unlinked: detachedItems,
        cause,
      });
    }
    return {
      deletedScheduleItemIds: deleteIds,
      detachedItems,
      previousEndDate,
    };
  }

  /**
   * Put a failed endRoutineSeries back to where it started, then throw — so a
   * plain throw from it still means "nothing changed" and the hook's repaint
   * of the old end date is true.
   *
   * Rows → links → end date, the order the hook's undo takes: while the new
   * end date is still in place the generator cannot fill the days being put
   * back, so restoring or relinking them cannot collide with a fresh row.
   * Every row the split meant to touch is put back, not only the ones known to
   * have landed: a chunk can land before a later one fails, and the restore
   * and the relink are no-ops on a row that was never changed. The tag copies
   * stay on the rows, as they do after the hook's undo.
   *
   * When any of it does not land, the end date is left as the split wrote it
   * and RoutineSplitPartialError is thrown, so the caller can keep showing it.
   */
  private async rollBackEndSeries(
    id: string,
    state: {
      /** The end date to write back; undefined when the split did not move it. */
      endDate: string | null | undefined;
      trashedIds: string[];
      unlinked: DetachedOccurrence[];
      cause: unknown;
    },
  ): Promise<never> {
    try {
      if (state.trashedIds.length > 0) {
        await forEachIdChunk(
          state.trashedIds,
          (chunk) =>
            this.client
              .from("items_meta")
              .update({
                is_deleted: false,
                deleted_at: null,
                updated_at: new Date().toISOString(),
              })
              .in("id", chunk)
              .eq("role", "event"),
          "endRoutineSeries rollback rows",
        );
      }
      if (state.unlinked.length > 0) {
        const { conflictedIds } = await this.reattachRoutineOccurrences(
          id,
          state.unlinked,
        );
        if (conflictedIds.length > 0) {
          throw new Error(
            `${conflictedIds.length} row(s) stayed unlinked: their day is held by another row`,
          );
        }
      }
      if (state.endDate !== undefined) {
        await this.updateRoutine(id, { frequencyEndDate: state.endDate });
      }
    } catch (rollbackErr) {
      logServiceError("Routines", "endRoutineSeries rollback", rollbackErr);
      throw new RoutineSplitPartialError("endRoutineSeries", state.cause);
    }
    throw state.cause;
  }

  /**
   * "This one only" for a repeat change or "none" (#2924): take one row out of
   * its series and keep the series from making that day again.
   *
   * There is no "skipped days" column (no DDL for #2924). The generator makes
   * a day only where no live row of the series holds (routine, source_date),
   * and a DISMISSED row still holds it (see bulkCreateScheduleItems'
   * pre-check) — so the skip is one dismissed row for that pair, carrying the
   * series' title and times. Dismissed rows stay off the calendar.
   *
   * The unlink lands before the placeholder, so the always-on generator can
   * slip a fresh row for the same day in between. The placeholder INSERT then
   * hits the partial UNIQUE, and the row that won is dismissed instead.
   *
   * When the skip cannot be written the row is linked back before the throw:
   * a one-off with no skip would let the next generator pass make that day
   * again beside it, while the caller tells the user the repeat is unchanged.
   * A link that cannot be put back either throws RoutineSplitPartialError.
   *
   * Resolves null when the row belongs to no series.
   */
  async releaseRoutineOccurrence(itemId: string): Promise<{
    routineId: string;
    sourceDate: string;
    placeholderId: string;
  } | null> {
    const { data, error } = await this.client
      .from("events_payload")
      .select("item_id, routine_item_id, source_date, start_at")
      .eq("item_id", itemId);
    if (error)
      throw new Error(`releaseRoutineOccurrence read: ${error.message}`);
    const row = (
      (data ?? []) as Array<{
        routine_item_id: string | null;
        source_date: string | null;
        start_at: string | null;
      }>
    )[0];
    const routineId = row?.routine_item_id ?? null;
    const sourceDate = row?.source_date ?? row?.start_at ?? null;
    if (routineId === null || sourceDate === null) return null;
    // The link exactly as it was, for the roll-back below.
    const linked: DetachedOccurrence = {
      id: itemId,
      sourceDate: row?.source_date ?? null,
    };

    const [metaRow, payloadRow] = await requireRowPair<
      ItemsMetaRoutineRow,
      RoutinesPayloadRow
    >(
      this.client
        .from("items_meta")
        .select(ITEMS_META_ROUTINE_COLUMNS)
        .eq("id", routineId)
        .single(),
      "releaseRoutineOccurrence read items_meta",
      this.client
        .from("routines_payload")
        .select(ROUTINES_PAYLOAD_COLUMNS)
        .eq("item_id", routineId)
        .single(),
      "releaseRoutineOccurrence read routines_payload",
    );
    const routine = rowsToRoutineNode(metaRow, payloadRow);
    // Before the unlink: a session that has lapsed fails here with nothing
    // written yet.
    const userId = await getAuthedUserId(this.client);

    const now = new Date().toISOString();
    try {
      await this.unlinkOccurrences(
        routineId,
        [itemId],
        now,
        "releaseRoutineOccurrence",
      );
      const placeholderId = await this.holdSkippedDay(
        routine,
        sourceDate,
        userId,
        now,
      );
      return { routineId, sourceDate, placeholderId };
    } catch (cause) {
      let relinked = false;
      try {
        // Also a no-op when the unlink itself never landed: the reattach only
        // takes a row whose link is NULL.
        const { conflictedIds } = await this.reattachRoutineOccurrences(
          routineId,
          [linked],
        );
        relinked = conflictedIds.length === 0;
      } catch (rollbackErr) {
        logServiceError(
          "Routines",
          "releaseRoutineOccurrence rollback",
          rollbackErr,
        );
      }
      if (!relinked) {
        throw new RoutineSplitPartialError("releaseRoutineOccurrence", cause);
      }
      throw cause;
    }
  }

  /**
   * The skip half of releaseRoutineOccurrence: one dismissed row of the series
   * on `sourceDate`, or the live row a generator slipped in first, dismissed.
   * Resolves the id of the row that now holds the day.
   */
  private async holdSkippedDay(
    routine: RoutineNode,
    sourceDate: string,
    userId: string,
    now: string,
  ): Promise<string> {
    const routineId = routine.id;
    const placeholder: ScheduleItem = {
      id: generateId("si"),
      date: sourceDate,
      title: routine.title,
      startTime: routine.startTime ?? DEFAULT_ROUTINE_START_TIME,
      endTime: routine.endTime ?? DEFAULT_ROUTINE_END_TIME,
      completed: false,
      completedAt: null,
      routineId,
      templateId: null,
      memo: null,
      noteId: null,
      content: null,
      isDeleted: false,
      isDismissed: true,
      isAllDay: false,
      createdAt: now,
      updatedAt: now,
    };
    const { meta, payload } = scheduleItemToRows(placeholder, userId);
    const { error: metaErr } = await this.client
      .from("items_meta")
      .insert(meta);
    if (metaErr)
      throw new Error(`releaseRoutineOccurrence meta: ${metaErr.message}`);
    const { error: payloadErr } = await this.client
      .from("events_payload")
      .insert({ ...payload, source_date: sourceDate });
    if (!payloadErr) return placeholder.id;
    // R2: never leave the meta without its payload.
    await this.client
      .from("items_meta")
      .delete()
      .eq("id", placeholder.id)
      .eq("role", "event");
    if (!isRoutinePairViolation(payloadErr)) {
      throw new Error(
        `releaseRoutineOccurrence payload: ${payloadErr.message}`,
      );
    }
    const { data: holders, error: holderErr } = await this.client
      .from("events_payload")
      .update({ is_dismissed: true })
      .eq("routine_item_id", routineId)
      .eq("source_date", sourceDate)
      .eq("is_deleted_cache", false)
      .select("item_id");
    if (holderErr)
      throw new Error(`releaseRoutineOccurrence skip: ${holderErr.message}`);
    const holderId = ((holders ?? []) as Array<{ item_id: string }>)[0]
      ?.item_id;
    if (!holderId)
      throw new Error(
        `releaseRoutineOccurrence skip: no row holds ${routineId} on ${sourceDate}`,
      );
    await this.client
      .from("items_meta")
      .update({ updated_at: now })
      .eq("id", holderId)
      .eq("role", "event");
    return holderId;
  }

  /**
   * Cut rows loose from a series that STAYS live (#2924): NULL the link, bump
   * the meta (DB-Q2), and copy the series' tags onto them.
   */
  private async unlinkOccurrences(
    routineId: string,
    itemIds: readonly string[],
    now: string,
    context: string,
  ): Promise<void> {
    if (itemIds.length === 0) return;
    await forEachIdChunk(
      itemIds,
      (chunk) =>
        this.client
          .from("events_payload")
          .update({ routine_item_id: null, source_date: null })
          .in("item_id", chunk),
      `${context} unlink payload`,
    );
    await forEachIdChunk(
      itemIds,
      (chunk) =>
        this.client
          .from("items_meta")
          .update({ updated_at: now })
          .in("id", chunk)
          .eq("role", "event"),
      `${context} unlink meta`,
    );
    await this.handOverTagAssignments(
      routineId,
      itemIds,
      `${context} tags (${routineId})`,
      { keepSource: true },
    );
  }

  /**
   * Inverse of softDeleteRoutine. Restores the routine; the events
   * are intentionally NOT restored — the Schedule generator
   * (RoutineScheduleSync) will re-generate them on the next sync cycle
   * if the routine's frequency still matches. Mirrors Tauri behaviour:
   * a restore is "wake the routine up", not "reinstate every past
   * occurrence".
   */
  async restoreRoutine(id: string): Promise<void> {
    const now = new Date().toISOString();
    const { error } = await this.client
      .from("items_meta")
      .update({ is_deleted: false, deleted_at: null, updated_at: now })
      .eq("id", id)
      .eq("role", "routine");
    if (error) throw new Error(`restoreRoutine: ${error.message}`);
  }

  /**
   * Physical purge. The 0011 composite FK on events_payload is ON
   * DELETE NO ACTION, so PG would reject the routine items_meta DELETE
   * while any event still references it via (routine_item_id,
   * routine_item_role). Hard-delete the dependent events_payload-
   * backed items_meta rows first (cascades to events_payload through
   * the 0008 item_id FK), then the routine itself.
   *
   * #1098 — THE ONE PLACE WHERE A ROLE MISS IS NOT SILENT. Everywhere else on
   * the schedule path a filtered-out DELETE simply evaporates. Not here: if
   * step 2's `role='event'` filter spares a row, that row's events_payload
   * record survives still pointing at the routine, and the NO ACTION FK then
   * makes step 3 fail — the purge throws instead of completing.
   *
   * That is still the side of the trade we want. The alternative is step 2
   * hard-deleting a row that is now a Todo and cascading its tasks_payload
   * away through the 0008 FK; nothing is destroyed by a purge that refuses,
   * and everything is by the other one.
   *
   * Be precise about what "recoverable" buys, though: it says the data
   * survives a refused purge, not that the user is told. The hook wrapper this
   * paragraph used to describe (`useRoutinesAPI.permanentDeleteRoutine`, which
   * #1140 made put the row back on a refusal) was removed by #1642 P9 with no
   * caller left. The Trash screen calls this method straight through the
   * DataService (`web/src/trash/TrashScreen.tsx`), so what a refusal looks
   * like on screen is decided there.
   *
   * ONE ROUTE, IN TWO STEPS — and (a) on its own is harmless, so do not read
   * it alone and conclude the hazard is close at hand:
   *   (a) A conversion that died between flipping items_meta.role and dropping
   *       the old events_payload row. convertEventToTodo's step 3 is
   *       best-effort by design (db-conventions §10.5 names the leftover and
   *       ships a detection query for it), so this needs no crash, just a
   *       failed cleanup. What it leaves is a role='task' row with a stray
   *       events_payload record whose routine_item_id is NULL — because
   *       convertEventToTodo REFUSES a routine-linked event outright
   *       (SupabaseItemConversionService: `if (payload.routine_item_id != null)
   *       throw`, D-20260810-sched-5). A null link references no routine, so
   *       the NO ACTION FK has nothing to hold and no purge can wedge yet.
   *   (b) convertEventToRoutine then ATTACHING a routine to that leftover, at
   *       which point it does. Its meta bump used to check only `mErr`, so a
   *       zero-row match on an already-converted id fell through silently; the
   *       attach that follows filters on item_id and `.is("routine_item_id",
   *       null)` — which is exactly what a route-(a) leftover looks like — and
   *       never looks at the role. The conversion reported SUCCESS, and the
   *       routine it created was one that could never be purged.
   * So (b) is not a second way in, it is the second half of the only way in —
   * which is why CLOSING it closes this hazard completely rather than
   * narrowing it. #1140 did that: the bump now reads its row count back and
   * refuses a seed that is no longer an event, so nothing can attach a routine
   * to a role='task' row any more. Step 2 below therefore has no reachable
   * producer left — keep its guard anyway, because "no producer" is a claim
   * about today's call graph, not an invariant the database enforces.
   *
   * WHAT STEP 2 SAYS WHEN IT DOES MISS (#1140): it reads back the ids it
   * actually removed and throws naming the survivors, instead of letting step
   * 3 surface Postgres's raw `violates foreign key constraint`. Reporting is
   * the whole product here — the purge already refused either way. Note the
   * one false alarm this accepts: an occurrence hard-deleted by someone else
   * between step 1's read and step 2's write is also a shortfall, and it
   * throws even though the FK is clear. That window is sub-millisecond in a
   * single-user app and a retry re-reads step 1 and succeeds, which is a
   * cheaper trade than an extra round trip on every purge to tell the two
   * apart.
   */
  async permanentDeleteRoutine(id: string): Promise<void> {
    // 1. Collect event items_meta ids that reference this routine
    //    (live + trashed — the partial-UNIQUE filter on is_deleted_cache
    //    excludes trashed events, but the composite FK does NOT, so we
    //    must clear them too).
    const eventRows = await fetchAllPages<{ item_id: string }>(
      (from, to) =>
        this.client
          .from("events_payload")
          .select("item_id")
          .eq("routine_item_id", id)
          .order("item_id")
          .range(from, to),
      "permanentDeleteRoutine find events",
    );
    const eventIds = eventRows.map((r) => r.item_id);

    // 2. Hard-delete event items_meta rows. events_payload cascades via
    //    the 0008 item_id FK.
    //
    //    Chunked, not one-by-one (#934). The ordering the NO ACTION FK
    //    demands is between the events and the ROUTINE — step 2 before step
    //    3 — not among the events themselves: they are siblings and nothing
    //    references one from another. Deleting them one request at a time
    //    bought no ordering guarantee and cost a round trip per occurrence,
    //    so a routine with 500 occurrences took 500 of them.
    if (eventIds.length > 0) {
      const removed = await forEachIdChunkReturning<{ id: string }>(
        eventIds,
        // role='event', not 'routine': these ids came out of events_payload,
        // so what step 2 removes is the OCCURRENCES. The two steps carrying
        // different roles is what makes the split guardable at all — see the
        // #1098 note in the doc above for what a miss costs here.
        (chunk) =>
          this.client
            .from("items_meta")
            .delete()
            .in("id", chunk)
            .eq("role", "event")
            .select("id"),
        "permanentDeleteRoutine events",
      );
      if (removed.length !== eventIds.length) {
        const gone = new Set(removed.map((r) => r.id));
        const spared = eventIds.filter((eventId) => !gone.has(eventId));
        // Name a handful, not all of them: a long-lived routine can spare
        // hundreds and the message is read in a console line.
        const sample = spared.slice(0, 5).join(", ");
        const rest = spared.length > 5 ? `, +${spared.length - 5} more` : "";
        throw new Error(
          `permanentDeleteRoutine events: ${spared.length} of ${eventIds.length} occurrence(s) referencing routine ${id} were not removed (${sample}${rest}) — they are no longer role='event', so the 0011 composite FK would block the purge`,
        );
      }
    }

    // 3. Hard-delete the routine items_meta row. routines_payload
    //    cascades via 0008 item_id FK.
    const { error } = await this.client
      .from("items_meta")
      .delete()
      .eq("id", id)
      .eq("role", "routine");
    if (error) throw new Error(`permanentDeleteRoutine: ${error.message}`);
  }
}

export const PHASE2_ROUTINES_METHOD_NAMES = [
  "fetchAllRoutines",
  "fetchDeletedRoutines",
  "createRoutine",
  "convertEventToRoutine",
  "updateRoutine",
  "deleteRoutine",
  "softDeleteRoutine",
  "detachRoutine",
  "reattachRoutineOccurrences",
  "endRoutineSeries",
  "releaseRoutineOccurrence",
  "restoreRoutine",
  "permanentDeleteRoutine",
] as const;

export type RoutinesMethodName = (typeof PHASE2_ROUTINES_METHOD_NAMES)[number];

export const PHASE2_ROUTINES_METHODS: ReadonlySet<string> = new Set(
  PHASE2_ROUTINES_METHOD_NAMES,
);
