import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import type { Session, SessionRead } from "@life-editor/shared";

/*
 * The session gate when the server cannot be reached. getSession() can hold its
 * answer for about 50 seconds and then say null with a retryable error
 * (services/sessionRead.ts). #2762: the app no longer opens on what is stored
 * on the device, so that null shows the sign-in screen, and the gate keeps
 * asking until an answer with a session opens the app.
 */

const h = vi.hoisted(() => ({
  read: null as ((r: SessionRead) => void) | null,
  reads: 0,
  listener: null as ((event: string, s: Session | null) => void) | null,
  forget: vi.fn(),
  hydrateLimits: [] as (number | undefined)[],
}));

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTranslation: () => ({ t: (key: string) => key }),
  readSession: () => {
    h.reads += 1;
    return new Promise<SessionRead>((resolve) => {
      h.read = resolve;
    });
  },
  onAuthStateChange: (cb: (event: string, s: Session | null) => void) => {
    h.listener = cb;
    return { unsubscribe: () => {} };
  },
  hydrateDomainSnapshots: async (_userId: string, limit?: number) => {
    h.hydrateLimits.push(limit);
  },
  forgetDomainSnapshots: async (userId: string) => h.forget(userId),
  UnsavedGuardProvider: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock("../src/MainScreen", () => ({
  MainScreen: ({ session }: { session: Session }) => (
    <div data-testid="main">{session.user.id}</div>
  ),
}));
vi.mock("../src/AuthScreen", () => ({
  AuthScreen: ({ recovery }: { recovery?: boolean }) => (
    <div data-testid={recovery ? "recovery" : "auth"} />
  ),
}));
vi.mock("../src/components/OfflineBanner", () => ({
  OfflineBanner: () => null,
}));
vi.mock("../src/components/AppUpdateBanner", () => ({
  AppUpdateBanner: () => null,
}));

const App = (await import("../src/App")).default;
const { SESSION_GATE_ONLINE_MS } = await vi.importActual<
  typeof import("@life-editor/shared")
>("@life-editor/shared");

const LIVE = { user: { id: "u1", email: "fresh" } } as unknown as Session;
const UNREACHABLE: SessionRead = { session: null, unreachable: true };
const NO_SESSION: SessionRead = { session: null, unreachable: false };
const MARK = "life-editor.pending-password-recovery";
const RETRY_MS = 30_000;

const setOnline = (online: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);

const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const answer = (read: SessionRead) =>
  act(async () => {
    h.read?.(read);
    await vi.advanceTimersByTimeAsync(0);
  });

describe("App — the session gate with no network", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.sessionStorage.clear();
    h.read = null;
    h.reads = 0;
    h.listener = null;
    h.forget.mockClear();
    h.hydrateLimits = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.location.hash = "";
  });

  it("shows the sign-in screen, not the app, when getSession hangs", async () => {
    setOnline(false);
    render(<App />);
    await flush();
    expect(screen.getByText("Loading…")).toBeTruthy();

    await flush(SESSION_GATE_ONLINE_MS);
    expect(screen.getByTestId("auth")).toBeTruthy();
    expect(screen.queryByTestId("main")).toBeNull();
  });

  it("shows the sign-in screen for the network's null, then opens on a later answer", async () => {
    setOnline(true);
    render(<App />);
    await answer(UNREACHABLE);
    expect(screen.getByTestId("auth")).toBeTruthy();

    await flush(RETRY_MS);
    expect(h.reads).toBe(2);
    await answer({ session: LIVE, unreachable: false });
    expect(screen.getByTestId("main").textContent).toBe("u1");
  });

  it("does not ask while the browser is offline, and asks when the line comes back", async () => {
    setOnline(false);
    render(<App />);
    await answer(UNREACHABLE);
    await flush(RETRY_MS);
    expect(h.reads).toBe(1);

    setOnline(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(h.reads).toBe(2);
    await answer({ session: LIVE, unreachable: false });
    expect(screen.getByTestId("main")).toBeTruthy();
  });

  it("opens when supabase-js refreshes by itself", async () => {
    setOnline(false);
    render(<App />);
    await flush(SESSION_GATE_ONLINE_MS);
    await act(async () => h.listener?.("TOKEN_REFRESHED", LIVE));
    expect(screen.getByTestId("main")).toBeTruthy();
  });

  it("is not signed out by INITIAL_SESSION null", async () => {
    setOnline(true);
    render(<App />);
    await answer({ session: LIVE, unreachable: false });
    await act(async () => h.listener?.("INITIAL_SESSION", null));
    expect(screen.getByTestId("main")).toBeTruthy();
    expect(h.forget).not.toHaveBeenCalled();
  });

  it("does not let an answer from before SIGNED_OUT bring the session back", async () => {
    setOnline(true);
    render(<App />);
    await act(async () => h.listener?.("SIGNED_OUT", null));
    await answer({ session: LIVE, unreachable: false });
    expect(screen.getByTestId("auth")).toBeTruthy();
    expect(screen.queryByTestId("main")).toBeNull();
  });

  it("loads the stored lists with the default time limit", async () => {
    setOnline(true);
    render(<App />);
    await answer({ session: LIVE, unreachable: false });
    expect(h.hydrateLimits).toEqual([undefined]);
  });

  describe("password recovery", () => {
    it("keeps the mark through the network's null, so the reset card follows the session", async () => {
      setOnline(true);
      window.sessionStorage.setItem(MARK, "1");
      render(<App />);
      await answer(UNREACHABLE);
      expect(screen.getByTestId("auth")).toBeTruthy();
      expect(window.sessionStorage.getItem(MARK)).toBe("1");

      await flush(RETRY_MS);
      await answer({ session: LIVE, unreachable: false });
      expect(screen.getByTestId("recovery")).toBeTruthy();
      expect(screen.queryByTestId("main")).toBeNull();
    });

    it("drops the mark after a clean no-session answer", async () => {
      setOnline(true);
      window.sessionStorage.setItem(MARK, "1");
      render(<App />);
      await answer(NO_SESSION);
      expect(screen.getByTestId("auth")).toBeTruthy();
      expect(window.sessionStorage.getItem(MARK)).toBeNull();
    });

    it("leaves the URL for supabase-js until it has answered", async () => {
      setOnline(true);
      window.location.hash = "#type=recovery&access_token=t";
      render(<App />);
      await flush(SESSION_GATE_ONLINE_MS);
      expect(window.location.hash).not.toBe("");

      await answer({ session: LIVE, unreachable: false });
      expect(window.location.hash).toBe("");
    });

    it("still takes the recovery event after the gate's time limit", async () => {
      setOnline(true);
      render(<App />);
      await flush(SESSION_GATE_ONLINE_MS);
      expect(screen.getByTestId("auth")).toBeTruthy();
      await act(async () => h.listener?.("PASSWORD_RECOVERY", LIVE));
      expect(screen.getByTestId("recovery")).toBeTruthy();
    });
  });
});
