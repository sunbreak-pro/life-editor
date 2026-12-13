import { useEffect, useRef, type JSX } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  within,
} from "@testing-library/react";
import {
  ItemPanelProvider,
  RightSidebarProvider,
  WikiTagsUnifiedProvider,
  i18n,
  resetConnectSelection,
  useItemPanelContext,
  useRightSidebarContext,
  type DataService,
} from "@life-editor/shared";
import { ConnectScreen } from "../src/connect/ConnectScreen";
import { createBumpableSync, stubDataService } from "./helpers";

/*
 * The tag hub's rows after the Claude Design prototype (#2224), through the
 * real host: which day and time each kind puts at its left edge, the order
 * that day gives, the note excerpt read, a done todo, the round checkbox's
 * write, and a right-click opening the Schedule's editor over this screen.
 *
 * The derivation's ordering rule is pinned on the pure function as well
 * (shared/tests/tagHubModel.test.ts); this suite pins that the HOST feeds it
 * the right day per kind.
 *
 * Times are built from local Date parts, so the "local day / HH:MM" the host
 * derives is the same in any time zone the suite runs in.
 */

const local = (y: number, m: number, d: number, h: number, min: number) =>
  new Date(y, m - 1, d, h, min).toISOString();

const TAGS = [
  { id: "t-work", name: "Work", color: null, icon: null, isDeleted: false },
];

const IDS = [
  "task-done",
  "task-open",
  "task-undated",
  "event-1",
  "event-allday",
  "event-rep",
  "note-1",
  "daily-2026-08-26",
];

const ASSIGNMENTS = IDS.map((itemId, i) => ({
  id: `a-${i}`,
  itemId,
  tagId: "t-work",
  isDeleted: false,
}));

function makeDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  return stubDataService({
    fetchTodoTree: vi.fn().mockResolvedValue([
      {
        id: "task-undated",
        title: "Someday",
        status: "NOT_STARTED",
      },
      {
        id: "task-open",
        title: "Draft the PR",
        status: "NOT_STARTED",
        scheduledAt: local(2026, 8, 29, 9, 30),
        scheduledEndAt: local(2026, 8, 29, 10, 30),
      },
      {
        id: "task-done",
        title: "Ship it",
        status: "DONE",
        scheduledAt: local(2026, 8, 20, 10, 0),
        scheduledEndAt: local(2026, 8, 20, 11, 0),
      },
    ]),
    fetchEvents: vi.fn().mockResolvedValue([
      {
        id: "event-rep",
        title: "Review",
        date: "2026-08-30",
        startTime: "18:00",
        endTime: "19:00",
        routineId: "routine-x",
      },
      {
        id: "event-1",
        title: "Standup",
        date: "2026-08-29",
        startTime: "09:00",
        endTime: "09:15",
        routineId: null,
      },
      {
        id: "event-allday",
        title: "Offsite",
        date: "2026-08-28",
        startTime: "00:00",
        endTime: "00:00",
        isAllDay: true,
        routineId: null,
      },
    ]),
    listNotesUnified: vi.fn().mockResolvedValue([
      {
        id: "note-1",
        title: "Migration notes",
        updatedAt: local(2026, 8, 27, 14, 5),
      },
    ]),
    listNoteExcerptsUnified: vi
      .fn()
      .mockResolvedValue([{ id: "note-1", excerpt: "Start with the schema" }]),
    listDailiesUnified: vi
      .fn()
      .mockResolvedValue([{ id: "daily-2026-08-26", date: "2026-08-26" }]),
    fetchAllRoutines: vi.fn().mockResolvedValue([]),
    // The full-body reads — the hub must not touch either (#2224).
    getNoteUnified: vi.fn(),
    getNoteBodyUnified: vi.fn(),
    updateTodo: vi.fn(async (id: string, patch: object) => ({ id, ...patch })),
    listAllWikiTagsUnified: vi.fn().mockResolvedValue(TAGS),
    listAllTagAssignments: vi.fn().mockResolvedValue(ASSIGNMENTS),
    listAllTagConnections: vi.fn().mockResolvedValue([]),
    ...over,
  });
}

