import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { IDBFactory } from "fake-indexeddb";
import { useDomainLoad } from "../src/hooks/useDomainLoad";
import { useRoutinesAPI } from "../src/hooks/useRoutinesAPI";
import {
  SyncContext,
  type WebSyncContextValue,
} from "../src/context/SyncContextValue";
import { SYNC_DOMAINS } from "../src/context/syncDomains";
import { setSessionUnreachable } from "../src/state/connectivity";
import {
  clearDomainSnapshots,
  forgetDomainSnapshots,
  hydrateDomainSnapshots,
  writeDomainSnapshot,
} from "../src/state/domainSnapshotStore";
import { writePersistedSnapshots } from "../src/state/persistentCache";
import type { DataService } from "../src/services/DataService";
import type { RoutineNode } from "../src/types/routine";
import { createBumpableSync } from "./helpers/bumpableSync";
import { stubDataService } from "./helpers/dataServiceStub";

/*
 * #2951 — `confirmed` on the shared load effect, and `routinesConfirmed` on the
 * routine API that carries it to the occurrence generators.
 *
 * The routine list a boot replays can be a day old: another device may have
 * trashed a routine or ended it since. The generators used to write from that
 * replay. They now wait for `confirmed`, which only a read that landed in this
 * mount (or a skip on a snapshot this page read and Sync has not moved) sets.
 */

const USER = "user-2951";

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function routine(id: string, overrides: Partial<RoutineNode> = {}): RoutineNode {
  return {
    id,
    title: id,
    startTime: null,
    endTime: null,
    isArchived: false,
    isVisible: true,
    isDeleted: false,
    deletedAt: null,
    order: 0,
    frequencyType: "daily",
    frequencyDays: [],
    frequencyInterval: null,
    frequencyStartDate: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

function mountLoad(
  dataService: DataService,
  load: () => Promise<string[]>,
  wrapper?: ({ children }: { children: ReactNode }) => ReactNode,
  skipWhenFresh?: boolean,
) {
  const apply = vi.fn();
  const hook = renderHook(
    ({ ds }: { ds: DataService }) =>
      useDomainLoad<string[]>({
        domain: "test",
        dataService: ds,
        version: 0,
        load,
        apply,
        fallbackMessage: "failed",
        snapshotKey: "notes",
        ...(skipWhenFresh ? { skipWhenFresh: ["notes" as const] } : {}),
      }),
    { initialProps: { ds: dataService }, wrapper },
  );
  return { ...hook, apply };
}

beforeEach(async () => {
  await forgetDomainSnapshots(USER);
  globalThis.indexedDB = new IDBFactory();
  clearDomainSnapshots();
  setSessionUnreachable(false);
});

afterEach(() => {
  setSessionUnreachable(false);
  vi.restoreAllMocks();
});

describe("useDomainLoad confirmed (#2951)", () => {
  it("is false while only the snapshot is on screen, and true once the read lands", async () => {
    const ds = stubDataService();
    writeDomainSnapshot("notes", ds, undefined, ["replayed"]);
    const read = deferred<string[]>();
    const { result, apply } = mountLoad(ds, () => read.promise);

    expect(apply).toHaveBeenCalledWith(["replayed"]);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.confirmed).toBe(false);

    await act(async () => read.resolve(["read"]));
    expect(apply).toHaveBeenLastCalledWith(["read"]);
    expect(result.current.confirmed).toBe(true);
  });

  it("stays false after a failed read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const ds = stubDataService();
    writeDomainSnapshot("notes", ds, undefined, ["replayed"]);
    const { result } = mountLoad(ds, () => Promise.reject(new Error("down")));

    await waitFor(() => expect(result.current.error).toBe("down"));
    expect(result.current.confirmed).toBe(false);
  });

  it("stays false offline, where no read starts", async () => {
    setSessionUnreachable(true);
    const ds = stubDataService();
    writeDomainSnapshot("notes", ds, undefined, ["replayed"]);
    const load = vi.fn().mockResolvedValue(["read"]);
    const { result, apply } = mountLoad(ds, load);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(apply).toHaveBeenCalledWith(["replayed"]);
    expect(load).not.toHaveBeenCalled();
    expect(result.current.confirmed).toBe(false);
  });

  it("is true from the render that holds the replayed snapshot when the mount skips on a snapshot this page read", async () => {
    const value: WebSyncContextValue = {
      syncVersion: 0,
      domainVersions: Object.fromEntries(
        SYNC_DOMAINS.map((d) => [d, 0]),
      ) as WebSyncContextValue["domainVersions"],
      triggerSync: async () => {},
      epoch: 1,
      getRevision: () => 4,
    };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
    );
    const ds = stubDataService();
    const load = vi.fn().mockResolvedValue(["read"]);
    const first = mountLoad(ds, load, wrapper, true);
    await waitFor(() => expect(first.result.current.confirmed).toBe(true));
    first.unmount();

    const back = mountLoad(ds, load, wrapper, true);
    expect(back.result.current.confirmed).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("starts unconfirmed again for a swapped DataService", async () => {
    const ds = stubDataService();
    const next = deferred<string[]>();
    const load = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["first"])
      .mockImplementationOnce(() => next.promise);
    const { result, rerender } = mountLoad(ds, load);
    await waitFor(() => expect(result.current.confirmed).toBe(true));

    rerender({ ds: stubDataService() });
    expect(result.current.confirmed).toBe(false);
    await act(async () => next.resolve(["second"]));
    expect(result.current.confirmed).toBe(true);
  });
});

describe("useRoutinesAPI routinesConfirmed (#2951)", () => {
  const { wrapper } = createBumpableSync();

  it("holds the device snapshot unconfirmed until the refetch replaces it", async () => {
    // The previous session's list, stored on the device and loaded at boot.
    await writePersistedSnapshots(USER, [
      {
        key: "routines",
        anchor: undefined,
        data: [routine("routine-gone"), routine("routine-ended")],
      },
    ]);
    clearDomainSnapshots();
    await hydrateDomainSnapshots(USER);

    const read = deferred<RoutineNode[]>();
    const ds = stubDataService({ fetchAllRoutines: () => read.promise });
    const hook = renderHook(() => useRoutinesAPI({ dataService: ds }), {
      wrapper,
    });

    expect(hook.result.current.routines.map((r) => r.id)).toEqual([
      "routine-gone",
      "routine-ended",
    ]);
    expect(hook.result.current.routinesConfirmed).toBe(false);

    const end = "2026-12-02";
    await act(async () =>
      read.resolve([routine("routine-ended", { frequencyEndDate: end })]),
    );

    expect(hook.result.current.routinesConfirmed).toBe(true);
    expect(hook.result.current.routines).toEqual([
      routine("routine-ended", { frequencyEndDate: end }),
    ]);
  });

  it("stays unconfirmed on an offline boot", async () => {
    await writePersistedSnapshots(USER, [
      { key: "routines", anchor: undefined, data: [routine("routine-a")] },
    ]);
    clearDomainSnapshots();
    await hydrateDomainSnapshots(USER);
    setSessionUnreachable(true);

    const fetchAllRoutines = vi.fn().mockResolvedValue([routine("routine-a")]);
    const ds = stubDataService({ fetchAllRoutines });
    const hook = renderHook(() => useRoutinesAPI({ dataService: ds }), {
      wrapper,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(hook.result.current.routines.map((r) => r.id)).toEqual([
      "routine-a",
    ]);
    expect(fetchAllRoutines).not.toHaveBeenCalled();
    expect(hook.result.current.routinesConfirmed).toBe(false);
  });
});
