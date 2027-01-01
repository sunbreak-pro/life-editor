import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  within,
  createEvent,
} from "@testing-library/react";
import { useEffect, useRef } from "react";
import {
  RightSidebarProvider,
  useRightSidebarContext,
  WikiTagsUnifiedProvider,
  getConnectTagSelection,
  resetConnectSelection,
  setConnectTagSelection,
  type DataService,
} from "@life-editor/shared";
import { ConnectScreen } from "../src/connect/ConnectScreen";
import { createBumpableSync, stubDataService } from "./helpers";

/*
 * The Connect host's wiring (#1171).
 *
 * shared/tests/tagHubView.test.tsx pins the presentation and
 * shared/tests/tagHubModel.test.ts pins the derivation; both take their data
 * as props, so both are blind to the part that lives HERE — which of the four
 * reads becomes which kind of row, which rows are filtered out on the way, and
 * what the shell is handed when a row is clicked. A slip there (events read
 * into `task` rows, a trashed note left in, the event's date dropped) leaves
 * every shared case green while the screen shows the wrong thing.
 *
 * Rendered through the real WikiTagsUnifiedProvider rather than a context
 * stub: the tag and assignment caches arrive from the same DataService as the
 * items, and a stub would let the two drift apart in the fixture.
 *
 * No jest-dom in web/ — presence comes from getBy* throwing, absence from
 * queryBy* being null.
 */

const TAGS = [
  { id: "t-work", name: "Work", color: null, icon: null, isDeleted: false },
  { id: "t-idle", name: "Idle", color: null, icon: null, isDeleted: false },
];

const ASSIGNMENTS = [
  { id: "a-1", itemId: "task-1", tagId: "t-work", isDeleted: false },
  { id: "a-2", itemId: "event-1", tagId: "t-work", isDeleted: false },
  { id: "a-3", itemId: "note-1", tagId: "t-work", isDeleted: false },
  { id: "a-4", itemId: "daily-2026-08-29", tagId: "t-work", isDeleted: false },
];

function makeDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  return stubDataService({
    fetchTodoTree: vi.fn().mockResolvedValue([
      {
        id: "task-1",
        title: "Draft the PR",
        updatedAt: "2026-08-28T00:00:00Z",
      },
      // Trashed — must not reach the hub at all.
      { id: "task-gone", title: "Deleted todo", isDeleted: true },
    ]),
    fetchEvents: vi.fn().mockResolvedValue([
      {
        id: "event-1",
        title: "Standup",
        date: "2026-08-29",
        updatedAt: "2026-08-28T00:00:00Z",
      },
    ]),
    listNotesUnified: vi.fn().mockResolvedValue([
      {
        id: "note-1",
        title: "Migration notes",
        updatedAt: "2026-08-28T00:00:00Z",
      },
      // No assignment — the untagged bucket's member.
      { id: "note-loose", title: "", updatedAt: "2026-08-27T00:00:00Z" },
    ]),
    listDailiesUnified: vi.fn().mockResolvedValue([
      {
        id: "daily-2026-08-29",
        date: "2026-08-29",
        updatedAt: "2026-08-29T00:00:00Z",
      },
    ]),
    // #1631: no repeat in the base fixture — the series cases below supply
    // their own, so the counts the other cases assert stay readable.
    fetchAllRoutines: vi.fn().mockResolvedValue([]),
    // #2224: no excerpt in the base fixture — the excerpt case supplies one.
    listNoteExcerptsUnified: vi.fn().mockResolvedValue([]),
    listAllWikiTagsUnified: vi.fn().mockResolvedValue(TAGS),
    listAllTagAssignments: vi.fn().mockResolvedValue(ASSIGNMENTS),
    listAllTagConnections: vi.fn().mockResolvedValue([]),
    ...over,
  });
}

/*
 * Two used tags (#2628): the daily moves from Work to Idle, so the rail reads
 * Idle, Work, Untagged and its first tag is not the one the base fixture uses.
 */
function makeTwoTagDS() {
  return makeDS({
    listAllTagAssignments: vi
      .fn()
      .mockResolvedValue([
        ...ASSIGNMENTS.filter((row) => row.id !== "a-4"),
        {
          id: "a-6",
          itemId: "daily-2026-08-29",
          tagId: "t-idle",
          isDeleted: false,
        },
      ]),
  });
}

/*
 * A tagged repeat (#1631): the tag is on the SERIES, the days are occurrences
 * carrying `routineId`. Dates sit far either side of the real "today" so the
 * "next occurrence" pick is deterministic without freezing the clock.
 */
const SERIES_ASSIGNMENT = {
  id: "a-5",
  itemId: "routine-1",
  tagId: "t-work",
  isDeleted: false,
};

const occurrence = (id: string, date: string) => ({
  id,
  title: "Morning review",
  date,
  routineId: "routine-1",
  updatedAt: "2026-08-28T00:00:00Z",
});

function makeSeriesDS(occurrences: ReturnType<typeof occurrence>[]) {
  return makeDS({
    fetchEvents: vi.fn().mockResolvedValue([
      {
        id: "event-1",
        title: "Standup",
        date: "2026-08-29",
        updatedAt: "2026-08-28T00:00:00Z",
      },
      ...occurrences,
    ]),
    fetchAllRoutines: vi.fn().mockResolvedValue([
      {
        id: "routine-1",
        title: "Morning review",
        updatedAt: "2026-08-28T00:00:00Z",
      },
      // Untagged, so it must stay out of the hub — including the untagged
      // bucket, where its own occurrences already speak for it.
      { id: "routine-loose", title: "Stretch", updatedAt: "2026-08-27" },
    ]),
    listAllTagAssignments: vi
      .fn()
      .mockResolvedValue([...ASSIGNMENTS, SERIES_ASSIGNMENT]),
  });
}

async function renderScreen(ds: DataService = makeDS()) {
  const onNavigateToItem = vi.fn();
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <SyncWrapper>
      <WikiTagsUnifiedProvider dataService={ds}>
        <ConnectScreen dataService={ds} onNavigateToItem={onNavigateToItem} />
      </WikiTagsUnifiedProvider>
    </SyncWrapper>,
  );
  // The rail only exists once both the tag cache and the four item reads land.
  await waitFor(() => screen.getByRole("list", { name: "Tags" }));
  return { onNavigateToItem };
}

