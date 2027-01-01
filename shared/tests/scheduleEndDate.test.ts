// @vitest-environment node (#1079 — this suite touches no DOM)
import { beforeEach, describe, it, expect, vi } from "vitest";
import {
  SupabaseRoutinesService,
  SupabaseScheduleItemsService,
} from "../src/services/SupabaseDataService";
import { SupabaseItemConversionService } from "../src/services/SupabaseItemConversionService";
import { scheduleItemToRows } from "../src/services/scheduleItemMapper";
import { eventRestore } from "../src/utils/itemConversion";
import type { ScheduleItem } from "../src/types/schedule";
import {
  makeFakePostgrest,
  type FakePostgrest,
  type Row,
} from "./helpers/fakePostgrest";

/*
 * An event's last day through the services (#3181): what the reads by day hand
 * back, and what each write leaves in `events_payload.end_date`.
 *
 * Run on the in-memory PostgREST, which holds the 0049 CHECKs. That is the
 * point for the repeat writes: a link and an end date in two separate UPDATEs
 * would be refused by the real table, and here too.
 */

const USER = "user-1";
const NOW = "2026-10-01T00:00:00.000Z";

let fake: FakePostgrest;
let events: SupabaseScheduleItemsService;
let routines: SupabaseRoutinesService;
let conversion: SupabaseItemConversionService;

