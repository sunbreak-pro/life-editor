import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import type { Session, SessionRead } from "@life-editor/shared";
import {
  CONNECTION_NOTICE_DELAY_MS,
  reportChannelStatus,
  resetConnectionNotice,
} from "../../shared/src/state/connectionNotice";

/*
 * #3238 — which box clears the iOS status bar. With no banner it is the body
 * (AppShell / AuthScreen pad themselves); with one it is the banner box, and
 * the body's inset drops to 0 so the strip is not reserved twice.
 *
 * jsdom resolves neither env() nor Tailwind's classes, so where the banner
 * lands is a real-device check. Pinned here is what the CSS hangs on: the
 * banner box is `:empty` exactly when no banner shows, the body is its sibling,
 * and both carry the classes that switch on it. The banners are the real ones,
 * because one that rendered an empty wrapper would break the switch.
 */

const h = vi.hoisted(() => ({
  read: null as ((r: SessionRead) => void) | null,
  waiting: false,
  onUpdate: null as (() => void) | null,
}));

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useTranslation: () => ({ t: (key: string) => key }),
  readSession: () =>
    new Promise<SessionRead>((resolve) => {
      h.read = resolve;
    }),
  onAuthStateChange: () => ({ unsubscribe: () => {} }),
  hydrateDomainSnapshots: async () => {},
  forgetDomainSnapshots: async () => {},
}));
vi.mock("../src/MainScreen", () => ({
  MainScreen: () => <div data-testid="body">main</div>,
}));
vi.mock("../src/pwa/serviceWorker", () => ({
  applyAppUpdate: vi.fn(),
  isAppUpdateWaiting: () => h.waiting,
  subscribeAppUpdate: (onChange: () => void) => {
    h.onUpdate = onChange;
    return () => {
      h.onUpdate = null;
    };
  },
}));

const App = (await import("../src/App")).default;

const LIVE = { user: { id: "u1", email: "me" } } as unknown as Session;

const setOnline = (online: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);

const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const answer = (session: Session | null) =>
  act(async () => {
    h.read?.({ session, unreachable: false });
    await vi.advanceTimersByTimeAsync(0);
  });

const goOffline = async () => {
  act(() => {
    setOnline(false);
    window.dispatchEvent(new Event("offline"));
  });
  await flush(CONNECTION_NOTICE_DELAY_MS);
};

const goOnline = () =>
  act(() => {
    setOnline(true);
    window.dispatchEvent(new Event("online"));
  });

const offerUpdate = () =>
  act(() => {
    h.waiting = true;
    h.onUpdate?.();
  });

/** The banner box and the body box: the two children of App's frame. */
const boxes = (container: HTMLElement): { banner: Element; body: Element } => {
  const frame = container.firstElementChild;
  expect(frame?.children).toHaveLength(2);
  return { banner: frame!.children[0], body: frame!.children[1] };
};

const mountSignedIn = async (): Promise<HTMLElement> => {
  const { container } = render(<App />);
  await answer(LIVE);
  expect(screen.getByTestId("body")).toBeTruthy();
  return container;
};

beforeEach(() => {
  vi.useFakeTimers();
  window.sessionStorage.clear();
  resetConnectionNotice();
  setOnline(true);
  h.read = null;
  h.waiting = false;
  h.onUpdate = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("App — the top inset with and without a banner", () => {
  it("leaves the banner box :empty when there is nothing to say", async () => {
    const { banner, body } = boxes(await mountSignedIn());
    expect(banner.matches(":empty")).toBe(true);
    expect(body.contains(screen.getByTestId("body"))).toBe(true);
  });

  it("hangs both insets on the banner box being non-empty", async () => {
    const { banner, body } = boxes(await mountSignedIn());
    expect([...banner.classList]).toEqual(
      expect.arrayContaining(["peer", "not-empty:pt-[var(--app-top-inset)]"]),
    );
    expect([...body.classList]).toEqual(
      expect.arrayContaining([
        "peer-not-empty:[--app-top-inset:0px]",
        "peer-not-empty:[--auth-top-inset:0px]",
      ]),
    );
    // Without the variant the strip would show with no banner too (#2978).
    expect([...banner.classList]).not.toContain("pt-[var(--app-top-inset)]");
  });

  it("fills the box while offline and empties it when the line is back", async () => {
    const { banner } = boxes(await mountSignedIn());
    await goOffline();
    expect(banner.matches(":empty")).toBe(false);
    expect(banner.textContent).toBe("offline.message");

    goOnline();
    expect(banner.matches(":empty")).toBe(true);
  });

  it("fills the box while the connection is unstable", async () => {
    const { banner } = boxes(await mountSignedIn());
    act(() => {
      reportChannelStatus("SUBSCRIBED");
      reportChannelStatus("CHANNEL_ERROR");
    });
    await flush(CONNECTION_NOTICE_DELAY_MS);
    expect(banner.textContent).toBe("offline.unstable");
  });

  it("fills the box when a new version is waiting", async () => {
    const { banner } = boxes(await mountSignedIn());
    offerUpdate();
    expect(
      banner.contains(screen.getByRole("button", { name: "appUpdate.reload" })),
    ).toBe(true);
  });

  it("puts the banner in the same box over the loading and sign-in screens", async () => {
    const { container } = render(<App />);
    const { banner, body } = boxes(container);
    offerUpdate();
    expect(body.textContent).toBe("Loading…");
    expect(banner.matches(":empty")).toBe(false);

    await answer(null);
    expect(boxes(container).banner).toBe(banner);
    expect(banner.matches(":empty")).toBe(false);
    // The sign-in screen reads the variable the body box sets, and falls back
    // to the bare inset, its value before #3238, when no banner sets it.
    expect(body.firstElementChild?.className).toContain(
      "pt-[max(2rem,var(--auth-top-inset,env(safe-area-inset-top)))]",
    );
  });
});