/*
 * #1472: a stand-in for the shell's detail panel — registers itself as the
 * portal target the way RightSidebarContents does, so whatever ConnectScreen
 * portals lands in a region the assertions can scope to.
 */
function PanelWell() {
  const { setPortalTarget } = useRightSidebarContext();
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setPortalTarget(ref.current);
    return () => setPortalTarget(null);
  }, [setPortalTarget]);
  return <aside aria-label="Details" ref={ref} />;
}

async function renderWithPanel(ds: DataService = makeDS()) {
  const onNavigateToItem = vi.fn();
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <SyncWrapper>
      <RightSidebarProvider>
        <WikiTagsUnifiedProvider dataService={ds}>
          <ConnectScreen dataService={ds} onNavigateToItem={onNavigateToItem} />
        </WikiTagsUnifiedProvider>
        <PanelWell />
      </RightSidebarProvider>
    </SyncWrapper>,
  );
  await waitFor(() => screen.getByRole("list", { name: "Tags" }));
  const panel = () =>
    within(screen.getByRole("complementary", { name: "Details" }));
  return { onNavigateToItem, panel };
}

/**
 * The rail's rows, by their spelled-out "name: count" labels. The first button
 * in each <li> is the row; the second is its "…" (#1643).
 */
const railLabels = (name = "Tags") =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((li) =>
      within(li).getAllByRole("button")[0].getAttribute("aria-label"),
    );

beforeEach(() => {
  cleanup();
  // #1473: the tag selection outlives the tree on purpose, so it must not
  // outlive a test.
  resetConnectSelection();
});

describe("ConnectScreen", () => {
  it("counts each tag off the four reads, and files the rest as untagged", async () => {
    await renderScreen();
    expect(railLabels()).toEqual(["Work: 4 items", "Untagged: 1 item"]);
    // Idle carries nothing, so it is behind the rail's disclosure (#1643).
    fireEvent.click(screen.getByRole("button", { name: "Unused tags (1)" }));
    expect(railLabels("Unused tags")).toEqual(["Idle: 0 items"]);
  });

  it("keeps trashed rows out of the hub entirely", async () => {
    await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Work: 4 items" }));
    expect(screen.queryByText("Deleted todo")).toBeNull();
    // …and it is not hiding in the untagged bucket either.
    fireEvent.click(screen.getByRole("button", { name: "Untagged: 1 item" }));
    expect(screen.queryByText("Deleted todo")).toBeNull();
  });

  it("labels each read with its own kind", async () => {
    await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Work: 4 items" }));
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.getAttribute("aria-label")),
    ).toEqual([
      "Todo: 1 item",
      "Event: 1 item",
      "Note: 1 item",
      "Daily: 1 item",
    ]);
  });

  it("gives a daily its date as its name and an untitled note the fallback", async () => {
    await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Work: 4 items" }));
    // By accessible NAME, not by text: the date also appears as the event
    // row's trailing detail, and only the daily row is named by it alone.
    expect(
      screen.getByRole("button", { name: /^Sat, August 29(, 2026)?$/ }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Untagged: 1 item" }));
    expect(screen.getByText("Untitled")).toBeTruthy();
  });

  it("routes a row's Go-to button to the shell's item-nav with its role", async () => {
    const { onNavigateToItem } = await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Work: 4 items" }));

    fireEvent.click(
      screen.getByRole("button", { name: "Go to todo: “Draft the PR”" }),
    );
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "task-1",
      role: "task",
      date: undefined,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Go to note: “Migration notes”" }),
    );
    expect(onNavigateToItem).toHaveBeenLastCalledWith({
      id: "note-1",
      role: "note",
      date: undefined,
    });
  });

  it("sends an event's date along, because the Calendar needs it to select", async () => {
    const { onNavigateToItem } = await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Work: 4 items" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Go to event: “Standup”" }),
    );
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "event-1",
      role: "event",
      date: "2026-08-29",
    });
  });

  it("puts the selected tag's breakdown and recent rows in the detail panel (#1472)", async () => {
    const { panel, onNavigateToItem } = await renderWithPanel();
    // #2628 — no click: Desktop opens on the rail's first tag, Work.
    // #2409 — the name moved into the breakdown's heading.
    expect(panel().queryByRole("heading", { level: 2 })).toBeNull();
    expect(
      within(panel().getByRole("region", { name: "Breakdown by kind (Work)" }))
        .getAllByRole("listitem")
        .map((li) => li.textContent),
      // #2601 — the bare number that is drawn, then the words that are read.
    ).toEqual(["Todo11 item", "Event11 item", "Note11 item", "Daily11 item"]);

    // The panel's rows leave the hub the same way the main pane's do.
    fireEvent.click(
      within(
        panel().getByRole("region", { name: "Recently tagged" }),
      ).getByRole("button", { name: /Standup/ }),
    );
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "event-1",
      role: "event",
      date: "2026-08-29",
    });
  });

  it("re-opens the tag the user had picked after a section switch (#1473)", async () => {
    await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Work: 4 items" }));
    expect(
      screen.getByRole("heading", { level: 2, name: "Work" }),
    ).toBeTruthy();

    // A section switch unmounts the body (sectionDescriptors mounts it inside
    // the switch) and mounts it afresh on the way back. Same DataService, same
    // Provider tree, no props that could carry the selection across.
    cleanup();
    await renderScreen();
    expect(
      screen.getByRole("heading", { level: 2, name: "Work" }),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button", { name: /Draft the PR/ }).length,
    ).toBeGreaterThan(0);
  });

  it("comes back on the first tag when the store holds none (#2628)", async () => {
    await renderScreen(makeTwoTagDS());
    fireEvent.click(screen.getByRole("button", { name: "Work: 3 items" }));
    cleanup();
    // The store cannot tell "cleared" from "never picked"; both open on the
    // rail's first tag, which is Idle here.
    resetConnectSelection();
    await renderScreen(makeTwoTagDS());
    screen.getByRole("heading", { level: 2, name: "Idle" });
  });

  it("reads exactly the five item lists, once", async () => {
    const ds = makeDS();
    await renderScreen(ds);
    for (const method of [
      "fetchTodoTree",
      "fetchEvents",
      "listNotesUnified",
      "listDailiesUnified",
      "fetchAllRoutines",
    ] as const) {
      expect(ds[method]).toHaveBeenCalledTimes(1);
    }
  });
});

