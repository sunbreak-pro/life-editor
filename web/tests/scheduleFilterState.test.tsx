import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type { WikiTagUnified } from "@life-editor/shared";
import { ScheduleFilterStateProvider } from "../src/schedule/ScheduleFilterStateContext";
import { ScheduleScreen } from "../src/schedule/ScheduleScreen";
import { useScheduleFilterStateOptional } from "../src/schedule/useScheduleGridFilters";
import { stubDataService } from "./helpers";
import { harness, resetHarness } from "./helpers/calendarTabHarness";

/*
 * #3210 — the Schedule's three filters (hidden repeats, the kind, the picked
 * tags) outlive the screen that draws them, and nothing more than that.
 *
 * The real ScheduleScreen and CalendarTab are mounted (through
 * helpers/calendarTabHarness) under the real Provider, and a section switch is
 * what it is in the app: the screen unmounts, the Provider above it stays. The
 * filters are set and read through the props CalendarTab hands its side column
 * and its tag panel, so an unplugged wire fails here even though the Provider
 * and the hook are each right on their own.
 */

const { load, TAG_ID } = vi.hoisted(() => ({
  load: async (
    key: keyof typeof import("./helpers/calendarTabHarness").modules,
  ) => (await import("./helpers/calendarTabHarness")).modules[key],
  TAG_ID: "tag-work",
}));
vi.mock("@life-editor/shared", async (orig) => {
  const shared = (await import("./helpers/calendarTabHarness")).mockShared(
    await orig<typeof import("@life-editor/shared")>(),
  );
  // The harness has no tags, and a tick on a tag that does not exist is
  // dropped by the filters.
  const tag: WikiTagUnified = {
    id: TAG_ID,
    name: "Work",
    color: null,
    icon: null,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    isDeleted: false,
    deletedAt: null,
  };
  Object.assign(shared.useWikiTagsUnifiedContext(), { allTags: [tag] });
  return shared;
});
vi.mock("../src/schedule/useScheduleMutations", () => load("mutations"));
vi.mock("../src/schedule/useVisibleRangeItems", () => load("range"));
vi.mock("../src/schedule/useTodoLinking", () => load("todoLinking"));
vi.mock("../src/schedule/useCreatePanelNotes", () => load("panelNotes"));
vi.mock("../src/schedule/ScheduleOverlayHost", () => load("overlays"));
vi.mock("../src/schedule/ScheduleSidebar", () => load("sidebar"));
vi.mock("../src/schedule/CalendarNarrowLayout", () => load("narrow"));
vi.mock("../src/schedule/CalendarDesktopLayout", () => load("desktop"));
vi.mock("../src/schedule/TimechartTab", () => ({
  TimechartTab: () => <div data-testid="timechart" />,
}));
vi.mock("../src/schedule/RoutineScheduleSync", () => ({
  RoutineScheduleSync: () => null,
}));

type Place = "calendar" | "timechart" | "briefing";

/** The part of the app this is about: the Provider, and the section under it. */
function App({ place, userId = "user-1" }: { place: Place; userId?: string }) {
  return (
    <ScheduleFilterStateProvider userId={userId}>
      {place === "briefing" ? (
        <div data-testid="briefing" />
      ) : (
        <ScheduleScreen dataService={stubDataService()} tab={place} />
      )}
    </ScheduleFilterStateProvider>
  );
}

function sidebar() {
  const props = harness.props.sidebar;
  if (!props) throw new Error("the Calendar is not on screen");
  return props;
}

function tagPanel() {
  const props = harness.props.overlays;
  if (!props) throw new Error("the Calendar is not on screen");
  return props.tagFilter.panel;
}

function shown() {
  return {
    repeatsShown: sidebar().filters.repeatsShown,
    kind: sidebar().kind.value,
    tagIds: tagPanel().selectedTagIds,
  };
}

const NOTHING_FILTERED = { repeatsShown: true, kind: "all", tagIds: [] };
const ALL_THREE = { repeatsShown: false, kind: "events", tagIds: [TAG_ID] };

