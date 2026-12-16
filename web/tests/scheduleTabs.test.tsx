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
import {
  useShellNavigation,
  type ShellNavigation,
} from "../src/hooks/useShellNavigation";
import { MainScreen, NarrowTabBand } from "../src/MainScreen";
import { SECTION_DESCRIPTORS } from "../src/sectionDescriptors";

/*
 * #3003 — Schedule's カレンダー / タイムチャート tabs. The band and the body
 * go through the real MainScreen (the header, the back button, the descriptor
 * body and ScheduleScreen's switch), with the Provider chain and the Calendar
 * itself stubbed as shellBackNavigation.test.tsx does: they are not what the
 * tabs depend on. The Timechart tab is the real one, reading a stub service.
 *
 * The intents are pinned at the hook: every one addressed to Schedule has to
 * land on the Calendar, the only tab that consumes them.
 */

function Passthrough({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

const ds = vi.hoisted(() => ({
  fetchGoals: async () => [] as unknown[],
  fetchTodoTree: async () => [] as unknown[],
  fetchGoalTodoLinks: async () => [] as unknown[],
}));

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useSyncDomains: () => 0,
    getDataService: () => ds,
    WikiTagsUnifiedProvider: Passthrough,
    DailiesUnifiedProvider: Passthrough,
    TodoTreeProvider: Passthrough,
    TagGroupProvider: Passthrough,
    RoutineProvider: Passthrough,
    ScheduleItemsProvider: Passthrough,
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
  NotesView: () => null,
  prefetchLazySections: () => undefined,
}));
vi.mock("../src/briefing/BriefingScreen", () => ({
  // The goals panel's 「タイムチャートで開く」 (#3005), for #3004's check.
  BriefingScreen: ({ onOpenGoals }: { onOpenGoals?: () => void }) => (
    <div data-testid="briefing-body">
      <button type="button" onClick={onOpenGoals}>
        open-goals-probe
      </button>
    </div>
  ),
}));
vi.mock("../src/schedule/CalendarTab", () => ({
  CalendarTab: () => <div data-testid="calendar-body" />,
}));
vi.mock("../src/schedule/RoutineScheduleSync", () => ({
  RoutineScheduleSync: () => null,
}));

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("ja");
});

