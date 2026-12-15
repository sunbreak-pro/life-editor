import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useDailiesUnifiedAPI } from "../src/hooks/useDailiesUnifiedAPI";
import {
  resetMaterialsSelection,
  setDailySelection,
} from "../src/state/materialsSelectionStore";
import { createBumpableSync } from "./helpers/bumpableSync";
import { stubDataService } from "./helpers/dataServiceStub";
import type { DailyNode } from "../src/types/daily";

/*
 * #3084 — a day whose save the server refused.
 *
 * `upsertDaily` writes the list before the server answers, and a refusal used
 * to leave the day there as if it were stored. The list (`dailies`) still
 * keeps the refused text, because it is the editor's only copy: putting the
 * server's row back would remount the editor on an empty or older body.
 * `storedDailies` is the list as the server holds it, for what the screen says
 * about a day. Pinned here:
 *
 *   - a refused day drops out of the stored rows, or shows the row the server
 *     already had (a day with stars only), and the written text stays;
 *   - only the newest write of a day counts, and a write that landed is never
 *     replaced by the row from before it;
 *   - a list read does not take the refused text away (a new day the server
 *     has no row for, an open day whose row moved elsewhere), and it moves the
 *     stored row forward to what the server now holds.
 */

const { sync, wrapper } = createBumpableSync();

const OPEN = "2026-12-12";
const OTHER = "2026-12-11";
const T0 = "2026-12-12T00:00:00.000Z";
const T1 = "2026-12-12T01:00:00.000Z";
const T2 = "2026-12-12T02:00:00.000Z";

const doc = (text: string) =>
  JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });

function light(date: string, updatedAt = T0): DailyNode {
  return {
    id: `daily-${date}`,
    date,
    content: "",
    bodyLoaded: false,
    headContent: doc(`head of ${date}`),
    createdAt: T0,
    updatedAt,
  };
}