/** Prints the item panel's open request, the way the shell's host reads it. */
function PanelRequestProbe() {
  const { request } = useItemPanelContext();
  return (
    <output aria-label="Panel request">
      {request?.mode === "edit" ? JSON.stringify(request.target) : ""}
    </output>
  );
}

/** Stands in for the shell's right panel, as connectScreen.test.tsx does. */
function PanelWell(): JSX.Element {
  const { setPortalTarget } = useRightSidebarContext();
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    setPortalTarget(ref.current);
    return () => setPortalTarget(null);
  }, [setPortalTarget]);
  return <aside aria-label="Details" ref={ref} />;
}

async function renderWork(
  ds: DataService = makeDS(),
  tagLabel = "Work: 8 items",
) {
  const onNavigateToItem = vi.fn();
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <SyncWrapper>
      <RightSidebarProvider>
        <ItemPanelProvider>
          <WikiTagsUnifiedProvider dataService={ds}>
            <ConnectScreen
              dataService={ds}
              onNavigateToItem={onNavigateToItem}
            />
          </WikiTagsUnifiedProvider>
          <PanelRequestProbe />
        </ItemPanelProvider>
        <PanelWell />
      </RightSidebarProvider>
    </SyncWrapper>,
  );
  await waitFor(() =>
    screen.getByRole("list", { name: i18n.t("connect.listLabel") }),
  );
  fireEvent.click(screen.getByRole("button", { name: tagLabel }));
  return { ds, onNavigateToItem };
}

const row = (id: string): HTMLElement => {
  const el = document.querySelector(`[data-taghub-row="${id}"]`);
  if (!(el instanceof HTMLElement)) throw new Error(`no row ${id}`);
  return el;
};

const leftEdge = (id: string): HTMLElement => {
  const el = row(id).querySelector("[data-taghub-when]");
  if (!(el instanceof HTMLElement)) throw new Error(`no left edge on ${id}`);
  return el;
};

const rowIds = (role: string) =>
  [
    ...document.querySelectorAll(
      `[data-taghub-group="${role}"] [data-taghub-row]`,
    ),
  ].map((el) => el.getAttribute("data-taghub-row"));

const panelRequest = () =>
  JSON.parse(screen.getByLabelText("Panel request").textContent || "null");

beforeEach(() => {
  cleanup();
  resetConnectSelection();
});

describe("ConnectScreen rows — frames and the left edge (#2224)", () => {
  it("puts each kind in a frame of its own, headed by kind and count", async () => {
    await renderWork();
    const frames = [...document.querySelectorAll("section[data-taghub-group]")];
    expect(frames.map((f) => f.getAttribute("data-taghub-group"))).toEqual([
      "task",
      "event",
      "note",
      "daily",
    ]);
    expect(
      frames.map((f) =>
        within(f as HTMLElement)
          .getByRole("heading", { level: 3 })
          .getAttribute("aria-label"),
      ),
    ).toEqual([
      "Todo: 3 items",
      "Event: 3 items",
      "Note: 1 item",
      "Daily: 1 item",
    ]);
  });

  it("starts every row with its day, and a time under it where there is one", async () => {
    await renderWork();
    // A todo: its scheduled day and start.
    expect(leftEdge("task-open").textContent).toContain("8/29");
    expect(leftEdge("task-open").textContent).toContain("09:30");
    // …and one set for no day says so.
    expect(leftEdge("task-undated").textContent).toBe("No date");
    // An event: its day and start, or "All day".
    expect(leftEdge("event-1").textContent).toContain("8/29");
    expect(leftEdge("event-1").textContent).toContain("09:00");
    expect(leftEdge("event-allday").textContent).toContain("All day");
    // The column is text only (#2601): the glyphs stand right of it.
    expect(leftEdge("event-rep").querySelector("svg")).toBeNull();
    // A note: when it was last updated.
    expect(leftEdge("note-1").textContent).toContain("8/27");
    expect(leftEdge("note-1").textContent).toContain("14:05");
    // A daily: its date only.
    expect(leftEdge("daily-2026-08-26").textContent).toContain("8/26");
  });

  it("marks a repeat with a glyph left of its title (#2601)", async () => {
    await renderWork();
    const title = within(row("event-rep")).getByTitle("Review");
    expect(title.firstElementChild?.hasAttribute("data-taghub-repeat")).toBe(
      true,
    );
    expect(row("event-1").querySelector("[data-taghub-repeat]")).toBeNull();
  });

  it("shows no date at the right of a row any more", async () => {
    await renderWork();
    const DATEISH = /\d{1,2}\/\d{1,2}|\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/;
    // The daily is left out: its date IS its title.
    for (const id of IDS.filter((id) => !id.startsWith("daily-"))) {
      const button = within(row(id))
        .getAllByRole("button")
        .find((b) => b.querySelector("[data-taghub-when]"));
      if (!button) throw new Error(`no row button on ${id}`);
      const rest = button.cloneNode(true) as HTMLElement;
      rest.querySelector("[data-taghub-when]")?.remove();
      rest.querySelectorAll(".sr-only").forEach((el) => el.remove());
      expect(rest.textContent).not.toMatch(DATEISH);
    }
  });

  it("orders each kind by day, oldest first, with the undated todo last", async () => {
    await renderWork();
    expect(rowIds("task")).toEqual(["task-done", "task-open", "task-undated"]);
    expect(rowIds("event")).toEqual(["event-allday", "event-1", "event-rep"]);
  });
});

