import { describe, it, expect, vi, afterEach } from "vitest";

/*
 * #3011 — every request the shared client makes goes through the fetch that
 * counts failures in a row, or the band's request signal never hears of them.
 */

const createClient = vi.fn(() => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("getSupabaseClient", () => {
  it("builds the client on trackedFetch", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
    vi.resetModules();
    const { getSupabaseClient } = await import(
      "../src/services/supabaseClient"
    );
    const { trackedFetch } = await import("../src/state/connectionNotice");

    getSupabaseClient();
    expect(createClient).toHaveBeenCalledTimes(1);
    const options = (createClient.mock.calls[0] as unknown[])[2] as {
      global?: { fetch?: unknown };
    };
    expect(options.global?.fetch).toBe(trackedFetch);
  });
});
