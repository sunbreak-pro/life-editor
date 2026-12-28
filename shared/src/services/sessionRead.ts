import type { Session } from "@supabase/supabase-js";
import { getSupabaseClient } from "./supabaseClient";

/*
 * What the session gate in `web/src/App.tsx` reads. From @supabase/auth-js
 * 2.105.4:
 *
 * - A stored session that still has more than 90 seconds to run comes back from
 *   `getSession()` with no request.
 * - An expiring one goes to `_refreshAccessToken`, which retries a failed fetch
 *   with backoff for up to 30 seconds. Startup does that once (`_initialize`)
 *   and `getSession()` once more, so the answer can take about 50 seconds.
 * - The answer is then `{ session: null, error: AuthRetryableFetchError }`, and
 *   `INITIAL_SESSION` fires with null. The session stays in storage: only an
 *   error that is NOT retryable removes it and fires SIGNED_OUT.
 *
 * So "null" has two meanings, and only the error tells them apart: the gate
 * asks again after the network's null, and treats only the other as signed out.
 */

/** How long the gate waits for `getSession()` before it stops showing Loading. */
export const SESSION_GATE_ONLINE_MS = 8_000;

export interface SessionRead {
  session: Session | null;
  /** The session could not be refreshed: the network, not the user, said no. */
  unreachable: boolean;
}

/** `getSession()` with its error kept. Never rejects. */
export async function readSession(): Promise<SessionRead> {
  try {
    const { data, error } = await getSupabaseClient().auth.getSession();
    if (data.session) return { session: data.session, unreachable: false };
    return {
      session: null,
      unreachable: error?.name === "AuthRetryableFetchError",
    };
  } catch {
    // A lock that timed out says nothing about the session either way.
    return { session: null, unreachable: true };
  }
}