/*
 * #2601 — the details the prototype still differed in. The year decides how a
 * date reads, so the clock is held inside the fixtures' own year.
 */
describe("ConnectScreen rows — the prototype's details (#2601)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 8, 1, 12) });
  });
  afterEach(async () => {
    vi.useRealTimers();
    // Unmounted first, or the language change re-renders outside act().
    cleanup();
    await i18n.changeLanguage("en");
  });

  it("heads a frame with the kind's icon box, a bold name and a count pill", async () => {
    await renderWork();
    const frame = document.querySelector('[data-taghub-group="task"]');
    const heading = frame?.querySelector("h3");
    if (!heading) throw new Error("no heading");
    const [box, name, pill] = [...heading.children];
    expect(box.getAttribute("data-taghub-kind")).toBe("task");
    expect(box.querySelector("svg")).not.toBeNull();
    expect(name.textContent).toBe("Todo");
    expect(name.className).toContain("font-bold");
    expect(pill.textContent).toBe("3");
    expect([...pill.classList]).toEqual(
      expect.arrayContaining(["ml-auto", "min-w-6", "border", "rounded-full"]),
    );
  });

  it("stacks the bare day over the time, beside the kind's icon box", async () => {
    await renderWork();
    const lines = (id: string) =>
      [...leftEdge(id).children].map((line) => line.textContent);
    expect(lines("task-open")).toEqual(["8/29", "09:30"]);
    expect(lines("task-undated")).toEqual(["No date"]);
    expect(lines("event-allday")).toEqual(["8/28", "All day"]);
    expect(lines("event-rep")).toEqual(["8/30", "18:00"]);
    expect(lines("daily-2026-08-26")).toEqual(["8/26"]);
    expect(
      ["task-open", "event-1", "note-1", "daily-2026-08-26"].map((id) =>
        row(id)
          .querySelector("[data-taghub-kind]")
          ?.getAttribute("data-taghub-kind"),
      ),
    ).toEqual(["task", "event", "note", "daily"]);
  });

  it("says the year of a day outside this one, short enough for the column", async () => {
    vi.setSystemTime(new Date(2027, 0, 5, 12));
    await renderWork();
    expect(leftEdge("event-1").textContent).toContain("8/29/26");
    within(row("daily-2026-08-26")).getByTitle("Wed, August 26, 2026");
  });

  it("names a daily by its month, day and weekday", async () => {
    await renderWork();
    within(row("daily-2026-08-26")).getByTitle("Wed, August 26");
  });

  it("words the dates in Japanese", async () => {
    await i18n.changeLanguage("ja");
    await renderWork(makeDS(), "Work: 8 件");
    within(row("daily-2026-08-26")).getByTitle("8月26日（水）");
    expect(leftEdge("daily-2026-08-26").textContent).toBe("8/26");
    expect(leftEdge("task-open").textContent).toBe("8/2909:30");
  });

  it("ends each recent row of the right panel in its kind's short date", async () => {
    const recentDates = (region: string) =>
      Object.fromEntries(
        within(
          within(
            screen.getByRole("complementary", { name: "Details" }),
          ).getByRole("region", { name: region }),
        )
          .getAllByRole("button")
          .map((button) => [
            button.querySelector("[title]:not([role])")?.textContent,
            button.querySelector("[data-recent-date]")?.textContent ?? null,
          ]),
      );
    const ids = [
      "task-open",
      "event-1",
      "event-allday",
      "note-1",
      "daily-2026-08-26",
    ];
    const ds = () =>
      makeDS({
        listAllTagAssignments: vi.fn().mockResolvedValue(
          ids.map((itemId, i) => ({
            id: `a-${i}`,
            itemId,
            tagId: "t-work",
            isDeleted: false,
          })),
        ),
      });

    await renderWork(ds(), "Work: 5 items");
    expect(recentDates("Recently tagged")).toEqual({
      "Draft the PR": "8/29",
      Standup: "8/29 09:00",
      Offsite: "8/28",
      "Migration notes": "Updated 8/27",
      "Wed, August 26": null,
    });

    cleanup();
    resetConnectSelection();
    await i18n.changeLanguage("ja");
    await renderWork(ds(), "Work: 5 件");
    expect(recentDates("最近タグを付けたもの")).toMatchObject({
      Standup: "8/29 09:00",
      "Migration notes": "8/27 更新",
      "8月26日（水）": null,
    });
  });
});

