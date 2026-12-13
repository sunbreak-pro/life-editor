import { isOffline, subscribeConnectivity } from "./connectivity";

/*
 * When the connectivity band tells the user about trouble (#3011).
 *
 * `isOffline()` answers "may this app reach the server right now?" and has to
 * flip at once: the domain loads, the send-later box and the notes list act on
 * it. The band asks something else — "is this worth interrupting the user
 * for?" — and a cut that heals within a few seconds is not. So the band reads
 * this store, which raises its notice only after trouble has lasted
 * `CONNECTION_NOTICE_DELAY_MS`, and drops it the moment trouble ends.
 *
 * Three signals count as trouble:
 *   - offline, as `isOffline()` says;
 *   - the Realtime channel down after it had joined. The first join is not
 *     trouble, and neither is the CLOSED of a channel this app removed;
 *   - requests failing in a row (`REQUEST_FAILURE_STREAK`) without reaching
 *     the server. One success clears it, as do a re-join and the browser's
 *     `online`. With no request going out nothing would clear it, so it also
 *     lapses `REQUEST_FAILURE_TTL_MS` after the last failure; a line that is
 *     really down keeps one of the other two signals up meanwhile.
 *
 * The signals may hand over to each other (offline, then only the channel
 * still down): while at least one is up, the delay is not started again.
 *
 * The store takes its timers as an argument so a test can run it on a fake
 * clock; the module-level instance below is the one the app uses.
 */

export const CONNECTION_NOTICE_DELAY_MS = 5_000;
export const REQUEST_FAILURE_STREAK = 2;
export const REQUEST_FAILURE_TTL_MS = 30_000;

/** What the band says: nothing, the offline copy, or the unstable copy. */
export type ConnectionNotice = "none" | "offline" | "unstable";

export interface NoticeTimers {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface ConnectionNoticeStore {
  getSnapshot(): ConnectionNotice;
  subscribe(listener: () => void): () => void;
  setOffline(offline: boolean): void;
  /** The Realtime `subscribe` callback's status, passed straight through. */
  channelStatus(status: string): void;
  /** The app removed its channel itself (sign-out, unmount). */
  channelStopped(): void;
  requestFailed(): void;
  requestSucceeded(): void;
  /** The window's `online` event. */
  browserOnline(): void;
  dispose(): void;
}

// Read at call time, not import time, so fake timers installed later apply.
const globalTimers: NoticeTimers = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createConnectionNoticeStore(
  timers: NoticeTimers = globalTimers,
): ConnectionNoticeStore {
  let offline = false;
  let channelJoined = false;
  let channelDown = false;
  let failureStreak = 0;
  let requestsFailing = false;
  let failureLapse: unknown = null;
  let delay: unknown = null;
  let raised = false;
  let snapshot: ConnectionNotice = "none";
  const listeners = new Set<() => void>();

  const update = (): void => {
    const trouble = offline || channelDown || requestsFailing;
    if (!trouble) {
      if (delay !== null) timers.clearTimeout(delay);
      delay = null;
      raised = false;
    } else if (!raised && delay === null) {
      delay = timers.setTimeout(() => {
        delay = null;
        raised = true;
        update();
      }, CONNECTION_NOTICE_DELAY_MS);
    }
    const next: ConnectionNotice = !raised
      ? "none"
      : offline
        ? "offline"
        : "unstable";
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  const clearFailures = (): void => {
    if (failureLapse !== null) timers.clearTimeout(failureLapse);
    failureLapse = null;
    failureStreak = 0;
    requestsFailing = false;
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOffline(next) {
      offline = next;
      update();
    },
    channelStatus(status) {
      if (status === "SUBSCRIBED") {
        channelJoined = true;
        channelDown = false;
        clearFailures();
      } else if (channelJoined) {
        channelDown = true;
      }
      update();
    },
    channelStopped() {
      channelJoined = false;
      channelDown = false;
      update();
    },
    requestFailed() {
      failureStreak += 1;
      if (failureStreak >= REQUEST_FAILURE_STREAK) requestsFailing = true;
      if (failureLapse !== null) timers.clearTimeout(failureLapse);
      failureLapse = timers.setTimeout(() => {
        failureLapse = null;
        clearFailures();
        update();
      }, REQUEST_FAILURE_TTL_MS);
      update();
    },
    requestSucceeded() {
      if (failureStreak === 0) return;
      clearFailures();
      update();
    },
    browserOnline() {
      clearFailures();
      update();
    },
    dispose() {
      if (delay !== null) timers.clearTimeout(delay);
      if (failureLapse !== null) timers.clearTimeout(failureLapse);
      delay = null;
      failureLapse = null;
      listeners.clear();
    },
  };
}

/*
 * The app's instance. The offline signal is read from the connectivity store
 * only while someone listens (the band is mounted for the app's whole life),
 * so importing this module adds no window listeners.
 */
let store = createConnectionNoticeStore();
let stopWatching: (() => void) | null = null;
let listenerCount = 0;
let generation = 0;

function syncOffline(): void {
  store.setOffline(isOffline());
}

function onBrowserOnline(): void {
  store.browserOnline();
}

export function getConnectionNotice(): ConnectionNotice {
  return store.getSnapshot();
}

export function subscribeConnectionNotice(listener: () => void): () => void {
  const unsubscribe = store.subscribe(listener);
  listenerCount += 1;
  if (stopWatching === null) {
    const stopConnectivity = subscribeConnectivity(syncOffline);
    if (typeof window !== "undefined") {
      window.addEventListener("online", onBrowserOnline);
    }
    stopWatching = () => {
      stopConnectivity();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onBrowserOnline);
      }
    };
    syncOffline();
  }
  // A listener from before a reset must not count against the new instance.
  const startedIn = generation;
  let active = true;
  return () => {
    if (!active || startedIn !== generation) return;
    active = false;
    unsubscribe();
    listenerCount -= 1;
    if (listenerCount === 0 && stopWatching !== null) {
      stopWatching();
      stopWatching = null;
    }
  };
}

export function reportChannelStatus(status: string): void {
  store.channelStatus(status);
}

export function reportChannelStopped(): void {
  store.channelStopped();
}

function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * A `fetch` for supabase-js that reports to `target` whether each request
 * reached the server. A thrown fetch (no network, DNS, CORS on a dead proxy)
 * and a 5xx count as failures: the send-later box treats 5xx as "not now"
 * too (`classifySendFailure`). Any other answer, 4xx included, proves the
 * server was reached. A request its caller aborted proves nothing either way.
 */
export function createTrackedFetch(
  target: Pick<ConnectionNoticeStore, "requestFailed" | "requestSucceeded">,
  base: () => typeof fetch = () => globalThis.fetch,
): typeof fetch {
  return async (input, init) => {
    let response: Response;
    try {
      response = await base()(input, init);
    } catch (error) {
      if (!isAbort(error)) target.requestFailed();
      throw error;
    }
    if (response.status >= 500) target.requestFailed();
    else target.requestSucceeded();
    return response;
  };
}

/** The fetch the shared Supabase client sends every request through. */
export const trackedFetch: typeof fetch = createTrackedFetch({
  requestFailed: () => store.requestFailed(),
  requestSucceeded: () => store.requestSucceeded(),
});

/** Test isolation: the instance is module-level and outlives a suite. */
export function resetConnectionNotice(): void {
  if (stopWatching !== null) stopWatching();
  stopWatching = null;
  listenerCount = 0;
  generation += 1;
  store.dispose();
  store = createConnectionNoticeStore();
}
