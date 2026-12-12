import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { i18n, type Session } from "@life-editor/shared";
import { useShellNavigation } from "../src/hooks/useShellNavigation";
import { MainScreen } from "../src/MainScreen";

/*
 * #3001 — the header's 「前画面に戻る」. The trail is pinned at the hook (what
 * gets recorded, what a press restores, what it drops), and the button through
 * the real MainScreen, so a header that never mounts it, or a key missing from
 * a locale, fails here.
 *
 * The MainScreen half stubs what mainScreenPanelToggle.test.tsx stubs, for the
 * same reason: the global Provider chain and the section bodies are not what
 * the button depends on.
 */

function Passthrough({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useSyncDomains: () => 0,
    getDataService: () => ({}),
    WikiTagsUnifiedProvider: Passthrough,
    DailiesUnifiedProvider: Passthrough,
  };
});

vi.mock("../src/AppProviders", async () => {
  const { RightSidebarProvider } = await import("@life-editor/shared");
  return {
    AppProviders: ({ children }: { children: ReactNode }) => (
      <RightSidebarProvider>{children}</RightSidebarProvider>
    ),
  };
});
vi.mock("../src/HeaderUndoRedo", () => ({ HeaderUndoRedo: () => null }));
vi.mock("../src/MobileShellActions", () => ({
  MobileShellActions: () => null,
}));
vi.mock("../src/lazySections", () => ({
  NotesView: () => <div data-testid="notes-body" />,
  prefetchLazySections: () => undefined,
}));
vi.mock("../src/notes/NotesUnifiedHost", () => ({
  NotesUnifiedHost: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../src/daily/DailyView", () => ({
  DailyView: () => <div data-testid="daily-body" />,
}));
vi.mock("../src/briefing/BriefingScreen", () => ({
  BriefingScreen: () => <div data-testid="briefing-body" />,
}));
vi.mock("../src/connect/ConnectScreen", () => ({
  ConnectScreen: () => <div data-testid="connect-body" />,
}));

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("ja");
});

afterEach(() => {
  // jsdom has no matchMedia, which useMediaQuery reads as "wide".
  delete (window as Partial<Window>).matchMedia;
});

// The singleton outlives this file; leave it on the default the others expect.
afterAll(async () => {
  await i18n.changeLanguage("en");
});

/** A guard the test answers by hand, one navigation at a time. */
function deferredGuard() {
  const answers: ((ok: boolean) => void)[] = [];
  const confirmLeave = vi.fn(
    () => new Promise<boolean>((resolve) => answers.push(resolve)),
  );
  return {
    confirmLeave,
    answer: async (ok: boolean) => {
      const resolve = answers.shift();
      expect(resolve).toBeDefined();
      await act(async () => {
        resolve?.(ok);
      });
    },
  };
}

