import { describe, it, expect, vi, afterEach } from "vitest";
import { render, waitFor, within } from "@testing-library/react";
import {
  RightSidebarContext,
  SyncContext,
  SYNC_DOMAINS,
  todayDateKey,
  type DataService,
  type RightSidebarContextValue,
  type SyncDomain,
  type TodoNode,
  type WebSyncContextValue,
} from "@life-editor/shared";
import { makeTodo, stubDataService } from "./helpers";
import { BriefingScreen } from "../src/briefing/BriefingScreen";

/*
 * Briefing's Todo tray after #795 — the host half of the merge.
 *
 * Read on 夕刊: since #2223 the tray is mounted on the evening paper only.
 *
 * The pure tray's own suite covers the layout (one heading, time-less rows
 * first, the chip-todo pill). What only the host can answer is whether
 * Briefing actually opts in and which words it opts in WITH: the point of the
 * issue is that「Add from todos → Candidates」became「Todos list → Scheduled」,
 * and that is a translation-catalogue fact the component cannot assert.
 */

const TODAY = todayDateKey();

const syncValue: WebSyncContextValue = {
  syncVersion: 0,
  domainVersions: Object.fromEntries(SYNC_DOMAINS.map((d) => [d, 0])) as Record<
    SyncDomain,
    number
  >,
  triggerSync: async () => undefined,
};

/** Staged as "today, time TBD" — what the tray's own add button writes. */
const UNTIMED: TodoNode = makeTodo({
  id: "t-untimed",
  title: "Draft the outline",
  status: "NOT_STARTED",
  scheduledAt: `${TODAY}T00:00:00.000Z`,
  isAllDay: true,
});
/** Unscheduled, so it shows up in the picker rather than on the list. */
const ADDABLE: TodoNode = makeTodo({
  id: "t-addable",
  title: "Someday todo",
  status: "NOT_STARTED",
});

function makeDS(over: Partial<DataService> = {}): DataService {
  return stubDataService({
    fetchScheduleItemsByDate: vi.fn().mockResolvedValue([]),
    fetchTodoTree: vi.fn().mockResolvedValue([UNTIMED, ADDABLE]),
    fetchTimerSessions: vi.fn().mockResolvedValue([]),
    getDailyByDateUnified: vi.fn().mockResolvedValue(null),
    listNotesUnified: vi.fn().mockResolvedValue([]),
    listAllTagConnections: vi.fn().mockResolvedValue([]),
    ...over,
  });
}

function renderWithPanel(ds: DataService = makeDS()) {
  const panelBody = document.createElement("div");
  panelBody.setAttribute("data-testid", "panel-body");
  document.body.appendChild(panelBody);
  const sidebar: RightSidebarContextValue = {
    isOpen: true,
    open: () => undefined,
    close: () => undefined,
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
    <SyncContext.Provider value={syncValue}>
      <RightSidebarContext.Provider value={sidebar}>
        <BriefingScreen
          dataService={ds}
          onNavigate={vi.fn()}
          tab="evening"
        />
      </RightSidebarContext.Provider>
    </SyncContext.Provider>,
  );
  return panelBody;
}

describe("Briefing Todo tray copy + merge (#795)", () => {
  afterEach(() => {
    document
      .querySelectorAll('[data-testid="panel-body"]')
      .forEach((el) => el.remove());
  });

  it("heads the picker 'Todos list' and the rows 'Scheduled', with no Candidates pen", async () => {
    const panelBody = renderWithPanel();
    await waitFor(() =>
      expect(within(panelBody).getByText("Todos list")).toBeTruthy(),
    );
    expect(within(panelBody).getByText("Scheduled")).toBeTruthy();
    expect(within(panelBody).queryByText("Candidates")).toBeNull();
    expect(within(panelBody).queryByText("Add from todos")).toBeNull();
  });

  it("shows a time-less todo on that one list, marked all-day", async () => {
    const panelBody = renderWithPanel();
    // Scoped to the tray: since #2285 the panel's「残りの Todo」block lists
    // the same todo under it.
    const tray = await waitFor(() =>
      within(within(panelBody).getByText("Today's Todo").parentElement!),
    );
    await waitFor(() =>
      expect(tray.getByText("Draft the outline")).toBeTruthy(),
    );
    const pill = tray.getByText("All day");
    // Todo colour, not the neutral face an all-day EVENT wears.
    expect(pill.className).toContain("bg-lumen-chip-task-bg");
    // The unscheduled one is still only an offer in the picker.
    expect(tray.getByText("Someday todo")).toBeTruthy();
  });

  // The tray's own block: the panels under it draw bars of their own.
  const trayBlock = (panelBody: HTMLElement): HTMLElement =>
    within(panelBody).getByText("Today's Todo").parentElement!;
  const EMPTY_LINES = ["Nothing on today's list yet", "No unscheduled todos"];

  it("draws bars, not 'none', until the todos are read (#3255)", async () => {
    let finishRead: (todos: TodoNode[]) => void = () => undefined;
    const panelBody = renderWithPanel(
      makeDS({
        fetchTodoTree: vi.fn(
          () =>
            new Promise<TodoNode[]>((resolve) => {
              finishRead = resolve;
            }),
        ),
      }),
    );
    const block = await waitFor(() => trayBlock(panelBody));
    expect(within(block).getByText("Scheduled")).toBeTruthy();
    expect(within(block).getByText("Todos list")).toBeTruthy();
    expect(block.querySelectorAll(".animate-pulse")).toHaveLength(6);
    for (const line of EMPTY_LINES) {
      expect(within(block).queryByText(line)).toBeNull();
    }

    finishRead([]);
    for (const line of EMPTY_LINES) {
      expect(await within(block).findByText(line)).toBeTruthy();
    }
    expect(block.querySelector(".animate-pulse")).toBeNull();
  });

  it("stops drawing bars when the first read fails (#3255)", async () => {
    const panelBody = renderWithPanel(
      makeDS({
        fetchTodoTree: vi.fn().mockRejectedValue(new Error("offline")),
      }),
    );
    const block = await waitFor(() => trayBlock(panelBody));
    expect(await within(block).findByText(EMPTY_LINES[0])).toBeTruthy();
    expect(block.querySelector(".animate-pulse")).toBeNull();
  });
});
