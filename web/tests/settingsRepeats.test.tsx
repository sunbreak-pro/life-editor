import { describe, it, expect, vi, beforeEach } from "vitest";
import { useEffect, type ReactNode } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { RoutineContextValue, RoutineNode } from "@life-editor/shared";
import { SettingsScreen } from "../src/settings/SettingsScreen";
import { useShellNavigation } from "../src/hooks/useShellNavigation";

/*
 * #3040 — the Settings "繰り返し" card, driven through the screen.
 *
 * The card mounts its own RoutineProvider (Settings is outside the Schedule's
 * chain). Here that Provider is a stub that hands a controlled RoutineContext
 * value down, so the cases can say what the list holds and see what the
 * delete writes through — the Provider's own `deleteRoutine` is what the
 * card must call, never the DataService directly.
 *
 * The screen is mounted under the real useShellNavigation, so「次の回を表示」is
 * checked end to end on the shell's side: it must move to Schedule AND leave
 * the routine id for the Schedule to consume.
 */

const state = vi.hoisted(() => ({
  isWide: true,
  routine: {
    routines: [] as RoutineNode[],
    isLoading: false,
    error: null as string | null,
    deleteRoutine: vi.fn(),
  },
  providerMounts: 0,
  dataService: {} as object | null,
}));

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  function StubRoutineProvider({ children }: { children: ReactNode }) {
    useEffect(() => {
      state.providerMounts += 1;
    }, []);
    return (
      <actual.RoutineContext.Provider
        // Only the four members the card reads.
        value={state.routine as unknown as RoutineContextValue}
      >
        {children}
      </actual.RoutineContext.Provider>
    );
  }
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) =>
        opts ? `${key}|${Object.values(opts).join(",")}` : key,
    }),
    useMediaQuery: () => state.isWide,
    useRightSidebarOptional: () => null,
    useThemeContext: () => ({
      theme: "light",
      themeMode: "system",
      fontSize: 3,
      fontFamily: "system",
      reduceMotion: "system",
      language: "en",
      toggleTheme: vi.fn(),
      setTheme: vi.fn(),
      setThemeMode: vi.fn(),
      setFontSize: vi.fn(),
      setFontFamily: vi.fn(),
      setReduceMotion: vi.fn(),
      setLanguage: vi.fn(),
    }),
    useShortcutConfig: () => null,
    useStartupSectionPref: () => ({ pref: "last", setPref: vi.fn() }),
    useDayStartHourPref: () => ({ dayStartHour: 4, setDayStartHour: vi.fn() }),
    getSession: () => Promise.resolve({ user: { email: "me@example.com" } }),
    getDataService: () => {
      if (!state.dataService) throw new Error("no Supabase credentials");
      return state.dataService;
    },
    RoutineProvider: StubRoutineProvider,
    RightSidebarPortal: ({ children }: { children: ReactNode }) => (
      <>{children}</>
    ),
  };
});

function routine(id: string, over: Partial<RoutineNode> = {}): RoutineNode {
  return {
    id,
    title: id,
    startTime: "08:00",
    endTime: "09:00",
    isArchived: false,
    isVisible: true,
    isDeleted: false,
    deletedAt: null,
    order: 0,
    frequencyType: "daily",
    frequencyDays: [],
    frequencyInterval: null,
    frequencyStartDate: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  };
}

const card = (): HTMLElement =>
  screen
    .getByText("settings.schedule.repeatsHeading")
    .closest<HTMLElement>("[data-section-id='schedule-repeats']")!;
const row = (id: string): HTMLElement =>
  card().querySelector<HTMLElement>(`[data-repeat-id="${id}"]`)!;

beforeEach(() => {
  localStorage.clear();
  state.isWide = true;
  state.routine.routines = [routine("routine-1", { title: "Morning run" })];
  state.routine.isLoading = false;
  state.routine.error = null;
  state.routine.deleteRoutine = vi.fn(() =>
    Promise.resolve({ landed: true, deletedScheduleItemIds: ["occ-1"] }),
  );
  state.providerMounts = 0;
  state.dataService = {};
});

/*
 * The shell starts on its resolved startup section; the Settings screen is only
 * rendered once the shell is on it. Moving there goes through the real hook.
 */
async function mount() {
  let shell: ReturnType<typeof useShellNavigation> | null = null;
  function Capture() {
    const nav = useShellNavigation();
    useEffect(() => {
      shell = nav;
    });
    return (
      <>
        <p data-testid="section">{nav.section}</p>
        <p data-testid="reveal">{nav.pendingRepeatReveal ?? "none"}</p>
        <button
          type="button"
          data-testid="leave"
          onClick={() => nav.setSection("briefing")}
        />

        {nav.section === "settings" && (
          <SettingsScreen onShowRepeatNext={nav.showRepeatNext} />
        )}
      </>
    );
  }
  render(<Capture />);
  await act(async () => {});
  act(() => shell!.setSection("settings"));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "section.schedule" }));
}

