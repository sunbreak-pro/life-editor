import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  ItemPanelProvider,
  ToastProvider,
  UndoRedoProvider,
  WikiTagsUnifiedProvider,
  resetConnectSelection,
  useItemPanelContext,
  useUndoRedoOptional,
  type DataService,
} from "@life-editor/shared";
import { ConnectScreen } from "../src/connect/ConnectScreen";
import { createBumpableSync, stubDataService } from "./helpers";

/*
 * #2998 — the tag hub's row panel, through the real host: what it shows about
 * the row, and the rename / delete it writes without leaving Connect. Which
 * rows open it and what it offers each kind is pinned in
 * connectScreenRows.test.tsx; this suite is the panel's content and writes.
 *
 * No jest-dom in web/ — presence comes from getBy* throwing, absence from
 * queryBy* being null.
 */

const TAGS = [
  { id: "t-work", name: "Work", color: "#ff0000", icon: null, isDeleted: false },
  { id: "t-home", name: "Home", color: null, icon: null, isDeleted: false },
];

const ASSIGNMENTS = [
  { id: "a-1", itemId: "task-1", tagId: "t-work", isDeleted: false },
  { id: "a-2", itemId: "note-1", tagId: "t-work", isDeleted: false },
  { id: "a-3", itemId: "note-1", tagId: "t-home", isDeleted: false },
  { id: "a-4", itemId: "event-1", tagId: "t-work", isDeleted: false },
  { id: "a-5", itemId: "event-allday", tagId: "t-work", isDeleted: false },
  { id: "a-6", itemId: "daily-2026-08-26", tagId: "t-work", isDeleted: false },
];

function makeDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  return stubDataService({
    fetchTodoTree: vi
      .fn()
      .mockResolvedValue([
        { id: "task-1", title: "Draft the PR", status: "NOT_STARTED" },
      ]),
    fetchEvents: vi.fn().mockResolvedValue([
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
        parentId: null,
        updatedAt: "2026-08-27T05:00:00.000Z",
      },
      // Untagged, so not a row — but it goes to the Trash with its parent.
      {
        id: "note-child",
        title: "Schema draft",
        parentId: "note-1",
        updatedAt: "2026-08-27T05:00:00.000Z",
      },
    ]),
    listNoteExcerptsUnified: vi.fn().mockResolvedValue([]),
    listDailiesUnified: vi
      .fn()
      .mockResolvedValue([{ id: "daily-2026-08-26", date: "2026-08-26" }]),
    fetchAllRoutines: vi.fn().mockResolvedValue([]),
    listAllWikiTagsUnified: vi.fn().mockResolvedValue(TAGS),
    listAllTagAssignments: vi.fn().mockResolvedValue(ASSIGNMENTS),
    listAllTagConnections: vi.fn().mockResolvedValue([]),
    updateNoteUnified: vi.fn(async (id: string, patch: object) => ({
      id,
      ...patch,
    })),
    softDeleteNoteUnified: vi.fn(async () => undefined),
    restoreNoteUnified: vi.fn(async () => undefined),
    updateScheduleItem: vi.fn(async (id: string, patch: object) => ({
      id,
      ...patch,
    })),
    softDeleteScheduleItem: vi.fn(async () => undefined),
    restoreScheduleItem: vi.fn(async () => undefined),
    softDeleteDailyUnified: vi.fn(async () => undefined),
    restoreDailyUnified: vi.fn(async () => undefined),
    ...over,
  });
}

/** The header's Undo, on the same provider the app mounts. */
function HistoryProbe() {
  const history = useUndoRedoOptional();
  return (
    <>
      <button onClick={() => void history?.undo()}>Header undo</button>
      <button onClick={() => void history?.redo()}>Header redo</button>
    </>
  );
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

async function renderWork(ds: DataService = makeDS()) {
  const onNavigateToItem = vi.fn();
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <UndoRedoProvider>
      <ToastProvider>
        <SyncWrapper>
          <ItemPanelProvider>
            <WikiTagsUnifiedProvider dataService={ds}>
              <HistoryProbe />
              <ConnectScreen
                dataService={ds}
                onNavigateToItem={onNavigateToItem}
              />
            </WikiTagsUnifiedProvider>
            <PanelRequestProbe />
          </ItemPanelProvider>
        </SyncWrapper>
      </ToastProvider>
    </UndoRedoProvider>,
  );
  await waitFor(() => screen.getByRole("list", { name: "Tags" }));
  fireEvent.click(screen.getByRole("button", { name: "Work: 5 items" }));
  return { ds, onNavigateToItem };
}

