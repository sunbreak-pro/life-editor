// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  SupabaseItemConversionService,
  ItemConversionError,
} from "../src/services/SupabaseDataService";

/*
 * Event <-> Todo conversion (#625) — the write sequence and its compensation.
 *
 * Everything worth pinning here is ORDER. The item keeps its id
 * (D-20260810-sched-2), so the three writes act on one row that is briefly
 * inconsistent, and PostgREST gives us no transaction to hide that:
 *
 *   1. new payload UPSERT
 *   2. items_meta.role UPDATE — filtered on the OLD role, so a second
 *      conversion racing the same id matches zero rows instead of re-roling a
 *      row that already moved (the #407 idiom). Carries the DB-Q2 bump.
 *   3. old payload DELETE
 *
 * The order is chosen by what SURVIVES a half-finished run. This one can leave
 * an item holding two payload rows — invisible, because every read filters
 * items_meta by role and joins its own payload. The reverse (delete first)
 * leaves a payload-less meta: also invisible, but it owns the id, so the user
 * watches the item vanish with no route back. §10 R2 forbids exactly that.
 *
 * Which is why only step 2 has a compensation (drop the payload just written),
 * and step 3 has none: past the role flip the conversion HAS happened for every
 * reader, so failing the call there would report a lie.
 *
 * The mock records every write, so the tests assert the sequence rather than
 * the individual statements.
 */

interface Op {
  table: string;
  kind: "select" | "insert" | "upsert" | "update" | "delete";
  filters: Array<[string, unknown]>;
  values?: Record<string, unknown>;
}

const USER_ID = "11111111-1111-1111-1111-111111111111";

const EVENT_META = {
  id: "item-1",
  user_id: USER_ID,
  role: "event",
  title: "Dentist",
  is_deleted: false,
  deleted_at: null,
  created_at: "2026-08-01T00:00:00.000Z",
  updated_at: "2026-08-01T00:00:00.000Z",
};

const EVENT_PAYLOAD = {
  item_id: "item-1",
  user_id: USER_ID,
  start_at: "2026-08-10",
  start_time: "10:00",
  end_time: "11:00",
  is_all_day: false,
  done: false,
  completed_at: null,
  is_dismissed: false,
  reminder_at: null,
  memo: "bring the card",
  routine_item_id: null,
  routine_item_role: null,
  source_date: null,
  is_deleted_cache: false,
};

const TODO_META = { ...EVENT_META, role: "task" };

const TODO_PAYLOAD = {
  item_id: "item-1",
  user_id: USER_ID,
  parent_item_id: null,
  parent_item_role: "task",
  task_type: "task",
  folder_type: null,
  start_at: null,
  due_at: null,
  status: "NOT_STARTED",
  is_expanded: false,
  content: "bring the card",
  work_duration_minutes: null,
  color: null,
  icon: null,
  time_memo: null,
  priority: null,
  reminder_enabled: false,
  reminder_offset: null,
  scheduled_at: null,
  scheduled_end_at: null,
  is_all_day: false,
  completed_at: null,
  original_parent_id: null,
  sort_order: 0,
};

interface ClientOptions {
  /** Queued results per `table:kind`; the last one repeats once exhausted. */
  results: Record<
    string,
    Array<{ data: unknown; error: { message: string; code?: string } | null }>
  >;
}

