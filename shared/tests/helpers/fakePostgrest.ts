import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * An in-memory PostgREST for the routine and schedule services (#2924).
 *
 * The per-suite builder mocks each answer the one query shape their subject
 * issues. The repeat split needs two services to meet on the SAME rows — the
 * routine service writes a skip, and the generator's insert has to find it —
 * so this one keeps real tables and runs every query against them.
 *
 * What it reproduces, because the services lean on it:
 *   - `eq` / `in` / `is` / `gte` / `lte` filters, an `or` of `gte`s, `range`
 *     paging, `single`, and `update(...).select()` / `insert(...)` returning
 *     the rows written;
 *   - the 0008 trigger that mirrors `items_meta.is_deleted` into
 *     `events_payload.is_deleted_cache`;
 *   - the Issue-011 partial UNIQUE `uq_events_payload_routine_date`
 *     (routine_item_id, source_date) WHERE routine_item_id IS NOT NULL AND
 *     NOT is_deleted_cache, raised as 23505 on insert and update;
 *   - the 0049 CHECKs on `events_payload.end_date` (#3181), raised as 23514 on
 *     insert and update, each naming the constraint it stands for;
 *   - the 0011 composite FK from `events_payload.routine_item_id`, ON DELETE NO
 *     ACTION, raised as 23503 when a routine still referenced is deleted.
 *
 * `order` is accepted and ignored: rows come back in insertion order, which
 * is stable across the pages of one read.
 *
 * #2934 adds `tasks_payload`, `maybeSingle` and `upsert`, so the Event →
 * Todo conversion can run on the same rows as the split and the generator.
 * #3181 adds `limit` and `goal_todo_links` for the way back.
 */

export type Row = Record<string, unknown>;

export interface FakeTables {
  items_meta: Row[];
  events_payload: Row[];
  routines_payload: Row[];
  wiki_tag_assignments: Row[];
  tasks_payload: Row[];
  goal_todo_links: Row[];
}

export interface FakePostgrest {
  client: SupabaseClient;
  tables: FakeTables;
  /** Runs before every INSERT into `table` — a test's way in for a race. */
  beforeInsert: { current: ((table: string) => void) | null };
  /**
   * Asked before every write; an error returned fails that write with it and
   * changes nothing — a test's way in for a write lost part-way (#2924).
   * `values` is the patch of an UPDATE, or the first row of an INSERT.
   */
  failWrite: {
    current:
      | ((
          table: string,
          op: "insert" | "update" | "delete",
          values: Row,
        ) => { code?: string; message: string } | null)
      | null;
  };
  /**
   * Asked after every write that went through; an error returned is answered in
   * place of the result, over rows that HAVE changed — a response lost on the
   * way back, which the caller cannot tell from a write that failed (#3181).
   */
  loseAnswer: {
    current: FakePostgrest["failWrite"]["current"];
  };
}

const ROUTINE_FK_VIOLATION = {
  code: "23503",
  message:
    'update or delete on table "items_meta" violates foreign key constraint "events_payload_routine_fk" on table "events_payload"',
};

const PAIR_VIOLATION = {
  code: "23505",
  message:
    'duplicate key value violates unique constraint "uq_events_payload_routine_date"',
};

/** The 0049 CHECKs, by name; null when every row passes. */
function endDateViolation(
  rows: Row[],
): { code: string; message: string } | null {
  const failed = (r: Row): string | null => {
    const end = r.end_date;
    if (end == null) return null;
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(end)))
      return "events_payload_end_date_shape";
    if (r.start_at == null || String(end) <= String(r.start_at))
      return "events_payload_end_date_range";
    return r.routine_item_id == null ? null : "events_payload_end_date_one_off";
  };
  for (const r of rows) {
    const name = failed(r);
    if (name !== null)
      return {
        code: "23514",
        message: `new row for relation "events_payload" violates check constraint "${name}"`,
      };
  }
  return null;
}