describe("useShellNavigation — the back trail (#3001)", () => {
  it("has nothing to go back to on a fresh start", () => {
    const guard = deferredGuard();
    const { result } = renderHook(() =>
      useShellNavigation({ confirmLeave: guard.confirmLeave }),
    );
    const start = result.current.section;

    expect(result.current.canGoBack).toBe(false);
    act(() => result.current.goBack());
    // A press with no stop asks nothing and goes nowhere.
    expect(guard.confirmLeave).not.toHaveBeenCalled();
    expect(result.current.section).toBe(start);
  });

  it("returns to the section left, and does not record the return", () => {
    const { result } = renderHook(() => useShellNavigation());
    const start = result.current.section;

    act(() => result.current.setSection("settings"));
    expect(result.current.canGoBack).toBe(true);

    act(() => result.current.goBack());
    expect(result.current.section).toBe(start);
    // Going back pushed nothing, so the trail is empty again rather than
    // offering "settings" as the next stop.
    expect(result.current.canGoBack).toBe(false);
  });

  it("steps back one screen per press, tabs included", () => {
    const { result } = renderHook(() => useShellNavigation());
    const start = result.current.section;

    act(() =>
      result.current.navigateTo({ section: "materials", tab: "notes" }),
    );
    // A tab change inside a section is a stop of its own.
    act(() => result.current.setMaterialsTab("daily"));
    act(() => result.current.setSection("connect"));
    act(() => result.current.setConnectTab("goals"));

    act(() => result.current.goBack());
    expect(result.current.section).toBe("connect");
    expect(result.current.connectTab).toBe("tags");

    act(() => result.current.goBack());
    expect(result.current.section).toBe("materials");
    expect(result.current.materialsTab).toBe("daily");

    act(() => result.current.goBack());
    expect(result.current.section).toBe("materials");
    expect(result.current.materialsTab).toBe("notes");

    act(() => result.current.goBack());
    expect(result.current.section).toBe(start);
    expect(result.current.canGoBack).toBe(false);
  });

  it("restores the Briefing tab it left", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("briefing"));
    const other =
      result.current.briefingTab === "morning" ? "evening" : "morning";

    act(() => result.current.setBriefingTab(other));
    act(() => result.current.setSection("schedule"));

    act(() => result.current.goBack());
    expect(result.current.section).toBe("briefing");
    expect(result.current.briefingTab).toBe(other);
  });

  it("records a forward move made after going back", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.setSection("schedule"));
    act(() => result.current.setSection("settings"));
    act(() => result.current.goBack());
    expect(result.current.section).toBe("schedule");

    act(() => result.current.setSection("connect"));
    act(() => result.current.goBack());
    expect(result.current.section).toBe("schedule");
  });

  it("keeps the last 20 screens and drops the oldest", () => {
    const { result } = renderHook(() => useShellNavigation());

    // Alternate two tab-less sections so every move is a real change.
    for (let i = 0; i < 25; i++) {
      const next = i % 2 === 0 ? "schedule" : "settings";
      act(() => result.current.setSection(next));
    }

    let presses = 0;
    while (result.current.canGoBack) {
      act(() => result.current.goBack());
      presses++;
      // A trail that never shrank would spin here forever.
      expect(presses).toBeLessThanOrEqual(20);
    }
    expect(presses).toBe(20);
  });

  it("takes the 「ノートに移動」 jump back to the Connect tab it came from", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.setSection("connect"));
    act(() => result.current.setConnectTab("tags"));
    act(() =>
      result.current.navigateToLinkedItem({ id: "note-1", role: "note" }),
    );
    expect(result.current.section).toBe("materials");
    expect(result.current.pendingNoteSelect).toBe("note-1");

    act(() => result.current.goBack());
    expect(result.current.section).toBe("connect");
    expect(result.current.connectTab).toBe("tags");
    // The forward move's intent does not ride along on the way back.
    expect(result.current.pendingNoteSelect).toBeNull();
  });

  it("drops a side trip's return point, as any other move does (#2143)", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.setSection("connect"));
    act(() =>
      result.current.navigateToItemWithReturn({ id: "task-1", role: "task" }),
    );
    expect(result.current.section).toBe("schedule");

    act(() => result.current.goBack());
    expect(result.current.section).toBe("connect");

    // Closing that todo later, from wherever, is an ordinary close now.
    act(() => result.current.setSection("schedule"));
    act(() => result.current.returnFromItem("task-1"));
    expect(result.current.section).toBe("schedule");
  });

  it("records a return from a side trip like any other move", () => {
    const { result } = renderHook(() => useShellNavigation());

    act(() => result.current.setSection("connect"));
    act(() =>
      result.current.navigateToItemWithReturn({ id: "task-1", role: "task" }),
    );
    act(() => result.current.returnFromItem("task-1"));
    expect(result.current.section).toBe("connect");

    act(() => result.current.goBack());
    expect(result.current.section).toBe("schedule");
  });

  it("records nothing for a refused move, and asks before going back", async () => {
    const guard = deferredGuard();
    const { result } = renderHook(() =>
      useShellNavigation({ confirmLeave: guard.confirmLeave }),
    );
    const start = result.current.section;

    act(() => result.current.setSection("settings"));
    await guard.answer(false);
    expect(result.current.canGoBack).toBe(false);

    act(() => result.current.setSection("settings"));
    await guard.answer(true);
    await waitFor(() => expect(result.current.section).toBe("settings"));

    // A refused return stays put and keeps the stop for the next press.
    act(() => result.current.goBack());
    expect(guard.confirmLeave).toHaveBeenCalledTimes(3);
    await guard.answer(false);
    expect(result.current.section).toBe("settings");
    expect(result.current.canGoBack).toBe(true);

    act(() => result.current.goBack());
    await guard.answer(true);
    await waitFor(() => expect(result.current.section).toBe(start));
    expect(result.current.canGoBack).toBe(false);
  });
});

const SESSION = {
  user: { id: "user-1", email: "a@example.com", user_metadata: {} },
} as unknown as Session;

function backButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", {
    name: "前画面に戻る",
  });
}

describe("HeaderBackButton in the shell (#3001)", () => {
  it("sits in the wide header, disabled until there is somewhere to go", () => {
    render(<MainScreen session={SESSION} />);
    screen.getByTestId("briefing-body");

    expect(backButton().disabled).toBe(true);
    expect(backButton().title).toBe("戻る画面がありません");

    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("section.connect") }),
    );
    screen.getByTestId("connect-body");
    expect(backButton().disabled).toBe(false);
    expect(backButton().title).toBe("前の画面へ戻る");

    fireEvent.click(backButton());
    screen.getByTestId("briefing-body");
    expect(backButton().disabled).toBe(true);
  });

  it("brings back the Materials tab that was open", () => {
    render(<MainScreen session={SESSION} />);
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("section.materials") }),
    );
    const band = screen.getByRole("tablist", {
      name: i18n.t("section.materials"),
    });
    const daily = within(band)
      .getAllByRole("tab")
      .find((t) => t.textContent?.startsWith(i18n.t("section.daily")));
    if (!daily) throw new Error("no Daily tab");
    fireEvent.click(daily);
    screen.getByTestId("daily-body");

    fireEvent.click(backButton());
    screen.getByTestId("notes-body");
  });

  it("carries the English label too", async () => {
    await i18n.changeLanguage("en");
    render(<MainScreen session={SESSION} />);

    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "Back to previous screen",
    });
    expect(button.title).toBe("No previous screen");
  });

  it("is not on the narrow header row", () => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    render(<MainScreen session={SESSION} />);

    expect(screen.queryByRole("button", { name: "前画面に戻る" })).toBeNull();
  });
});
