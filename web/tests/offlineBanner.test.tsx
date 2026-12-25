import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";
import { setSessionUnreachable } from "@life-editor/shared";
import {
  CONNECTION_NOTICE_DELAY_MS,
  REQUEST_FAILURE_TTL_MS,
  reportChannelStatus,
  resetConnectionNotice,
  trackedFetch,
} from "../../shared/src/state/connectionNotice";
import { OfflineBanner } from "../src/components/OfflineBanner";
import { useShellChrome } from "../src/hooks/useShellChrome";

/*
 * The connectivity band and the sidebar's sign-out prompt, as the user meets
 * them. #2762: nothing waits to be sent, so neither has a count.
 *
 * #3011 — the band waits 5 seconds. The waiting is the real connectionNotice
 * store on fake timers (its own rules are in
 * shared/tests/connectionNotice.test.tsx).
 */

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const setOnline = (value: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);

beforeEach(() => {
  resetConnectionNotice();
  setSessionUnreachable(false);
});
afterEach(() => {
  setSessionUnreachable(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

const band = (): string | null =>
  screen.queryByRole("status")?.textContent ?? null;

describe("OfflineBanner", () => {
  it("draws nothing online", () => {
    setOnline(true);
    const { container } = render(<OfflineBanner />);
    expect(container.innerHTML).toBe("");
  });

  it("follows the session gate while the browser says online, 5 seconds late", () => {
    setOnline(true);
    vi.useFakeTimers();
    render(<OfflineBanner />);
    expect(band()).toBeNull();

    act(() => setSessionUnreachable(true));
    wait(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(band()).toBeNull();
    wait(1);
    expect(band()).toBe("offline.message");

    // Back: gone at once, without waiting.
    act(() => setSessionUnreachable(false));
    expect(band()).toBeNull();
  });

  it("draws nothing for a cut that heals within 5 seconds", () => {
    setOnline(true);
    vi.useFakeTimers();
    render(<OfflineBanner />);

    act(() => setSessionUnreachable(true));
    wait(CONNECTION_NOTICE_DELAY_MS - 1);
    act(() => setSessionUnreachable(false));
    wait(CONNECTION_NOTICE_DELAY_MS * 3);
    expect(band()).toBeNull();
  });

  it("waits 5 seconds on a browser that starts offline", () => {
    setOnline(false);
    vi.useFakeTimers();
    render(<OfflineBanner />);
    wait(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(band()).toBeNull();
    wait(1);
    expect(band()).toBe("offline.message");
  });

  it("says unstable when the line is up and only Realtime stays down for 5 seconds", () => {
    setOnline(true);
    vi.useFakeTimers();
    render(<OfflineBanner />);

    act(() => {
      reportChannelStatus("SUBSCRIBED");
      reportChannelStatus("CHANNEL_ERROR");
    });
    wait(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(band()).toBeNull();
    wait(1);
    expect(band()).toBe("offline.unstable");

    act(() => reportChannelStatus("SUBSCRIBED"));
    expect(band()).toBeNull();
  });

  it("says unstable after two requests in a row fail to reach the server", async () => {
    setOnline(true);
    vi.useFakeTimers();
    render(<OfflineBanner />);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );

    await act(async () => {
      await expect(trackedFetch("https://x.test")).rejects.toThrow();
      await expect(trackedFetch("https://x.test")).rejects.toThrow();
    });
    wait(CONNECTION_NOTICE_DELAY_MS - 1);
    expect(band()).toBeNull();
    wait(1);
    expect(band()).toBe("offline.unstable");

    // Nothing more is sent: the signal lapses 30 seconds after the last failure.
    wait(REQUEST_FAILURE_TTL_MS - CONNECTION_NOTICE_DELAY_MS);
    expect(band()).toBeNull();
  });

  it("drops the unstable copy on the first request that gets through", async () => {
    setOnline(true);
    vi.useFakeTimers();
    render(<OfflineBanner />);
    const fetchStub = vi.fn(() =>
      Promise.reject(new TypeError("Failed to fetch")),
    );
    vi.stubGlobal("fetch", fetchStub);
    await act(async () => {
      await expect(trackedFetch("https://x.test")).rejects.toThrow();
      await expect(trackedFetch("https://x.test")).rejects.toThrow();
    });
    wait(CONNECTION_NOTICE_DELAY_MS);
    expect(band()).toBe("offline.unstable");

    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
    );
    await act(async () => {
      await trackedFetch("https://x.test");
    });
    expect(band()).toBeNull();
  });

  it("says only that the connection is gone, in both catalogs", () => {
    expect(en.offline.message).toBe("No connection.");
    expect(ja.offline.message).toBe("接続がありません。");
    expect(Object.keys(ja.offline)).toEqual(Object.keys(en.offline));
    // #3011: online saves are not held for later, so the unstable copy
    // promises no later send.
    expect(en.offline.unstable).not.toMatch(/sent|later/i);
    expect(ja.offline.unstable).not.toMatch(/送信|あとで/);
  });
});

describe("the sidebar's sign-out prompt", () => {
  const prompt = () =>
    renderHook(() => useShellChrome()).result.current.shellLabels
      .signOutPrompt;

  it("is the plain question", () => {
    expect(prompt()).toBe("nav.signOutPrompt");
  });
});