afterEach(() => {
  delete (window as Partial<Window>).matchMedia;
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

const SESSION = {
  user: { id: "user-1", email: "a@example.com", user_metadata: {} },
} as unknown as Session;

function openSchedule(): HTMLElement {
  fireEvent.click(
    screen.getByRole("button", { name: i18n.t("section.schedule") }),
  );
  return screen.getByRole("tablist", {
    name: i18n.t("scheduleScreen.tabsLabel"),
  });
}

type ScheduleTabKey =
  | "scheduleScreen.tabs.calendar"
  | "scheduleScreen.tabs.timechart";

function tab(band: HTMLElement, key: ScheduleTabKey): HTMLElement {
  const found = within(band)
    .getAllByRole("tab")
    .find((t) => t.textContent?.includes(i18n.t(key)));
  if (!found) throw new Error(`no tab ${key}`);
  return found;
}

describe("Schedule's header tabs (#3003)", () => {
  it("names the band in the descriptor", () => {
    expect(SECTION_DESCRIPTORS.schedule.tabBand).toBe("schedule");
  });

  it("draws Calendar and Timechart, and opens on the Calendar", () => {
    render(<MainScreen session={SESSION} />);
    const band = openSchedule();

    const tabs = within(band).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "カレンダー",
      "タイムチャート",
    ]);
    expect(
      tab(band, "scheduleScreen.tabs.calendar").getAttribute("aria-selected"),
    ).toBe("true");
    screen.getByTestId("calendar-body");
  });

  it("swaps the Calendar for the list of charts on the Timechart tab", async () => {
    render(<MainScreen session={SESSION} />);
    const band = openSchedule();

    fireEvent.click(tab(band, "scheduleScreen.tabs.timechart"));
    // The Calendar is unmounted, not hidden.
    expect(screen.queryByTestId("calendar-body")).toBeNull();
    // #3004: the tab opens on its list; "all" opens the chart, whose scale
    // switch and empty state are as before.
    const all = await screen.findByRole("button", {
      name: i18n.t("timechart.charts.open", {
        title: i18n.t("timechart.charts.allTitle"),
      }),
    });
    expect(
      screen.queryByRole("tablist", { name: i18n.t("timechart.scaleLabel") }),
    ).toBeNull();
    fireEvent.click(all);
    screen.getByRole("tablist", { name: i18n.t("timechart.scaleLabel") });
    await screen.findByText(i18n.t("timechart.empty"));

    fireEvent.click(tab(band, "scheduleScreen.tabs.calendar"));
    screen.getByTestId("calendar-body");
    expect(
      screen.queryByRole("tablist", { name: i18n.t("timechart.scaleLabel") }),
    ).toBeNull();
  });

  it("lands the morning paper's goals link on the list of charts (#3004)", async () => {
    render(<MainScreen session={SESSION} />);
    // The app opens on the Briefing.
    fireEvent.click(screen.getByRole("button", { name: "open-goals-probe" }));

    // The Timechart tab, on its list like any other visit.
    const band = screen.getByRole("tablist", {
      name: i18n.t("scheduleScreen.tabsLabel"),
    });
    expect(
      tab(band, "scheduleScreen.tabs.timechart").getAttribute("aria-selected"),
    ).toBe("true");
    await screen.findByRole("heading", {
      name: i18n.t("timechart.charts.heading"),
    });
    expect(
      screen.queryByRole("tablist", { name: i18n.t("timechart.scaleLabel") }),
    ).toBeNull();
  });

  it("starts on the list again when Schedule comes back still on the Timechart tab (#3004)", async () => {
    render(<MainScreen session={SESSION} />);
    const band = openSchedule();
    fireEvent.click(tab(band, "scheduleScreen.tabs.timechart"));
    fireEvent.click(
      await screen.findByRole("button", {
        name: i18n.t("timechart.charts.open", {
          title: i18n.t("timechart.charts.allTitle"),
        }),
      }),
    );
    screen.getByRole("tablist", { name: i18n.t("timechart.scaleLabel") });

    // Away to the Briefing, which unmounts Schedule, and back by the nav.
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("section.briefing") }),
    );
    expect(
      screen.queryByRole("tablist", { name: i18n.t("timechart.scaleLabel") }),
    ).toBeNull();
    const again = openSchedule();
    expect(
      tab(again, "scheduleScreen.tabs.timechart").getAttribute("aria-selected"),
    ).toBe("true");
    await screen.findByRole("heading", {
      name: i18n.t("timechart.charts.heading"),
    });
    expect(
      screen.queryByRole("tablist", { name: i18n.t("timechart.scaleLabel") }),
    ).toBeNull();
  });

  it("takes the back button to the tab that was open", async () => {
    render(<MainScreen session={SESSION} />);
    const band = openSchedule();
    fireEvent.click(tab(band, "scheduleScreen.tabs.timechart"));
    await screen.findByRole("heading", {
      name: i18n.t("timechart.charts.heading"),
    });

    fireEvent.click(screen.getByRole("button", { name: "前画面に戻る" }));
    screen.getByTestId("calendar-body");

    fireEvent.click(screen.getByRole("button", { name: "前画面に戻る" }));
    screen.getByTestId("briefing-body");
  });

  it("draws the same pair on the narrow row", () => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    render(<MainScreen session={SESSION} />);
    const band = openSchedule();
    expect(within(band).getAllByRole("tab")).toHaveLength(2);
  });

  // At 390px the pair with its glyphs is wider than the track, which then
  // wraps into two rows; jsdom has no layout, so the glyphs are what is pinned.
  it("drops the tab glyphs on the narrow row only (#3073)", () => {
    const { unmount } = render(<MainScreen session={SESSION} />);
    const wide = openSchedule();
    for (const tab of within(wide).getAllByRole("tab")) {
      expect(tab.querySelector("svg")).not.toBeNull();
    }
    unmount();

    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    render(<MainScreen session={SESSION} />);
    const narrow = openSchedule();
    for (const tab of within(narrow).getAllByRole("tab")) {
      expect(tab.querySelector("svg")).toBeNull();
    }
  });

  it("keeps the glyphs on a narrow band that does not turn them off", () => {
    const defs = [
      { id: "a", label: "A", icon: <svg data-testid="glyph-a" /> },
      { id: "b", label: "B", icon: <svg data-testid="glyph-b" /> },
    ];
    const band = { defs, active: "a", onSelect: () => {}, label: "Band" };
    const { unmount } = render(<NarrowTabBand band={band} />);
    expect(screen.getAllByTestId(/^glyph-/)).toHaveLength(2);
    unmount();

    render(<NarrowTabBand band={{ ...band, narrowIcons: false }} />);
    expect(screen.queryAllByTestId(/^glyph-/)).toHaveLength(0);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });
});

