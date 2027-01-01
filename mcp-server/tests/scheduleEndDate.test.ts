import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createWritableStub,
  type StubRow,
  type StubTables,
  type SupabaseStub,
} from "./supabaseStub.js";

let tables: StubTables = {};
let stub: SupabaseStub = createWritableStub(tables);
vi.mock("../src/supabase.js", () => ({
  getSupabase: async () => stub,
}));

// Dynamic on purpose: a static import would be hoisted above vi.mock and read
// the real supabase module before the stub exists.
const { callTool } = await import("../src/tools.js");
const { rejection } = await import("./rejection.js");

/*
 * Events that run over several days, through the tools (#3181).
 *
 * Every call goes through `callTool`, so the schema the caller reads is under
 * test along with the handler. The three rules of the 0049 CHECKs are asked of
 * the table after each write: the stub has no constraints, and a write the real
 * table would refuse must not pass here.
 */

const meta = (id: string): StubRow => ({
  id,
  role: "event",
  title: id,
  is_deleted: false,
  deleted_at: null,
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-09-01T00:00:00Z",
});

const event = (id: string, date: string, over: StubRow = {}): StubRow => ({
  item_id: id,
  start_at: date,
  end_date: null,
  start_time: "09:00",
  end_time: "10:00",
  is_all_day: false,
  done: false,
  completed_at: null,
  is_dismissed: false,
  memo: null,
  routine_item_id: null,
  source_date: null,
  ...over,
});

/** `beforeWrite`: what the app does between a tool's read and its write. */
function install(events: StubRow[], beforeWrite?: () => void): void {
  tables = {
    items_meta: events.map((e) => meta(e.item_id as string)),
    events_payload: events,
    tasks_payload: [],
  };
  stub = createWritableStub(tables, {
    beforeWrite: (write) => {
      if (write.table === "events_payload") beforeWrite?.();
    },
  });
}

interface ListedItem {
  id: string;
  date: string;
  endDate: string | null;
}

/** What the tool answered, read back out of the text the client gets. */
async function call<Result = ListedItem>(
  name: string,
  args: StubRow,
): Promise<Result> {
  const { content } = await callTool(name, args);
  return JSON.parse(content[0].text) as Result;
}

const row = (id: string): StubRow =>
  tables.events_payload.find((r) => r.item_id === id) as StubRow;

const listed = async (args: StubRow): Promise<string[]> => {
  const { scheduleItems } = await call<{ scheduleItems: ListedItem[] }>(
    "list_schedule",
    args,
  );
  return scheduleItems.map((i) => i.id);
};

function assertChecksHold(): void {
  for (const r of tables.events_payload) {
    const end = r.end_date as string | null;
    if (end === null) continue;
    expect(end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.start_at).not.toBeNull();
    expect(end > (r.start_at as string)).toBe(true);
    expect(r.routine_item_id).toBeNull();
  }
}

beforeEach(() => install([]));

