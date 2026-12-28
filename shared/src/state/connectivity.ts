/*
 * "Can this app reach the server right now?" (#2334), as one external store for
 * React and for the code outside it. The answer is the browser's
 * `navigator.onLine`.
 *
 * `online` and `offline` are the browser's own events, so a stale reading here
 * lasts no longer than the browser's. Without `navigator` (a non-browser run)
 * this says online, the state everything behaved in before.
 */

/** The browser's own reading. */
export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function isOffline(): boolean {
  return isBrowserOffline();
}

export function subscribeConnectivity(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}
