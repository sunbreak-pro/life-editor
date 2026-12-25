import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { makeNote, makeTodo } from "./helpers/nodeFixtures";
import { stubDataService } from "./helpers/dataServiceStub";

/*
 * #2762: a failed write reaches the caller and nothing is kept on the device.
 * Offline and on a weak signal alike, `getDataService()` used to catch the
 * network's failure and park the write in a box on the device. These pin the
 * four write paths that did, through the factory the hosts use, with a signed-in
 * session so a box would have had an owner.
 */

const USER = "user-2762";

const failure = (): TypeError => new TypeError("Failed to fetch");
const inner = {
  createTodo: vi.fn(() => Promise.reject(failure())),
  syncTodoTree: vi.fn(() => Promise.reject(failure())),
  upsertDailyByDateUnified: vi.fn(() => Promise.reject(failure())),
  createNoteUnified: vi.fn(() => Promise.reject(failure())),
  saveNoteBodyUnified: vi.fn(() => Promise.reject(failure())),
};

vi.mock("../src/services/SupabaseDataService", () => ({
  createSupabaseDataService: () => stubDataService(inner),
}));
vi.mock("../src/services/supabaseClient", () => ({
  getSupabaseClient: () => ({
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: { user: { id: USER } } },
          error: null,
        }),
    },
  }),
}));

import { getDataService } from "../src/services/dataServiceFactory";
import { writeDomainSnapshot } from "../src/state/domainSnapshotStore";
import { cacheDbName } from "../src/state/persistentCache";

/** Databases on the device other than the list snapshots' own. */
async function deviceBoxes(): Promise<string[]> {
  return (await indexedDB.databases())
    .map((d) => d.name ?? "")
    .filter((name) => name !== cacheDbName(USER));
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a write that cannot reach the server (#2762)", () => {
  it("rejects a todo create and its batch instead of holding them", async () => {
    const ds = getDataService();
    const node = makeTodo({ id: "todo-new" });

    await expect(ds.createTodo(node)).rejects.toThrow("Failed to fetch");
    const sync = ds.syncTodoTree([node]);
    await expect(sync).rejects.toThrow("Failed to fetch");
    expect(await deviceBoxes()).toEqual([]);
  });

  it("rejects a daily save instead of holding it", async () => {
    const ds = getDataService();

    await expect(
      ds.upsertDailyByDateUnified("2026-12-25", "typed offline"),
    ).rejects.toThrow("Failed to fetch");
    expect(await deviceBoxes()).toEqual([]);
  });

  it("rejects a note create instead of holding it", async () => {
    const ds = getDataService();

    await expect(ds.createNoteUnified(makeNote("note-new"))).rejects.toThrow(
      "Failed to fetch",
    );
    expect(await deviceBoxes()).toEqual([]);
  });

  it("rejects a pinned note's body save instead of holding it", async () => {
    const ds = getDataService();
    const pinned = makeNote("note-pinned", { isPinned: true });
    // A pinned row in the list is what made a body save eligible for the box.
    writeDomainSnapshot("notes", ds, undefined, [pinned]);

    await expect(
      ds.saveNoteBodyUnified(pinned.id, "typed offline", pinned.updatedAt),
    ).rejects.toThrow("Failed to fetch");
    expect(await deviceBoxes()).toEqual([]);
  });
});