function makeClient(opts: ClientOptions) {
  const ops: Op[] = [];
  const take = (key: string) => {
    const queue = opts.results[key];
    if (!queue || queue.length === 0)
      throw new Error(`mock client: no result queued for "${key}"`);
    return queue.length === 1 ? queue[0] : queue.shift()!;
  };

  const chain = (op: Op) => {
    ops.push(op);
    const result = () => take(`${op.table}:${op.kind}`);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = {
      select: () => self,
      eq: (col: string, val: unknown) => {
        op.filters.push([col, val]);
        return self;
      },
      in: (col: string, vals: unknown) => {
        op.filters.push([col, vals]);
        return self;
      },
      limit: () => self,
      order: () => self,
      single: () => Promise.resolve(result()),
      maybeSingle: () => Promise.resolve(result()),
      then: (
        resolve: (v: unknown) => unknown,
        reject?: (e: unknown) => unknown,
      ) => Promise.resolve(result()).then(resolve, reject),
    };
    return self;
  };

  const client = {
    auth: {
      getUser: () =>
        Promise.resolve({ data: { user: { id: USER_ID } }, error: null }),
    },
    from: (table: string) => ({
      select: () => chain({ table, kind: "select", filters: [] }),
      insert: (values: Record<string, unknown>) =>
        chain({ table, kind: "insert", filters: [], values }),
      upsert: (values: Record<string, unknown>) =>
        chain({ table, kind: "upsert", filters: [], values }),
      update: (values: Record<string, unknown>) =>
        chain({ table, kind: "update", filters: [], values }),
      delete: () => chain({ table, kind: "delete", filters: [] }),
    }),
  } as unknown as SupabaseClient;

  return { client, ops };
}

/** The write ops in order, as `table:kind` — the sequence under test. */
function writeSequence(ops: Op[]): string[] {
  return ops
    .filter((o) => o.kind !== "select")
    .map((o) => `${o.table}:${o.kind}`);
}