function full(date: string, content: string, updatedAt = T0): DailyNode {
  return {
    id: `daily-${date}`,
    date,
    content,
    createdAt: T0,
    updatedAt,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The list rounds are served in order; the last one repeats. */
function makeDS(rounds: DailyNode[][], bodies: Record<string, string> = {}) {
  const listDailySummariesUnified = vi.fn(async () => {
    const round = rounds.length > 1 ? rounds.shift()! : rounds[0];
    return round.map((r) => ({ ...r }));
  });
  const getDailyByDateUnified = vi.fn(
    async (date: string): Promise<DailyNode | null> =>
      full(date, bodies[date] ?? doc(`body of ${date}`)),
  );
  const upsertDailyByDateUnified = vi.fn(
    async (date: string, content: string): Promise<DailyNode> =>
      full(date, content, T1),
  );
  const updateDailyUnified = vi.fn(
    async (id: string, patch: Partial<DailyNode>): Promise<DailyNode> => ({
      ...full(OPEN, ""),
      id,
      ...patch,
    }),
  );
  const ds = stubDataService({
    listDailySummariesUnified,
    fetchDailyBodiesUnified: async () => ({}),
    getDailyByDateUnified,
    upsertDailyByDateUnified,
    updateDailyUnified,
  });
  return {
    ds,
    listDailySummariesUnified,
    getDailyByDateUnified,
    upsertDailyByDateUnified,
  };
}

function mount(ds: ReturnType<typeof makeDS>["ds"]) {
  return renderHook(() => useDailiesUnifiedAPI({ dataService: ds }), {
    wrapper,
  });
}

type Hook = ReturnType<typeof mount>;
const listed = (hook: Hook, date: string) =>
  hook.result.current.dailies.find((d) => d.date === date);
const stored = (hook: Hook, date: string) =>
  hook.result.current.storedDailies.find((d) => d.date === date);

const refusal = () => Promise.reject(new Error("refused by the server"));

beforeEach(() => {
  setDailySelection(OPEN);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  resetMaterialsSelection();
  vi.restoreAllMocks();
});

describe("useDailiesUnifiedAPI — a refused save (#3084)", () => {
  it("keeps a new day's refused text in the list, and out of the stored rows", async () => {
    const server = makeDS([[]]);
    server.upsertDailyByDateUnified.mockImplementation(refusal);
    const hook = mount(server.ds);
    await act(async () => {});

    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("typed"));
    });

    expect(listed(hook, OPEN)?.content).toBe(doc("typed"));
    expect(hook.result.current.selectedDaily?.content).toBe(doc("typed"));
    expect(stored(hook, OPEN)).toBeUndefined();
  });

  it("shows the row the server already had for a day with stars only", async () => {
    const starsOnly = doc("気分: 4/5");
    const server = makeDS([[light(OPEN)]], { [OPEN]: starsOnly });
    const hook = mount(server.ds);
    await waitFor(() => expect(listed(hook, OPEN)?.bodyLoaded).toBe(true));
    server.upsertDailyByDateUnified.mockImplementation(refusal);

    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("typed"));
    });
    // The pin is written apart from the body: the list's value shows.
    await act(async () => {
      hook.result.current.togglePin(OPEN);
    });

    expect(listed(hook, OPEN)?.content).toBe(doc("typed"));
    expect(stored(hook, OPEN)).toMatchObject({
      content: starsOnly,
      updatedAt: T0,
      isPinned: true,
    });
  });

  it("takes the day as stored once a newer save lands", async () => {
    const server = makeDS([[]]);
    server.upsertDailyByDateUnified.mockImplementationOnce(refusal);
    const hook = mount(server.ds);
    await act(async () => {});

    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("one"));
    });
    expect(stored(hook, OPEN)).toBeUndefined();
    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("two"));
    });

    expect(stored(hook, OPEN)?.content).toBe(doc("two"));
  });

  // These two run on a day that exists: a new day's later writes wait for its
  // create (#2309), so they could not overtake one another.
  it("ignores an older save that fails after a newer one landed", async () => {
    const server = makeDS([[light(OPEN)]]);
    const hook = mount(server.ds);
    await waitFor(() => expect(listed(hook, OPEN)?.bodyLoaded).toBe(true));
    const older = deferred<DailyNode>();
    server.upsertDailyByDateUnified.mockImplementationOnce(() => older.promise);

    let first: Promise<DailyNode | null> | undefined;
    await act(async () => {
      first = hook.result.current.upsertDaily(OPEN, doc("one"));
      await hook.result.current.upsertDaily(OPEN, doc("two"));
    });
    await act(async () => {
      older.reject(new Error("refused by the server"));
      await first;
    });

    expect(stored(hook, OPEN)?.content).toBe(doc("two"));
  });

  it("shows an older save that landed after a newer one was refused", async () => {
    // The server holds the older text now: not the row from before both.
    const server = makeDS([[light(OPEN)]]);
    const hook = mount(server.ds);
    await waitFor(() => expect(listed(hook, OPEN)?.bodyLoaded).toBe(true));
    const older = deferred<DailyNode>();
    server.upsertDailyByDateUnified
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(refusal);

    let first: Promise<DailyNode | null> | undefined;
    await act(async () => {
      first = hook.result.current.upsertDaily(OPEN, doc("one"));
      await hook.result.current.upsertDaily(OPEN, doc("two"));
    });
    // The row from before both writes.
    expect(stored(hook, OPEN)?.content).toBe(doc(`body of ${OPEN}`));

    await act(async () => {
      older.resolve(full(OPEN, doc("one"), T1));
      await first;
    });

    expect(stored(hook, OPEN)?.content).toBe(doc("one"));
    expect(listed(hook, OPEN)?.content).toBe(doc("two"));
  });

  it("keeps a new day's refused text through a list read that has no row for it", async () => {
    const server = makeDS([[]]);
    server.upsertDailyByDateUnified.mockImplementation(refusal);
    const hook = mount(server.ds);
    await act(async () => {});
    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("typed"));
    });

    act(() => sync.bump("dailies"));
    await waitFor(() =>
      expect(server.listDailySummariesUnified).toHaveBeenCalledTimes(2),
    );
    await act(async () => {});

    expect(listed(hook, OPEN)?.content).toBe(doc("typed"));
    expect(listed(hook, OPEN)?.bodyLoaded).not.toBe(false);
    expect(stored(hook, OPEN)).toBeUndefined();
  });

  it("keeps the open day's refused text when its row moved elsewhere, and shows the moved row", async () => {
    const server = makeDS([[light(OPEN, T0)], [light(OPEN, T2)]]);
    const hook = mount(server.ds);
    await waitFor(() => expect(listed(hook, OPEN)?.bodyLoaded).toBe(true));
    server.upsertDailyByDateUnified.mockImplementation(refusal);
    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("typed"));
    });

    act(() => sync.bump("dailies"));
    await waitFor(() =>
      expect(server.listDailySummariesUnified).toHaveBeenCalledTimes(2),
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    // The server's body is not read over the refused text.
    expect(server.getDailyByDateUnified).toHaveBeenCalledTimes(1);
    expect(listed(hook, OPEN)?.content).toBe(doc("typed"));
    // The stored row is the one the server holds now, not the one before.
    expect(stored(hook, OPEN)).toMatchObject({
      updatedAt: T2,
      bodyLoaded: false,
      headContent: doc(`head of ${OPEN}`),
    });
  });

  it("keeps another day's refused text when its row moved", async () => {
    const server = makeDS([
      [light(OPEN), light(OTHER, T0)],
      [light(OPEN), light(OTHER, T2)],
    ]);
    const hook = mount(server.ds);
    await waitFor(() => expect(listed(hook, OPEN)?.bodyLoaded).toBe(true));
    server.upsertDailyByDateUnified.mockImplementation(refusal);
    await act(async () => {
      await hook.result.current.upsertDaily(OTHER, doc("typed"));
    });

    act(() => sync.bump("dailies"));
    await waitFor(() =>
      expect(server.listDailySummariesUnified).toHaveBeenCalledTimes(2),
    );
    await act(async () => {});

    expect(listed(hook, OTHER)).toMatchObject({
      content: doc("typed"),
      bodyLoaded: true,
    });
  });

  it("changes nothing for a day whose saves land", async () => {
    const server = makeDS([[light(OPEN), light(OTHER)]]);
    const hook = mount(server.ds);
    await waitFor(() => expect(listed(hook, OPEN)?.bodyLoaded).toBe(true));

    await act(async () => {
      await hook.result.current.upsertDaily(OPEN, doc("typed"));
    });

    expect(hook.result.current.storedDailies).toBe(hook.result.current.dailies);
  });
});