const row = (id: string): HTMLElement => {
  const el = document.querySelector(`[data-taghub-row="${id}"]`);
  if (!(el instanceof HTMLElement)) throw new Error(`no row ${id}`);
  return el;
};

const panel = (name: string | RegExp) => screen.getByRole("dialog", { name });

/** Opens a row's panel, picks "Rename", types the title and presses Enter. */
function renameTo(id: string, label: string, title: string) {
  fireEvent.contextMenu(row(id));
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  const input = screen.getByRole("textbox", { name: label });
  fireEvent.change(input, { target: { value: title } });
  fireEvent.keyDown(input, { key: "Enter" });
}

/** Opens a row's panel and picks its delete, which asks first. */
function askDelete(id: string, menuLabel: string) {
  fireEvent.contextMenu(row(id));
  fireEvent.click(screen.getByRole("menuitem", { name: menuLabel }));
}

beforeEach(() => {
  cleanup();
  resetConnectSelection();
});

describe("ConnectItemMenu — what the panel shows (#2998)", () => {
  it("heads it with the kind, the title, the day and time, and the tags", async () => {
    await renderWork();
    fireEvent.contextMenu(row("note-1"), { clientX: 40, clientY: 60 });
    const box = panel("Migration notes: Note actions");
    const summary = box.querySelector("[data-connect-item-menu]");
    if (!(summary instanceof HTMLElement)) throw new Error("no summary");
    const kind = summary.querySelector("[data-connect-item-kind]");
    expect(kind?.getAttribute("data-connect-item-kind")).toBe("note");
    expect(kind?.textContent).toBe("Note");
    within(summary).getByText("Migration notes");
    expect(
      within(summary)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Work", "Home"]);
    // The prototype's width, at the pointer (jsdom's viewport holds it).
    expect(box.style.width).toBe("288px");
    expect(box.style.left).toBe("40px");
    expect(box.style.top).toBe("60px");
  });

  it("washes an emoji tag's chip in the tag's colour (#3168)", async () => {
    const [work, home] = TAGS;
    await renderWork(
      makeDS({
        listAllWikiTagsUnified: vi
          .fn()
          .mockResolvedValue([{ ...work, icon: "🔥" }, home]),
      }),
    );
    fireEvent.contextMenu(row("note-1"));

    const chips = within(
      panel("Migration notes: Note actions"),
    ).getAllByRole("listitem");
    expect(chips.map((chip) => chip.textContent)).toEqual(["🔥Work", "Home"]);
    expect(chips[0].style.backgroundColor).toContain("color-mix");
    expect(chips[0].style.backgroundColor).toContain("#ff0000 14%");
    expect(chips[1].hasAttribute("style")).toBe(false);
  });

  it("says All day for an all-day event", async () => {
    await renderWork();
    fireEvent.contextMenu(row("event-allday"));
    within(panel("Offsite: Event actions")).getByText(/All day$/);
  });

  it("draws the way out with an arrow, not the editor's Pencil", async () => {
    await renderWork();
    fireEvent.contextMenu(row("event-1"));
    const go = screen.getByRole("button", { name: "Go to event" });
    const icon = go.querySelector("svg")?.getAttribute("class") ?? "";
    expect(icon).toContain("lucide-arrow-right");
    expect(icon).not.toContain("lucide-pencil");
  });
});

describe("ConnectItemMenu — rename (#2998)", () => {
  it("renames a note in place, with one write and no navigation", async () => {
    const { ds, onNavigateToItem } = await renderWork();
    renameTo("note-1", "Rename", "Schema notes");
    expect(ds.updateNoteUnified).toHaveBeenCalledTimes(1);
    expect(ds.updateNoteUnified).toHaveBeenCalledWith("note-1", {
      title: "Schema notes",
    });
    within(row("note-1")).getByTitle("Schema notes");
    expect(screen.queryByRole("dialog", { name: /Note actions$/ })).toBeNull();
    expect(onNavigateToItem).not.toHaveBeenCalled();
  });

  it("renames an event through its title field", async () => {
    const { ds } = await renderWork();
    renameTo("event-1", "Edit title", "Daily standup");
    expect(ds.updateScheduleItem).toHaveBeenCalledWith("event-1", {
      title: "Daily standup",
    });
    within(row("event-1")).getByTitle("Daily standup");
  });

  it("takes a rename back with the header's Undo", async () => {
    const { ds } = await renderWork();
    renameTo("note-1", "Rename", "Schema notes");
    fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
    await waitFor(() =>
      expect(ds.updateNoteUnified).toHaveBeenLastCalledWith("note-1", {
        title: "Migration notes",
      }),
    );
  });

  it("says so and re-reads when the write fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { ds } = await renderWork(
        makeDS({
          updateNoteUnified: vi.fn().mockRejectedValue(new Error("offline")),
        }),
      );
      const reads = vi.mocked(ds.listNotesUnified).mock.calls.length;
      renameTo("note-1", "Rename", "Schema notes");
      await screen.findByText("Could not save. Check your connection.");
      await waitFor(() =>
        expect(vi.mocked(ds.listNotesUnified).mock.calls.length).toBe(
          reads + 1,
        ),
      );
      await waitFor(() => within(row("note-1")).getByTitle("Migration notes"));
    } finally {
      error.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("ConnectItemMenu — delete (#2998)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks first, then puts a note and the notes under it in the Trash", async () => {
    const { ds } = await renderWork();
    askDelete("note-1", "Delete note");
    // The panel is gone before the question comes up.
    expect(screen.queryByRole("dialog", { name: /Note actions$/ })).toBeNull();
    screen.getByText(
      "Delete “Migration notes”? It goes to the trash, and you can restore it later.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(ds.softDeleteNoteUnified).toHaveBeenCalledTimes(2),
    );
    expect(vi.mocked(ds.softDeleteNoteUnified).mock.calls.map((c) => c[0])).toEqual(
      ["note-child", "note-1"],
    );
    await waitFor(() =>
      expect(document.querySelector('[data-taghub-row="note-1"]')).toBeNull(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
    await waitFor(() =>
      expect(ds.restoreNoteUnified).toHaveBeenCalledTimes(2),
    );
  });

  it("writes nothing when the question is refused", async () => {
    const { ds } = await renderWork();
    askDelete("note-1", "Delete note");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Delete" })).toBeNull(),
    );
    expect(ds.softDeleteNoteUnified).not.toHaveBeenCalled();
    row("note-1");
  });

  it("deletes a daily, asked about as the day's daily", async () => {
    const { ds } = await renderWork();
    askDelete("daily-2026-08-26", "Delete daily");
    screen.getByText(
      "Delete this day's daily? It goes to the trash, and you can restore it later.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(ds.softDeleteDailyUnified).toHaveBeenCalledWith(
        "daily-2026-08-26",
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
    await waitFor(() =>
      expect(ds.restoreDailyUnified).toHaveBeenCalledWith("daily-2026-08-26"),
    );
  });

  it("deletes an event", async () => {
    const { ds } = await renderWork();
    askDelete("event-1", "Delete event");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() =>
      expect(ds.softDeleteScheduleItem).toHaveBeenCalledWith("event-1"),
    );
    await waitFor(() =>
      expect(document.querySelector('[data-taghub-row="event-1"]')).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Header undo" }));
    await waitFor(() =>
      expect(ds.restoreScheduleItem).toHaveBeenCalledWith("event-1"),
    );
  });
});
