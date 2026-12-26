import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import {
  CONNECTION_NOTICE_DELAY_MS,
  REQUEST_FAILURE_TTL_MS,
  createConnectionNoticeStore,
  createTrackedFetch,
  getConnectionNotice,
  resetConnectionNotice,
  subscribeConnectionNotice,
  trackedFetch,
  type ConnectionNoticeStore,
  type NoticeTimers,
} from "../src/state/connectionNotice";

/*
 * #3011 — the band speaks only after trouble has lasted 5 seconds.
 *
 * The store's own rules run on a hand-driven clock (the timers are an
 * argument). The module instance is then driven the way the app drives it:
 * the connectivity store, a fake Realtime channel under SyncProvider, and the
 * fetch the Supabase client is built with.
 */

/** A clock the test moves by hand. */
function manualTimers(): NoticeTimers & { advance(ms: number): void } {
  let now = 0;
  let nextId = 0;
  const pending = new Map<number, { at: number; run: () => void }>();
  return {
    setTimeout(run, ms) {
      nextId += 1;
      pending.set(nextId, { at: now + ms, run });
      return nextId;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, t]) => t.at <= until)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = until;
    },
  };
}

describe("createConnectionNoticeStore", () => {
  let clock: ReturnType<typeof manualTimers>;
  let store: ConnectionNoticeStore;
  beforeEach(() => {
    clock = manualTimers();
    store = createConnectionNoticeStore(clock);
  });

  it("says nothing until offline has lasted 5 seconds, then says offline", () => {
    store.setOffline(true);
    clock.advance(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(store.getSnapshot()).toBe("none");
    clock.advance(1);
    expect(store.getSnapshot()).toBe("offline");
  });

  it("never speaks for a cut shorter than 5 seconds", () => {
    const listener = vi.fn();
    store.subscribe(listener);
    store.setOffline(true);
    clock.advance(CONNECTION_NOTICE_DELAY_MS - 1);
    store.setOffline(false);
    clock.advance(CONNECTION_NOTICE_DELAY_MS * 3);
    expect(store.getSnapshot()).toBe("none");
    expect(listener).not.toHaveBeenCalled();
  });

  it("drops the notice at once when trouble ends, and waits again next time", () => {
    store.setOffline(true);
    clock.advance(CONNECTION_NOTICE_DELAY_MS);
    expect(store.getSnapshot()).toBe("offline");
    store.setOffline(false);
    expect(store.getSnapshot()).toBe("none");

    store.setOffline(true);
    clock.advance(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(store.getSnapshot()).toBe("none");
  });

  it("says unstable when only the channel is down after it had joined", () => {
    store.channelStatus("SUBSCRIBED");
    store.channelStatus("CHANNEL_ERROR");
    clock.advance(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(store.getSnapshot()).toBe("none");
    clock.advance(1);
    expect(store.getSnapshot()).toBe("unstable");

    store.channelStatus("SUBSCRIBED");
    expect(store.getSnapshot()).toBe("none");
  });

  it.each(["TIMED_OUT", "CLOSED"])("counts %s after a join as trouble", (s) => {
    store.channelStatus("SUBSCRIBED");
    store.channelStatus(s);
    clock.advance(CONNECTION_NOTICE_DELAY_MS);
    expect(store.getSnapshot()).toBe("unstable");
  });

  it("does not count the wait for the first join", () => {
    store.channelStatus("TIMED_OUT");
    store.channelStatus("CHANNEL_ERROR");
    clock.advance(CONNECTION_NOTICE_DELAY_MS * 2);
    expect(store.getSnapshot()).toBe("none");
  });

  it("does not count a channel the app removed itself", () => {
    store.channelStatus("SUBSCRIBED");
    store.channelStatus("CHANNEL_ERROR");
    store.channelStopped();
    clock.advance(CONNECTION_NOTICE_DELAY_MS * 2);
    expect(store.getSnapshot()).toBe("none");
  });

  it("keeps counting across a hand-over from offline to the channel", () => {
    store.channelStatus("SUBSCRIBED");
    store.setOffline(true);
    clock.advance(3_000);
    store.channelStatus("CLOSED");
    store.setOffline(false);
    clock.advance(CONNECTION_NOTICE_DELAY_MS - 3_000);
    expect(store.getSnapshot()).toBe("unstable");
  });

  it("switches the copy without waiting when offline ends but the channel is still down", () => {
    store.channelStatus("SUBSCRIBED");
    store.setOffline(true);
    store.channelStatus("CLOSED");
    clock.advance(CONNECTION_NOTICE_DELAY_MS);
    expect(store.getSnapshot()).toBe("offline");
    store.setOffline(false);
    expect(store.getSnapshot()).toBe("unstable");
  });

  describe("requests failing in a row", () => {
    it("takes two failures, then 5 seconds", () => {
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS * 2);
      expect(store.getSnapshot()).toBe("none");

      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS - 1);
      expect(store.getSnapshot()).toBe("none");
      clock.advance(1);
      expect(store.getSnapshot()).toBe("unstable");
    });

    it("needs the two in a row: a success between them starts over", () => {
      store.requestFailed();
      store.requestSucceeded();
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS * 2);
      expect(store.getSnapshot()).toBe("none");
    });

    it("clears on one success", () => {
      store.requestFailed();
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS);
      expect(store.getSnapshot()).toBe("unstable");
      store.requestSucceeded();
      expect(store.getSnapshot()).toBe("none");
    });

    it("clears on a channel join and on the browser's online", () => {
      store.requestFailed();
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS);
      store.channelStatus("SUBSCRIBED");
      expect(store.getSnapshot()).toBe("none");

      store.requestFailed();
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS);
      expect(store.getSnapshot()).toBe("unstable");
      store.browserOnline();
      expect(store.getSnapshot()).toBe("none");
    });

    it("lapses 30 seconds after the last failure when nothing else is sent", () => {
      store.requestFailed();
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS);
      expect(store.getSnapshot()).toBe("unstable");
      clock.advance(REQUEST_FAILURE_TTL_MS - CONNECTION_NOTICE_DELAY_MS - 1);
      expect(store.getSnapshot()).toBe("unstable");
      clock.advance(1);
      expect(store.getSnapshot()).toBe("none");

      // The streak went with it: one new failure is not two in a row.
      store.requestFailed();
      clock.advance(CONNECTION_NOTICE_DELAY_MS * 2);
      expect(store.getSnapshot()).toBe("none");
    });

    it("counts the 30 seconds from the latest failure", () => {
      store.requestFailed();
      store.requestFailed();
      clock.advance(20_000);
      store.requestFailed();
      clock.advance(20_000);
      expect(store.getSnapshot()).toBe("unstable");
    });

    it("leaves the offline notice up when the request signal lapses", () => {
      store.setOffline(true);
      store.requestFailed();
      store.requestFailed();
      clock.advance(REQUEST_FAILURE_TTL_MS);
      expect(store.getSnapshot()).toBe("offline");
    });
  });
});