/*
 * The first tag on Desktop (#2628). The wide layout used to open on a hint in
 * the pane and an empty panel; it now opens on the rail's first tag unless a
 * tag was already picked. The phone keeps its list-first layout.
 */
describe("ConnectScreen — opening on the first tag (#2628)", () => {
  /** jsdom has no matchMedia, and useMediaQuery falls back to wide without it. */
  function setNarrow() {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: (query: string) => ({
        matches: false,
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

  it("selects the rail's first tag and fills the panel with it", async () => {
    const { panel } = await renderWithPanel(makeTwoTagDS());
    expect(railLabels()).toEqual([
      "Idle: 1 item",
      "Work: 3 items",
      "Untagged: 1 item",
    ]);
    screen.getByRole("heading", { level: 2, name: "Idle" });
    panel().getByRole("region", { name: "Breakdown by kind (Idle)" });
    expect(
      screen.queryByText("Pick a tag to see everything filed under it."),
    ).toBeNull();
    // Written through like any pick, so a section switch comes back to it.
    expect(getConnectTagSelection()).toBe("t-idle");
  });

  it("keeps the tag picked earlier in the run", async () => {
    setConnectTagSelection("t-work");
    await renderScreen(makeTwoTagDS());
    screen.getByRole("heading", { level: 2, name: "Work" });
    expect(getConnectTagSelection()).toBe("t-work");
  });

  it("treats a stored tag that has gone as no pick", async () => {
    setConnectTagSelection("t-gone");
    await renderScreen(makeTwoTagDS());
    screen.getByRole("heading", { level: 2, name: "Idle" });
  });

  it("never opens the untagged bucket on its own", async () => {
    await renderScreen(
      makeDS({ listAllTagAssignments: vi.fn().mockResolvedValue([]) }),
    );
    expect(railLabels()).toEqual(["Untagged: 5 items"]);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(getConnectTagSelection()).toBeNull();
  });

  it("leaves the phone on the list", async () => {
    setNarrow();
    try {
      await renderScreen(makeTwoTagDS());
      expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
      expect(getConnectTagSelection()).toBeNull();
    } finally {
      Reflect.deleteProperty(window, "matchMedia");
    }
  });
});

/*
 * The failed first read and the empty hub (#2604). A read that never landed
 * used to leave the hub looking empty, which says "no tags yet" about data
 * that was never read.
 */
describe("ConnectScreen — a failed read and an empty hub (#2604)", () => {
  function renderBare(ds: DataService) {
    const { wrapper: SyncWrapper } = createBumpableSync();
    render(
      <SyncWrapper>
        <WikiTagsUnifiedProvider dataService={ds}>
          <ConnectScreen dataService={ds} onNavigateToItem={vi.fn()} />
        </WikiTagsUnifiedProvider>
      </SyncWrapper>,
    );
  }

  it("shows the danger card instead of an empty hub, and reads again on Retry", async () => {
    const fetchTodoTree = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValue([
        { id: "task-1", title: "Draft the PR", updatedAt: "2026-08-28" },
      ]);
    const ds = makeDS({ fetchTodoTree });
    renderBare(ds);

    const card = await screen.findByRole("alert");
    within(card).getByText("Could not load the tags");
    expect(screen.queryByRole("list", { name: "Tags" })).toBeNull();
    expect(screen.queryByText("No tags or items yet.")).toBeNull();
    expect(fetchTodoTree).toHaveBeenCalledTimes(1);

    fireEvent.click(within(card).getByRole("button", { name: "Retry" }));

    await waitFor(() => screen.getByRole("list", { name: "Tags" }));
    expect(fetchTodoTree).toHaveBeenCalledTimes(2);
    expect(ds.fetchEvents).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // #2850: the items landed but the tag list did not. The hub used to say
  // "No tags or items yet." about rows it had just read.
  it("shows the card when only the tag list fails, and reads the tags again on Retry", async () => {
    const listAllWikiTagsUnified = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValue(TAGS);
    const ds = makeDS({ listAllWikiTagsUnified });
    renderBare(ds);

    const card = await screen.findByRole("alert");
    within(card).getByText("Could not load the tags");
    expect(screen.queryByRole("list", { name: "Tags" })).toBeNull();
    expect(screen.queryByText("No tags or items yet.")).toBeNull();
    expect(listAllWikiTagsUnified).toHaveBeenCalledTimes(1);

    fireEvent.click(within(card).getByRole("button", { name: "Retry" }));

    await waitFor(() => screen.getByRole("list", { name: "Tags" }));
    expect(listAllWikiTagsUnified).toHaveBeenCalledTimes(2);
    expect(railLabels()).toEqual(["Work: 4 items", "Untagged: 1 item"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the card up when the tag list fails again on Retry", async () => {
    const listAllWikiTagsUnified = vi
      .fn()
      .mockRejectedValue(new Error("network down"));
    renderBare(makeDS({ listAllWikiTagsUnified }));

    const card = await screen.findByRole("alert");
    fireEvent.click(within(card).getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(listAllWikiTagsUnified).toHaveBeenCalledTimes(2),
    );
    // Let the rejected refresh settle before reading the screen.
    await act(async () => {});
    screen.getByRole("alert");
    expect(screen.queryByRole("list", { name: "Tags" })).toBeNull();
  });

  it("keeps the rows on screen when a later read fails", async () => {
    const { wrapper: SyncWrapper, sync } = createBumpableSync();
    const fetchTodoTree = vi
      .fn()
      .mockResolvedValueOnce([
        { id: "task-1", title: "Draft the PR", updatedAt: "2026-08-28" },
      ])
      .mockRejectedValue(new Error("network down"));
    const ds = makeDS({ fetchTodoTree });
    render(
      <SyncWrapper>
        <WikiTagsUnifiedProvider dataService={ds}>
          <ConnectScreen dataService={ds} onNavigateToItem={vi.fn()} />
        </WikiTagsUnifiedProvider>
      </SyncWrapper>,
    );
    await waitFor(() => screen.getByRole("list", { name: "Tags" }));

    act(() => sync.bump("todos"));
    await waitFor(() => expect(fetchTodoTree).toHaveBeenCalledTimes(2));
    screen.getByRole("list", { name: "Tags" });
    expect(screen.queryByText("Could not load the tags")).toBeNull();
  });

  it("guides an empty hub from the items pane only, and its button starts a name", async () => {
    const none = vi.fn().mockResolvedValue([]);
    renderBare(
      makeDS({
        fetchTodoTree: none,
        fetchEvents: none,
        listNotesUnified: none,
        listDailiesUnified: none,
        listAllWikiTagsUnified: none,
        listAllTagAssignments: none,
      }),
    );

    await screen.findByText("No tags or items yet.");
    expect(screen.getAllByText("No tags or items yet.")).toHaveLength(1);
    // #2628's first-tag pick has nothing to open, so the guide stays.
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add a tag" }));
    expect(document.activeElement).toBe(
      screen.getByLabelText("Enter a tag name"),
    );
  });
});

/*
 * Repeating items (#1631). The tag the user attaches to a repeat is written to
 * the series, so before this the hub joined it against occurrence ids, matched
 * nothing, and showed the repeat nowhere while its days piled into "untagged".
 */
describe("ConnectScreen — repeating items", () => {
  it("shows a tagged repeat as ONE row, counted once, whatever the run length", async () => {
    await renderScreen(
      makeSeriesDS([
        occurrence("event-r1", "2099-01-01"),
        occurrence("event-r2", "2099-02-01"),
        occurrence("event-r3", "2020-01-01"),
      ]),
    );
    expect(railLabels()).toEqual(["Work: 5 items", "Untagged: 1 item"]);
    fireEvent.click(screen.getByRole("button", { name: "Work: 5 items" }));
    // One Event group holding the one-off AND the series — not four rows.
    expect(
      screen
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.getAttribute("aria-label")),
    ).toEqual([
      "Todo: 1 item",
      "Event: 2 items",
      "Note: 1 item",
      "Daily: 1 item",
    ]);
    expect(
      screen.getAllByRole("button", { name: "Go to event: “Morning review”" }),
    ).toHaveLength(1);
  });

  it("keeps the repeat's days out of the untagged bucket", async () => {
    await renderScreen(
      makeSeriesDS([
        occurrence("event-r1", "2099-01-01"),
        occurrence("event-r2", "2020-01-01"),
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Untagged: 1 item" }));
    // Only the untitled note is in there — not the occurrences, and not the
    // untagged series either.
    expect(screen.getByText("Untitled")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Morning review/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Stretch/ })).toBeNull();
  });

  it("opens the repeat at its NEXT day, which is what the Calendar can select", async () => {
    const { onNavigateToItem } = await renderScreen(
      makeSeriesDS([
        occurrence("event-past", "2020-01-01"),
        occurrence("event-next", "2099-01-01"),
        occurrence("event-later", "2099-02-01"),
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Work: 5 items" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Go to event: “Morning review”" }),
    );
    // The routine id itself would highlight nothing — the row is FILED under
    // it but OPENS the occurrence.
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "event-next",
      role: "event",
      date: "2099-01-01",
    });
  });

  it("falls back to the most recent past day for a repeat that has stopped", async () => {
    const { onNavigateToItem } = await renderScreen(
      makeSeriesDS([
        occurrence("event-old", "2020-01-01"),
        occurrence("event-last", "2020-02-01"),
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Work: 5 items" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Go to event: “Morning review”" }),
    );
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "event-last",
      role: "event",
      date: "2020-02-01",
    });
  });
});
/*
 * Editing tags from the hub (#1643), migrated from web/tests/tagEditorActions
 * when D-20260912-main-1 retired the modal that suite drove.
 *
 * What is pinned here is the half that lives on THIS side of the view's props:
 * the real `useWikiTagsUnifiedAPI` turning each callback into one DataService
 * call. Three of the identity writes land on the SAME method
 * (`updateWikiTagUnified`) and differ only by which key is in the patch, so a
 * copy-paste slip there — a colour arriving as `{ name }` — leaves every view
 * test green while the tag comes back renamed to "#e11d48".
 *
 * So the cases below assert the method, its arguments, AND that no sibling
 * write fired: rendering the real hook is what makes "only this one" mean
 * anything.
 */

/** Every write a click in this screen can reach — the "no sibling" pool. */
const WRITE_METHODS = [
  "createWikiTagUnified",
  "updateWikiTagUnified",
  "softDeleteWikiTagUnified",
  "unassignTagFromItem",
  "assignTagToItem",
  "createItemLink",
  "deleteItemLink",
] as const;

function makeWritableDS() {
  const writes: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of WRITE_METHODS) {
    // Every write resolves with a tag-shaped row: the hook folds the result
    // back into its local list, so `undefined` would take the screen down
    // before the assertion runs.
    writes[method] = vi.fn(async () => ({ ...TAGS[0] }));
  }
  return { ds: makeDS(writes), writes };
}

/** Asserts exactly one write method fired, with exactly these arguments. */
function expectOnlyWrite(
  writes: Record<string, ReturnType<typeof vi.fn>>,
  method: string,
  args: unknown[],
) {
  expect(writes[method].mock.calls).toEqual([args]);
  for (const other of WRITE_METHODS) {
    if (other === method) continue;
    expect(writes[other]).not.toHaveBeenCalled();
  }
}

/** Opens a tag in the hub (a selection, not a write). */
const openTag = (label: string) =>
  fireEvent.click(screen.getByRole("button", { name: label }));

/** Opens the edit block on the selected tag through the header's pencil. */
const openEditor = () =>
  fireEvent.click(screen.getByRole("button", { name: "Edit this tag" }));

const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("ConnectScreen — creating a tag", () => {
  it("sends the typed name and nothing else", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    fireEvent.change(screen.getByLabelText("Enter a tag name"), {
      target: { value: "Recipes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(writes.createWikiTagUnified).toHaveBeenCalled());
    // The id is minted host-side (generateId("tag")), so the shape is what can
    // be pinned — a colourless new tag, created under a tag-prefixed id.
    expectOnlyWrite(writes, "createWikiTagUnified", [
      expect.stringMatching(/^tag-/) as unknown,
      "Recipes",
      null,
    ]);
  });

  it("selects the new tag and shows it under Unused tags (#1848)", async () => {
    // A tag made here has nothing filed under it, so it sorts into the
    // collapsed "Unused tags" — where, before #1848, nothing showed it existed.
    const ds = makeDS({
      createWikiTagUnified: vi.fn(
        async (id: string, name: string, color: string | null) => ({
          id,
          name,
          color,
          icon: null,
          isDeleted: false,
        }),
      ),
    });
    await renderScreen(ds);

    fireEvent.change(screen.getByLabelText("Enter a tag name"), {
      target: { value: "Recipes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    const row = await within(
      await screen.findByRole("list", { name: "Unused tags" }),
    ).findByRole("button", { name: "Recipes: 0 items" });
    expect(row.getAttribute("aria-current")).toBe("true");
  });

  it("writes nothing for a blank name", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    fireEvent.change(screen.getByLabelText("Enter a tag name"), {
      target: { value: "   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    for (const method of WRITE_METHODS) {
      expect(writes[method]).not.toHaveBeenCalled();
    }
  });
});

describe("ConnectScreen — the save button routes each field to its own patch", () => {
  it("rename → updateWikiTagUnified(id, { name })", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Work log" },
    });
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", [
      "t-work",
      { name: "Work log" },
    ]);
  });

  it("colour → updateWikiTagUnified(id, { color }), carrying the swatch pressed", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    // Each swatch is labelled with its own hex, so the value asserted below is
    // read off the button that was pressed rather than restated here.
    // The first button is the circle for no colour (#3168).
    const swatch = within(
      screen.getByRole("group", { name: "Color" }),
    ).getAllByRole("button")[1];
    const hex = swatch.getAttribute("aria-label");
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    fireEvent.click(swatch);
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", ["t-work", { color: hex }]);
  });

  it("icon → updateWikiTagUnified(id, { icon }), carrying the glyph pressed", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    // #2389 — the icons are a one-row strip; the whole list is in the panel
    // that "Show more" opens. The glyphs there are `option`s, not bare buttons,
    // since #1701 put a search field on the panel: they are the listbox that
    // field drives. Asking for buttons would hand back the "Default icon" row.
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const choice = within(
      screen.getByRole("dialog", { name: "Emoji and icons" }),
    ).getAllByRole("option")[0];
    const icon = choice.getAttribute("aria-label");
    fireEvent.click(choice);
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", ["t-work", { icon }]);
  });

  it("emoji → the same { icon } patch, and the tag wears it (#3168)", async () => {
    const { ds, writes } = makeWritableDS();
    writes.updateWikiTagUnified.mockImplementation(
      async (_id: string, patch: object) => ({ ...TAGS[0], ...patch }),
    );
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "すし" },
    });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    // The draft is what the strip shows; nothing is written yet.
    expect(writes.updateWikiTagUnified).not.toHaveBeenCalled();
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", ["t-work", { icon: "🍣" }]);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Work: 4 items" }).textContent,
      ).toContain("🍣"),
    );
  });

  it("icon name from the other tab → the same patch", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    fireEvent.click(screen.getByRole("tab", { name: "Icons" }));
    fireEvent.click(screen.getByRole("option", { name: "Dumbbell" }));
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", [
      "t-work",
      { icon: "Dumbbell" },
    ]);
  });

  it("keeps two moved fields in two patches, both aimed at the open tag", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Work log" },
    });
    const swatch = within(
      screen.getByRole("group", { name: "Color" }),
    ).getAllByRole("button")[1];
    const hex = swatch.getAttribute("aria-label");
    fireEvent.click(swatch);
    save();

    await waitFor(() =>
      expect(writes.updateWikiTagUnified).toHaveBeenCalledTimes(2),
    );
    // Name first, then colour — the order the panel has always written in, and
    // both on t-work rather than on whatever was selected before.
    expect(writes.updateWikiTagUnified.mock.calls).toEqual([
      ["t-work", { name: "Work log" }],
      ["t-work", { color: hex }],
    ]);
    expect(writes.softDeleteWikiTagUnified).not.toHaveBeenCalled();
  });

  it("acts on the tag that is open, not the one opened before it", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    // Idle is an unused tag, so reaching it means opening the disclosure —
    // which is exactly why that run stays reachable (#1643 / D4).
    fireEvent.click(screen.getByRole("button", { name: "Unused tags (1)" }));
    openTag("Idle: 0 items");
    openEditor();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Idle hands" },
    });
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", [
      "t-idle",
      { name: "Idle hands" },
    ]);
  });
});