function item(id: string, over: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id,
    date: "2026-10-10",
    title: id,
    startTime: "18:00",
    endTime: "09:30",
    completed: false,
    completedAt: null,
    routineId: null,
    templateId: null,
    memo: null,
    noteId: null,
    content: null,
    isDeleted: false,
    isDismissed: false,
    isAllDay: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

function seed(...items: ScheduleItem[]): void {
  for (const i of items) {
    const { meta, payload } = scheduleItemToRows(i, USER);
    fake.tables.items_meta.push({ ...meta, created_at: NOW, updated_at: NOW });
    fake.tables.events_payload.push({ ...payload, is_deleted_cache: false });
  }
}

const row = (id: string): Row =>
  fake.tables.events_payload.find((r) => r.item_id === id) as Row;
const ids = (items: ScheduleItem[]) => items.map((i) => i.id).sort();

beforeEach(() => {
  fake = makeFakePostgrest(USER);
  events = new SupabaseScheduleItemsService(fake.client);
  routines = new SupabaseRoutinesService(fake.client);
  conversion = new SupabaseItemConversionService(fake.client);
});

describe("the reads by day return the events whose days overlap", () => {
  beforeEach(() =>
    seed(
      item("over", { date: "2026-10-05", endDate: "2026-10-25" }),
      item("into", { date: "2026-10-08", endDate: "2026-10-11" }),
      item("out-of", { date: "2026-10-14", endDate: "2026-10-20" }),
      item("inside", { date: "2026-10-12", endTime: "19:00" }),
      item("before", { date: "2026-10-01", endDate: "2026-10-09" }),
      item("after", { date: "2026-10-16", endDate: "2026-10-18" }),
      // Over at 0:00 on the 10th, so it is not shown on that day.
      item("midnight", {
        date: "2026-10-09",
        endDate: "2026-10-10",
        endTime: "00:00",
      }),
      item("dismissed", {
        date: "2026-10-09",
        endDate: "2026-10-12",
        isDismissed: true,
      }),
    ),
  );

  it("for a range", async () => {
    const found = await events.fetchScheduleItemsByDateRange(
      "2026-10-10",
      "2026-10-15",
    );
    expect(ids(found)).toEqual(["inside", "into", "out-of", "over"]);
    // Once each, as stored: cutting into days is for the screen.
    expect(found.find((i) => i.id === "over")).toMatchObject({
      date: "2026-10-05",
      endDate: "2026-10-25",
    });
  });

  it("for one day, with and without the dismissed ones", async () => {
    expect(ids(await events.fetchScheduleItemsByDate("2026-10-10"))).toEqual([
      "into",
      "over",
    ]);
    expect(ids(await events.fetchScheduleItemsByDateAll("2026-10-10"))).toEqual(
      ["dismissed", "into", "over"],
    );
  });

  it("refuses a day that is not a date rather than filter by it", async () => {
    await expect(
      events.fetchScheduleItemsByDate("2026-10-10,is_dismissed.eq.true"),
    ).rejects.toThrow(/not a YYYY-MM-DD date/);
  });
});

describe("create and update", () => {
  const create = (endDate?: string) =>
    events.createScheduleItem(
      "e-new",
      "2026-10-10",
      "Night bus",
      "22:00",
      "06:00",
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      endDate,
    );

  it("stores the last day with the INSERT", async () => {
    const created = await create("2026-10-11");
    expect(created.endDate).toBe("2026-10-11");
    expect(row("e-new").end_date).toBe("2026-10-11");
  });

  it("stores NULL for the first day, and for none", async () => {
    await create("2026-10-10");
    expect(row("e-new").end_date).toBeNull();
    fake.tables.events_payload.length = 0;
    await create();
    expect(row("e-new").end_date).toBeNull();
  });

  it("moves both ends in one UPDATE, past the old last day", async () => {
    seed(item("trip", { endDate: "2026-10-13" }));
    await events.updateScheduleItem("trip", {
      date: "2026-11-01",
      endDate: "2026-11-04",
    });
    expect(row("trip")).toMatchObject({
      start_at: "2026-11-01",
      end_date: "2026-11-04",
    });
  });

  it("clears it on a present undefined", async () => {
    seed(item("trip", { endDate: "2026-10-13" }));
    const updated = await events.updateScheduleItem("trip", {
      endDate: undefined,
    });
    expect(row("trip").end_date).toBeNull();
    expect("endDate" in updated).toBe(false);
  });
});

describe("turning an event into a repeat, and back", () => {
  const routineId = "routine-1";
  const convert = () =>
    routines.convertEventToRoutine("trip", routineId, {
      title: "Trip",
      startTime: "18:00",
      endTime: "09:30",
      frequencyType: "daily",
      sourceDate: "2026-10-10",
    });

  beforeEach(() => seed(item("trip", { endDate: "2026-10-13" })));

  it("takes the end date off as it links the row", async () => {
    await convert();
    expect(row("trip")).toMatchObject({
      routine_item_id: routineId,
      source_date: "2026-10-10",
      end_date: null,
    });
  });

  /*
   * The host says "this event is unchanged" on any failure, so it has to be.
   * The FK is what made it stick: a routine the seed still references cannot
   * be deleted, and both stayed.
   */
  it.each([
    ["an end date", "2026-10-13"],
    ["no end date", undefined],
  ])(
    "leaves an event with %s as it was when the link lands but its answer is lost",
    async (_name, endDate) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      await events.updateScheduleItem("trip", { endDate });
      const before = { ...row("trip") };
      fake.loseAnswer.current = (table, _op, values) =>
        table === "events_payload" && values.routine_item_id === routineId
          ? { message: "TypeError: Failed to fetch" }
          : null;

      await expect(convert()).rejects.toThrow(/attach: .*Failed to fetch/);

      expect(row("trip")).toEqual(before);
      expect(fake.tables.items_meta.map((m) => m.id)).toEqual(["trip"]);
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    },
  );

  it("leaves the event to the routine that has it when a second link is refused", async () => {
    await convert();
    const linked = { ...row("trip") };
    await expect(
      routines.convertEventToRoutine("trip", "routine-2", {
        title: "Trip",
        sourceDate: "2026-10-10",
      }),
    ).rejects.toThrow(/#407/);
    expect(row("trip")).toEqual(linked);
  });

  it("gives it back as the undo unlinks the row", async () => {
    await convert();
    const result = await routines.detachRoutine(routineId, "2026-10-01", {
      keepItemIds: ["trip"],
      restoreEndDate: { itemId: "trip", endDate: "2026-10-13" },
    });
    expect(result.endDateNotRestored).toBeUndefined();
    expect(row("trip")).toMatchObject({
      routine_item_id: null,
      source_date: null,
      end_date: "2026-10-13",
    });
  });

  it("gives it to that row alone", async () => {
    await convert();
    seed(item("other", { date: "2026-09-20" }));
    Object.assign(row("other"), {
      routine_item_id: routineId,
      source_date: "2026-09-20",
    });
    await routines.detachRoutine(routineId, "2026-10-01", {
      keepItemIds: ["trip"],
      restoreEndDate: { itemId: "trip", endDate: "2026-10-13" },
    });
    expect(row("other")).toMatchObject({
      routine_item_id: null,
      end_date: null,
    });
    expect(row("trip").end_date).toBe("2026-10-13");
  });

  it.each([
    ["moved to that day", "2026-10-13"],
    ["moved past that day", "2026-10-20"],
  ])("still unlinks a row %s, and says so", async (_name, date) => {
    await convert();
    await events.updateScheduleItem("trip", { date });
    const result = await routines.detachRoutine(routineId, "2026-10-01", {
      keepItemIds: ["trip"],
      restoreEndDate: { itemId: "trip", endDate: "2026-10-13" },
    });
    expect(result.endDateNotRestored).toBe(true);
    expect(row("trip")).toMatchObject({
      start_at: date,
      routine_item_id: null,
      end_date: null,
    });
  });

  it("says so too when the row is no longer the repeat's", async () => {
    await convert();
    const undo = () =>
      routines.detachRoutine(routineId, "2026-10-01", {
        keepItemIds: ["trip"],
        restoreEndDate: { itemId: "trip", endDate: "2026-10-13" },
      });
    await routines.detachRoutine(routineId, "2026-10-01", {
      keepItemIds: ["trip"],
    });
    expect((await undo()).endDateNotRestored).toBe(true);
  });

  it("links a detached row back though it has been given an end date since", async () => {
    await convert();
    const { detachedItems } = await routines.detachRoutine(
      routineId,
      "2026-10-01",
      { keepItemIds: ["trip"] },
    );
    await events.updateScheduleItem("trip", { endDate: "2026-10-12" });

    const result = await routines.reattachRoutineOccurrences(
      routineId,
      detachedItems,
    );

    expect(result.reattachedIds).toEqual(["trip"]);
    expect(row("trip")).toMatchObject({
      routine_item_id: routineId,
      end_date: null,
    });
  });
});

describe("turning an event into a Todo, and back", () => {
  it("drops the end date, and the undo's placement brings it back", async () => {
    const before = item("trip", { endDate: "2026-10-13" });
    seed(before);

    const todo = await conversion.convertEventToTodo("trip", { order: 0 });
    const local = (iso: string | undefined) => {
      const at = new Date(iso ?? "");
      return [at.getMonth() + 1, at.getDate(), at.getHours(), at.getMinutes()];
    };
    expect(local(todo.scheduledAt)).toEqual([10, 10, 18, 0]);
    expect(local(todo.scheduledEndAt)).toEqual([10, 10, 23, 59]);

    const back = await conversion.convertTodoToEvent(
      "trip",
      eventRestore(before).placement,
    );
    expect(back).toMatchObject({
      date: "2026-10-10",
      startTime: "18:00",
      endTime: "09:30",
      endDate: "2026-10-13",
    });
    expect(row("trip").end_date).toBe("2026-10-13");
  });
});