describe("Settings repeat list (#3040)", () => {
  it("lists each repeat with its frequency and next date", async () => {
    await mount();

    const r = within(row("routine-1"));
    r.getByText("Morning run");
    r.getByText("scheduleScreen.frequencyDaily");
    // The next date is formatted, then handed to the row's "next" sentence.
    expect(
      r.getByText(/^scheduleScreen\.repeatNext\|/).textContent,
    ).toMatch(/^scheduleScreen\.repeatNext\|.+/);
  });

  it("says when a repeat never comes again", async () => {
    state.routine.routines = [
      routine("dead", { frequencyType: "weekdays", frequencyDays: [] }),
    ];
    await mount();

    within(row("dead")).getByText("scheduleScreen.repeatNeverFires");
  });

  it("shows the loading skeleton while the first read is out", async () => {
    state.routine.routines = [];
    state.routine.isLoading = true;
    await mount();

    within(card()).getByRole("status", { name: "common.loading" });
  });

  it("says there are none once the list is read empty", async () => {
    state.routine.routines = [];
    await mount();

    within(card()).getByText("settings.schedule.repeatsEmpty");
  });

  it("offers a retry on a failed read, which remounts the Provider", async () => {
    state.routine.routines = [];
    state.routine.error = "boom";
    await mount();
    const mounts = state.providerMounts;

    const alert = within(card()).getByRole("alert");
    within(alert).getByText("settings.schedule.repeatsLoadFailed");
    fireEvent.click(within(alert).getByRole("button", { name: "common.retry" }));
    await act(async () => {});

    expect(state.providerMounts).toBe(mounts + 1);
  });

  it("says the list cannot load when there is no data service", async () => {
    state.dataService = null;
    await mount();

    within(within(card()).getByRole("alert")).getByText(
      "settings.schedule.repeatsLoadFailed",
    );
    expect(
      within(card()).queryByRole("button", { name: "common.retry" }),
    ).toBeNull();
    expect(state.providerMounts).toBe(0);
  });

  it("goes to Schedule with the repeat to reveal", async () => {
    await mount();

    fireEvent.click(
      within(row("routine-1")).getByRole("button", {
        name: "scheduleScreen.repeatShowNext",
      }),
    );
    await act(async () => {});

    expect(screen.getByTestId("section").textContent).toBe("schedule");
    expect(screen.getByTestId("reveal").textContent).toBe("routine-1");
  });

  it("writes nothing when the delete is refused", async () => {
    await mount();

    fireEvent.click(
      within(row("routine-1")).getByRole("button", {
        name: "scheduleScreen.delete",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    within(dialog).getByText(/scheduleScreen\.repeatDeleteConfirm\|Morning run/);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "scheduleScreen.scopeCancel" }),
    );
    await act(async () => {});

    expect(state.routine.deleteRoutine).not.toHaveBeenCalled();
  });

  it("deletes through the Provider once confirmed", async () => {
    await mount();

    fireEvent.click(
      within(row("routine-1")).getByRole("button", {
        name: "scheduleScreen.delete",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "scheduleScreen.delete" }),
    );
    await act(async () => {});

    expect(state.routine.deleteRoutine).toHaveBeenCalledTimes(1);
    expect(state.routine.deleteRoutine.mock.calls[0][0]).toBe("routine-1");
  });

  it("keeps each row busy until its own delete ends when two overlap (#3048)", async () => {
    // One `deletingId` used to hold the running delete, so the first delete
    // to finish cleared the second row's busy mark while its write still ran.
    state.routine.routines = [
      routine("routine-1", { title: "Morning run" }),
      routine("routine-2", { title: "Evening walk" }),
    ];
    const settle = new Map<string, () => void>();
    state.routine.deleteRoutine = vi.fn(
      (id: string) =>
        new Promise((resolve) => {
          settle.set(id, () =>
            resolve({ landed: true, deletedScheduleItemIds: [] }),
          );
        }),
    );
    await mount();

    async function startDelete(id: string) {
      fireEvent.click(
        within(row(id)).getByRole("button", { name: "scheduleScreen.delete" }),
      );
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(
        within(dialog).getByRole("button", { name: "scheduleScreen.delete" }),
      );
      await act(async () => {});
    }
    const busy = (id: string): boolean =>
      within(row(id)).queryByRole("button", {
        name: "settings.schedule.repeatDeleting",
      }) !== null;

    await startDelete("routine-1");
    await startDelete("routine-2");
    expect(busy("routine-1")).toBe(true);
    expect(busy("routine-2")).toBe(true);

    await act(async () => settle.get("routine-1")!());
    expect(busy("routine-1")).toBe(false);
    expect(busy("routine-2")).toBe(true);

    await act(async () => settle.get("routine-2")!());
    expect(busy("routine-2")).toBe(false);
  });

  it("does not mention the delete in the description on narrow (#3048)", async () => {
    state.isWide = false;
    await mount();

    within(card()).getByText("settings.schedule.repeatsDescriptionNarrow");
    expect(
      within(card()).queryByText("settings.schedule.repeatsDescription"),
    ).toBeNull();
  });

  it("mentions the delete in the description on wide", async () => {
    await mount();

    within(card()).getByText("settings.schedule.repeatsDescription");
  });

  it("drops a show-next the Schedule never consumed once the user leaves (#3048)", async () => {
    // The Schedule is not mounted here, so the intent stands exactly as it
    // does while the routine list has not answered.
    await mount();
    fireEvent.click(
      within(row("routine-1")).getByRole("button", {
        name: "scheduleScreen.repeatShowNext",
      }),
    );
    await act(async () => {});
    expect(screen.getByTestId("reveal").textContent).toBe("routine-1");

    fireEvent.click(screen.getByTestId("leave"));
    await act(async () => {});

    expect(screen.getByTestId("section").textContent).toBe("briefing");
    expect(screen.getByTestId("reveal").textContent).toBe("none");
  });

  it("offers no delete on narrow (#2569)", async () => {
    state.isWide = false;
    await mount();

    within(row("routine-1")).getByRole("button", {
      name: "scheduleScreen.repeatShowNext",
    });
    expect(
      within(row("routine-1")).queryByRole("button", {
        name: "scheduleScreen.delete",
      }),
    ).toBeNull();
  });
});
