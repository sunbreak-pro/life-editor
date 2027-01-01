import { type SupabaseClient } from "@supabase/supabase-js";
import type { ItemConversionDataService } from "./DataService";
import type { TodoNode } from "../types/todoTree";
import type { ScheduleItem } from "../types/schedule";
import type { TodoGoalLink } from "../types/goal";
import { GOAL_TODO_LINK_COLUMNS, type GoalTodoLinkRow } from "./goalMapper";
import {
  ITEMS_META_TASK_COLUMNS,
  TASKS_PAYLOAD_COLUMNS,
  rowsToTodoNode,
  todoNodeToRows,
  type TasksPayloadRow,
} from "./todoMapper";
import type { ItemsMetaRow } from "./itemsMeta";
import {
  ITEMS_META_EVENT_COLUMNS,
  EVENTS_PAYLOAD_COLUMNS,
  rowsToScheduleItem,
  scheduleItemToRows,
  type ItemsMetaEventRow,
  type EventsPayloadRow,
} from "./scheduleItemMapper";
import { getAuthedUserId } from "./supabaseServiceHelpers";
import { requireSingleRow } from "./postgrestSingle";
import { eventToTodoSlot } from "../utils/itemConversion";
import { logServiceError } from "../utils/logError";

const UNIQUE_VIOLATION = "23505";

/*
 * Event <-> Todo conversion (#625).
 *
 * WHY THIS IS NOT "delete + create"
 * =================================
 * The id is kept (2026-08-10 user ruling D-20260810-sched-2 = 案 A). Tags and
 * item links reference `items_meta.id` with no role column of their own
 * (CLAUDE.md §4), so re-roling the SAME row carries the whole graph across
 * untouched, while delete+create would silently drop every tag and every
 * "[[ ]]" edge the item was part of. It also keeps Trash, Analytics and any
 * open panel pointing at a row that still exists.
 *
 * THE THREE STEPS, AND WHY THIS ORDER
 * ===================================
 *   1. UPSERT the NEW `<role>_payload` row.
 *   2. UPDATE items_meta.role (+ the DB-Q2 bump).
 *   3. DELETE the OLD `<role>_payload` row.
 *
 * PostgREST gives us no multi-statement transaction, so one of these three is
 * always the last one that lands. The order is chosen by asking what the
 * SURVIVING middle state looks like, because that is the only thing the user
 * ever sees:
 *
 *   - This order leaves, at worst, an item that holds TWO payload rows. Every
 *     read path filters items_meta by role and joins its own payload
 *     (SupabaseTodosService.fetchTodoTree / SupabaseScheduleItemsService
 *     .fetchByPayloadFilter), so the payload belonging to the role the item no
 *     longer has is simply never reached. Invisible, harmless, and swept away
 *     with the item itself (both payload FKs are ON DELETE CASCADE).
 *   - The reverse order (delete first) leaves an items_meta row whose role has
 *     NO payload — exactly the R2 orphan db-conventions §10 forbids. Those are
 *     invisible too, but they still own the id, so the user sees the item
 *     vanish with no route back to it. That is the state worth engineering
 *     against, so the deletion goes last.
 *
 * Nothing in the schema forbids the overlap: both payload tables reference
 * `items_meta(id)` with a SINGLE-column FK (0008), not the composite one — the
 * role-carrying composite FKs are `tasks_payload.parent_item_id` (0009),
 * `events_payload.routine_item_id` (0011) and `goal_todo_links.todo_id`
 * (0034). This service refuses the cases that could touch the first two
 * (children / routine-derived) before it writes anything.
 *
 * GOAL LINKS (#3256)
 * ==================
 * The third holds the role of every todo that was EVER linked to a goal: a
 * link taken off is only soft-deleted, and its row points at (todo_id,
 * 'task') all the same. So Todo → Event deletes the todo's link rows for
 * real, between steps 1 and 2. Live ones only go when the caller names their
 * goals; the dead ones say nothing to anybody. Rows are deleted by the ids
 * that were read, so a link made in between is not swept away with them: it
 * holds the role, and step 2 fails.
 *
 * COMPENSATION
 * ============
 * Only for the middle failure: if the role UPDATE does not land, the live
 * links are put back, the just-written new payload is deleted again, and the
 * item is as it started. Links that cannot be put back get an error of their
 * own ("goalsUnlinked"), since "failed" alone would say nothing was lost.
 *
 * An UPDATE that answers with no row is not yet that failure. The answer can
 * be lost after the write landed, and another device may have converted the
 * item first; the new payload is then the item's only one, and deleting it
 * would make the R2 orphan above. So the role is read again before anything is
 * taken back (reRole), and when that fails too the new payload is left: a row
 * too many is the invisible case, and the next conversion overwrites it.
 *
 * A failed step 3 needs NO compensation — the conversion has already
 * happened as far as every reader is concerned, so reporting a failure there
 * would be a lie; the leftover row is logged and left for the §10.5 sweep.
 * For the same reason nothing is read after step 2: the UPDATE hands back the
 * row, and a read that failed would hide a conversion that landed, and with it
 * the undo that gives the goal links back.
 *
 * KNOWN AND ACCEPTED: the payload is read, mapped, and written back as the
 * other role in separate requests. An edit made on another device inside that
 * window is a lost update (the conversion writes what it read). Locking it
 * down would need a version check the payload tables do not carry, and the
 * window is a single user's own two devices racing on one item — the same
 * exposure every other write path here already has.
 */

