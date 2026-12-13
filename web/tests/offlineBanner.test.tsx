import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook, screen, fireEvent } from "@testing-library/react";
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
 * #2335 — the band and the sidebar's sign-out prompt, as the user meets them.
 * The counts come from a stand-in for the outbox's store; the store itself is
 * covered in shared/tests/outbox.test.ts.
 *
 * #3011 — the connection half of the band waits 5 seconds; the counts do not.
 * The waiting is the real connectionNotice store on fake timers (its own rules
 * are in shared/tests/connectionNotice.test.tsx).
 */

const state = vi.hoisted(() => ({
  counts: { pending: 0, failed: 0 },
  readFailedOutboxCopy: vi.fn(),
  removeFailedOutboxEntries: vi.fn(),
}));

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) =>
        opts?.n === undefined ? key : `${key}|${String(opts.n)}`,
    }),
    getOutboxCounts: () => state.counts,
    subscribeOutbox: () => () => {},
    readFailedOutboxCopy: state.readFailedOutboxCopy,
    removeFailedOutboxEntries: state.removeFailedOutboxEntries,
  };
});

const setOnline = (value: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(value);

const writeText = vi.fn();

beforeEach(() => {
  resetConnectionNotice();
  setSessionUnreachable(false);
  state.counts = { pending: 0, failed: 0 };
  state.readFailedOutboxCopy.mockResolvedValue({
    text: "title a\n\ntitle b",
    opIds: ["op-a", "op-b"],
  });
  state.removeFailedOutboxEntries.mockReset();
  state.removeFailedOutboxEntries.mockResolvedValue(undefined);
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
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

const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe("OfflineBanner", () => {
  it("draws nothing online with an empty box", () => {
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

  it("says the waiting count at once, and offline after 5 seconds", () => {
    setOnline(false);
    vi.useFakeTimers();
    state.counts = { pending: 2, failed: 0 };
    render(<OfflineBanner />);
    expect(band()).toBe("offline.pending|2");

    wait(CONNECTION_NOTICE_DELAY_MS);
    expect(band()).toBe("offline.message offline.pending|2");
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

  it("keeps the count on screen after coming back online", () => {
    setOnline(true);
    state.counts = { pending: 1, failed: 0 };
    render(<OfflineBanner />);
    expect(screen.getByRole("status").textContent).toBe("offline.pending|1");
  });

  it("copies a failed Todo's text, and only then offers to remove it", async () => {
    setOnline(true);
    state.counts = { pending: 0, failed: 2 };
    render(<OfflineBanner />);
    expect(screen.queryByRole("button", { name: "offline.remove" })).toBeNull();

    await press("offline.copy");
    expect(writeText).toHaveBeenCalledWith("title a\n\ntitle b");

    await press("offline.remove");
    expect(state.removeFailedOutboxEntries).toHaveBeenCalledTimes(1);
    expect(state.removeFailedOutboxEntries).toHaveBeenCalledWith([
      "op-a",
      "op-b",
    ]);
  });

  it("asks for a new copy when another Todo is refused after the first", async () => {
    setOnline(true);
    state.counts = { pending: 0, failed: 2 };
    const { rerender } = render(<OfflineBanner />);
    await press("offline.copy");
    screen.getByRole("button", { name: "offline.remove" });

    state.counts = { pending: 0, failed: 3 };
    rerender(<OfflineBanner />);
    expect(screen.queryByRole("button", { name: "offline.remove" })).toBeNull();
    screen.getByRole("button", { name: "offline.copy" });
    expect(state.removeFailedOutboxEntries).not.toHaveBeenCalled();
  });

  it("does not claim a copy the clipboard refused, and holds Remove back", async () => {
    setOnline(true);
    state.counts = { pending: 0, failed: 2 };
    writeText.mockRejectedValue(new Error("denied"));
    render(<OfflineBanner />);
    await press("offline.copy");

    const text = screen.getByText(/title a/);
    const band = screen.getByRole("status").textContent ?? "";
    expect(band).toContain("offline.failedCopyManual|2");
    expect(band).not.toContain("offline.failedCopied");
    expect(screen.queryByRole("button", { name: "offline.remove" })).toBeNull();

    // The hand copy is the user acting: now it may go.
    fireEvent.copy(text);
    await press("offline.remove");
    expect(state.removeFailedOutboxEntries).toHaveBeenCalledWith([
      "op-a",
      "op-b",
    ]);
  });

  it("gives its button a 44px target on narrow widths", async () => {
    setOnline(true);
    state.counts = { pending: 0, failed: 1 };
    render(<OfflineBanner />);
    const copy = screen.getByRole("button", { name: "offline.copy" });
    expect(copy.className).toContain("max-md:min-h-11");
    expect(copy.className).toContain("max-md:min-w-11");
  });

  it("names what is kept and what is not, in both catalogs", () => {
    expect(en.offline.message).toContain("Todo");
    expect(en.offline.message).toContain("Daily");
    expect(en.offline.message).toContain("pinned notes");
    expect(ja.offline.message).toContain("Todo");
    expect(ja.offline.message).toContain("デイリー");
    expect(ja.offline.message).toContain("ピン留めしたノート");
    // #2337: other changes need a connection; they are not "never saved".
    expect(en.offline.message).not.toContain("not saved");
    expect(ja.offline.message).not.toContain("保存されません");
    // Daily and note entries wait in the same box, so the counts do not say "Todo".
    for (const key of [
      "pending",
      "failed",
      "failedCopyManual",
      "failedCopied",
    ] as const) {
      expect(en.offline[key]).not.toContain("Todo");
      expect(ja.offline[key]).not.toContain("Todo");
    }
    expect(en.nav.signOutPromptPending).not.toContain("Todo");
    expect(ja.nav.signOutPromptPending).not.toContain("Todo");
    expect(en.offline.dailyMerged).toContain("{{date}}");
    expect(ja.offline.dailyMerged).toContain("{{date}}");
    expect(Object.keys(ja.offline)).toEqual(Object.keys(en.offline));
    expect(en.nav.signOutPromptPending).toContain("{{n}}");
    expect(ja.nav.signOutPromptPending).toContain("{{n}}");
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

  it("is the plain question with nothing waiting", () => {
    expect(prompt()).toBe("nav.signOutPrompt");
  });

  it("says the count when Todos wait", () => {
    state.counts = { pending: 3, failed: 0 };
    expect(prompt()).toBe("nav.signOutPromptPending|3");
  });
});