describe("useShellNavigation — the Schedule tab (#3003)", () => {
  it("opens on the Calendar and records a tab change as a stop", () => {
    const { result } = renderHook(() => useShellNavigation());
    expect(result.current.scheduleTab).toBe("calendar");

    act(() => result.current.setSection("schedule"));
    act(() => result.current.setScheduleTab("timechart"));
    act(() => result.current.setSection("settings"));

    act(() => result.current.goBack());
    expect(result.current.section).toBe("schedule");
    expect(result.current.scheduleTab).toBe("timechart");

    act(() => result.current.goBack());
    expect(result.current.section).toBe("schedule");
    expect(result.current.scheduleTab).toBe("calendar");
  });

  /*
   * Each way the shell raises an intent that only CalendarTab consumes. Left
   * on the Timechart, the intent would wait unconsumed and fire on the user's
   * next visit to the Calendar.
   */
  const SCHEDULE_INTENTS: [string, (nav: ShellNavigation) => void][] = [
    ["global:new-task", (nav) => nav.handleNewTodo()],
    ["nav:tasks", (nav) => nav.handleNavigate("nav:tasks")],
    ["a repeat's next occurrence", (nav) => nav.showRepeatNext("routine-1")],
    [
      "a todo to open",
      (nav) => nav.navigateToItem({ id: "task-1", role: "task" }),
    ],
    [
      "an event to open",
      (nav) =>
        nav.navigateToItem({ id: "ev-1", role: "event", date: "2026-12-16" }),
    ],
    [
      "a linked todo",
      (nav) => nav.navigateToLinkedItem({ id: "task-1", role: "task" }),
    ],
    [
      "a linked event",
      (nav) => nav.navigateToLinkedItem({ id: "ev-1", role: "event" }),
    ],
    [
      "a side trip from Connect",
      (nav) => nav.navigateToItemWithReturn({ id: "task-1", role: "task" }),
    ],
  ];

  it.each(SCHEDULE_INTENTS)(
    "lands %s on the Calendar from the Timechart",
    (_name, raise) => {
      const { result } = renderHook(() => useShellNavigation());
      act(() => result.current.setSection("schedule"));
      act(() => result.current.setScheduleTab("timechart"));
      act(() => result.current.setSection("connect"));

      act(() => raise(result.current));
      expect(result.current.section).toBe("schedule");
      expect(result.current.scheduleTab).toBe("calendar");
    },
  );

  it("switches the tab even when the Timechart is the screen up", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("schedule"));
    act(() => result.current.setScheduleTab("timechart"));

    act(() => result.current.handleNewTodo());
    expect(result.current.scheduleTab).toBe("calendar");
    expect(result.current.pendingNewTodo).toBe(true);
  });

  it("leaves the tab alone for a move that raises no Schedule intent", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("schedule"));
    act(() => result.current.setScheduleTab("timechart"));

    // A note opens in Materials; nav:schedule asks Schedule for nothing.
    act(() => result.current.navigateToItem({ id: "note-1", role: "note" }));
    expect(result.current.scheduleTab).toBe("timechart");
    act(() => result.current.handleNavigate("nav:schedule"));
    expect(result.current.section).toBe("schedule");
    expect(result.current.scheduleTab).toBe("timechart");
  });

  it("keeps the Timechart when the move is refused", async () => {
    const answers: ((ok: boolean) => void)[] = [];
    const confirmLeave = vi.fn(
      () => new Promise<boolean>((resolve) => answers.push(resolve)),
    );
    const { result } = renderHook(() => useShellNavigation({ confirmLeave }));
    act(() => result.current.setSection("schedule"));
    await act(async () => answers.shift()?.(true));
    act(() => result.current.setScheduleTab("timechart"));

    act(() => result.current.handleNewTodo());
    await act(async () => answers.shift()?.(false));
    await waitFor(() => expect(confirmLeave).toHaveBeenCalledTimes(2));
    expect(result.current.scheduleTab).toBe("timechart");
    expect(result.current.pendingNewTodo).toBe(false);
  });
});