describe("ConnectScreen — removing a tag", () => {
  it("heads the question and offers ×, Cancel and Delete (#2605)", async () => {
    await renderScreen();

    fireEvent.click(screen.getByRole("button", { name: "Work: Tag actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete tag" }));

    const dialog = within(
      await screen.findByRole("dialog", { name: "Delete tag" }),
    );
    dialog.getByRole("heading", { name: "Delete tag" });
    dialog.getByText(
      "“Work” will be deleted. It is removed from every item carrying it.",
    );
    expect(
      dialog
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["Close", "Cancel", "Delete"]);
  });

  it("asks first, then soft-deletes — never a hard write", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    fireEvent.click(screen.getByRole("button", { name: "Work: Tag actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete tag" }));
    // Nothing is written until the question is answered.
    expect(writes.softDeleteWikiTagUnified).not.toHaveBeenCalled();

    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete",
      }),
    );

    await waitFor(() =>
      expect(writes.softDeleteWikiTagUnified).toHaveBeenCalled(),
    );
    expectOnlyWrite(writes, "softDeleteWikiTagUnified", ["t-work"]);
  });

  it.each(["Cancel", "Close"])(
    "leaves the tag alone when the question is refused with %s",
    async (refusal) => {
      const { ds, writes } = makeWritableDS();
      await renderScreen(ds);

      fireEvent.click(
        screen.getByRole("button", { name: "Work: Tag actions" }),
      );
      fireEvent.click(screen.getByRole("menuitem", { name: "Delete tag" }));
      fireEvent.click(
        within(await screen.findByRole("dialog")).getByRole("button", {
          name: refusal,
        }),
      );

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      for (const method of WRITE_METHODS) {
        expect(writes[method]).not.toHaveBeenCalled();
      }
    },
  );
});