/** A conversion refused by a rule rather than by an I/O failure (#625). */
export class ItemConversionError extends Error {
  readonly reason:
    | "role"
    | "routine"
    | "children"
    | "trashed"
    | "missing"
    /** Linked to a goal the caller did not name (#3256). */
    | "goals"
    /** Failed, and the goal links may be gone: putting them back failed. */
    | "goalsUnlinked";
  constructor(reason: ItemConversionError["reason"], message: string) {
    super(message);
    this.name = "ItemConversionError";
    this.reason = reason;
  }
}

/** The role UPDATE failed, and what the role is now could not be read. */
class RoleUnknownError extends Error {}

export class SupabaseItemConversionService implements ItemConversionDataService {
  private readonly client: SupabaseClient;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  /**
   * Re-role items_meta. Shared by both directions because the statement is
   * symmetric — only the two role literals differ.
   *
   * `fromRole` is part of the UPDATE filter, not just an assertion: a second
   * conversion racing the same id then matches zero rows instead of re-roling
   * a row that has already moved on (same idiom as the #407 conditional attach
   * in convertEventToRoutine).
   *
   * The timestamp is taken HERE, per call, and never passed in. items_meta
   * .updated_at is the LWW cursor for Sync (DB-Q2) and the payload tables carry
   * no own timestamp, so a stamp captured before the request and reused would
   * make the cursor stand still — or, on a compensating write, move backwards
   * relative to whatever landed in between.
   *
   * Resolves with the row as `toRole`, whoever put it there — see
   * COMPENSATION in the header.
   */
  private async reRole<Row extends ItemsMetaRow | ItemsMetaEventRow>(
    id: string,
    fromRole: "task" | "event",
    toRole: "task" | "event",
    columns: string,
  ): Promise<Row> {
    const { data, error } = await this.client
      .from("items_meta")
      .update({ role: toRole, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("role", fromRole)
      .select(columns);
    const [written] = (data ?? []) as unknown as Row[];
    if (written) return written;

    const { data: current, error: readError } = await this.client
      .from("items_meta")
      .select(columns)
      .eq("id", id)
      .maybeSingle();
    if (readError)
      throw new RoleUnknownError(
        `convert items_meta role -> ${toRole}: ${(error ?? readError).message}`,
      );
    const row = current as unknown as Row | null;
    if (row?.role === toRole) return row;
    if (error)
      throw new Error(`convert items_meta role -> ${toRole}: ${error.message}`);
    throw new ItemConversionError(
      "role",
      `convert: ${id} is not a live "${fromRole}" item (removed)`,
    );
  }

  /**
   * Run a cleanup write whose failure must not mask (or manufacture) an error.
   *
   * Two callers, both about a row the reader cannot see: undoing the new
   * payload after a failed role flip, and dropping the old payload once the
   * flip has landed. Either failure leaves a stray payload row, which the
   * §10.5 detection query is there to find — so it gets logged rather than
   * thrown, since throwing would report a conversion that actually succeeded
   * as a failure.
   */
  private async bestEffort(
    label: string,
    run: () => PromiseLike<{ error: { message: string } | null }>,
  ): Promise<void> {
    try {
      const { error } = await run();
      if (error) logServiceError("ItemConversion", label, error.message);
    } catch (e) {
      logServiceError("ItemConversion", label, e);
    }
  }

  /** Delete link rows for real (#3256) — see GOAL LINKS in the header. */
  private async deleteLinks(links: readonly GoalTodoLinkRow[]): Promise<void> {
    if (links.length === 0) return;
    const { error } = await this.client
      .from("goal_todo_links")
      .delete()
      .in(
        "id",
        links.map((l) => l.id),
      );
    if (error) throw new Error(`convert goal_todo_links: ${error.message}`);
  }

  /**
   * Write deleted links again under their own ids. False when one is missing
   * after it. One request each: in a single one, a refused row would take the
   * others down with it.
   */
  private async putLinksBack(
    links: readonly GoalTodoLinkRow[],
  ): Promise<boolean> {
    const now = new Date().toISOString();
    const back = await Promise.all(
      links.map(async (l) => {
        try {
          const { error } = await this.client.from("goal_todo_links").upsert(
            {
              id: l.id,
              goal_id: l.goal_id,
              todo_id: l.todo_id,
              created_at: l.created_at,
              updated_at: now,
              chart_order: l.chart_order ?? null,
            },
            { onConflict: "id" },
          );
          // The pair was linked again elsewhere meanwhile: nothing is missing.
          if (!error || error.code === UNIQUE_VIOLATION) return true;
          logServiceError(
            "ItemConversion",
            "put goal link back",
            error.message,
          );
        } catch (e) {
          logServiceError("ItemConversion", "put goal link back", e);
        }
        return false;
      }),
    );
    return back.every(Boolean);
  }

  /**
   * The live links of one todo, for the question asked before a conversion
   * (#3256). A goal in Trash keeps its links (softDeleteGoal), and taking one
   * off would be noticed when the goal is restored, so those are named too.
   */
  async fetchGoalLinksOfTodo(todoId: string): Promise<TodoGoalLink[]> {
    const { data, error } = await this.client
      .from("goal_todo_links")
      .select(GOAL_TODO_LINK_COLUMNS)
      .eq("todo_id", todoId)
      .eq("is_deleted", false)
      .order("created_at");
    if (error) throw new Error(`fetchGoalLinksOfTodo: ${error.message}`);
    const links = (data ?? []) as unknown as GoalTodoLinkRow[];
    if (links.length === 0) return [];

    const { data: goalRows, error: goalErr } = await this.client
      .from("items_meta")
      .select("id, title, is_deleted")
      .in(
        "id",
        links.map((l) => l.goal_id),
      );
    if (goalErr)
      throw new Error(`fetchGoalLinksOfTodo goals: ${goalErr.message}`);
    const goals = new Map(
      (
        (goalRows ?? []) as Pick<ItemsMetaRow, "id" | "title" | "is_deleted">[]
      ).map((g) => [g.id, g]),
    );
    return links.map((l) => {
      const goal = goals.get(l.goal_id);
      return {
        goalId: l.goal_id,
        goalTitle: goal?.title ?? "",
        goalInTrash: goal?.is_deleted ?? false,
        chartOrder: l.chart_order ?? null,
      };
    });
  }

  /**
   * Event → Todo. The date, the time span and the all-day flag are KEPT
   * (#739, D-20260811-sched-1 = B, superseding D-20260810-sched-3): they land
   * in `tasks_payload.scheduled_at` / `scheduled_end_at` / `is_all_day`, the
   * row the calendar draws todo chips from, so an 8/20 10:00 event stays an
   * 8/20 10:00 block and only its NATURE changes. That also makes the pair
   * symmetric — Todo→Event already kept the chip's slot.
   *
   * What is still dropped: the reminder (a Todo's reminder is an offset from a
   * due date, not an absolute instant, so there is nothing to map it onto) and
   * the end date (#3181: a Todo sits on one day, the event's first).
   * What survives besides the slot: the memo (as the todo body) and the
   * completion state (a done event becomes a DONE Todo, keeping its
   * completed_at).
   *
   * A routine-derived event is refused. The user-facing reason is that a Todo
   * has no repeat — but the rejection is also load-bearing for this method: it
   * is what guarantees the row never exercises the 0011 composite FK on
   * `routine_item_id`, and it is what keeps the routine generator from simply
   * re-creating the occurrence the next time it runs. #2934 converts an
   * occurrence of a series by taking it out of its series FIRST (the host asks
   * this / following / all; "this one only" leaves a dismissed row of the
   * series holding the day), so the row arrives here unlinked and this check
   * stays as it is.
   *
   * `order` comes from the host so the new row lands the way a fresh todo does
   * (top of the root group).
   */
  async convertEventToTodo(
    eventId: string,
    init: { order: number },
  ): Promise<TodoNode> {
    const userId = await getAuthedUserId(this.client);

    const [
      { data: metaRow, error: metaErr },
      { data: payloadRow, error: payloadErr },
    ] = await Promise.all([
      this.client
        .from("items_meta")
        .select(ITEMS_META_EVENT_COLUMNS)
        .eq("id", eventId)
        .maybeSingle(),
      this.client
        .from("events_payload")
        .select(EVENTS_PAYLOAD_COLUMNS)
        .eq("item_id", eventId)
        .maybeSingle(),
    ]);
    if (metaErr)
      throw new Error(`convertEventToTodo read items_meta: ${metaErr.message}`);
    if (payloadErr)
      throw new Error(
        `convertEventToTodo read events_payload: ${payloadErr.message}`,
      );
    if (!metaRow || !payloadRow)
      throw new ItemConversionError(
        "missing",
        `convertEventToTodo: ${eventId} has no event row to convert`,
      );

    const meta = metaRow as unknown as ItemsMetaEventRow;
    const payload = payloadRow as unknown as EventsPayloadRow;
    if (meta.role !== "event")
      throw new ItemConversionError(
        "role",
        `convertEventToTodo: ${eventId} is a "${meta.role}", not an event`,
      );
    // Defensive: no UI reaches Trash's rows with a convert action today, but a
    // trashed item re-roled here would land in the OTHER section's Trash, which
    // is not something any dialog offered.
    if (meta.is_deleted)
      throw new ItemConversionError(
        "trashed",
        `convertEventToTodo: ${eventId} is in Trash — restore it first`,
      );
    if (payload.routine_item_id != null)
      throw new ItemConversionError(
        "routine",
        `convertEventToTodo: ${eventId} is routine-derived — a Todo cannot carry a repeat`,
      );

    // #739: the slot travels with the row. Derived by the same pure function
    // the tests pin (itemConversion.eventToTodoSlot) rather than inline here,
    // for the reason the util's header gives — a service method needs a live
    // Supabase client to run, so a mapping decided in here is untestable.
    const slot = eventToTodoSlot({
      date: payload.start_at,
      startTime: payload.start_time,
      endTime: payload.end_time,
      endDate: payload.end_date,
      isAllDay: payload.is_all_day,
    });
    const node: TodoNode = {
      id: eventId,
      type: "task",
      title: meta.title,
      parentId: null,
      order: init.order,
      // The dialog warns about the repeat, not about progress — so a done
      // event must not come back as an untouched Todo.
      status: payload.done ? "DONE" : "NOT_STARTED",
      completedAt: payload.completed_at ?? undefined,
      createdAt: meta.created_at,
      isDeleted: meta.is_deleted,
      deletedAt: meta.deleted_at ?? undefined,
      content: payload.memo ?? undefined,
      scheduledAt: slot.scheduledAt,
      scheduledEndAt: slot.scheduledEndAt,
      isAllDay: slot.isAllDay,
    };
    const { payload: todoPayload } = todoNodeToRows(node, userId);

    // 1. new payload in. UPSERT, not INSERT: a conversion that lost the race
    //    at step 2 on another device can leave a stale payload row behind
    //    (its step-3 cleanup is best-effort), and a plain INSERT would then
    //    fail on the PK forever. The conflicting row is stale BY DEFINITION —
    //    the role filter below is what decides who actually converts.
    const inserted = await requireSingleRow<TasksPayloadRow>(
      this.client
        .from("tasks_payload")
        .upsert(todoPayload, { onConflict: "item_id" })
        .select(TASKS_PAYLOAD_COLUMNS)
        .single(),
      "convertEventToTodo insert tasks_payload",
    );

    // 2. role flip (+ DB-Q2 bump). The only step that needs undoing.
    let newMeta: ItemsMetaRow;
    try {
      newMeta = await this.reRole<ItemsMetaRow>(
        eventId,
        "event",
        "task",
        ITEMS_META_TASK_COLUMNS,
      );
    } catch (err) {
      if (!(err instanceof RoleUnknownError))
        await this.bestEffort("convertEventToTodo undo tasks_payload", () =>
          this.client.from("tasks_payload").delete().eq("item_id", eventId),
        );
      throw err;
    }

    // 3. old payload out. Past this point the conversion HAS happened for
    //    every reader, so a failure here is logged, not thrown.
    await this.bestEffort("convertEventToTodo drop events_payload", () =>
      this.client.from("events_payload").delete().eq("item_id", eventId),
    );

    return rowsToTodoNode(newMeta, inserted);
  }

  /**
   * Todo → Event. The todo's status is dropped (D-20260810-sched-4: the host
   * confirms that first) — an event has no third state to map "in progress"
   * onto — except for DONE, which an event CAN hold, so a finished Todo does
   * not reopen itself. The body survives as the event memo. A child Todo loses
   * its parent link (events have no hierarchy); the host's dialog says so.
   *
   * A Todo WITH CHILDREN is refused (same ruling), and the check is repeated
   * here rather than trusted to the host: 0009's composite FK
   * (parent_item_id, parent_item_role='task') -> items_meta(id, role) would
   * reject the role UPDATE anyway, and a raw FK error mid-sequence is a worse
   * outcome than a refusal before anything is written. Soft-deleted children
   * count — they hold the FK just the same, and they are invisible to the
   * host's live-tree check.
   *
   * `date` / `startTime` / `endTime` / `isAllDay` come from the host
   * (todoToEventPlacement): a placed Todo keeps its slot, an unplaced one
   * becomes an all-day item on the day the host is showing. `endDate` comes
   * only from the undo of Event → Todo (eventRestore, #3181).
   *
   * A Todo linked to a goal outside `unlinkGoalIds` is refused before
   * anything is written — see GOAL LINKS in the header.
   */
  async convertTodoToEvent(
    todoId: string,
    init: {
      date: string;
      startTime: string;
      endTime: string;
      endDate?: string;
      isAllDay: boolean;
    },
    options?: { unlinkGoalIds?: readonly string[] },
  ): Promise<ScheduleItem> {
    const userId = await getAuthedUserId(this.client);

    const [
      { data: metaRow, error: metaErr },
      { data: payloadRow, error: payloadErr },
      { data: childRows, error: childErr },
      { data: linkRows, error: linkErr },
    ] = await Promise.all([
      this.client
        .from("items_meta")
        .select(ITEMS_META_TASK_COLUMNS)
        .eq("id", todoId)
        .maybeSingle(),
      this.client
        .from("tasks_payload")
        .select(TASKS_PAYLOAD_COLUMNS)
        .eq("item_id", todoId)
        .maybeSingle(),
      this.client
        .from("tasks_payload")
        .select("item_id")
        .eq("parent_item_id", todoId)
        .limit(1),
      this.client
        .from("goal_todo_links")
        .select(GOAL_TODO_LINK_COLUMNS)
        .eq("todo_id", todoId),
    ]);
    if (metaErr)
      throw new Error(`convertTodoToEvent read items_meta: ${metaErr.message}`);
    if (payloadErr)
      throw new Error(
        `convertTodoToEvent read tasks_payload: ${payloadErr.message}`,
      );
    if (childErr)
      throw new Error(`convertTodoToEvent read children: ${childErr.message}`);
    if (linkErr)
      throw new Error(`convertTodoToEvent read links: ${linkErr.message}`);
    if (!metaRow || !payloadRow)
      throw new ItemConversionError(
        "missing",
        `convertTodoToEvent: ${todoId} has no todo row to convert`,
      );

    const meta = metaRow as unknown as ItemsMetaRow;
    const payload = payloadRow as unknown as TasksPayloadRow;
    if (meta.role !== "task")
      throw new ItemConversionError(
        "role",
        `convertTodoToEvent: ${todoId} is a "${meta.role}", not a todo`,
      );
    if (meta.is_deleted)
      throw new ItemConversionError(
        "trashed",
        `convertTodoToEvent: ${todoId} is in Trash — restore it first`,
      );
    if (childRows && childRows.length > 0)
      throw new ItemConversionError(
        "children",
        `convertTodoToEvent: ${todoId} still has child todos — move or delete them first`,
      );
    const links = (linkRows ?? []) as unknown as GoalTodoLinkRow[];
    const liveLinks = links.filter((l) => !l.is_deleted);
    const agreed = new Set(options?.unlinkGoalIds);
    if (liveLinks.some((l) => !agreed.has(l.goal_id)))
      throw new ItemConversionError(
        "goals",
        `convertTodoToEvent: ${todoId} is linked to a goal — unlink it first`,
      );

    const item: ScheduleItem = {
      id: todoId,
      date: init.date,
      title: meta.title,
      startTime: init.startTime,
      endTime: init.endTime,
      endDate: init.endDate,
      completed: payload.status === "DONE",
      completedAt: payload.completed_at,
      routineId: null,
      templateId: null,
      memo: payload.content,
      noteId: null,
      content: null,
      isDeleted: meta.is_deleted,
      deletedAt: meta.deleted_at,
      isDismissed: false,
      isAllDay: init.isAllDay,
      createdAt: meta.created_at,
      // Display-only on the domain object; the row's real cursor is bumped by
      // the role UPDATE below (DB-Q2), which takes its own timestamp.
      updatedAt: meta.updated_at,
    };
    const { payload: eventPayload } = scheduleItemToRows(item, userId);

    // 1. new payload in (UPSERT — see the twin method for why).
    const inserted = await requireSingleRow<EventsPayloadRow>(
      this.client
        .from("events_payload")
        .upsert(eventPayload, { onConflict: "item_id" })
        .select(EVENTS_PAYLOAD_COLUMNS)
        .single(),
      "convertTodoToEvent insert events_payload",
    );

    // 2. the links that hold the role, then the role flip (+ DB-Q2 bump).
    let newMeta: ItemsMetaEventRow;
    try {
      await this.deleteLinks(links);
      newMeta = await this.reRole<ItemsMetaEventRow>(
        todoId,
        "task",
        "event",
        ITEMS_META_EVENT_COLUMNS,
      );
    } catch (err) {
      // The delete may have landed even when it is what failed (a lost
      // answer), so the links go back either way.
      const linksAreBack = await this.putLinksBack(liveLinks);
      if (!(err instanceof RoleUnknownError))
        await this.bestEffort("convertTodoToEvent undo events_payload", () =>
          this.client.from("events_payload").delete().eq("item_id", todoId),
        );
      if (linksAreBack) throw err;
      logServiceError("ItemConversion", `convertTodoToEvent (${todoId})`, err);
      throw new ItemConversionError(
        "goalsUnlinked",
        `convertTodoToEvent: ${todoId} was not converted, and its goal links may be gone`,
      );
    }

    // 3. old payload out (logged, not thrown — the conversion has landed).
    await this.bestEffort("convertTodoToEvent drop tasks_payload", () =>
      this.client.from("tasks_payload").delete().eq("item_id", todoId),
    );

    return rowsToScheduleItem(newMeta, inserted);
  }
}

export const PHASE2_ITEM_CONVERSION_METHOD_NAMES = [
  "convertEventToTodo",
  "convertTodoToEvent",
  "fetchGoalLinksOfTodo",
] as const;

export type ItemConversionMethodName =
  (typeof PHASE2_ITEM_CONVERSION_METHOD_NAMES)[number];

export const PHASE2_ITEM_CONVERSION_METHODS: ReadonlySet<string> = new Set(
  PHASE2_ITEM_CONVERSION_METHOD_NAMES,
);
