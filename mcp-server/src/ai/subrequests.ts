import { AsyncLocalStorage } from "node:async_hooks";

/*
 * Counts every outbound fetch made while one /app/ request is being handled.
 *
 * The Workers free plan allows 50 subrequests per invocation, and a chat turn
 * stacks Claude calls on top of the Supabase queries the read tools make. The
 * count is what tells us how close a real turn gets to that ceiling.
 *
 * supabase.ts is shared with the stdio server and is not touched for this.
 * supabase-js resolves `fetch` from the global scope at call time
 * (`(...args) => fetch(...args)`), so wrapping `globalThis.fetch` sees its
 * requests without any change there. The Anthropic client and the auth client
 * in this folder call through the same global, so nothing is counted twice.
 */

interface Counter {
  subrequests: number;
}

const storage = new AsyncLocalStorage<Counter>();

const COUNTED = Symbol.for("life-editor.countedFetch");

type MarkedFetch = typeof fetch & { [COUNTED]?: true };

/**
 * Wrap the current global fetch, unless it is already wrapped.
 *
 * Called at module load and again per request: if anything replaced
 * `globalThis.fetch` after load (a test stub, a polyfill), the next request
 * wraps the replacement instead of silently counting nothing.
 */
export function installFetchCounter(): void {
  const current = globalThis.fetch as MarkedFetch | undefined;
  if (current === undefined || current[COUNTED]) return;

  const counted: MarkedFetch = Object.assign(
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const counter = storage.getStore();
      if (counter) counter.subrequests += 1;
      return current(input, init);
    },
    { [COUNTED]: true as const },
  );
  globalThis.fetch = counted;
}

installFetchCounter();

/** Run `work` with a fresh counter, read inside it with currentSubrequests(). */
export function withSubrequestCounter<T>(work: () => Promise<T>): Promise<T> {
  installFetchCounter();
  return storage.run({ subrequests: 0 }, work);
}

/** The count so far for the request in progress (0 outside one). */
export function currentSubrequests(): number {
  return storage.getStore()?.subrequests ?? 0;
}

/**
 * A fetch that defers to whatever the global is at call time, so clients built
 * once still go through the counting wrapper.
 */
export const globalFetch: typeof fetch = (input, init) =>
  globalThis.fetch(input, init);