describe("convertEventToTodo (#625)", () => {
  // A factory, not a constant: the mock SHIFTS its queues, so a shared array
  // would carry one test's consumption into the next.
  const happy = () => ({
    // The one read before the write: the UPDATE hands the new row back.
    "items_meta:select": [{ data: EVENT_META, error: null }],
    "events_payload:select": [{ data: EVENT_PAYLOAD, error: null }],
    "tasks_payload:upsert": [{ data: TODO_PAYLOAD, error: null }],
    "items_meta:update": [{ data: [TODO_META], error: null }],
    "events_payload:delete": [{ data: null, error: null }],
  });

  it("writes the todo payload, re-roles the meta, then drops the event payload", async () => {
    const { client, ops } = makeClient({ results: happy() });
    const svc = new SupabaseItemConversionService(client);

    const node = await svc.convertEventToTodo("item-1", { order: 0 });

    expect(writeSequence(ops)).toEqual([
      "tasks_payload:upsert",
      "items_meta:update",
      "events_payload:delete",
    ]);

    const roleUpdate = ops.find(
      (o) => o.table === "items_meta" && o.kind === "update",
    )!;
    expect(roleUpdate.values).toMatchObject({ role: "task" });
    // DB-Q2: items_meta.updated_at is the LWW cursor and the payload tables
    // carry no own timestamp, so the bump rides this same statement.
    expect(typeof roleUpdate.values!.updated_at).toBe("string");
    expect(roleUpdate.filters).toEqual([
      ["id", "item-1"],
      ["role", "event"],
    ]);

    expect(node.id).toBe("item-1");
  });

  it("carries the event's own values into the todo row it writes", async () => {
    const { client, ops } = makeClient({ results: happy() });
    const svc = new SupabaseItemConversionService(client);
    await svc.convertEventToTodo("item-1", { order: 3 });

    const written = ops.find(
      (o) => o.table === "tasks_payload" && o.kind === "upsert",
    )!;
    expect(written.values).toMatchObject({
      item_id: "item-1",
      // Root of the tree, open, at the host's slot.
      parent_item_id: null,
      sort_order: 3,
      status: "NOT_STARTED",
      // The memo is not dropped: the confirm dialog only warns about the
      // repeat, so the sentence the user wrote has to land somewhere.
      content: "bring the card",
      // #739 (D-20260811-sched-1 = B, superseding D-20260810-sched-3): the
      // slot is KEPT. tasks_payload has the columns for it — the very ones the
      // calendar draws todo chips from — so a 10:00 event becomes a 10:00 Todo
      // chip instead of vanishing off the day it was booked on.
      is_all_day: false,
    });
    // Compared as instants, not as literals: the columns are UTC and the
    // fixture's "10:00" is local, so a string would only be right in one
    // timezone.
    expect(written.values!.scheduled_at).toBe(
      new Date(2026, 7, 10, 10, 0).toISOString(),
    );
    expect(written.values!.scheduled_end_at).toBe(
      new Date(2026, 7, 10, 11, 0).toISOString(),
    );
  });

  it("keeps an all-day event all-day, with a day to sit on", async () => {
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "events_payload:select": [
          {
            data: {
              ...EVENT_PAYLOAD,
              start_time: null,
              end_time: null,
              is_all_day: true,
            },
            error: null,
          },
        ],
      },
    });
    const svc = new SupabaseItemConversionService(client);
    await svc.convertEventToTodo("item-1", { order: 0 });

    const written = ops.find(
      (o) => o.table === "tasks_payload" && o.kind === "upsert",
    )!;
    expect(written.values).toMatchObject({ is_all_day: true });
    // The flag on its own would leave the Todo unplaced — an all-day chip
    // still needs a day to sit on.
    expect(written.values!.scheduled_at).toBe(
      new Date(2026, 7, 10, 0, 0).toISOString(),
    );
    expect(written.values!.scheduled_end_at).toBeNull();
  });

  it("keeps a DONE event done — status is not blanket-reset", async () => {
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "events_payload:select": [
          {
            data: {
              ...EVENT_PAYLOAD,
              done: true,
              completed_at: "2026-08-10T02:00:00.000Z",
            },
            error: null,
          },
        ],
        "tasks_payload:upsert": [
          {
            data: {
              ...TODO_PAYLOAD,
              status: "DONE",
              completed_at: "2026-08-10T02:00:00.000Z",
            },
            error: null,
          },
        ],
      },
    });
    const svc = new SupabaseItemConversionService(client);
    const node = await svc.convertEventToTodo("item-1", { order: 0 });

    // The dialog warns about time and repeat, never about progress — a done
    // event coming back as an untouched Todo is silent data loss.
    const written = ops.find(
      (o) => o.table === "tasks_payload" && o.kind === "upsert",
    )!;
    expect(written.values).toMatchObject({
      status: "DONE",
      completed_at: "2026-08-10T02:00:00.000Z",
    });
    expect(node.status).toBe("DONE");
  });

  it("never touches the tag or link tables — that is what keeping the id buys", async () => {
    const { client, ops } = makeClient({ results: happy() });
    const svc = new SupabaseItemConversionService(client);
    await svc.convertEventToTodo("item-1", { order: 0 });

    // Tags and "[[ ]]" edges reference items_meta.id with no role of their own,
    // so a conversion that re-roles in place has nothing to migrate. A future
    // rewrite that reaches for wiki_* here is a delete+create in disguise.
    expect(ops.every((o) => !o.table.startsWith("wiki_"))).toBe(true);
  });

  // #2934 converts an occurrence of a series by splitting it off FIRST, so the
  // service still refuses a row that is linked to a routine.
  it("refuses a routine-derived event before writing anything", async () => {
    const { client, ops } = makeClient({
      results: {
        "items_meta:select": [{ data: EVENT_META, error: null }],
        "events_payload:select": [
          {
            data: { ...EVENT_PAYLOAD, routine_item_id: "routine-1" },
            error: null,
          },
        ],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(
      svc.convertEventToTodo("item-1", { order: 0 }),
    ).rejects.toBeInstanceOf(ItemConversionError);
    expect(writeSequence(ops)).toEqual([]);
  });

  it("refuses a trashed event before writing anything", async () => {
    const { client, ops } = makeClient({
      results: {
        "items_meta:select": [
          { data: { ...EVENT_META, is_deleted: true }, error: null },
        ],
        "events_payload:select": [{ data: EVENT_PAYLOAD, error: null }],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(
      svc.convertEventToTodo("item-1", { order: 0 }),
    ).rejects.toMatchObject({ reason: "trashed" });
    expect(writeSequence(ops)).toEqual([]);
  });

  it("drops the payload it just wrote when the role UPDATE fails", async () => {
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "items_meta:update": [
          { data: null, error: { message: "row level security" } },
        ],
        "tasks_payload:delete": [{ data: null, error: null }],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(
      svc.convertEventToTodo("item-1", { order: 0 }),
    ).rejects.toThrow(/items_meta role/);

    // One compensating write, and the item is untouched: still role 'event',
    // still holding its own payload, with the half-written todo row removed.
    expect(writeSequence(ops)).toEqual([
      "tasks_payload:upsert",
      "items_meta:update",
      "tasks_payload:delete",
    ]);
    // The event's own payload is NEVER a delete target on this path — that is
    // the whole point of writing the new one first.
    expect(
      ops.some((o) => o.table === "events_payload" && o.kind === "delete"),
    ).toBe(false);
  });

  it("compensates the same way when the role UPDATE matches no row", async () => {
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        // Zero rows matched, and none is there to read: the item is gone.
        "items_meta:select": [
          { data: EVENT_META, error: null },
          { data: null, error: null },
        ],
        "items_meta:update": [{ data: [], error: null }],
        "tasks_payload:delete": [{ data: null, error: null }],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(
      svc.convertEventToTodo("item-1", { order: 0 }),
    ).rejects.toBeInstanceOf(ItemConversionError);
    expect(writeSequence(ops)).toEqual([
      "tasks_payload:upsert",
      "items_meta:update",
      "tasks_payload:delete",
    ]);
  });

  it.each([
    ["the answer to the role UPDATE was lost", { message: "Failed to fetch" }],
    ["another device converted it first", null],
  ])("keeps the new payload when %s", async (_case, error) => {
    // The item is a Todo by now, so the row written here is all it has:
    // deleting it would leave an item that no screen shows.
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "items_meta:select": [
          { data: EVENT_META, error: null },
          { data: TODO_META, error: null },
        ],
        "items_meta:update": [{ data: null, error }],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    const node = await svc.convertEventToTodo("item-1", { order: 0 });

    expect(node.id).toBe("item-1");
    expect(writeSequence(ops)).toEqual([
      "tasks_payload:upsert",
      "items_meta:update",
      "events_payload:delete",
    ]);
  });

  it("leaves the new payload when the role cannot be read either", async () => {
    // The role may have changed or not. A row too many is invisible; an item
    // with no row at all is lost to every screen.
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "items_meta:select": [
          { data: EVENT_META, error: null },
          { data: null, error: { message: "Failed to fetch" } },
        ],
        "items_meta:update": [
          { data: null, error: { message: "Failed to fetch" } },
        ],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(
      svc.convertEventToTodo("item-1", { order: 0 }),
    ).rejects.toThrow(/items_meta role/);
    expect(writeSequence(ops)).toEqual([
      "tasks_payload:upsert",
      "items_meta:update",
    ]);
  });

  it("still succeeds when the old payload cannot be dropped", async () => {
    const { client } = makeClient({
      results: {
        ...happy(),
        "events_payload:delete": [
          { data: null, error: { message: "network" } },
        ],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    // Past the role flip the item IS a Todo for every reader, so reporting a
    // failure would send the user looking for something that already worked.
    // The leftover row is invisible and swept by the §10.5 detection query.
    const node = await svc.convertEventToTodo("item-1", { order: 0 });
    expect(node.id).toBe("item-1");
  });
});

describe("convertTodoToEvent (#625)", () => {
  const PLACEMENT = {
    date: "2026-08-11",
    startTime: "00:00",
    endTime: "00:00",
    isAllDay: true,
  };

  const happy = () => ({
    "items_meta:select": [{ data: TODO_META, error: null }],
    // Two reads: the row itself, then the children probe (empty).
    "tasks_payload:select": [
      { data: TODO_PAYLOAD, error: null },
      { data: [], error: null },
    ],
    // Never linked to a goal.
    "goal_todo_links:select": [{ data: [], error: null }],
    "events_payload:upsert": [{ data: EVENT_PAYLOAD, error: null }],
    "items_meta:update": [{ data: [EVENT_META], error: null }],
    "tasks_payload:delete": [{ data: null, error: null }],
  });

  it("writes the event payload, re-roles the meta, then drops the todo payload", async () => {
    const { client, ops } = makeClient({ results: happy() });
    const svc = new SupabaseItemConversionService(client);

    const item = await svc.convertTodoToEvent("item-1", PLACEMENT);

    expect(writeSequence(ops)).toEqual([
      "events_payload:upsert",
      "items_meta:update",
      "tasks_payload:delete",
    ]);
    const roleUpdate = ops.find(
      (o) => o.table === "items_meta" && o.kind === "update",
    )!;
    expect(roleUpdate.values).toMatchObject({ role: "event" });
    expect(roleUpdate.filters).toEqual([
      ["id", "item-1"],
      ["role", "task"],
    ]);

    // The placement the host computed reaches the payload verbatim, and the
    // todo body lands in the event memo (the dialog only warns about status).
    const written = ops.find(
      (o) => o.table === "events_payload" && o.kind === "upsert",
    )!;
    expect(written.values).toMatchObject({
      item_id: "item-1",
      start_at: "2026-08-11",
      start_time: "00:00",
      end_time: "00:00",
      is_all_day: true,
      memo: "bring the card",
      routine_item_id: null,
      done: false,
    });
    expect(item.id).toBe("item-1");
    expect(ops.every((o) => !o.table.startsWith("wiki_"))).toBe(true);
  });

  it("keeps a DONE todo completed", async () => {
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "tasks_payload:select": [
          {
            data: {
              ...TODO_PAYLOAD,
              status: "DONE",
              completed_at: "2026-08-10T02:00:00.000Z",
            },
            error: null,
          },
          { data: [], error: null },
        ],
      },
    });
    const svc = new SupabaseItemConversionService(client);
    await svc.convertTodoToEvent("item-1", PLACEMENT);

    const written = ops.find(
      (o) => o.table === "events_payload" && o.kind === "upsert",
    )!;
    expect(written.values).toMatchObject({
      done: true,
      completed_at: "2026-08-10T02:00:00.000Z",
    });
  });

  it("refuses a todo with children before writing anything", async () => {
    const { client, ops } = makeClient({
      results: {
        "items_meta:select": [{ data: TODO_META, error: null }],
        "tasks_payload:select": [
          { data: TODO_PAYLOAD, error: null },
          { data: [{ item_id: "child-1" }], error: null },
        ],
        "goal_todo_links:select": [{ data: [], error: null }],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(
      svc.convertTodoToEvent("item-1", PLACEMENT),
    ).rejects.toMatchObject({ reason: "children" });
    expect(writeSequence(ops)).toEqual([]);
  });

  it("drops the payload it just wrote when the role UPDATE fails", async () => {
    const { client, ops } = makeClient({
      results: {
        ...happy(),
        "items_meta:update": [{ data: null, error: { message: "boom" } }],
        "events_payload:delete": [{ data: null, error: null }],
      },
    });
    const svc = new SupabaseItemConversionService(client);

    await expect(svc.convertTodoToEvent("item-1", PLACEMENT)).rejects.toThrow(
      /items_meta role/,
    );

    expect(writeSequence(ops)).toEqual([
      "events_payload:upsert",
      "items_meta:update",
      "events_payload:delete",
    ]);
    // The todo's own payload survives untouched — nothing to restore, because
    // nothing was taken away.
    expect(
      ops.some((o) => o.table === "tasks_payload" && o.kind === "delete"),
    ).toBe(false);
  });

  /*
   * #3256: goal_todo_links points at (todo_id, 'task') by a composite FK
   * (0034), so any row of the todo holds its role, a soft-deleted one too.
   */
  describe("a todo that was linked to a goal (#3256)", () => {
    const row = (over: Record<string, unknown>) => ({
      id: "goallink-a",
      user_id: USER_ID,
      goal_id: "goal-a",
      todo_id: "item-1",
      created_at: "2026-08-02T00:00:00.000Z",
      updated_at: "2026-08-02T00:00:00.000Z",
      is_deleted: false,
      deleted_at: null,
      chart_order: 4,
      ...over,
    });
    const LIVE = row({});
    const DEAD = row({ id: "goallink-b", goal_id: "goal-b", is_deleted: true });

    const linked = (rows: unknown[]) => ({
      ...happy(),
      "goal_todo_links:select": [{ data: rows, error: null }],
      "goal_todo_links:delete": [{ data: null, error: null }],
      "goal_todo_links:upsert": [{ data: null, error: null }],
      "events_payload:delete": [{ data: null, error: null }],
    });
    const start = (results: ClientOptions["results"]) => {
      const { client, ops } = makeClient({ results });
      return { ops, svc: new SupabaseItemConversionService(client) };
    };
    const linkOp = (ops: Op[], kind: Op["kind"]) =>
      ops.find((o) => o.table === "goal_todo_links" && o.kind === kind)!;

    it("deletes the links agreed to and the dead ones, before the role goes", async () => {
      const { svc, ops } = start(linked([LIVE, DEAD]));
      await svc.convertTodoToEvent("item-1", PLACEMENT, {
        unlinkGoalIds: ["goal-a"],
      });

      expect(writeSequence(ops)).toEqual([
        "events_payload:upsert",
        "goal_todo_links:delete",
        "items_meta:update",
        "tasks_payload:delete",
      ]);
      // Every row of this todo, the dead ones too, and of no other.
      expect(linkOp(ops, "select").filters).toEqual([["todo_id", "item-1"]]);
      // By id: a link made since the read is not swept away with these.
      expect(linkOp(ops, "delete").filters).toEqual([
        ["id", ["goallink-a", "goallink-b"]],
      ]);
    });

    it("needs no leave for links that were taken off already", async () => {
      const { svc, ops } = start(linked([DEAD]));
      await svc.convertTodoToEvent("item-1", PLACEMENT);
      expect(linkOp(ops, "delete").filters).toEqual([["id", ["goallink-b"]]]);
    });

    it.each([
      ["no goal", undefined],
      ["another goal", { unlinkGoalIds: ["goal-b"] }],
    ])(
      "refuses before any write when the caller named %s",
      async (_c, opts) => {
        const { svc, ops } = start(linked([LIVE]));
        await expect(
          svc.convertTodoToEvent("item-1", PLACEMENT, opts),
        ).rejects.toMatchObject({ reason: "goals" });
        expect(writeSequence(ops)).toEqual([]);
      },
    );

    it("puts the live links back as they were when the role UPDATE fails", async () => {
      const { svc, ops } = start({
        ...linked([LIVE, DEAD]),
        "items_meta:update": [{ data: null, error: { message: "boom" } }],
      });
      await expect(
        svc.convertTodoToEvent("item-1", PLACEMENT, {
          unlinkGoalIds: ["goal-a"],
        }),
      ).rejects.toThrow(/items_meta role/);

      expect(writeSequence(ops)).toEqual([
        "events_payload:upsert",
        "goal_todo_links:delete",
        "items_meta:update",
        "goal_todo_links:upsert",
        "events_payload:delete",
      ]);
      expect(linkOp(ops, "upsert").values).toEqual({
        id: "goallink-a",
        goal_id: "goal-a",
        todo_id: "item-1",
        created_at: LIVE.created_at,
        updated_at: expect.any(String),
        chart_order: 4,
      });
    });

    it("takes nothing back when only the answer to the role UPDATE was lost", async () => {
      // Linking again would be refused, the item being an event by now, and
      // the user told that the conversion had failed.
      const { svc, ops } = start({
        ...linked([LIVE]),
        "items_meta:select": [
          { data: TODO_META, error: null },
          { data: EVENT_META, error: null },
        ],
        "items_meta:update": [
          { data: null, error: { message: "Failed to fetch" } },
        ],
      });
      await svc.convertTodoToEvent("item-1", PLACEMENT, {
        unlinkGoalIds: ["goal-a"],
      });
      expect(writeSequence(ops)).toEqual([
        "events_payload:upsert",
        "goal_todo_links:delete",
        "items_meta:update",
        "tasks_payload:delete",
      ]);
    });

    it("leaves the new payload when the role cannot be read either", async () => {
      const { svc, ops } = start({
        ...linked([LIVE]),
        "items_meta:select": [
          { data: TODO_META, error: null },
          { data: null, error: { message: "Failed to fetch" } },
        ],
        "items_meta:update": [
          { data: null, error: { message: "Failed to fetch" } },
        ],
      });
      await expect(
        svc.convertTodoToEvent("item-1", PLACEMENT, {
          unlinkGoalIds: ["goal-a"],
        }),
      ).rejects.toThrow(/items_meta role/);
      expect(writeSequence(ops)).toEqual([
        "events_payload:upsert",
        "goal_todo_links:delete",
        "items_meta:update",
        "goal_todo_links:upsert",
      ]);
    });

    it("counts a pair that was linked again elsewhere as put back", async () => {
      const { svc, ops } = start({
        ...linked([LIVE, row({ id: "goallink-c", goal_id: "goal-c" })]),
        "items_meta:update": [{ data: null, error: { message: "boom" } }],
        "goal_todo_links:upsert": [
          { data: null, error: { message: "duplicate", code: "23505" } },
          { data: null, error: null },
        ],
      });
      await expect(
        svc.convertTodoToEvent("item-1", PLACEMENT, {
          unlinkGoalIds: ["goal-a", "goal-c"],
        }),
      ).rejects.toThrow(/items_meta role/);
      // On its own, so that the refusal of one leaves the other written.
      expect(
        ops.filter((o) => o.table === "goal_todo_links" && o.kind === "upsert"),
      ).toHaveLength(2);
    });

    it("leaves the role alone when the links cannot be deleted", async () => {
      const { svc, ops } = start({
        ...linked([LIVE]),
        "goal_todo_links:delete": [{ data: null, error: { message: "boom" } }],
      });
      await expect(
        svc.convertTodoToEvent("item-1", PLACEMENT, {
          unlinkGoalIds: ["goal-a"],
        }),
      ).rejects.toThrow(/goal_todo_links/);
      expect(writeSequence(ops)).toEqual([
        "events_payload:upsert",
        "goal_todo_links:delete",
        "goal_todo_links:upsert",
        "events_payload:delete",
      ]);
    });

    it("has its own refusal for links that could not be put back", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { svc } = start({
        ...linked([LIVE]),
        "items_meta:update": [{ data: null, error: { message: "boom" } }],
        "goal_todo_links:upsert": [{ data: null, error: { message: "gone" } }],
      });
      await expect(
        svc.convertTodoToEvent("item-1", PLACEMENT, {
          unlinkGoalIds: ["goal-a"],
        }),
      ).rejects.toMatchObject({ reason: "goalsUnlinked" });
    });

    it("reads the live links with the names of their goals", async () => {
      const { svc, ops } = start({
        "goal_todo_links:select": [
          {
            data: [
              LIVE,
              row({ id: "goallink-c", goal_id: "goal-c", chart_order: null }),
            ],
            error: null,
          },
        ],
        "items_meta:select": [
          {
            data: [
              { id: "goal-c", title: "Savings", is_deleted: true },
              { id: "goal-a", title: "English", is_deleted: false },
            ],
            error: null,
          },
        ],
      });
      expect(await svc.fetchGoalLinksOfTodo("item-1")).toEqual([
        {
          goalId: "goal-a",
          goalTitle: "English",
          goalInTrash: false,
          chartOrder: 4,
        },
        {
          goalId: "goal-c",
          goalTitle: "Savings",
          goalInTrash: true,
          chartOrder: null,
        },
      ]);
      expect(linkOp(ops, "select").filters).toEqual([
        ["todo_id", "item-1"],
        ["is_deleted", false],
      ]);
    });
  });
});