/*
 * #1676 — the rail row's right-click opens the "…" menu at the pointer. The
 * view suite pins that the SAME menu opens; these pin that each item then ends
 * in the SAME write the "…" path produces, through the real hook.
 */
describe("ConnectScreen — the row's right-click menu", () => {
  /** Right-clicks a rail row and says whether the native menu was suppressed. */
  const rightClickRow = (label: string) => {
    const row = screen
      .getByRole("button", { name: label })
      .closest("li") as HTMLElement;
    const event = createEvent.contextMenu(row, { clientX: 40, clientY: 60 });
    fireEvent(row, event);
    return event.defaultPrevented;
  };

  it("opens the tag menu and keeps the browser's own menu out", async () => {
    await renderScreen();
    expect(rightClickRow("Work: 4 items")).toBe(true);
    screen.getByRole("menu", { name: "Work: Tag actions" });
  });

  it("renames through the menu with the same patch as the …", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    rightClickRow("Work: 4 items");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit tag" }));
    fireEvent.change(await screen.findByLabelText("Name"), {
      target: { value: "Work log" },
    });
    save();

    await waitFor(() => expect(writes.updateWikiTagUnified).toHaveBeenCalled());
    expectOnlyWrite(writes, "updateWikiTagUnified", [
      "t-work",
      { name: "Work log" },
    ]);
  });

  it("recolours and re-icons through the menu with the same patches", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    // #1886 — one "Edit tag" opens the whole block; colour and icon are both
    // in it.
    rightClickRow("Work: 4 items");
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit tag" }));
    const swatch = within(
      await screen.findByRole("group", { name: "Color" }),
    ).getAllByRole("button")[1];
    const hex = swatch.getAttribute("aria-label");
    fireEvent.click(swatch);

    // Through the panel, as above — see the note in the save-button suite.
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    const choice = within(
      screen.getByRole("dialog", { name: "Emoji and icons" }),
    ).getAllByRole("option")[0];
    const icon = choice.getAttribute("aria-label");
    fireEvent.click(choice);
    save();

    await waitFor(() =>
      expect(writes.updateWikiTagUnified).toHaveBeenCalledTimes(2),
    );
    expect(writes.updateWikiTagUnified.mock.calls).toEqual([
      ["t-work", { icon }],
      ["t-work", { color: hex }],
    ]);
  });

  it("deletes through the menu only after the same question", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    rightClickRow("Work: 4 items");
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete tag" }));
    expect(writes.softDeleteWikiTagUnified).not.toHaveBeenCalled();
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete",
      }),
    );

    await waitFor(() =>
      expect(writes.softDeleteWikiTagUnified).toHaveBeenCalled(),
    );
    expectOnlyWrite(writes, "softDeleteWikiTagUnified", ["t-work"]);
  });

  it("leaves the untagged bucket's native menu alone", async () => {
    await renderScreen();
    expect(rightClickRow("Untagged: 1 item")).toBe(false);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

/*
 * #1644 — bulk selection and merging, through the real hook: which rows a
 * checkbox names, which write each bar action becomes, and how many times.
 */
/*
 * #1645 — a row click now SELECTS (plan assumption 1) and the right panel
 * switches to that item's relations. What is pinned here is the swap of
 * meanings (click vs "Go to …" / double click) and the one write the panel
 * adds.
 */
describe("ConnectScreen — the relations panel", () => {
  const openWork = () => openTag("Work: 4 items");

  it("selects a clicked row instead of leaving the hub", async () => {
    const { onNavigateToItem, panel } = await renderWithPanel();
    openWork();

    fireEvent.click(screen.getByRole("button", { name: /^Standup/ }));

    expect(onNavigateToItem).not.toHaveBeenCalled();
    // The panel swapped the tag's breakdown for the row's neighbourhood.
    panel().getByRole("heading", { name: "Standup" });
    panel().getByRole("region", { name: "Links (0)" });
  });

  it("still leaves the hub by the Go-to button or a double click", async () => {
    const { onNavigateToItem } = await renderWithPanel();
    openWork();

    fireEvent.click(
      screen.getByRole("button", { name: "Go to event: “Standup”" }),
    );
    fireEvent.doubleClick(screen.getByRole("button", { name: /^Standup/ }));

    expect(onNavigateToItem.mock.calls).toEqual([
      [{ id: "event-1", role: "event", date: "2026-08-29" }],
      [{ id: "event-1", role: "event", date: "2026-08-29" }],
    ]);
  });

  it("lists the rows sharing a tag with the selected one", async () => {
    const { panel } = await renderWithPanel();
    openWork();
    fireEvent.click(screen.getByRole("button", { name: /^Standup/ }));

    // Everything else under Work, minus the row itself.
    panel().getByRole("region", { name: "Items sharing a tag (3)" });
  });

  it("links the selected row to the item picked in the panel", async () => {
    const { ds, writes } = makeWritableDS();
    const { panel } = await renderWithPanel(ds);
    openWork();
    fireEvent.click(screen.getByRole("button", { name: /^Standup/ }));

    fireEvent.click(panel().getByRole("button", { name: "Add a link" }));
    const picker = within(
      panel().getByRole("dialog", { name: "Link to an item" }),
    );
    fireEvent.change(picker.getByLabelText("Search by title…"), {
      target: { value: "Migration" },
    });
    fireEvent.click(picker.getByRole("button", { name: /Migration notes/ }));

    await waitFor(() => expect(writes.createItemLink).toHaveBeenCalled());
    // (linkId, from = the selected row, to = the picked one, origin)
    const call = writes.createItemLink.mock.calls[0];
    expect([call[1], call[2]]).toEqual(["event-1", "note-1"]);
  });

  /*
   * #1734: the brief's M5 heads the picker's rows with "Candidates (N)". The
   * count has to follow the search, not the whole pool — a heading frozen at
   * the unfiltered number is the failure this pins.
   */
  it("heads the picker's rows with the count the search left", async () => {
    const { panel } = await renderWithPanel();
    openWork();
    fireEvent.click(screen.getByRole("button", { name: /^Standup/ }));

    fireEvent.click(panel().getByRole("button", { name: "Add a link" }));
    const picker = within(
      panel().getByRole("dialog", { name: "Link to an item" }),
    );
    picker.getByRole("heading", { name: /^Candidates \(\d+\)$/ });

    fireEvent.change(picker.getByLabelText("Search by title…"), {
      target: { value: "Migration" },
    });
    picker.getByRole("heading", { name: "Candidates (1)" });

    fireEvent.change(picker.getByLabelText("Search by title…"), {
      target: { value: "nothing matches this" },
    });
    picker.getByRole("heading", { name: "Candidates (0)" });
    picker.getByText("No matching item");
  });

  it("goes back to the tag's breakdown", async () => {
    const { panel } = await renderWithPanel();
    openWork();
    fireEvent.click(screen.getByRole("button", { name: /^Standup/ }));
    fireEvent.click(panel().getByRole("button", { name: "Back to this tag" }));

    panel().getByRole("region", { name: "Breakdown by kind (Work)" });
  });
});

describe("ConnectScreen — bulk tag operations", () => {
  const check = (title: string) =>
    fireEvent.click(
      screen.getByRole("checkbox", { name: `Select “${title}”` }),
    );

  const checkThree = () => {
    check("Draft the PR");
    check("Standup");
    check("Migration notes");
  };

  /** #2224 — the squares are behind the header's "Select". */
  const startSelecting = () =>
    fireEvent.click(screen.getByRole("button", { name: "Select" }));

  const squares = () =>
    screen
      .queryAllByRole("checkbox")
      .filter((box) => box.getAttribute("aria-label")?.startsWith("Select “"));

  /*
   * #2224 DoD — no square until "Select" is pressed, one per row after it, and
   * "Done selecting" drops whatever was checked. (Until #2224 every row drew
   * its box from the start; the round completion checkbox on a todo row is a
   * different control and stays.)
   */
  it("draws no square until Select is pressed, and Done selecting clears", async () => {
    await renderScreen();
    openTag("Work: 4 items");
    expect(squares()).toHaveLength(0);

    startSelecting();
    expect(squares()).toHaveLength(4);
    check("Standup");
    screen.getByText("1 selected");

    fireEvent.click(screen.getByRole("button", { name: "Done selecting" }));
    expect(squares()).toHaveLength(0);
    expect(screen.queryByText("1 selected")).toBeNull();

    // Back on: nothing is still checked from before.
    startSelecting();
    expect(
      squares().map((box) => box.getAttribute("aria-checked")),
    ).toEqual(["false", "false", "false", "false"]);
  });

  /*
   * #2224 DoD — on Desktop the bar is in the tag rail, above the add row, so
   * checking a row does not change the items pane at all: no bar is laid out
   * under the list, and the rows keep their place. jsdom has no layout, so
   * "keeps their place" is pinned as "the pane's own children do not change".
   */
  it("puts the bar in the rail on Desktop, so the item rows stay put", async () => {
    await renderScreen();
    openTag("Work: 4 items");
    startSelecting();

    const items = document.querySelector("[data-taghub-items]");
    if (!(items instanceof HTMLElement)) throw new Error("no items pane");
    const pane = items.parentElement as HTMLElement;
    const before = [...pane.children];

    check("Standup");
    const bar = screen.getByRole("toolbar", { name: "Selected items" });

    expect([...pane.children]).toEqual(before);
    expect(pane.contains(bar)).toBe(false);
    // In the rail, directly above the add row.
    const addField = screen.getByLabelText("Enter a tag name");
    expect(
      bar.compareDocumentPosition(addField) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const rail = screen.getByRole("list", { name: "Tags" }).closest(
      ".border-r",
    );
    expect(rail?.contains(bar)).toBe(true);
    expect(bar.getAttribute("data-taghub-selection-bar")).toBe("rail");
    // Count and clear on top, then add / move / remove stacked.
    const buttons = within(bar)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(buttons).toEqual([
      "Clear selection",
      "Add a tag",
      "Move to another tag",
      "Remove this tag",
    ]);
  });

  it("adds a picked tag to each of three checked rows", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    startSelecting();
    checkThree();

    screen.getByText("3 selected");
    fireEvent.click(screen.getByRole("button", { name: "Add a tag" }));
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Add a tag to the selection" }),
      ).getByRole("button", { name: "Idle" }),
    );

    await waitFor(() =>
      expect(writes.assignTagToItem).toHaveBeenCalledTimes(3),
    );
    expect(
      writes.assignTagToItem.mock.calls.map((call) => [call[1], call[2]]),
    ).toEqual([
      ["task-1", "t-idle"],
      ["event-1", "t-idle"],
      ["note-1", "t-idle"],
    ]);
    // The selection is spent once the write finishes.
    await waitFor(() => expect(screen.queryByText("3 selected")).toBeNull());
  });

  it("creates the typed tag once, then adds it to each checked row", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    startSelecting();
    checkThree();

    fireEvent.click(screen.getByRole("button", { name: "Add a tag" }));
    fireEvent.change(screen.getByLabelText("Search or create a tag…"), {
      target: { value: "Recipes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create “Recipes”" }));

    await waitFor(() =>
      expect(writes.assignTagToItem).toHaveBeenCalledTimes(3),
    );
    expect(writes.createWikiTagUnified).toHaveBeenCalledTimes(1);
    expect(writes.createWikiTagUnified.mock.calls[0][1]).toBe("Recipes");
  });

  it("offers no remove or move on the untagged bucket", async () => {
    await renderScreen();
    openTag("Untagged: 1 item");
    startSelecting();
    check("Untitled");

    screen.getByRole("button", { name: "Add a tag" });
    expect(
      screen.queryByRole("button", { name: "Remove this tag" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Move to another tag" }),
    ).toBeNull();
  });

  it("clears the selection on Esc", async () => {
    await renderScreen();
    openTag("Work: 4 items");
    startSelecting();
    check("Standup");
    screen.getByText("1 selected");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("1 selected")).toBeNull();
    expect(
      screen
        .getByRole("checkbox", { name: "Select “Standup”" })
        .getAttribute("aria-checked"),
    ).toBe("false");
  });

  it("offers edit and delete only — the merge is gone (#1886)", async () => {
    await renderScreen();

    fireEvent.click(screen.getByRole("button", { name: "Work: Tag actions" }));
    expect(
      within(screen.getByRole("menu", { name: "Work: Tag actions" }))
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Edit tag", "Delete tag"]);
  });
});

describe("ConnectScreen — what writes nothing", () => {
  it("opening a tag, and opening its editor, are navigation", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);

    openTag("Work: 4 items");
    openEditor();

    screen.getByLabelText("Name");
    for (const method of WRITE_METHODS) {
      expect(writes[method]).not.toHaveBeenCalled();
    }
  });

  it("typing without saving leaves the tag alone", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();

    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Work log" },
    });

    // The block says so on screen — Save turns on, with no "Unsaved" text
    // any more (#2603); the service has heard nothing (#715 — blur stopped
    // committing, the button is the only commit).
    expect(
      (screen.getByRole("button", { name: "Save" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(screen.queryByText("Unsaved")).toBeNull();
    for (const method of WRITE_METHODS) {
      expect(writes[method]).not.toHaveBeenCalled();
    }
  });

  it("Cancel closes the editor and throws the typed name away (#2603)", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Work log" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Name")).toBeNull();
    // Reopened, the block shows the stored name, not the dropped draft.
    openEditor();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe(
      "Work",
    );
    // A dropped draft never asks before switching tags.
    openTag("Untagged: 1 item");
    expect(
      screen.queryByRole("heading", { level: 2, name: "Work" }),
    ).toBeNull();
    for (const method of WRITE_METHODS) {
      expect(writes[method]).not.toHaveBeenCalled();
    }
  });

  it("asks before a draft is thrown away by picking another tag (#740)", async () => {
    const { ds, writes } = makeWritableDS();
    await renderScreen(ds);
    openTag("Work: 4 items");
    openEditor();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Work log" },
    });

    openTag("Untagged: 1 item");
    // The selection has NOT moved: refusing has to leave the screen as it was.
    expect(
      screen.getByRole("heading", { level: 2, name: "Work" }),
    ).toBeTruthy();
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Discard",
      }),
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Untagged" }),
    ).toBeTruthy();

    for (const method of WRITE_METHODS) {
      expect(writes[method]).not.toHaveBeenCalled();
    }
  });
});