describe("ConnectScreen rows — the note excerpt (#2224)", () => {
  it("shows the first line under the title, without reading any body", async () => {
    const { ds } = await renderWork();
    within(row("note-1")).getByText("Start with the schema");
    expect(ds.listNoteExcerptsUnified).toHaveBeenCalledTimes(1);
    expect(ds.getNoteUnified).not.toHaveBeenCalled();
    expect(ds.getNoteBodyUnified).not.toHaveBeenCalled();
  });

  it("keeps the hub up when the excerpt read fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await renderWork(
        makeDS({
          listNoteExcerptsUnified: vi
            .fn()
            .mockRejectedValue(new Error("offline")),
        }),
      );
      within(row("note-1")).getByText("Migration notes");
      expect(screen.queryByText("Start with the schema")).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("ConnectScreen rows — done todos and the round checkbox (#2224)", () => {
  it("strikes a done todo through and tags it Done", async () => {
    await renderWork();
    const done = within(row("task-done"));
    expect(done.getByTitle("Ship it").className).toContain("line-through");
    // #2601 — a green pill.
    expect([...done.getByText("Done").classList]).toEqual(
      expect.arrayContaining([
        "rounded-full",
        "bg-lumen-success-subtle",
        "text-lumen-success",
      ]),
    );
    expect(
      done
        .getByRole("checkbox", { name: "Ship it — Status: Done" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    // An open todo is neither.
    const open = within(row("task-open"));
    expect(open.getByTitle("Draft the PR").className).not.toContain(
      "line-through",
    );
    expect(open.queryByText("Done")).toBeNull();
  });

  it("completes a todo in place with one write", async () => {
    const { ds, onNavigateToItem } = await renderWork();
    const box = within(row("task-open")).getByRole("checkbox", {
      name: "Draft the PR — Status: Not started",
    });
    fireEvent.click(box);

    // Painted at once, before the write settles.
    expect(
      within(row("task-open"))
        .getByRole("checkbox", { name: "Draft the PR — Status: Done" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await waitFor(() => expect(ds.updateTodo).toHaveBeenCalledTimes(1));
    expect(ds.updateTodo).toHaveBeenCalledWith("task-open", {
      status: "DONE",
      completedAt: expect.any(String),
    });
    // The tick is a write, not a way out of the hub.
    expect(onNavigateToItem).not.toHaveBeenCalled();
    await waitFor(() => within(row("task-open")).getByText("Done"));
  });
});

/** The menu rows of the open row panel (#2998), by name. */
const menuRows = () =>
  screen.queryAllByRole("menuitem").map((el) => el.textContent);

describe("ConnectScreen rows — right-click edits in place (#2224 / #2998)", () => {
  it("opens a todo's editor over the hub, keeping the browser menu out", async () => {
    const { onNavigateToItem } = await renderWork();
    // fireEvent returns false when the handler prevented the default.
    expect(fireEvent.contextMenu(row("task-open"))).toBe(false);
    expect(panelRequest()).toEqual({ role: "task", id: "task-open" });
    expect(onNavigateToItem).not.toHaveBeenCalled();
    // No row panel for a todo.
    expect(screen.queryByRole("dialog", { name: /actions$/ })).toBeNull();
    // Still on the hub.
    screen.getByRole("list", { name: "Tags" });
  });

  it("opens an event's panel in place of its editor", async () => {
    const { onNavigateToItem } = await renderWork();
    expect(fireEvent.contextMenu(row("event-1"))).toBe(false);
    screen.getByRole("dialog", { name: "Standup: Event actions" });
    expect(menuRows()).toEqual(["Rename", "Delete event"]);
    screen.getByRole("button", { name: "Go to event" });
    expect(screen.getByLabelText("Panel request").textContent).toBe("");
    expect(onNavigateToItem).not.toHaveBeenCalled();
  });

  it("opens a note's panel without leaving the hub", async () => {
    const { onNavigateToItem } = await renderWork();
    fireEvent.contextMenu(row("note-1"));
    screen.getByRole("dialog", { name: "Migration notes: Note actions" });
    expect(menuRows()).toEqual(["Rename", "Delete note"]);
    expect(screen.getByLabelText("Panel request").textContent).toBe("");
    expect(onNavigateToItem).not.toHaveBeenCalled();
    screen.getByRole("list", { name: "Tags" });
  });

  it("offers a daily no rename: its date is its name", async () => {
    await renderWork();
    fireEvent.contextMenu(row("daily-2026-08-26"));
    // The year joins the name once the clock has left 2026.
    screen.getByRole("dialog", { name: /^Wed, August 26.*: Daily actions$/ });
    expect(menuRows()).toEqual(["Delete daily"]);
    screen.getByRole("button", { name: "Go to daily" });
  });

  it("leaves for the item from the panel's bottom button, and closes", async () => {
    const { onNavigateToItem } = await renderWork();
    fireEvent.contextMenu(row("note-1"));
    fireEvent.click(screen.getByRole("button", { name: "Go to note" }));
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "note-1",
      role: "note",
      date: undefined,
    });
    expect(screen.queryByRole("dialog", { name: /Note actions$/ })).toBeNull();
  });

  it("closes on Escape and on a press outside it", async () => {
    await renderWork();
    fireEvent.contextMenu(row("note-1"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Note actions$/ })).toBeNull();

    fireEvent.contextMenu(row("event-1"));
    screen.getByRole("dialog", { name: "Standup: Event actions" });
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog", { name: /Event actions$/ })).toBeNull();
  });
});

/*
 * #2224 review — the round checkbox under failure and under two rows pressed
 * back to back. One screen-wide counter used to strand the first row's
 * overlay when a second row was pressed before the first write settled.
 */
describe("ConnectScreen rows — the round checkbox when writes go wrong (#2224)", () => {
  const statusOf = (id: string, title: string) =>
    within(row(id))
      .getByRole("checkbox", { name: new RegExp(`^${title} — Status`) })
      .getAttribute("aria-checked");

  it("takes the tick back when the write fails", async () => {
    await renderWork(
      makeDS({ updateTodo: vi.fn().mockRejectedValue(new Error("offline")) }),
    );
    fireEvent.click(
      within(row("task-open")).getByRole("checkbox", {
        name: "Draft the PR — Status: Not started",
      }),
    );
    expect(statusOf("task-open", "Draft the PR")).toBe("true");
    await waitFor(() => expect(statusOf("task-open", "Draft the PR")).toBe("false"));
  });

  it("settles each row on its own when two are pressed back to back", async () => {
    // The first row's write fails AFTER the second row was pressed.
    let failFirst: (error: Error) => void = () => undefined;
    const updateTodo = vi.fn((id: string, patch: object) =>
      id === "task-open"
        ? new Promise((_, reject) => {
            failFirst = reject;
          })
        : Promise.resolve({ id, ...patch }),
    );
    await renderWork(makeDS({ updateTodo }));

    fireEvent.click(
      within(row("task-open")).getByRole("checkbox", {
        name: "Draft the PR — Status: Not started",
      }),
    );
    fireEvent.click(
      within(row("task-done")).getByRole("checkbox", {
        name: "Ship it — Status: Done",
      }),
    );
    await waitFor(() => expect(updateTodo).toHaveBeenCalledTimes(2));
    failFirst(new Error("offline"));

    // The failed row goes back; the other keeps what was written.
    await waitFor(() => expect(statusOf("task-open", "Draft the PR")).toBe("false"));
    expect(statusOf("task-done", "Ship it")).toBe("false");
  });

  it("writes one row's presses in the order they were made", async () => {
    const order: string[] = [];
    let releaseFirst: () => void = () => undefined;
    const updateTodo = vi.fn((id: string, patch: { status: string }) => {
      order.push(`start ${patch.status}`);
      const done = () => order.push(`end ${patch.status}`);
      if (order.length === 1) {
        return new Promise((resolve) => {
          releaseFirst = () => {
            done();
            resolve({ id, ...patch });
          };
        });
      }
      done();
      return Promise.resolve({ id, ...patch });
    });
    await renderWork(makeDS({ updateTodo }));
    const box = () =>
      within(row("task-open")).getByRole("checkbox", {
        name: /^Draft the PR — Status/,
      });

    fireEvent.click(box()); // → DONE
    fireEvent.click(box()); // → NOT_STARTED, queued behind the first
    await waitFor(() => expect(updateTodo).toHaveBeenCalledTimes(1));
    releaseFirst();
    await waitFor(() => expect(updateTodo).toHaveBeenCalledTimes(2));
    expect(order).toEqual([
      "start DONE",
      "end DONE",
      "start NOT_STARTED",
      "end NOT_STARTED",
    ]);
    await waitFor(() => expect(box().getAttribute("aria-checked")).toBe("false"));
  });
});

/*
 * #2224 review — a repeat's single row (#1631) is filed under the SERIES id,
 * but opening it needs an occurrence: the one the row already navigates to,
 * on that occurrence's day. #2998 — the right-click opens the row panel with
 * the way out only: a repeat's rename or delete asks which occurrences it
 * covers, which this panel does not ask.
 */
describe("ConnectScreen rows — right-click on a repeat (#2224 / #2998)", () => {
  it("offers only the way out, to the series' next occurrence", async () => {
    const { onNavigateToItem } = await renderWork(
      makeDS({
        fetchEvents: vi.fn().mockResolvedValue([
          {
            id: "occ-next",
            title: "Morning review",
            date: "2099-01-01",
            startTime: "07:00",
            endTime: "07:30",
            routineId: "routine-1",
          },
        ]),
        fetchAllRoutines: vi
          .fn()
          .mockResolvedValue([{ id: "routine-1", title: "Morning review" }]),
        listAllTagAssignments: vi.fn().mockResolvedValue([
          { id: "a-r", itemId: "routine-1", tagId: "t-work", isDeleted: false },
        ]),
      }),
      "Work: 1 item",
    );
    fireEvent.contextMenu(row("routine-1"));
    screen.getByRole("dialog", { name: "Morning review: Event actions" });
    expect(menuRows()).toEqual([]);
    expect(screen.getByLabelText("Panel request").textContent).toBe("");
    expect(onNavigateToItem).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Go to event" }));
    expect(onNavigateToItem).toHaveBeenCalledWith({
      id: "occ-next",
      role: "event",
      date: "2099-01-01",
    });
  });

  it("offers an occurrence of a repeat only the way out too", async () => {
    await renderWork();
    fireEvent.contextMenu(row("event-rep"));
    screen.getByRole("dialog", { name: "Review: Event actions" });
    expect(menuRows()).toEqual([]);
  });
});