describe("create_schedule_item with end_date", () => {
  const overnight = {
    date: "2026-09-10",
    title: "night bus",
    start_time: "22:00",
    end_time: "06:00",
  };

  it("stores the last day and returns it", async () => {
    const created = await call("create_schedule_item", {
      ...overnight,
      end_date: "2026-09-11",
    });

    expect(created).toMatchObject({
      date: "2026-09-10",
      endDate: "2026-09-11",
      startTime: "22:00",
      endTime: "06:00",
    });
    expect(row(created.id).end_date).toBe("2026-09-11");
    assertChecksHold();
  });

  it.each([
    ["the same day", "2026-09-10"],
    ["null", null],
    ["nothing", undefined],
  ])("stores NULL for %s: a one-day event", async (_name, endDate) => {
    const created = await call("create_schedule_item", {
      ...overnight,
      end_time: "23:00",
      ...(endDate === undefined ? {} : { end_date: endDate }),
    });

    expect(created.endDate).toBeNull();
    expect(row(created.id).end_date).toBeNull();
  });

  it.each([
    ["before the first day", "2026-09-09", /before the event's date/],
    ["in another format", "2026/09/11", /Invalid date/],
  ])("refuses a last day %s and writes nothing", async (_name, end, text) => {
    const error = await rejection(
      callTool("create_schedule_item", { ...overnight, end_date: end }),
    );

    expect(error.message).toMatch(text);
    expect(stub.writes()).toEqual([]);
  });
});

describe("update_schedule_item on an event that runs over several days", () => {
  const trip = () => event("si-trip", "2026-09-10", { end_date: "2026-09-14" });

  it.each([
    ["later", "2026-09-20", "2026-09-24"],
    ["earlier", "2026-08-30", "2026-09-03"],
    ["over a year's end", "2026-12-30", "2027-01-03"],
  ])("keeps its length when only date moves it %s", async (_n, date, end) => {
    install([trip()]);

    const moved = await call("update_schedule_item", {
      id: "si-trip",
      date,
    });

    expect(moved).toMatchObject({ date, endDate: end });
    // One UPDATE: the table's CHECK sees the two columns together.
    const patches = stub
      .writes()
      .filter((w) => w.table === "events_payload")
      .map((w) => w.values);
    expect(patches).toEqual([{ start_at: date, end_date: end }]);
    assertChecksHold();
  });

  // The calendar shows no last day for an end at 0:00; all-day shows them all.
  it.each([
    ["the last day shown", { end_date: "2026-09-14" }, {}, "2026-09-13"],
    ["one day", { end_date: "2026-09-11" }, {}, null],
    [
      "as many days, moved with date",
      { end_date: "2026-09-14" },
      { date: "2026-09-20" },
      "2026-09-23",
    ],
    [
      "the last day it is given",
      { end_date: "2026-09-14" },
      { end_date: "2026-09-14" },
      "2026-09-14",
    ],
    [
      "its last day when it ends in the day",
      { end_date: "2026-09-14", end_time: "06:00" },
      {},
      "2026-09-14",
    ],
    [
      "its last day when it is all-day already",
      { end_date: "2026-09-14", is_all_day: true },
      {},
      "2026-09-14",
    ],
  ])("turned all-day, runs to %s", async (_name, over, args, end) => {
    install([
      event("si-1", "2026-09-10", {
        start_time: "22:00",
        end_time: "00:00",
        ...over,
      }),
    ]);

    const updated = await call("update_schedule_item", {
      id: "si-1",
      is_all_day: true,
      ...args,
    });

    expect(updated.endDate).toBe(end);
    expect(row("si-1").end_date).toBe(end);
    assertChecksHold();
  });

  describe("given its times back", () => {
    const night = { start_time: "22:00", end_time: "00:00" };
    const allDay = (over: Record<string, unknown> = {}) =>
      event("si-1", "2026-09-10", { is_all_day: true, ...night, ...over });

    it("ends where it did before it was all-day", async () => {
      install([
        event("si-1", "2026-09-10", { ...night, end_date: "2026-09-13" }),
      ]);

      await callTool("update_schedule_item", { id: "si-1", is_all_day: true });
      expect(row("si-1")).toMatchObject({
        end_date: "2026-09-12",
        end_time: null,
      });

      await callTool("update_schedule_item", {
        id: "si-1",
        is_all_day: false,
        ...night,
      });
      expect(row("si-1")).toMatchObject({ ...night, end_date: "2026-09-13" });
      assertChecksHold();
    });

    // The app keeps the times of an all-day event, so none have to be given.
    it.each([
      [
        "at 0:00 after the last day",
        { end_date: "2026-09-12" },
        {},
        "2026-09-13",
      ],
      ["at 0:00 after its one day", {}, {}, "2026-09-11"],
      [
        "as many days on, moved with date",
        { end_date: "2026-09-12" },
        { date: "2026-09-20" },
        "2026-09-23",
      ],
      [
        "on the end_date it is given",
        { end_date: "2026-09-12" },
        { end_date: "2026-09-12" },
        "2026-09-12",
      ],
      [
        "on the last day for the end_time it is given",
        { end_date: "2026-09-12" },
        { end_time: "09:00" },
        "2026-09-12",
      ],
      [
        "on its one day when it never had times",
        { start_time: "00:00" },
        {},
        null,
      ],
      [
        "on its one day as an occurrence of a repeat",
        { routine_item_id: "routine-1", source_date: "2026-09-10" },
        {},
        null,
      ],
    ])("ends %s", async (_name, over, args, end) => {
      install([allDay(over)]);

      const updated = await call("update_schedule_item", {
        id: "si-1",
        is_all_day: false,
        ...args,
      });

      expect(updated.endDate).toBe(end);
      expect(row("si-1").end_date).toBe(end);
      assertChecksHold();
    });

    it("keeps its end date when it had its times all along", async () => {
      install([allDay({ is_all_day: false, end_date: "2026-09-13" })]);

      await callTool("update_schedule_item", { id: "si-1", is_all_day: false });

      expect(row("si-1").end_date).toBe("2026-09-13");
    });
  });

  it("leaves end_date out of a patch that moves nothing", async () => {
    install([trip()]);

    await callTool("update_schedule_item", { id: "si-trip", title: "出張" });

    expect(row("si-trip").end_date).toBe("2026-09-14");
  });

  it("takes date and end_date together as they are given", async () => {
    install([trip()]);

    await callTool("update_schedule_item", {
      id: "si-trip",
      date: "2026-09-20",
      end_date: "2026-09-21",
    });

    expect(row("si-trip")).toMatchObject({
      start_at: "2026-09-20",
      end_date: "2026-09-21",
    });
  });

  it("gives a one-day event a last day", async () => {
    install([event("si-1", "2026-09-10")]);

    await callTool("update_schedule_item", {
      id: "si-1",
      end_date: "2026-09-12",
    });

    expect(row("si-1").end_date).toBe("2026-09-12");
    assertChecksHold();
  });

  it.each([
    ["null", null],
    ["its own first day", "2026-09-10"],
  ])("makes it a one-day event on %s", async (_name, endDate) => {
    install([trip()]);

    const updated = await call("update_schedule_item", {
      id: "si-trip",
      end_date: endDate,
    });

    expect(updated).toMatchObject({ date: "2026-09-10", endDate: null });
    expect(row("si-trip").end_date).toBeNull();
  });

  it("refuses a last day before the first and writes nothing", async () => {
    install([trip()]);

    const error = await rejection(
      callTool("update_schedule_item", {
        id: "si-trip",
        end_date: "2026-09-09",
      }),
    );

    expect(error.message).toMatch(/before the event's date 2026-09-10/);
    expect(stub.writes()).toEqual([]);
  });

  it("refuses an occurrence of a repeating event and writes nothing", async () => {
    install([
      event("si-occurrence", "2026-09-10", {
        routine_item_id: "routine-1",
        source_date: "2026-09-10",
      }),
    ]);

    const error = await rejection(
      callTool("update_schedule_item", {
        id: "si-occurrence",
        title: "renamed",
        end_date: "2026-09-12",
      }),
    );

    expect(error.message).toMatch(/one occurrence of a repeating event/);
    expect(stub.writes()).toEqual([]);
    expect(row("si-occurrence").end_date).toBeNull();
  });

  it("still moves an occurrence by date alone", async () => {
    install([
      event("si-occurrence", "2026-09-10", {
        routine_item_id: "routine-1",
        source_date: "2026-09-10",
      }),
    ]);

    await callTool("update_schedule_item", {
      id: "si-occurrence",
      date: "2026-09-11",
    });

    expect(row("si-occurrence")).toMatchObject({
      start_at: "2026-09-11",
      end_date: null,
    });
  });
});

describe("update_schedule_item while the app changes the same event", () => {
  /** The app sets these, one per write the tool attempts. */
  const appSets =
    (id: string, ...ends: string[]) =>
    () => {
      const end = ends.shift();
      if (end !== undefined) row(id).end_date = end;
    };

  it.each([
    ["moved", "2026-09-14", "2026-09-16", "2026-09-26"],
    ["given to an event that had none", null, "2026-09-12", "2026-09-22"],
  ])(
    "moves the last day it was %s, not the one it read",
    async (_n, read, set, end) => {
      install(
        [event("si-1", "2026-09-10", { end_date: read })],
        appSets("si-1", set),
      );

      const moved = await call("update_schedule_item", {
        id: "si-1",
        date: "2026-09-20",
      });

      expect(moved).toMatchObject({ date: "2026-09-20", endDate: end });
      expect(row("si-1")).toMatchObject({
        start_at: "2026-09-20",
        end_date: end,
      });
      assertChecksHold();
    },
  );

  it("gives up when the days change again, and writes nothing", async () => {
    install(
      [event("si-1", "2026-09-10", { end_date: "2026-09-14" })],
      appSets("si-1", "2026-09-15", "2026-09-16"),
    );

    const error = await rejection(
      callTool("update_schedule_item", {
        id: "si-1",
        title: "renamed",
        date: "2026-09-20",
      }),
    );

    expect(error.message).toMatch(
      /changed somewhere else.*Nothing was written/,
    );
    expect(row("si-1")).toMatchObject({
      start_at: "2026-09-10",
      end_date: "2026-09-16",
    });
    expect(tables.items_meta).toEqual([meta("si-1")]);
  });

  it("does not ask about the days for a patch that leaves them alone", async () => {
    install(
      [event("si-1", "2026-09-10", { end_date: "2026-09-14" })],
      appSets("si-1", "2026-09-15", "2026-09-16"),
    );

    await callTool("update_schedule_item", { id: "si-1", memo: "passport" });

    expect(row("si-1")).toMatchObject({
      memo: "passport",
      end_date: "2026-09-15",
    });
  });
});

describe("list_schedule returns the events whose days overlap", () => {
  beforeEach(() =>
    install([
      event("before", "2026-09-01", { end_date: "2026-09-09" }),
      event("into", "2026-09-08", { end_date: "2026-09-11" }),
      event("over", "2026-09-05", { end_date: "2026-09-25" }),
      event("inside", "2026-09-12"),
      event("out-of", "2026-09-14", { end_date: "2026-09-20" }),
      event("after", "2026-09-16", { end_date: "2026-09-18" }),
      event("one-day-before", "2026-09-09"),
      // Over at 0:00 on the 10th.
      event("midnight", "2026-09-09", {
        end_date: "2026-09-10",
        start_time: "20:00",
        end_time: "00:00",
      }),
      event("dismissed", "2026-09-12", {
        end_date: "2026-09-13",
        is_dismissed: true,
      }),
    ]),
  );

  it("for a range", async () => {
    const ids = await listed({
      start_date: "2026-09-10",
      end_date: "2026-09-15",
    });
    expect(ids.sort()).toEqual(["inside", "into", "out-of", "over"]);
  });

  it("for one day", async () => {
    expect((await listed({ date: "2026-09-10" })).sort()).toEqual([
      "into",
      "over",
    ]);
    expect((await listed({ date: "2026-09-09" })).sort()).toEqual([
      "before",
      "into",
      "midnight",
      "one-day-before",
      "over",
    ]);
  });

  it("once each, with the days they really start and end on", async () => {
    const { scheduleItems } = await call<{
      scheduleItems: ListedItem[];
    }>("list_schedule", {
      start_date: "2026-09-10",
      end_date: "2026-09-15",
    });

    expect(scheduleItems.find((i) => i.id === "over")).toMatchObject({
      date: "2026-09-05",
      endDate: "2026-09-25",
    });
    expect(scheduleItems.find((i) => i.id === "inside")).toMatchObject({
      date: "2026-09-12",
      endDate: null,
    });
  });
});