function pairTaken(rows: Row[]): boolean {
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.routine_item_id == null || r.is_deleted_cache === true) continue;
    const key = `${String(r.routine_item_id)}|${String(r.source_date)}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

class Query implements PromiseLike<{ data: unknown; error: unknown }> {
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private conflictKey = "id";
  private maybe = false;
  private filters: Array<(r: Row) => boolean> = [];
  private values: Row[] = [];
  private patch: Row = {};
  private window: [number, number] | null = null;
  private one = false;

  constructor(
    private readonly name: keyof FakeTables,
    private readonly fake: FakePostgrest,
  ) {}

  select(): this {
    return this;
  }
  insert(rows: Row | Row[]): this {
    this.op = "insert";
    this.values = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  upsert(rows: Row | Row[], opts?: { onConflict?: string }): this {
    this.op = "upsert";
    this.values = Array.isArray(rows) ? rows : [rows];
    this.conflictKey = opts?.onConflict ?? "id";
    return this;
  }
  update(patch: Row): this {
    this.op = "update";
    this.patch = patch;
    return this;
  }
  delete(): this {
    this.op = "delete";
    return this;
  }
  eq(col: string, val: unknown): this {
    this.filters.push((r) => r[col] === val);
    return this;
  }
  in(col: string, vals: unknown[]): this {
    this.filters.push((r) => vals.includes(r[col]));
    return this;
  }
  is(col: string, val: unknown): this {
    this.filters.push((r) => (r[col] ?? null) === val);
    return this;
  }
  gte(col: string, val: string): this {
    this.filters.push((r) => r[col] != null && String(r[col]) >= val);
    return this;
  }
  lte(col: string, val: string): this {
    this.filters.push((r) => r[col] != null && String(r[col]) <= val);
    return this;
  }
  /** `col.gte.value` terms only; anything else throws rather than pass. */
  or(expression: string): this {
    const terms = expression.split(",").map((term) => {
      const match = /^(\w+)\.gte\.([\d-]+)$/.exec(term);
      if (!match) throw new Error(`fake PostgREST: .or(${expression})`);
      return { col: match[1], val: match[2] };
    });
    this.filters.push((r) =>
      terms.some((t) => r[t.col] != null && String(r[t.col]) >= t.val),
    );
    return this;
  }
  order(): this {
    return this;
  }
  limit(count: number): this {
    this.window = [0, count - 1];
    return this;
  }
  range(from: number, to: number): this {
    this.window = [from, to];
    return this;
  }
  single(): this {
    this.one = true;
    return this;
  }
  maybeSingle(): this {
    this.one = true;
    this.maybe = true;
    return this;
  }

  private get table(): Row[] {
    return this.fake.tables[this.name];
  }

  private matching(): Row[] {
    return this.table.filter((r) => this.filters.every((f) => f(r)));
  }

  private mirrorDeleted(ids: Set<unknown>): void {
    for (const meta of this.fake.tables.items_meta) {
      if (!ids.has(meta.id)) continue;
      for (const p of this.fake.tables.events_payload) {
        if (p.item_id === meta.id)
          p.is_deleted_cache = meta.is_deleted === true;
      }
    }
  }

  private run(): { data: unknown; error: unknown } {
    if (this.op === "select") return this.apply();
    const values = this.op === "update" ? this.patch : (this.values[0] ?? {});
    // An upsert is asked about as the insert it stands in for.
    const op = this.op === "upsert" ? "insert" : this.op;
    const refused = this.fake.failWrite.current?.(this.name, op, values);
    if (refused) return { data: null, error: refused };
    const result = this.apply();
    const lost =
      result.error === null
        ? this.fake.loseAnswer.current?.(this.name, op, values)
        : null;
    return lost ? { data: null, error: lost } : result;
  }

  private apply(): { data: unknown; error: unknown } {
    if (this.op === "upsert") {
      const key = this.conflictKey;
      const copies = this.values.map((v) => ({ ...v }));
      for (const c of copies) {
        const at = this.table.findIndex((r) => r[key] === c[key]);
        if (at >= 0) this.table[at] = c;
        else this.table.push(c);
      }
      const data = copies.map((c) => ({ ...c }));
      return this.one
        ? { data: data[0] ?? null, error: null }
        : { data, error: null };
    }
    if (this.op === "insert") {
      this.fake.beforeInsert.current?.(this.name);
      const copies = this.values.map((v) => ({ ...v }));
      if (this.name === "events_payload") {
        for (const c of copies) {
          const meta = this.fake.tables.items_meta.find(
            (m) => m.id === c.item_id,
          );
          c.is_deleted_cache = meta?.is_deleted === true;
        }
        const violation = endDateViolation(copies);
        if (violation) return { data: null, error: violation };
        if (pairTaken([...this.table, ...copies])) {
          return { data: null, error: PAIR_VIOLATION };
        }
      }
      this.table.push(...copies);
      const data = copies.map((c) => ({ ...c }));
      return { data: this.one ? (data[0] ?? null) : data, error: null };
    }
    if (this.op === "update") {
      const hit = this.matching();
      const before = hit.map((r) => ({ ...r }));
      for (const r of hit) Object.assign(r, this.patch);
      if (this.name === "items_meta" && "is_deleted" in this.patch) {
        this.mirrorDeleted(new Set(hit.map((r) => r.id)));
      }
      if (this.name === "events_payload") {
        const violation =
          endDateViolation(hit) ??
          (pairTaken(this.table) ? PAIR_VIOLATION : null);
        if (violation) {
          hit.forEach((r, i) => {
            for (const key of Object.keys(r)) delete r[key];
            Object.assign(r, before[i]);
          });
          return { data: null, error: violation };
        }
      }
      return { data: hit.map((r) => ({ ...r })), error: null };
    }
    if (this.op === "delete") {
      const hit = new Set(this.matching());
      if (this.name === "items_meta") {
        const gone = new Set([...hit].map((r) => r.id));
        const held = this.fake.tables.events_payload.some(
          (p) =>
            p.routine_item_id != null &&
            gone.has(p.routine_item_id) &&
            !gone.has(p.item_id),
        );
        if (held) return { data: null, error: ROUTINE_FK_VIOLATION };
      }
      const kept = this.table.filter((r) => !hit.has(r));
      this.table.length = 0;
      this.table.push(...kept);
      if (this.name === "items_meta") {
        const ids = new Set([...hit].map((r) => r.id));
        const payloads = this.fake.tables.events_payload.filter(
          (p) => !ids.has(p.item_id),
        );
        this.fake.tables.events_payload.length = 0;
        this.fake.tables.events_payload.push(...payloads);
      }
      return { data: [...hit].map((r) => ({ ...r })), error: null };
    }
    let rows = this.matching().map((r) => ({ ...r }));
    if (this.window) rows = rows.slice(this.window[0], this.window[1] + 1);
    if (this.maybe && rows.length === 0) return { data: null, error: null };
    if (this.one) {
      return rows.length === 1
        ? { data: rows[0], error: null }
        : {
            data: null,
            error: { message: `expected one row, got ${rows.length}` },
          };
    }
    return { data: rows, error: null };
  }

  then<A = { data: unknown; error: unknown }, B = never>(
    onfulfilled?:
      ((value: { data: unknown; error: unknown }) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onfulfilled, onrejected);
  }
}

export function makeFakePostgrest(userId = "user-1"): FakePostgrest {
  const fake: FakePostgrest = {
    client: null as unknown as SupabaseClient,
    tables: {
      items_meta: [],
      events_payload: [],
      routines_payload: [],
      wiki_tag_assignments: [],
      tasks_payload: [],
      goal_todo_links: [],
    },
    beforeInsert: { current: null },
    failWrite: { current: null },
    loseAnswer: { current: null },
  };
  fake.client = {
    from: (table: keyof FakeTables) => new Query(table, fake),
    auth: {
      getUser: async () => ({ data: { user: { id: userId } }, error: null }),
    },
  } as unknown as SupabaseClient;
  return fake;
}