/*
 * "Open this tag" from outside (#2395: the note header's panel, through the
 * shell's openTagInConnect). The shell writes the store and raises the intent
 * together, so these cases do the same before handing the intent over.
 */
describe("ConnectScreen — a tag asked for from outside (#2395)", () => {
  function renderAsked(ds: DataService, pending: string | null) {
    const onConsume = vi.fn();
    const { wrapper: SyncWrapper } = createBumpableSync();
    const tree = (pendingTag: string | null) => (
      <SyncWrapper>
        <WikiTagsUnifiedProvider dataService={ds}>
          <ConnectScreen
            dataService={ds}
            onNavigateToItem={vi.fn()}
            pendingSelectTagId={pendingTag}
            onConsumePendingTag={onConsume}
          />
        </WikiTagsUnifiedProvider>
      </SyncWrapper>
    );
    const { rerender } = render(tree(pending));
    return {
      onConsume,
      // What the shell does: raise it, then clear it once consumed.
      ask: (tagId: string) => {
        setConnectTagSelection(tagId);
        rerender(tree(tagId));
        rerender(tree(null));
      },
    };
  }

  const railReady = () =>
    waitFor(() => screen.getByRole("list", { name: "Tags" }));

  it("opens on it when the section switch mounts the screen fresh", async () => {
    setConnectTagSelection("t-work");
    const { onConsume } = renderAsked(makeDS(), "t-work");
    await railReady();

    screen.getByRole("heading", { level: 2, name: "Work" });
    expect(onConsume).toHaveBeenCalled();
  });

  it("moves to it on a screen that is already up", async () => {
    const { onConsume, ask } = renderAsked(makeDS(), null);
    await railReady();
    // #2628 — up on the rail's first tag, so the ask has somewhere to move.
    screen.getByRole("heading", { level: 2, name: "Work" });

    ask("t-idle");

    screen.getByRole("heading", { level: 2, name: "Idle" });
    expect(onConsume).toHaveBeenCalled();
    expect(getConnectTagSelection()).toBe("t-idle");
  });

  it("opens on the asked tag, not the rail's first one (#2628)", async () => {
    setConnectTagSelection("t-work");
    renderAsked(makeTwoTagDS(), "t-work");
    await railReady();

    screen.getByRole("heading", { level: 2, name: "Work" });
    expect(getConnectTagSelection()).toBe("t-work");
  });

  it("asks before a pending draft goes, and leaves everything if refused", async () => {
    const { ds } = makeWritableDS();
    const { ask } = renderAsked(ds, null);
    await railReady();
    openTag("Work: 4 items");
    openEditor();
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Work log" },
    });

    ask("t-idle");

    // Asked, not moved, and the store the shell wrote ahead is back in step.
    screen.getByRole("heading", { level: 2, name: "Work" });
    expect(getConnectTagSelection()).toBe("t-work");
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Discard",
      }),
    );
    screen.getByRole("heading", { level: 2, name: "Idle" });
    expect(getConnectTagSelection()).toBe("t-idle");
  });
});