function setAllThree() {
  act(() => sidebar().filters.onToggleRepeats());
  act(() => sidebar().kind.onChange("events"));
  act(() => tagPanel().onToggleTag(TAG_ID));
}

/** Forget what the last Calendar drew, so a read is of the next one. */
function forgetDrawn() {
  harness.props.sidebar = null;
  harness.props.overlays = null;
}

beforeEach(() => {
  resetHarness();
});

describe("the Schedule's filters across a navigation (#3210)", () => {
  it.each([
    ["another section", "briefing"],
    ["the Timechart tab", "timechart"],
  ] as const)("keeps all three across a trip to %s", (_name, away) => {
    const { rerender } = render(<App place="calendar" />);
    expect(shown()).toEqual(NOTHING_FILTERED);
    setAllThree();
    expect(shown()).toEqual(ALL_THREE);

    forgetDrawn();
    rerender(<App place={away} />);
    screen.getByTestId(away);
    // Unmounted, not hidden: nothing of the Calendar was drawn meanwhile.
    expect(harness.props.sidebar).toBeNull();

    rerender(<App place="calendar" />);
    expect(shown()).toEqual(ALL_THREE);
  });

  it("can still be cleared after coming back, and stays cleared", () => {
    const { rerender } = render(<App place="calendar" />);
    setAllThree();
    rerender(<App place="briefing" />);
    rerender(<App place="calendar" />);

    act(() => sidebar().filters.onShowAll());
    expect(shown()).toEqual(NOTHING_FILTERED);

    forgetDrawn();
    rerender(<App place="briefing" />);
    rerender(<App place="calendar" />);
    expect(shown()).toEqual(NOTHING_FILTERED);
  });

  it("starts from everything shown when the app is loaded again", () => {
    const first = render(<App place="calendar" />);
    setAllThree();
    first.unmount();
    forgetDrawn();

    render(<App place="calendar" />);
    expect(shown()).toEqual(NOTHING_FILTERED);
  });

  it("hands another account none of them", () => {
    const { rerender } = render(<App place="calendar" />);
    setAllThree();

    rerender(<App place="calendar" userId="user-2" />);
    expect(shown()).toEqual(NOTHING_FILTERED);

    // The second account's first write starts from nothing too, rather than
    // being merged over what the first one had picked.
    act(() => sidebar().kind.onChange("todos"));
    expect(shown()).toEqual({ ...NOTHING_FILTERED, kind: "todos" });
  });

  it("filters without the Provider, for as long as the Calendar is mounted", () => {
    const first = render(<ScheduleScreen dataService={stubDataService()} />);
    setAllThree();
    expect(shown()).toEqual(ALL_THREE);
    first.unmount();
    forgetDrawn();

    render(<ScheduleScreen dataService={stubDataService()} />);
    expect(shown()).toEqual(NOTHING_FILTERED);
  });
});

describe("ScheduleFilterStateProvider's value (#3210)", () => {
  function mountReader() {
    return renderHook(
      () => {
        const state = useScheduleFilterStateOptional();
        if (!state) throw new Error("no Provider");
        return state;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <ScheduleFilterStateProvider userId="user-1">
            {children}
          </ScheduleFilterStateProvider>
        ),
      },
    );
  }

  it("keeps one identity per setter while the values move", () => {
    // The shell-intent and link effects depend on callbacks built from these;
    // a new identity per change would run them again.
    const { result } = mountReader();
    const before = result.current;
    act(() => before.setRepeatsHidden(true));
    act(() => before.setPickedTagIds([TAG_ID]));
    act(() => before.setKind("events"));

    expect(result.current).toMatchObject({
      repeatsHidden: true,
      pickedTagIds: [TAG_ID],
      kind: "events",
    });
    expect(result.current.setRepeatsHidden).toBe(before.setRepeatsHidden);
    expect(result.current.setPickedTagIds).toBe(before.setPickedTagIds);
    expect(result.current.setKind).toBe(before.setKind);
  });

  it("hands back the same value when a write changes nothing", () => {
    const { result } = mountReader();
    act(() => result.current.setKind("todos"));
    const before = result.current;
    act(() => before.setKind("todos"));
    expect(result.current).toBe(before);
  });
});