describe("createTrackedFetch", () => {
  const target = () => ({ requestFailed: vi.fn(), requestSucceeded: vi.fn() });

  it("counts a thrown fetch as a failure and rethrows it", async () => {
    const t = target();
    const boom = new TypeError("Failed to fetch");
    const f = createTrackedFetch(t, () => () => Promise.reject(boom));
    await expect(f("https://x.test")).rejects.toBe(boom);
    expect(t.requestFailed).toHaveBeenCalledTimes(1);
    expect(t.requestSucceeded).not.toHaveBeenCalled();
  });

  it.each([500, 502, 503, 504])("counts a %i as a failure", async (status) => {
    const t = target();
    const f = createTrackedFetch(t, () => () =>
      Promise.resolve(new Response(null, { status })),
    );
    expect((await f("https://x.test")).status).toBe(status);
    expect(t.requestFailed).toHaveBeenCalledTimes(1);
  });

  it.each([200, 201, 204, 400, 401, 404, 409])(
    "counts a %i as reaching the server",
    async (status) => {
      const t = target();
      const f = createTrackedFetch(t, () => () =>
        Promise.resolve(new Response(null, { status })),
      );
      await f("https://x.test");
      expect(t.requestSucceeded).toHaveBeenCalledTimes(1);
      expect(t.requestFailed).not.toHaveBeenCalled();
    },
  );

  it("counts nothing for a request its caller aborted", async () => {
    const t = target();
    const abort = new DOMException("aborted", "AbortError");
    const f = createTrackedFetch(t, () => () => Promise.reject(abort));
    await expect(f("https://x.test")).rejects.toBe(abort);
    expect(t.requestFailed).not.toHaveBeenCalled();
    expect(t.requestSucceeded).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// The module instance, driven the way the app drives it
// ---------------------------------------------------------------------------

type StatusCallback = (status: string) => void;
let statusCallback: StatusCallback | null = null;

interface ChannelStub {
  on: () => ChannelStub;
  subscribe: (cb?: StatusCallback) => ChannelStub;
}
const channel: ChannelStub = {
  on: () => channel,
  subscribe: (cb) => {
    statusCallback = cb ?? null;
    return channel;
  },
};

vi.mock("../src/services/supabaseClient", () => ({
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
    realtime: { setAuth: () => {} },
    channel: () => channel,
    // realtime-js reports CLOSED to the callback when the channel is removed.
    removeChannel: async () => {
      statusCallback?.("CLOSED");
    },
  }),
}));

const { SyncProvider } = await import("../src/context/SyncContext");

/** The browser's reading, and the event the connectivity store listens for. */
function setBrowserOffline(offline: boolean, announce = true): void {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(!offline);
  if (announce) window.dispatchEvent(new Event(offline ? "offline" : "online"));
}

describe("the app's connection notice", () => {
  let stop: () => void = () => {};
  beforeEach(() => {
    resetConnectionNotice();
    statusCallback = null;
    stop = subscribeConnectionNotice(() => {});
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("follows the connectivity store, 5 seconds late", () => {
    vi.useFakeTimers();
    setBrowserOffline(true);
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(getConnectionNotice()).toBe("none");
    vi.advanceTimersByTime(1);
    expect(getConnectionNotice()).toBe("offline");
    setBrowserOffline(false);
    expect(getConnectionNotice()).toBe("none");
  });

  it("reads an offline start when the band starts listening", () => {
    stop();
    resetConnectionNotice();
    vi.useFakeTimers();
    setBrowserOffline(true, false);
    stop = subscribeConnectionNotice(() => {});
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS);
    expect(getConnectionNotice()).toBe("offline");
  });

  it("hears SyncProvider's channel drop, and not the CLOSED of its own cleanup", async () => {
    const view = render(<SyncProvider>{null}</SyncProvider>);
    await waitFor(() => expect(statusCallback).not.toBeNull());
    vi.useFakeTimers();

    act(() => {
      statusCallback?.("SUBSCRIBED");
      statusCallback?.("CHANNEL_ERROR");
    });
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS);
    expect(getConnectionNotice()).toBe("unstable");

    act(() => statusCallback?.("SUBSCRIBED"));
    expect(getConnectionNotice()).toBe("none");

    // Signing out unmounts the provider: its channel's CLOSED is no trouble.
    view.unmount();
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS * 2);
    expect(getConnectionNotice()).toBe("none");
  });

  it("forgets a drop that was still up when SyncProvider unmounted", async () => {
    const view = render(<SyncProvider>{null}</SyncProvider>);
    await waitFor(() => expect(statusCallback).not.toBeNull());
    vi.useFakeTimers();
    act(() => {
      statusCallback?.("SUBSCRIBED");
      statusCallback?.("TIMED_OUT");
    });
    view.unmount();
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS * 2);
    expect(getConnectionNotice()).toBe("none");
  });

  it("counts the Supabase client's requests through trackedFetch", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    await expect(trackedFetch("https://x.test")).rejects.toThrow();
    await expect(trackedFetch("https://x.test")).rejects.toThrow();
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS);
    expect(getConnectionNotice()).toBe("unstable");

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
    );
    await trackedFetch("https://x.test");
    expect(getConnectionNotice()).toBe("none");
  });

  it("clears the request signal on the browser's online event", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    await expect(trackedFetch("https://x.test")).rejects.toThrow();
    await expect(trackedFetch("https://x.test")).rejects.toThrow();
    vi.advanceTimersByTime(CONNECTION_NOTICE_DELAY_MS);
    expect(getConnectionNotice()).toBe("unstable");
    window.dispatchEvent(new Event("online"));
    expect(getConnectionNotice()).toBe("none");
  });
});
