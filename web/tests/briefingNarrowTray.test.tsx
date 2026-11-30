import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
} from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import {
  RightSidebarContext,
  SyncContext,
  SYNC_DOMAINS,
  type DataService,
  type RightSidebarContextValue,
  type SyncDomain,
  type WebSyncContextValue,
} from "@life-editor/shared";
import { stubDataService } from "./helpers";
import { BriefingScreen } from "../src/briefing/BriefingScreen";

/*
 * Briefing's detail panel below 768px (#609).
 *
 * The tray used to be mounted only on the wide branch, and the reasoning was
 * sound at the time: narrow had no way to OPEN the drawer, so a tray there
 * would have been UI nobody could reach. #609 supplies the opener (a
 * hamburger at the left of the narrow 朝刊/夕刊 band, in MainScreen), which
 * makes the old guard the thing that now hides a reachable panel.
 *
 * Asserting through the portal target rather than a width prop: the guard was
 * a `isWide ? … : null` around the portal, so the only honest check is that
 * the tray's content really lands in the panel body at narrow width.
 */

const value: WebSyncContextValue = {
  syncVersion: 0,
  domainVersions: Object.fromEntries(SYNC_DOMAINS.map((d) => [d, 0])) as Record<
    SyncDomain,
    number
  >,
  triggerSync: async () => undefined,
};

function makeDS(): DataService {
  return stubDataService({
    fetchScheduleItemsByDate: vi.fn().mockResolvedValue([]),
    fetchTodoTree: vi.fn().mockResolvedValue([]),
    fetchTimerSessions: vi.fn().mockResolvedValue([]),
    getDailyByDateUnified: vi.fn().mockResolvedValue(null),
    listNotesUnified: vi.fn().mockResolvedValue([]),
    listAllTagConnections: vi.fn().mockResolvedValue([]),
  });
}

/** jsdom has no matchMedia, and useMediaQuery falls back to wide without it. */
function setWidth(wide: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: wide,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

/*
 * #2917 — warm the lazy chart chunk before any test starts its clock.
 *
 * BriefingVizPanel loads TodoCompletionTrend (recharts) through lazy(). The
 * first test to reach it paid the transform + import inside its own 5s test
 * limit, and on a full web run that import is starved by the other workers
 * (measured 5.7s on a first test with three full runs sharing the CPU, where
 * a quiet run takes 1.2s). Awaiting it here, under the hook timeout, leaves
 * lazy() to resolve from the module registry. The assertions are unchanged.
 */
beforeAll(async () => {
  await import("../../shared/src/components/briefing/TodoCompletionTrend");
}, 60_000);

function renderWithPanel(
  wide: boolean,
  tab: "morning" | "evening" = "evening",
) {
  setWidth(wide);
  const panelBody = document.createElement("div");
  panelBody.setAttribute("data-testid", "panel-body");
  document.body.appendChild(panelBody);
  const sidebar: RightSidebarContextValue = {
    isOpen: true,
    open: () => undefined,
    close: () => undefined,
    // #753: the guarded close. Nothing here holds a draft, so it behaves as
    // the plain one.
    requestClose: () => undefined,
    toggle: () => undefined,
    width: 320,
    setWidth: () => undefined,
    portalTarget: panelBody,
    setPortalTarget: () => undefined,
    contentCount: 0,
    registerContent: () => () => undefined,
  };
  render(
    <SyncContext.Provider value={value}>
      <RightSidebarContext.Provider value={sidebar}>
        <BriefingScreen dataService={makeDS()} onNavigate={vi.fn()} tab={tab} />
      </RightSidebarContext.Provider>
    </SyncContext.Provider>,
  );
  return panelBody;
}

describe("Briefing detail panel across widths (#609)", () => {
  beforeEach(() => setWidth(true));
  afterEach(() => {
    document
      .querySelectorAll('[data-testid="panel-body"]')
      .forEach((el) => el.remove());
  });

  it("mounts the Todo tray into the evening panel below 768px", async () => {
    const panelBody = renderWithPanel(false);
    await waitFor(() =>
      expect(panelBody.textContent).toContain("Today's Todo"),
    );
    // The paper itself is still there — the tray is an addition, not a swap.
    expect(screen.getByText("LIFE EDITOR EVENING")).toBeTruthy();
  });

  it("still mounts it on the wide layout (no regression)", async () => {
    const panelBody = renderWithPanel(true);
    await waitFor(() =>
      expect(panelBody.textContent).toContain("Today's Todo"),
    );
  });

  /*
   * #2223 — the morning paper's table holds today's todos now, so
   *「今日の Todo」and its「Todo 一覧」left the morning panel at every width.
   * The charts below them stay, which is what proves the panel did fill.
   */
  it.each([
    ["below 768px", false],
    ["on the wide layout", true],
  ])("leaves the Todo tray off the morning panel %s", async (_, wide) => {
    const panelBody = renderWithPanel(wide, "morning");
    await waitFor(() =>
      expect(panelBody.textContent).toContain("YOU, UP TO YESTERDAY"),
    );
    expect(panelBody.textContent).not.toContain("Today's Todo");
    expect(panelBody.textContent).not.toContain("Todos list");
  });

  // The tray's「+」went with it: it was the morning paper's second way into
  // the creation panel, and the evening tray never drew one.
  it("draws no「+」on the evening tray", async () => {
    const panelBody = renderWithPanel(false);
    await waitFor(() =>
      expect(panelBody.textContent).toContain("Today's Todo"),
    );
    expect(panelBody.querySelector("svg.lucide-plus")).toBeNull();
  });
});
