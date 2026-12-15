import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import {
  dateFromKey,
  extractEveningSection,
  readDailyText,
  writeDailyText,
  ToastProvider,
  UndoRedoManager,
  type AttachmentRef,
  type DailyNode,
  type DataService,
  type UndoCommand,
} from "@life-editor/shared";
import {
  DailyView,
  DAILY_EDITOR_CARD_MIN_HEIGHT,
} from "../src/daily/DailyView";
import { publishDailyMerge } from "../../shared/src/state/dailyMerges";

/*
 * #588 — the Daily screen. Its two surfaces navigate the same selection by
 * different means (desktop: the sidebar entry panel; mobile: the date strip),
 * and everything the user can destroy sits behind one kebab that both surfaces
 * share. Those are the seams this pins.
 *
 * The editor is stubbed: TipTap's own behaviour is covered elsewhere, and what
 * matters here is WHICH day it is mounted for (the key carries the date, so a
 * wrong one would edit the wrong entry).
 *
 * Dates are computed the same way the view does (formatDateKey on the real
 * clock) rather than frozen: the "today" button's whole job is to agree with
 * the machine's own idea of today.
 *
 * No jest-dom in web/: presence is asserted through getBy* (which throws when
 * missing) and absence through queryBy* being null.
 */

const state = vi.hoisted(() => {
  const doc = (content: unknown[]) => JSON.stringify({ type: "doc", content });
  return {
    isWide: true,
    language: "en",
    lastMerge: null as unknown,
    dailies: [] as unknown[],
    /* #3084: the list as the server holds it; null = the same as `dailies`. */
    storedDailies: null as unknown[] | null,
    /* #2582: the list read's state and its retry. */
    isLoading: false,
    error: null as string | null,
    reload: vi.fn(),
    selectedDate: "",
    setSelectedDate: vi.fn(),
    upsertDaily: vi.fn(),
    deleteDaily: vi.fn(),
    togglePin: vi.fn(),
    createItemLink: vi.fn(() => Promise.resolve()),
    syncInlineLinks: vi.fn(() => Promise.resolve()),
    outgoing: [] as { toItemId: string; isDeleted?: boolean }[],
    /* #876: narrow puts the entry panel in the modal drawer, so picking
     * a day has to close it. Null on Desktop-only renders is fine — the
     * view reads the panel through the null-safe hook. */
    closeDrawer: vi.fn(),
    /* #1680: the global undo stack the evening card pushes mood edits to. */
    pushUndo: vi.fn(),
    /* The bodies the stubbed editor saves. WITH carries a resolved itemLink
     * atom for LINK_TARGET; WITHOUT is the same day after the user deleted it
     * again — which is the pair the #372 fold turns on. */
    linkTarget: "task-9",
    bodyWithLink: doc([
      {
        type: "paragraph",
        content: [
          { type: "text", text: "see " },
          {
            type: "itemLink",
            attrs: { targetId: "task-9", label: "Roof", role: "task" },
          },
        ],
      },
    ]),
    bodyWithoutLink: doc([
      { type: "paragraph", content: [{ type: "text", text: "see" }] },
    ]),
  };
});

vi.mock("@life-editor/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@life-editor/shared")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) =>
        opts ? `${key}|${Object.values(opts).join(",")}` : key,
      i18n: { language: state.language },
    }),
    useMediaQuery: () => state.isWide,
    useSyncDomains: () => 0,
    useDailiesUnifiedContext: () => ({
      dailies: state.dailies,
      storedDailies: state.storedDailies ?? state.dailies,
      isLoading: state.isLoading,
      error: state.error,
      reload: state.reload,
      selectedDate: state.selectedDate,
      setSelectedDate: state.setSelectedDate,
      selectedDaily:
        (state.dailies as DailyNode[]).find(
          (d) => d.date === state.selectedDate,
        ) ?? null,
      lastMerge: state.lastMerge,
      upsertDaily: state.upsertDaily,
      deleteDaily: state.deleteDaily,
      togglePin: state.togglePin,
      getDailyForDate: (date: string) =>
        (state.dailies as DailyNode[]).find((d) => d.date === date) ?? null,
    }),
    useWikiTagsUnifiedContext: () => ({
      createItemLink: state.createItemLink,
      getLinksForItem: () => ({ outgoing: state.outgoing, incoming: [] }),
      syncInlineLinks: state.syncInlineLinks,
    }),
    RightSidebarPortal: ({ children }: { children: ReactNode }) => (
      <>{children}</>
    ),
    useRightSidebarOptional: () => ({ close: state.closeDrawer }),
    useUndoRedoOptional: () => ({ push: state.pushUndo }),
    /* #2123: the goals behind「進んだ目標」. The real hook reads the Sync
     * Provider, which these renders do not mount; an empty goal set is
     * enough here — the counting itself is pinned in eveningDay.test.ts. */
    useGoalLinkSnapshot: () => ({
      state: { goals: [], links: [], todos: [] },
      failed: false,
      writeLinks: async () => {},
      writeGoals: async () => {},
    }),
  };
});

/*
 * The editor is stubbed down to the three moments the Daily host is wired to:
 * the "[[" picker committing a row, and a save carrying the link / no longer
 * carrying it. jsdom has no layout, so the real picker cannot be driven here
 * (CLAUDE.md §7.1) — buttons stand in for it, and what gets pinned is the
 * host-side wiring behind them, which is the half Daily owns.
 */
vi.mock("../src/notes/RichTextEditor", () => ({
  RichTextEditor: ({
    noteId,
    initialContent,
    onUpdate,
    onDirty,
    onResolvedLinkInserted,
    loadLinkTargets,
    attachments,
    placeholder,
  }: {
    noteId: string;
    placeholder?: string;
    initialContent?: string;
    onUpdate?: (content: string) => void;
    onDirty?: () => void;
    onResolvedLinkInserted?: (targetId: string) => void;
    loadLinkTargets?: unknown;
    attachments?: { attach: (kind: "image" | "file") => Promise<unknown> };
  }) => (
    <div
      data-testid="editor"
      data-link-pool={loadLinkTargets === undefined ? "off" : "on"}
      data-attach={attachments === undefined ? "off" : "on"}
      data-initial-content={initialContent ?? ""}
      data-placeholder={placeholder ?? ""}
    >
      {noteId}
      <button
        data-testid="pick-link"
        onClick={() => onResolvedLinkInserted?.(state.linkTarget)}
      />
      {/* The "/" menu's image entry, minus the menu (#1404 on Daily). */}
      <button
        data-testid="attach-image"
        onClick={() => void attachments?.attach("image")}
      />
      <button
        data-testid="save-with-link"
        onClick={() => onUpdate?.(state.bodyWithLink)}
      />
      <button
        data-testid="save-without-link"
        onClick={() => onUpdate?.(state.bodyWithoutLink)}
      />
      {/* An emission of exactly the text the editor was mounted with (#2123). */}
      <button
        data-testid="save-initial"
        onClick={() => onUpdate?.(initialContent ?? "")}
      />
      {/* A keystroke the way the real editor reports it (#1954): onDirty now,
          onUpdate once its 800ms debounce fires. */}
      <button
        data-testid="type"
        onClick={() => {
          onDirty?.();
          setTimeout(() => onUpdate?.(state.bodyWithoutLink), 800);
        }}
      />
    </div>
  ),
}));

/** The caption #3011 removed, as the stub `t` would have drawn it. */
const SAVE_CAPTION = /^materials\.daily\.(un)?saved$/;

/** The view's own date math, so "today" means the same thing on both sides. */
function isoDay(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The panel's Filter button (#2589), dot or no dot. */
const filterToggle = (): HTMLElement =>
  screen.getByRole("button", { name: /^materials\.daily\.filterToggle/ });

/** Unfold the search + sort the way a user does before typing a query. */
function openFilter(): void {
  const toggle = filterToggle();
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
}

const TODAY = isoDay(0);
const YESTERDAY = isoDay(-1);
const LAST_WEEK = isoDay(-7);
const LONG_AGO = isoDay(-40);

function daily(date: string, over: Partial<DailyNode> = {}): DailyNode {
  return {
    id: `daily-${date}`,
    type: "daily",
    date,
    title: date,
    content: `entry for ${date}`,
    isPinned: false,
    isDeleted: false,
    createdAt: `${date}T00:00:00Z`,
    updatedAt: `${date}T00:00:00Z`,
    ...over,
  } as DailyNode;
}

beforeEach(() => {
  localStorage.clear();
  state.isWide = true;
  state.language = "en";
  state.lastMerge = null;
  state.selectedDate = YESTERDAY;
  state.dailies = [daily(TODAY), daily(YESTERDAY), daily(LAST_WEEK)];
  state.storedDailies = null;
  state.isLoading = false;
  state.error = null;
  state.reload.mockClear();
  state.setSelectedDate.mockClear();
  state.upsertDaily.mockClear();
  state.deleteDaily.mockClear();
  state.togglePin.mockClear();
  state.createItemLink.mockClear();
  state.syncInlineLinks.mockClear();
  state.closeDrawer.mockClear();
  state.pushUndo.mockClear();
  state.outgoing = [];
  // The save that persists the body is also the save that proves the day's
  // items_meta row exists — the parked edges wait on its resolved node.
  state.upsertDaily.mockResolvedValue(daily(YESTERDAY));
});

describe("DailyView — the open day", () => {
  it("mounts the editor for the selected date, not for today", async () => {
    render(<DailyView />);
    // findBy, not getBy: the editor is loaded on its own chunk since #991, so
    // the first paint is the placeholder.
    expect((await screen.findByTestId("editor")).textContent).toBe(
      `daily-${YESTERDAY}`,
    );
  });

  it("jumps the selection to today from the button under the calendar", () => {
    render(<DailyView />);

    const cta = screen.getByRole("button", { name: "materials.daily.toToday" });
    expect(cta.hasAttribute("disabled")).toBe(false);
    fireEvent.click(cta);
    expect(state.setSelectedDate).toHaveBeenCalledExactlyOnceWith(TODAY);
    // Desktop's panel is a pinned column; it stays where it was.
    expect(state.closeDrawer).not.toHaveBeenCalled();
  });

  it("leaves Today pale and disabled while today is open (#2589)", () => {
    state.selectedDate = TODAY;
    render(<DailyView />);

    const cta = screen.getByRole("button", { name: "materials.daily.toToday" });
    expect(cta.hasAttribute("disabled")).toBe(true);
    expect(cta.classList.contains("disabled:opacity-50")).toBe(true);
    fireEvent.click(cta);
    expect(state.setSelectedDate).not.toHaveBeenCalled();
  });

  it("draws Today under the calendar, not over the body (#2589)", () => {
    render(<DailyView />);

    // One Today on the screen, and it is the panel's.
    const [cta, ...others] = screen.getAllByRole("button", {
      name: "materials.daily.toToday",
    });
    expect(others).toHaveLength(0);
    const calendar = screen.getByLabelText("materials.daily.calendar");
    expect(
      calendar.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Inside the entry panel itself, which is what the sidebar carries.
    let panel: HTMLElement | null = calendar;
    while (panel && !panel.classList.contains("max-md:select-none")) {
      panel = panel.parentElement;
    }
    expect(panel?.contains(cta)).toBe(true);
  });

  // #3011: saves are automatic; the date row says nothing about them.
  it("says nothing about saving on a day with an entry", () => {
    render(<DailyView />);
    expect(screen.queryByText(SAVE_CAPTION)).toBeNull();
  });

  /*
   * #1839 — the caption was a claim about a row. On a day nobody has written
   * on there is no row, and "Saved" was a claim about nothing.
   */
  it("says nothing about saving on a day with no entry", () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);

    expect(screen.queryByText("materials.daily.saved")).toBeNull();
    expect(screen.queryByText("materials.daily.unsaved")).toBeNull();
  });
});

/*
 * #2592 — "Write about today" over a past day's empty body names the wrong
 * day, so every day but today gets its own placeholder.
 */
describe("DailyView — the date row with day arrows (#2591)", () => {
  const THIS_YEAR = new Date().getFullYear();
  const heading = (): string =>
    screen.getByRole("heading", { level: 1 }).textContent ?? "";

  it("steps to the previous and next calendar day", () => {
    state.selectedDate = `${THIS_YEAR}-03-01`;
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.prevDay" }),
    );
    expect(state.setSelectedDate).toHaveBeenLastCalledWith(
      `${THIS_YEAR}-02-${new Date(THIS_YEAR, 2, 0).getDate()}`,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.nextDay" }),
    );
    expect(state.setSelectedDate).toHaveBeenLastCalledWith(
      `${THIS_YEAR}-03-02`,
    );
  });

  it("steps across a year boundary", () => {
    state.selectedDate = `${THIS_YEAR}-12-31`;
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.nextDay" }),
    );
    expect(state.setSelectedDate).toHaveBeenCalledExactlyOnceWith(
      `${THIS_YEAR + 1}-01-01`,
    );
  });

  it("leaves the year off a day in the current year", () => {
    state.selectedDate = `${THIS_YEAR}-03-14`;
    render(<DailyView />);
    expect(heading()).toContain("March 14");
    expect(heading()).not.toContain(String(THIS_YEAR));
  });

  it("puts the year on a day in another year", () => {
    state.selectedDate = `${THIS_YEAR - 1}-03-14`;
    render(<DailyView />);
    expect(heading()).toContain(String(THIS_YEAR - 1));
  });

  it("draws the arrows and the date on Mobile too, in one row with the kebab", () => {
    state.isWide = false;
    state.selectedDate = `${THIS_YEAR}-03-14`;
    render(<DailyView />);

    const prev = screen.getByRole("button", { name: "materials.daily.prevDay" });
    const kebab = screen.getByRole("button", {
      name: "materials.daily.moreActions",
    });
    expect(prev.parentElement?.parentElement?.contains(kebab)).toBe(true);
    const wd = new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(
      new Date(THIS_YEAR, 2, 14),
    );
    expect(heading()).toBe(`${wd} 3/14`);
    fireEvent.click(prev);
    expect(state.setSelectedDate).toHaveBeenCalledExactlyOnceWith(
      `${THIS_YEAR}-03-13`,
    );
  });
});

describe("DailyView — the empty body's placeholder (#2592)", () => {
  it("speaks of today on today", async () => {
    state.selectedDate = TODAY;
    render(<DailyView />);

    expect(
      (await screen.findByTestId("editor")).getAttribute("data-placeholder"),
    ).toBe("materials.daily.placeholder");
  });

  it("speaks of this day on a past day with no entry", async () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);

    expect(
      (await screen.findByTestId("editor")).getAttribute("data-placeholder"),
    ).toBe("materials.daily.placeholderOtherDay");
  });

  it("speaks of this day on mobile too", async () => {
    state.isWide = false;
    state.selectedDate = YESTERDAY;
    render(<DailyView />);

    expect(
      (await screen.findByTestId("editor")).getAttribute("data-placeholder"),
    ).toBe("materials.daily.placeholderOtherDay");
  });
});

describe("DailyView — a merge from the outbox (#2336)", () => {
  const paragraph = (text: string) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const bodyOf = (...lines: string[]) =>
    JSON.stringify({ type: "doc", content: lines.map(paragraph) });
  const MERGED = bodyOf("mine", "theirs");

  /** What the hook does when a merge is published: both in one render. */
  const land = () => {
    publishDailyMerge({
      date: YESTERDAY,
      body: MERGED,
      updatedAt: "2026-11-02T00:00:00.000Z",
      settled: true,
    });
    state.dailies = [daily(YESTERDAY, { content: MERGED })];
    state.lastMerge = {
      seq: Number.MAX_SAFE_INTEGER,
      date: YESTERDAY,
      body: MERGED,
    };
  };

  afterEach(() => vi.useRealTimers());

  it("starts the editor from the merged body even with the caret in it", async () => {
    state.dailies = [daily(YESTERDAY, { content: bodyOf("mine") })];
    const { rerender } = render(<DailyView />);
    (await screen.findByTestId("pick-link")).focus();

    land();
    rerender(<DailyView />);

    const editor = await screen.findByTestId("editor");
    expect(editor.dataset.initialContent).toContain("theirs");
    expect(state.upsertDaily).not.toHaveBeenCalled();
  });

  it("puts a change from the old editor's debounce on top of the merge", async () => {
    state.dailies = [daily(YESTERDAY, { content: bodyOf("mine") })];
    const { rerender } = render(<DailyView />);
    const type = await screen.findByTestId("type");

    vi.useFakeTimers();
    fireEvent.click(type);
    land();
    rerender(<DailyView />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });

    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    const [date, written] = state.upsertDaily.mock.calls[0] as unknown as [
      string,
      string,
    ];
    expect(date).toBe(YESTERDAY);
    // The typed text is there, and so is what the other side wrote.
    expect(written).toContain("see");
    expect(written).toContain("theirs");
  });
});

/*
 * #1954 — a keystroke during the editor's 800ms debounce.
 *
 * The editor emits only when its debounce fires. It reports the keystroke
 * itself through `onDirty`; the stub above fires it and then emits 800ms
 * later. Until #3011 a caption said「未保存」over that window; now nothing is
 * said, and the save is what is pinned.
 */
describe("DailyView — a save while typing (#1954)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves once the debounce fires, and says nothing about it", async () => {
    const { rerender } = render(<DailyView />);
    const type = await screen.findByTestId("type");
    vi.useFakeTimers();

    fireEvent.click(type);
    act(() => {
      vi.advanceTimersByTime(799);
    });
    expect(screen.queryByText(SAVE_CAPTION)).toBeNull();
    expect(state.upsertDaily).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    const [date, written] = state.upsertDaily.mock.calls[0] as unknown as [
      string,
      string,
    ];
    expect(date).toBe(YESTERDAY);
    expect(written).toContain("see");

    // The save lands: the context now holds what was written.
    state.dailies = (state.dailies as DailyNode[]).map((d) =>
      d.date === YESTERDAY ? { ...d, content: written } : d,
    );
    rerender(<DailyView />);

    expect(screen.queryByText(SAVE_CAPTION)).toBeNull();
  });

  it("saves the first keystroke on a day with no entry, and says nothing", async () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);
    const type = await screen.findByTestId("type");
    vi.useFakeTimers();

    fireEvent.click(type);
    expect(screen.queryByText(SAVE_CAPTION)).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    expect(state.upsertDaily.mock.calls[0]?.[0]).toBe(LONG_AGO);
    expect(screen.queryByText(SAVE_CAPTION)).toBeNull();
  });
});

/*
 * #2289 — the keyboard closed mid-sentence on Mobile. A remount drops the
 * editor's focus, and the remount fired on our own save: Realtime echoes save
 * 1, and the refetch it triggers can read the server before save 2 lands, so
 * save 1's body comes back AFTER save 2's optimistic update. Only the last
 * emission was recognised as ours, so that stale echo read as an outside edit.
 */
describe("DailyView — an older save's echo does not remount the editor (#2289)", () => {
  /** Put `content` in the context the way an optimistic update or a refetch does. */
  const store = (content: string) => {
    state.dailies = (state.dailies as DailyNode[]).map((d) =>
      d.date === YESTERDAY ? { ...d, content } : d,
    );
  };
  const saved = (n: number) => state.upsertDaily.mock.calls[n]?.[1] as string;

  it("keeps the editor while save 1's body comes back after save 2", async () => {
    const { rerender } = render(<DailyView />);
    const editor = await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-with-link"));
    store(saved(0));
    rerender(<DailyView />);
    fireEvent.click(screen.getByTestId("save-without-link"));
    store(saved(1));
    rerender(<DailyView />);

    // The refetch Realtime started for save 1 lands with save 1's body.
    store(saved(0));
    rerender(<DailyView />);
    expect(screen.getByTestId("editor")).toBe(editor);
    // The stale echo is not written back over save 2.
    expect(state.upsertDaily).toHaveBeenCalledTimes(2);

    // Save 2's own echo follows.
    store(saved(1));
    rerender(<DailyView />);
    expect(screen.getByTestId("editor")).toBe(editor);
    expect(state.upsertDaily).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(SAVE_CAPTION)).toBeNull();
  });

  it("still remounts on a body this editor never emitted", async () => {
    const { rerender } = render(<DailyView />);
    const editor = await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-with-link"));
    store(saved(0));
    rerender(<DailyView />);
    fireEvent.click(screen.getByTestId("save-without-link"));
    store(saved(1));
    rerender(<DailyView />);

    // Another device (or MCP) writes the day.
    store(
      writeDailyText(saved(1), JSON.stringify({ type: "doc", content: [] })),
    );
    rerender(<DailyView />);
    expect(screen.getByTestId("editor")).not.toBe(editor);
  });

  it("forgets the older saves once an outside edit has remounted it", async () => {
    const { rerender } = render(<DailyView />);
    await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-with-link"));
    store(saved(0));
    rerender(<DailyView />);
    fireEvent.click(screen.getByTestId("save-without-link"));
    store(saved(1));
    rerender(<DailyView />);
    store(
      writeDailyText(saved(1), JSON.stringify({ type: "doc", content: [] })),
    );
    rerender(<DailyView />);
    const remounted = screen.getByTestId("editor");

    // The remounted editor started from the outside body, so save 1's body
    // showing up now is a change to it, not its echo.
    store(saved(0));
    rerender(<DailyView />);
    expect(screen.getByTestId("editor")).not.toBe(remounted);
  });
});

/*
 * #776 — Daily's end of the shared "[[" wiring. Its shape is the one that
 * differs: a day has no items_meta row until its first save lands, so an
 * insertion is PARKED under the date and written by the save that persists the
 * text carrying it (#371). Parking is all that is Daily-specific; the write it
 * ends in is the shared one, whose guards are pinned in useInlineItemLinks.test.
 */
describe("DailyView — inline links", () => {
  it("offers the picker a candidate pool", () => {
    render(<DailyView />);
    expect(screen.getByTestId("editor").dataset.linkPool).toBe("on");
  });

  it("writes the parked edge once the save proves the day exists", async () => {
    render(<DailyView />);

    fireEvent.click(screen.getByTestId("pick-link"));
    // Nothing yet: the FK target does not exist until the save lands, and
    // writing here is exactly what dropped that first edge for good (#371).
    expect(state.createItemLink).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("save-with-link"));

    await vi.waitFor(() =>
      expect(state.createItemLink).toHaveBeenCalledExactlyOnceWith(
        `daily-${YESTERDAY}`,
        state.linkTarget,
        "inline",
      ),
    );
  });

  it("keeps the parked edge through a held save, for the next real one", async () => {
    // #2336: a held save resolves, and its row may not be on the server.
    state.upsertDaily.mockResolvedValueOnce({
      ...daily(YESTERDAY),
      queued: true,
    });
    render(<DailyView />);

    fireEvent.click(screen.getByTestId("pick-link"));
    fireEvent.click(screen.getByTestId("save-with-link"));
    await act(async () => {
      await state.upsertDaily.mock.results[0]?.value;
    });
    expect(state.createItemLink).not.toHaveBeenCalled();
    expect(state.syncInlineLinks).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("save-with-link"));
    await vi.waitFor(() =>
      expect(state.createItemLink).toHaveBeenCalledExactlyOnceWith(
        `daily-${YESTERDAY}`,
        state.linkTarget,
        "inline",
      ),
    );
  });

  it("drops a parked edge the user removed again before the save", async () => {
    render(<DailyView />);

    fireEvent.click(screen.getByTestId("pick-link"));
    fireEvent.click(screen.getByTestId("save-without-link"));

    await vi.waitFor(() => expect(state.syncInlineLinks).toHaveBeenCalled());
    expect(state.createItemLink).not.toHaveBeenCalled();
  });

  it("leaves an edge the day already has alone", async () => {
    state.outgoing = [{ toItemId: "task-9" }];
    render(<DailyView />);

    fireEvent.click(screen.getByTestId("pick-link"));
    fireEvent.click(screen.getByTestId("save-with-link"));

    await vi.waitFor(() => expect(state.syncInlineLinks).toHaveBeenCalled());
    expect(state.createItemLink).not.toHaveBeenCalled();
  });

  // #372 — the fold. Deleting a "[[ ]]" from the body and saving is how an
  // inline edge is meant to go away; without this the graph keeps a link the
  // text no longer shows, and the user has no way to reach it.
  it("folds the edges the saved body no longer carries", async () => {
    render(<DailyView />);

    fireEvent.click(screen.getByTestId("save-without-link"));

    // The fold reads the whole stored body: the one text under「夕刊」(#2123).
    await vi.waitFor(() =>
      expect(state.syncInlineLinks).toHaveBeenCalledExactlyOnceWith(
        `daily-${YESTERDAY}`,
        writeDailyText(`entry for ${YESTERDAY}`, state.bodyWithoutLink),
      ),
    );
  });
});

/*
 * Image / file embedding on Daily — the "/" menu's attach entries, wired the
 * way Notes wires them (#1404 / #1674). What Daily owns is the hand-off: the
 * body editor gets the uploader only when there is a DataService to upload
 * through, and the upload band sits above that body while the bytes travel.
 */
describe("DailyView — attachments", () => {
  function livePicker(): HTMLInputElement | null {
    return document.body.querySelector<HTMLInputElement>('input[type="file"]');
  }

  afterEach(() => {
    livePicker()?.remove();
  });

  function attachDs(
    uploadAttachment: DataService["uploadAttachment"],
  ): DataService {
    return {
      uploadAttachment,
      getAttachmentUrl: async () => "https://signed.example/x",
      fetchScheduleItemsByDate: async () => [],
    } as unknown as DataService;
  }

  it("offers no attach entries without a DataService to upload through", async () => {
    render(<DailyView />);
    expect((await screen.findByTestId("editor")).dataset.attach).toBe("off");
  });

  it("hands the body editor the uploader when a DataService is wired", async () => {
    render(<DailyView dataService={attachDs(vi.fn())} />);
    expect((await screen.findByTestId("editor")).dataset.attach).toBe("on");
  });

  it("shows the upload band above the body while the file travels", async () => {
    let finish!: (ref: AttachmentRef) => void;
    render(
      <DailyView
        dataService={attachDs(
          () => new Promise<AttachmentRef>((resolve) => (finish = resolve)),
        )}
      />,
    );
    fireEvent.click(await screen.findByTestId("attach-image"));

    const file = new File(["x"], "photo.png", { type: "image/png" });
    const input = livePicker()!;
    Object.defineProperty(input, "files", { value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change"));
    });

    const band = screen.getByRole("status");
    expect(band.textContent).toContain("photo.png");
    expect(band.textContent).toContain("attachment.uploading");

    await act(async () => {
      finish({
        path: "uid/a.png",
        name: "photo.png",
        mimeType: "image/png",
        size: 1,
      });
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("DailyView — a list read that fails or is in flight (#2582)", () => {
  it("shows the failure card in the main area and in the list when the first read failed", () => {
    state.dailies = [];
    state.error = "offline";
    render(<DailyView />);

    const cards = screen.getAllByRole("alert");
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringContaining("materials.daily.loadFailedMain"),
      expect.stringContaining("materials.daily.loadFailedList"),
    ]);
    // In the editor's place: nothing to type over a day not read yet.
    expect(screen.queryByTestId("editor")).toBeNull();
    expect(screen.queryByTestId("daily-body-pending")).toBeNull();
    // No "nothing here yet" under the list's card: the days are not gone.
    expect(screen.queryByText("materials.daily.empty")).toBeNull();
    // The calendar stays, so a day can still be picked.
    screen.getByLabelText("materials.daily.calendar");
  });

  it("calls reload from either card's retry", () => {
    state.dailies = [];
    state.error = "offline";
    render(<DailyView />);

    const retries = screen.getAllByRole("button", { name: "common.retry" });
    expect(retries).toHaveLength(2);
    fireEvent.click(retries[0]);
    fireEvent.click(retries[1]);
    expect(state.reload).toHaveBeenCalledTimes(2);
  });

  /*
   * #2627 (the 2026-11-25 note on it): no day has been read, so the stars
   * would rate a day the screen cannot show. The 「詳細」 button stays on the
   * date row but cannot be pressed.
   */
  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])(
    "disables the details button under the failure card (%s)",
    (_, wide) => {
      state.isWide = wide;
      state.dailies = [];
      state.error = "offline";
      render(<DailyView />);

      const open = screen.getByRole("button", {
        name: "materials.daily.details",
      });
      expect(open.hasAttribute("disabled")).toBe(true);
      fireEvent.click(open);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "briefing.evening.moodStar|1" }),
      ).toBeNull();
    },
  );

  it("takes an open details dialog down when the failure card appears", () => {
    const { rerender } = render(<DailyView />);
    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.details" }),
    );
    screen.getByRole("dialog", { name: "materials.daily.detailsTitle" });

    state.dailies = [];
    state.error = "offline";
    rerender(<DailyView />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // Opened during the first read, taken down by its failure: a retry that
  // then reads the days must not bring the dialog back by itself.
  it("keeps the details dialog closed once a failed first read recovers", () => {
    state.dailies = [];
    state.isLoading = true;
    const { rerender } = render(<DailyView />);
    openDetails();

    state.isLoading = false;
    state.error = "offline";
    rerender(<DailyView />);
    expect(screen.queryByRole("dialog")).toBeNull();

    state.error = null;
    state.dailies = [daily(TODAY), daily(YESTERDAY)];
    rerender(<DailyView />);
    expect(screen.queryByRole("dialog")).toBeNull();
    // A press still opens it.
    openDetails();
  });

  it("keeps what was read when a re-fetch fails after a successful read", async () => {
    state.error = "offline";
    render(<DailyView />);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "common.retry" })).toBeNull();
    expect((await screen.findByTestId("editor")).textContent).toBe(
      `daily-${YESTERDAY}`,
    );
    screen.getByText(`entry for ${LAST_WEEK}`);
    // A day is on screen, so its details open as usual (#2627).
    expect(
      screen
        .getByRole("button", { name: "materials.daily.details" })
        .hasAttribute("disabled"),
    ).toBe(false);
  });

  it("names the list skeleton while the first read is in flight", () => {
    state.dailies = [];
    state.isLoading = true;
    render(<DailyView />);

    const status = screen.getByRole("status", {
      name: "materials.daily.loading",
    });
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("materials.daily.empty")).toBeNull();
  });

  it("names the body skeleton without changing its three bars", () => {
    state.dailies = [daily(YESTERDAY, { bodyLoaded: false, content: "" })];
    render(<DailyView />);

    const pending = screen.getByTestId("daily-body-pending");
    expect(pending.getAttribute("role")).toBe("status");
    expect(pending.getAttribute("aria-label")).toBe("materials.daily.loading");
    expect(pending.getAttribute("aria-busy")).toBe("true");
    expect(
      pending.querySelectorAll(".animate-pulse.h-5.bg-lumen-hover"),
    ).toHaveLength(3);
  });
});

describe("DailyView — the actions kebab", () => {
  it("keeps pin and delete behind it", () => {
    render(<DailyView />);

    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );

    const menu = screen.getByRole("menu");
    fireEvent.click(within(menu).getByText("materials.daily.pin"));
    // The kebab acts on the OPEN day — a delete aimed at today while reading
    // yesterday would be unrecoverable-looking to the user.
    expect(state.togglePin).toHaveBeenCalledExactlyOnceWith(YESTERDAY);
  });

  // #1679 — the menu is not portalled and the card clips (overflow-hidden),
  // so the card's floor is what keeps the delete row reachable on a short day.
  // jsdom has no layout, so the class is the pin; the height is a browser check.
  it.each([
    ["desktop", true],
    ["mobile", false],
  ])("keeps the editor card tall enough for the menu (%s)", (_, wide) => {
    state.isWide = wide;
    render(<DailyView />);

    const classes = screen
      .getByTestId("daily-editor-card")
      .className.split(" ");
    expect(classes).toContain(DAILY_EDITOR_CARD_MIN_HEIGHT);
    // `cn` does not merge: a leftover min-h-0 would fight the floor.
    expect(classes).not.toContain("min-h-0");
  });

  // #2661 — the body is written straight onto the page.
  it.each([
    ["desktop", true],
    ["mobile", false],
  ])("draws no card around the body (%s)", (_, wide) => {
    state.isWide = wide;
    render(<DailyView />);

    const classes = screen
      .getByTestId("daily-editor-card")
      .className.split(" ");
    expect(
      classes.filter((c) => /^(border|shadow|bg|rounded)(-|$)/.test(c)),
    ).toEqual([]);
    // The clip that keeps the editor scrolling inside the box stays.
    expect(classes).toContain("overflow-hidden");
  });

  it("asks before it deletes the open day (#1838)", async () => {
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );
    fireEvent.click(
      within(screen.getByRole("menu")).getByText("materials.daily.delete"),
    );

    // Nothing is gone yet. The press opens the question, and the question
    // names the day the entry list names.
    expect(state.deleteDaily).not.toHaveBeenCalled();
    // Named by its heading, with a × beside it (#2587).
    const dialog = screen.getByRole("dialog", {
      name: "materials.daily.deleteConfirmTitle",
    });
    within(dialog).getByText(/^materials\.daily\.deleteConfirmBody\|/);
    within(dialog).getByRole("button", { name: "common.close" });

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "materials.daily.deleteConfirmAction",
      }),
    );
    await waitFor(() =>
      expect(state.deleteDaily).toHaveBeenCalledExactlyOnceWith(YESTERDAY),
    );
  });

  it("keeps the day when the question is answered no (#1838)", async () => {
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );
    fireEvent.click(
      within(screen.getByRole("menu")).getByText("materials.daily.delete"),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "common.cancel",
      }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.deleteDaily).not.toHaveBeenCalled();
  });

  it("has nothing to delete on a day with no entry (#1838)", () => {
    // The old item ran deleteDaily on an absent row: a no-op with no
    // feedback, which reads as a broken button rather than as an empty day.
    state.selectedDate = LONG_AGO;
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );
    const item = within(screen.getByRole("menu"))
      .getAllByRole("menuitem", { hidden: true })
      .find((el) => el.textContent?.includes("materials.daily.delete"));
    expect(item?.getAttribute("aria-disabled")).toBe("true");
  });

  it("has nothing to pin on a day with no entry (#2872)", () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );
    const item = within(screen.getByRole("menu"))
      .getAllByRole("menuitem", { hidden: true })
      .find((el) => el.textContent?.includes("materials.daily.pin"));
    expect(item?.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(item as HTMLElement);
    expect(state.togglePin).not.toHaveBeenCalled();
  });

  it("names the pin row for the state it would change to (#2596)", () => {
    state.dailies = [daily(YESTERDAY, { isPinned: true })];
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );
    const menu = screen.getByRole("menu");
    within(menu).getByText("materials.daily.unpin");
    expect(within(menu).queryByText("materials.daily.pin")).toBeNull();
  });
});

/*
 * #2596 — the pin on the date row, beside the kebab. The context is stubbed,
 * so the flip itself is the stub's job here; what this pins is that the
 * button reads the OPEN day's flag and acts on the OPEN day. The write through
 * the real providers is in dailyScreenActions.test.tsx.
 */
describe("DailyView — the pin toggle on the date row (#2596)", () => {
  const toggle = (): HTMLElement =>
    screen.getByRole("button", { name: "materials.daily.pinToggle" });

  it.each([
    ["desktop", true],
    ["mobile", false],
  ])("sits in the date row next to the kebab (%s)", (_, wide) => {
    state.isWide = wide;
    render(<DailyView />);

    const kebab = screen.getByRole("button", {
      name: "materials.daily.moreActions",
    });
    // Same group as the kebab, and before it.
    const group = kebab.parentElement?.parentElement;
    expect(group?.contains(toggle())).toBe(true);
    expect(
      toggle().compareDocumentPosition(kebab) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const prev = screen.getByRole("button", { name: "materials.daily.prevDay" });
    expect(prev.parentElement?.parentElement?.contains(toggle())).toBe(true);
  });

  it("switches aria-pressed with the open day's pin", () => {
    const { rerender } = render(<DailyView />);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle());
    expect(state.togglePin).toHaveBeenCalledExactlyOnceWith(YESTERDAY);

    // What the real context does once the flip lands.
    state.dailies = [
      daily(TODAY),
      daily(YESTERDAY, { isPinned: true }),
      daily(LAST_WEEK),
    ];
    rerender(<DailyView />);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    // The pressed state fills the glyph in the accent colour.
    expect(toggle().className).toContain("text-lumen-accent");
    expect(toggle().querySelector("svg")?.getAttribute("class")).toContain(
      "fill-current",
    );
  });

  it.each([
    ["desktop", true],
    ["mobile", false],
  ])("fills and outlines the button only while pinned (%s, #2920)", (_, wide) => {
    state.isWide = wide;
    const { rerender } = render(<DailyView />);
    const size = (el: HTMLElement): string[] =>
      el.className.split(/\s+/).filter((c) => /^(h|w)-/.test(c));
    const before = size(toggle());
    expect(toggle().className).not.toContain("bg-lumen-accent-subtle");
    expect(toggle().className).not.toContain("border-lumen-accent");

    state.dailies = [
      daily(TODAY),
      daily(YESTERDAY, { isPinned: true }),
      daily(LAST_WEEK),
    ];
    rerender(<DailyView />);
    expect(toggle().className).toContain("bg-lumen-accent-subtle");
    expect(toggle().className).toContain("border-lumen-accent");
    expect(toggle().className).not.toContain("hover:bg-lumen-hover");
    expect(size(toggle())).toEqual(before);
  });

  it("keeps one name in both states, so it reads as one button", () => {
    state.dailies = [daily(YESTERDAY, { isPinned: true })];
    render(<DailyView />);
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(
      screen.queryByRole("button", { name: "materials.daily.unpin" }),
    ).toBeNull();
  });

  it("is disabled on a day with no entry, where there is nothing to pin", () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);

    expect((toggle() as HTMLButtonElement).disabled).toBe(true);
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle());
    expect(state.togglePin).not.toHaveBeenCalled();
  });
});

describe("DailyView — the entry list says which day is open (#1839)", () => {
  it("marks exactly the open day, and marks it with aria-current", () => {
    render(<DailyView />);

    const current = screen
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-current") === "true");
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain(`entry for ${YESTERDAY}`);
  });

  it("marks nothing when the open day has no entry", () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);

    expect(
      screen
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-current") === "true"),
    ).toHaveLength(0);
  });

  it("labels an entry row as M月D日（曜） in Japanese, with the year only off this year (#2590)", () => {
    state.language = "ja";
    state.dailies = [daily("2020-03-05"), daily(TODAY)];
    state.selectedDate = TODAY;
    render(<DailyView />);

    // 2020-03-05 was a Thursday.
    screen.getAllByText("2020年3月5日（木）");
    const now = new Date();
    screen.getAllByText(
      `${now.getMonth() + 1}月${now.getDate()}日（${"日月火水木金土"[now.getDay()]}）`,
    );
  });

  it("keeps the short Wd M/D row label in English, with the year off this year (#2590)", () => {
    state.dailies = [daily("2020-03-05")];
    state.selectedDate = "2020-03-05";
    render(<DailyView />);

    screen.getAllByText("Thu 3/5/2020");
  });

  it("says why the list is empty when a filter empties it", () => {
    render(<DailyView />);

    openFilter();
    fireEvent.change(screen.getByLabelText("materials.daily.filterLabel"), {
      target: { value: "nothing-matches-this" },
    });

    screen.getByText("materials.daily.entriesCount|0");
    screen.getByText("materials.daily.searchEmpty");
    expect(screen.queryByText("materials.daily.empty")).toBeNull();
  });

  // #2032: a hold on an entry row selected its excerpt on a phone.
  it("keeps a hold on the entry list from selecting text", () => {
    render(<DailyView />);
    // The panel root that carries the guard, found by walking up from its
    // heading (a class with ":" in it is awkward as a selector).
    let panel: HTMLElement | null = screen.getByText(
      "materials.daily.entriesCount|3",
    );
    while (panel && !panel.classList.contains("max-md:select-none")) {
      panel = panel.parentElement;
    }
    expect(panel).not.toBeNull();
    expect(panel!.classList.contains("[@media(hover:none)]:select-none")).toBe(
      true,
    );
    expect(
      panel!.classList.contains("max-md:[-webkit-touch-callout:none]"),
    ).toBe(true);
  });

  it("says so when there are no entries at all", () => {
    state.dailies = [];
    render(<DailyView />);

    screen.getByText("materials.daily.empty");
    expect(screen.queryByText("materials.daily.searchEmpty")).toBeNull();
  });
});

describe("DailyView — a link to a day (#2393)", () => {
  it("opens that day once, and consumes the intent", () => {
    const onConsumePendingSelect = vi.fn();
    render(
      <DailyView
        pendingSelectDate="2026-03-14"
        onConsumePendingSelect={onConsumePendingSelect}
      />,
    );
    expect(state.setSelectedDate).toHaveBeenCalledWith("2026-03-14");
    expect(onConsumePendingSelect).toHaveBeenCalledTimes(1);
  });
});

describe("DailyView — desktop entry panel", () => {
  it("counts the entries it lists and selects one on click", () => {
    render(<DailyView />);

    screen.getByText("materials.daily.entriesCount|3");
    // Each entry row is a button carrying its own day label.
    const entry = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes(`entry for ${LAST_WEEK}`));
    expect(entry).not.toBeUndefined();
    fireEvent.click(entry as HTMLElement);
    expect(state.setSelectedDate).toHaveBeenCalledExactlyOnceWith(LAST_WEEK);
  });

  it("narrows the list by the sidebar filter query", () => {
    render(<DailyView />);

    openFilter();
    fireEvent.change(screen.getByLabelText("materials.daily.filterLabel"), {
      target: { value: `entry for ${LAST_WEEK}` },
    });
    screen.getByText("materials.daily.entriesCount|1");
  });

  it("offers no today / yesterday jump beside the picker (#1189)", () => {
    render(<DailyView />);
    // Both set the same selected date the picker and the rows set, so from the
    // outside they read as a filter that did nothing.
    expect(screen.queryByText("materials.daily.today")).toBeNull();
    expect(screen.queryByText("materials.daily.yesterday")).toBeNull();
    // What is left above the list: the calendar (#2588), and under it the
    // Today and Filter buttons (#2589), the latter folding search and sort.
    screen.getByLabelText("materials.daily.calendar");
    screen.getByRole("button", { name: "materials.daily.filterToggle" });
  });

  /*
   * #2589 — the search and the sort held the list's top at all times. They
   * are folded under one button now, which carries a dot while either of them
   * is narrowing or reordering the list.
   */
  it("folds the search and sort under the Filter button", () => {
    render(<DailyView />);

    const toggle = filterToggle();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(
      toggle.getAttribute("aria-controls") ?? "",
    );
    expect(panel?.hidden).toBe(true);
    // The search and the sort are the folded panel's, not loose above it.
    expect(
      panel?.contains(screen.getByLabelText("materials.daily.filterLabel")),
    ).toBe(true);
    expect(
      panel?.contains(screen.getByLabelText("materials.sidebar.sort")),
    ).toBe(true);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(panel?.hidden).toBe(false);
  });

  it("dots the Filter button while a query narrows the list", () => {
    render(<DailyView />);
    expect(screen.queryByTestId("daily-filter-dot")).toBeNull();

    openFilter();
    fireEvent.change(screen.getByLabelText("materials.daily.filterLabel"), {
      target: { value: "entry" },
    });
    screen.getByTestId("daily-filter-dot");
    screen.getByRole("button", {
      name: "materials.daily.filterToggle materials.daily.filterActive",
    });

    fireEvent.change(screen.getByLabelText("materials.daily.filterLabel"), {
      target: { value: "  " },
    });
    expect(screen.queryByTestId("daily-filter-dot")).toBeNull();
  });

  it("dots the Filter button for a sort other than newest date first", () => {
    // The sort is remembered, so it is in effect from the first paint.
    localStorage.setItem("life-editor:daily-sort-direction", '"asc"');
    render(<DailyView />);

    screen.getByTestId("daily-filter-dot");
  });
});

describe("DailyView — mobile", () => {
  beforeEach(() => {
    state.isWide = false;
  });

  it("has no date strip over the editor (#1189)", () => {
    render(<DailyView />);

    // The strip only ever reached the last fourteen days, which is the range
    // the drawer's entry list already covers — and every day it offered was a
    // day the picker offers too.
    expect(
      screen.queryByRole("group", { name: "materials.daily.dateStripLabel" }),
    ).toBeNull();
  });

  /*
   * #876 replaced the two-row "past entries" teaser under the editor with the
   * SAME panel Desktop has, in the hamburger's drawer. What that buys is the
   * whole list: the teaser showed two rows and the strip reaches fourteen days,
   * so a 40-day-old entry had no route on a phone at all.
   */
  it("gets the desktop entry panel, whole, in the drawer", () => {
    state.dailies = [
      daily(TODAY),
      daily(YESTERDAY),
      daily(LAST_WEEK),
      daily(LONG_AGO),
    ];
    render(<DailyView />);

    // Every entry, not a two-row teaser — LONG_AGO included.
    screen.getByText("materials.daily.entriesCount|4");
    screen.getByText(`entry for ${LONG_AGO}`);
    // And the sort / filter controls that came with it, folded (#2589).
    openFilter();
    screen.getByLabelText("materials.daily.filterLabel");
  });

  it("puts Today in the drawer under the calendar, and closes it there (#2589)", () => {
    render(<DailyView />);

    const [cta, ...others] = screen.getAllByRole("button", {
      name: "materials.daily.toToday",
    });
    // The body's row keeps only the kebab.
    expect(others).toHaveLength(0);
    const calendar = screen.getByLabelText("materials.daily.calendar");
    expect(
      calendar.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(cta);
    expect(state.setSelectedDate).toHaveBeenCalledExactlyOnceWith(TODAY);
    // Same as an entry row: the drawer would cover the day just opened.
    expect(state.closeDrawer).toHaveBeenCalledTimes(1);
  });

  it("closes the drawer on the day it just opened", () => {
    state.dailies = [daily(TODAY), daily(YESTERDAY), daily(LAST_WEEK)];
    render(<DailyView />);

    const entry = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes(`entry for ${LAST_WEEK}`));
    fireEvent.click(entry as HTMLElement);

    expect(state.setSelectedDate).toHaveBeenCalledExactlyOnceWith(LAST_WEEK);
    // The drawer is a modal overlay: leaving it up would cover the entry.
    expect(state.closeDrawer).toHaveBeenCalledTimes(1);
  });

  it("leaves the desktop panel where it is", () => {
    state.isWide = true;
    state.dailies = [daily(TODAY), daily(LAST_WEEK)];
    render(<DailyView />);

    const entry = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes(`entry for ${LAST_WEEK}`));
    fireEvent.click(entry as HTMLElement);

    expect(state.closeDrawer).not.toHaveBeenCalled();
  });

  it("keeps the same kebab actions the desktop header has", () => {
    render(<DailyView />);

    fireEvent.click(
      screen.getByRole("button", { name: "materials.daily.moreActions" }),
    );
    within(screen.getByRole("menu")).getByText("materials.daily.delete");
  });
});

/*
 * #2123 — the Daily body is the day's ONE text: the stored body minus the
 * 朝刊 / 宣言 sections, the「夕刊」heading and the mood line, the old body and
 * the evening reflection in document order. Every write goes through
 * writeDailyText, so what is pinned is the stored content: the text reads
 * back through readDailyText, and the excluded parts are still there.
 */
describe("DailyView — the body is the day's one text (#2123)", () => {
  const doc = (content: unknown[]) => JSON.stringify({ type: "doc", content });
  const para = (text: string) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const heading = (text: string) => ({
    type: "heading",
    attrs: { level: 2 },
    content: [{ type: "text", text }],
  });
  const fullDay = daily(YESTERDAY, {
    content: doc([
      heading("朝刊"),
      para("講評の一文"),
      heading("宣言"),
      para("早く寝る"),
      para("day note"),
      heading("夕刊"),
      para("気分: 4/5"),
      para("夜の振り返りの一文"),
    ]),
  });

  /** The content of the Nth upsertDaily call. */
  const saved = (n = 0) => state.upsertDaily.mock.calls[n]?.[1] as string;

  it("mounts the old body and the evening reflection as one text", async () => {
    state.dailies = [
      daily(YESTERDAY, {
        content: doc([
          para("day note"),
          heading("夕刊"),
          para("気分: 4/5"),
          para("夜の振り返りの一文"),
        ]),
      }),
    ];
    render(<DailyView />);

    const initial = (await screen.findByTestId("editor")).dataset
      .initialContent!;
    expect(initial.indexOf("day note")).toBeGreaterThan(-1);
    expect(initial.indexOf("夜の振り返りの一文")).toBeGreaterThan(
      initial.indexOf("day note"),
    );
    expect(initial).not.toContain("夕刊");
    expect(initial).not.toContain("気分");
  });

  it("keeps the 朝刊 and 宣言 sections out of the editor", async () => {
    state.dailies = [fullDay];
    render(<DailyView />);

    const initial = (await screen.findByTestId("editor")).dataset
      .initialContent!;
    expect(initial).not.toContain("朝刊");
    expect(initial).not.toContain("講評の一文");
    expect(initial).not.toContain("宣言");
  });

  // #2228: the read-only「朝の記録」above the body is gone. A day that still
  // carries a 朝刊 comment (column or section) and a 宣言 shows neither, and
  // opening it leaves the stored data alone.
  it("shows no morning record on a day with a 朝刊 comment and a 宣言", async () => {
    state.dailies = [{ ...fullDay, morningComment: ["列の講評"] }];
    render(<DailyView />);
    await screen.findByTestId("editor");

    expect(screen.queryByRole("region", { name: "朝の記録" })).toBeNull();
    expect(screen.queryByText("列の講評")).toBeNull();
    expect(screen.queryByText("講評の一文")).toBeNull();
    expect(screen.queryByText("早く寝る")).toBeNull();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(state.upsertDaily).not.toHaveBeenCalled();
  });

  it("lists a written day by its text, not by the 朝刊 /「夕刊」heading", () => {
    state.dailies = [fullDay];
    render(<DailyView />);

    // "day note" sits under 宣言 with no heading of its own, so it belongs to
    // that section; the one text opens with the reflection.
    const row = screen
      .getAllByRole("button")
      .find((b) => b.textContent?.includes("夜の振り返りの一文"));
    expect(row).toBeDefined();
    expect(row!.textContent).not.toContain("朝刊");
  });

  it("writes nothing when a day is only opened", async () => {
    state.dailies = [fullDay];
    render(<DailyView />);
    await screen.findByTestId("editor");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(state.upsertDaily).not.toHaveBeenCalled();
  });

  it("writes nothing when the editor hands back the text it was given", async () => {
    state.dailies = [fullDay];
    render(<DailyView />);
    await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-initial"));

    expect(state.upsertDaily).not.toHaveBeenCalled();
  });

  it("saves an edit as the one text and keeps every excluded part", async () => {
    state.dailies = [fullDay];
    state.upsertDaily.mockResolvedValue(fullDay);
    render(<DailyView />);

    fireEvent.click(await screen.findByTestId("save-without-link"));

    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    const content = saved();
    expect(readDailyText(content)).toBe(state.bodyWithoutLink);
    // The 朝刊 / 宣言 data and the mood are stored as before.
    expect(content).toContain("講評の一文");
    expect(content).toContain("早く寝る");
    expect(extractEveningSection(content).mood).toBe(4);
  });

  it("saves a legacy plain-text day only once it is edited", async () => {
    state.dailies = [daily(YESTERDAY)];
    render(<DailyView />);

    const initial = (await screen.findByTestId("editor")).dataset
      .initialContent!;
    expect(initial).toContain(`entry for ${YESTERDAY}`);
    expect(state.upsertDaily).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("save-without-link"));
    expect(readDailyText(saved())).toBe(state.bodyWithoutLink);
  });
});

/** Opens 「この日の詳細」 from the date row and returns the dialog (#2627). */
function openDetails(): HTMLElement {
  fireEvent.click(
    screen.getByRole("button", { name: "materials.daily.details" }),
  );
  return screen.getByRole("dialog", { name: "materials.daily.detailsTitle" });
}

/*
 * #2627 — the mood stars and the day's figures left the space under the body
 * for a dialog opened from the 「詳細」 button on the date row.
 */
describe("DailyView — the day-details dialog (#2627)", () => {
  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])(
    "draws nothing under the body and opens the stars from the date row (%s)",
    async (_, wide) => {
      state.isWide = wide;
      render(<DailyView />);
      await screen.findByTestId("editor");

      // Nothing under the body: no stars, no figures, no old card.
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(
        screen.queryByRole("group", { name: "materials.daily.eveningMood" }),
      ).toBeNull();
      expect(screen.queryByTestId("daily-day-footer")).toBeNull();
      expect(screen.queryByTestId("daily-day-details")).toBeNull();

      const open = screen.getByRole("button", {
        name: "materials.daily.details",
      });
      expect(open.getAttribute("aria-haspopup")).toBe("dialog");
      // On the date row, ahead of the pin and the kebab.
      const row = open.parentElement;
      expect(row?.contains(screen.getByTestId("daily-pin-toggle"))).toBe(true);
      expect(
        Array.from(row?.querySelectorAll("button") ?? []).indexOf(
          open as HTMLButtonElement,
        ),
      ).toBe(0);

      const dialog = openDetails();
      within(dialog).getByRole("heading", {
        name: "materials.daily.detailsTitle",
      });
      within(dialog).getByRole("group", {
        name: "materials.daily.eveningMood",
      });
      within(dialog).getByText("materials.daily.moodHint");
      expect(
        within(dialog).getAllByRole("button", {
          name: /^briefing\.evening\.moodStar\|/,
        }),
      ).toHaveLength(5);
    },
  );

  it("is a full screen on a phone and a small dialog on Desktop", () => {
    state.isWide = false;
    const { unmount } = render(<DailyView />);
    expect(openDetails().classList.contains("h-full")).toBe(true);
    unmount();

    state.isWide = true;
    render(<DailyView />);
    const dialog = openDetails();
    expect(dialog.classList.contains("h-full")).toBe(false);
    expect(dialog.classList.contains("max-w-sm")).toBe(true);
  });

  it("hands the focus back to the details button on Escape", async () => {
    render(<DailyView />);
    const open = screen.getByRole("button", {
      name: "materials.daily.details",
    });
    open.focus();
    openDetails();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(open));
  });

  it("closes from its close button", () => {
    render(<DailyView />);
    const dialog = openDetails();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "common.close" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // #3011: the dialog carried the same caption as the date row.
  it("shows no save caption in the dialog", () => {
    render(<DailyView />);
    const dialog = openDetails();
    expect(within(dialog).queryByRole("status")).toBeNull();
    expect(within(dialog).queryByText(SAVE_CAPTION)).toBeNull();
  });

  it("reports nothing on a day nobody has written on (#1839)", () => {
    state.selectedDate = LONG_AGO;
    render(<DailyView />);
    const dialog = openDetails();
    expect(within(dialog).queryByRole("status")).toBeNull();
  });
});

/*
 * #2123 — the mood stars and the day's figures, nothing else (in the
 * day-details dialog since #2627). The stars are the evening paper's: the
 * same mood-line write, and the same publish stamp on `evening_published_at`.
 */
describe("DailyView — the day's mood and figures (#2123)", () => {
  const doc = (content: unknown[]) => JSON.stringify({ type: "doc", content });
  const para = (text: string) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });
  const eveningDaily = daily(YESTERDAY, {
    content: doc([
      para("day note"),
      {
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: "夕刊" }],
      },
      para("気分: 4/5"),
      para("夜の振り返りの一文"),
    ]),
  });

  /** The content of the Nth upsertDaily call. */
  const saved = (n = 0) => state.upsertDaily.mock.calls[n]?.[1] as string;

  /** A DataService carrying the day's rows for the figures. */
  function figuresDs(): DataService & {
    updateDailyUnified: ReturnType<typeof vi.fn>;
  } {
    const at = (hh: number) => {
      const d = dateFromKey(YESTERDAY);
      d.setHours(hh, 0, 0, 0);
      return d;
    };
    return {
      fetchScheduleItemsByDate: vi.fn(async () => [
        { id: "ev-1", date: YESTERDAY, title: "会議", startTime: "10:00" },
        { id: "ev-2", date: YESTERDAY, title: "散歩", startTime: "18:00" },
      ]),
      fetchTodoTree: vi.fn(async () => [
        {
          id: "task-1",
          title: "done",
          status: "DONE",
          scheduledAt: at(12).toISOString(),
          completedAt: at(12).toISOString(),
        },
        {
          id: "task-2",
          title: "open",
          status: "TODO",
          scheduledAt: at(13).toISOString(),
        },
      ]),
      updateDailyUnified: vi.fn(async () => eveningDaily),
    } as unknown as DataService & {
      updateDailyUnified: ReturnType<typeof vi.fn>;
    };
  }

  it("draws the stars and the three figures, and no schedule list", async () => {
    state.dailies = [eveningDaily];
    render(<DailyView dataService={figuresDs()} />);

    const footer = openDetails();
    expect(
      within(footer)
        .getByRole("button", { name: "briefing.evening.moodStar|4" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await within(footer).findByText("materials.daily.figureEvents");
    const terms = within(footer)
      .getAllByRole("term")
      .map((el) => el.textContent);
    expect(terms).toEqual([
      "materials.daily.figureEvents",
      "materials.daily.figureTodos",
      "materials.daily.figureGoals",
    ]);
    const values = within(footer)
      .getAllByRole("definition")
      .map((el) => el.textContent);
    expect(values).toEqual([
      "2",
      "1/2",
      "0",
    ]);
    // The schedule rows of the old evening card are gone.
    expect(screen.queryByText("会議")).toBeNull();
    // The reflection lives in the body, not under it.
    expect(within(footer).queryByText("夜の振り返りの一文")).toBeNull();
  });

  it("shows the stars without a DataService, and no figures", () => {
    state.dailies = [daily(YESTERDAY)];
    render(<DailyView />);

    const footer = openDetails();
    within(footer).getByRole("button", { name: "briefing.evening.moodStar|3" });
    expect(within(footer).queryAllByRole("term")).toHaveLength(0);
  });

  it("sets the mood from a star without touching the text", async () => {
    state.dailies = [eveningDaily];
    render(<DailyView />);
    const editor = await screen.findByTestId("editor");
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|5" }),
    );

    expect(state.upsertDaily).toHaveBeenCalledExactlyOnceWith(
      YESTERDAY,
      expect.any(String),
      { skipUndo: true },
    );
    expect(extractEveningSection(saved()).mood).toBe(5);
    expect(readDailyText(saved())).toBe(readDailyText(eveningDaily.content));
    // Not remounted by the write (same element).
    expect(screen.getByTestId("editor")).toBe(editor);
    // A star press saves in place; the dialog stays up for another press.
    screen.getByRole("dialog", { name: "materials.daily.detailsTitle" });
  });

  it("publishes the day when a star is set on an unpublished day", async () => {
    const ds = figuresDs();
    state.dailies = [daily(YESTERDAY)];
    state.upsertDaily.mockResolvedValue(
      daily(YESTERDAY, { eveningPublishedAt: null }),
    );
    render(<DailyView dataService={ds} />);
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|3" }),
    );

    expect(extractEveningSection(saved()).mood).toBe(3);
    await vi.waitFor(() =>
      expect(ds.updateDailyUnified).toHaveBeenCalledExactlyOnceWith(
        `daily-${YESTERDAY}`,
        { eveningPublishedAt: expect.any(String) },
      ),
    );
  });

  it("keeps the first stamp when a published day is re-rated", async () => {
    const ds = figuresDs();
    state.dailies = [eveningDaily];
    state.upsertDaily.mockResolvedValue({
      ...eveningDaily,
      eveningPublishedAt: "2026-10-09T21:00:00.000Z",
    });
    render(<DailyView dataService={ds} />);
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|2" }),
    );

    await vi.waitFor(() => expect(state.upsertDaily).toHaveBeenCalledTimes(1));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(ds.updateDailyUnified).not.toHaveBeenCalled();
  });

  it("clears the stamp when the lit star is tapped again", async () => {
    const ds = figuresDs();
    state.dailies = [eveningDaily];
    state.upsertDaily.mockResolvedValue({
      ...eveningDaily,
      eveningPublishedAt: "2026-10-09T21:00:00.000Z",
    });
    render(<DailyView dataService={ds} />);
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|4" }),
    );

    expect(extractEveningSection(saved()).mood).toBeNull();
    expect(readDailyText(saved())).toBe(readDailyText(eveningDaily.content));
    await vi.waitFor(() =>
      expect(ds.updateDailyUnified).toHaveBeenCalledExactlyOnceWith(
        `daily-${YESTERDAY}`,
        { eveningPublishedAt: null },
      ),
    );
  });

  it("puts a mood change on the undo stack", async () => {
    state.dailies = [eveningDaily];
    render(<DailyView />);
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|2" }),
    );
    expect(state.pushUndo).toHaveBeenCalledTimes(1);
    const [domain, command] = state.pushUndo.mock.calls[0] as [
      string,
      UndoCommand,
    ];
    expect(domain).toBe("daily");

    // The store caught up with the tap (the context updates optimistically).
    state.dailies = [{ ...eveningDaily, content: saved(0) }];
    // #1750: the reversal waits for the write it reverses, so it only reaches
    // upsertDaily after that promise settles — hence the await.
    await command.undo();
    expect(extractEveningSection(saved(1)).mood).toBe(4);

    state.dailies = [{ ...eveningDaily, content: saved(1) }];
    await command.redo();
    expect(extractEveningSection(saved(2)).mood).toBe(2);
  });

  /*
   * #1750: a write that never landed must not read as a clean reversal.
   * Driven through the REAL manager, because where the command ends up is the
   * manager's half of the contract (UndoRedoManager#apply).
   */
  it("treats a write that did not land as a failed undo", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    state.dailies = [eveningDaily];
    render(<DailyView />);
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|2" }),
    );
    const [, command] = state.pushUndo.mock.calls[0] as [string, UndoCommand];

    state.dailies = [{ ...eveningDaily, content: saved(0) }];
    // A write the server refused: upsertDaily logs the rejection itself and
    // reports the failure to its caller by resolving null.
    state.upsertDaily.mockResolvedValue(null);

    const manager = new UndoRedoManager();
    manager.push(command, "daily");
    const outcome = await manager.undo();

    expect(outcome?.ok).toBe(false);
    expect(manager.canRedo()).toBe(false);
    expect(manager.canUndo()).toBe(true);
    errors.mockRestore();
  });
});

/*
 * #3071 — a save the server refused said nothing: upsertDaily logs it and
 * resolves null, and the screen carried on as if the text were stored. Now the
 * red toast speaks, once per failing streak. A held save (a network failure
 * that went into the send-later box) resolves to a `queued` node instead, and
 * the connection band already counts it, so it stays quiet here. The split
 * between the two is pinned at the service (offlineDaily.test.tsx, "holds on a
 * network failure, and rejects a real refusal") and at the hook
 * (dailiesUpsertPromise.test.tsx).
 */
describe("DailyView — a save the server refused (#3071)", () => {
  const BODY_FAILED = "materials.daily.saveFailed";
  const MOOD_FAILED = "materials.daily.moodSaveFailed";

  /** The screen under the real toast stack, as the host mounts it. */
  const view = () => (
    <ToastProvider>
      <DailyView />
    </ToastProvider>
  );
  const toasts = (text: string) =>
    screen.queryAllByRole("alert").filter((el) => el.textContent === text);
  /** Let the resolved save reach its `.then`. */
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

  it("says so when the server refuses a body save", async () => {
    state.upsertDaily.mockResolvedValue(null);
    render(view());
    await screen.findByTestId("editor");
    expect(toasts(BODY_FAILED)).toHaveLength(0);

    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();

    expect(toasts(BODY_FAILED)).toHaveLength(1);
  });

  it("keeps the written text in the editor and tries again on the next edit", async () => {
    state.upsertDaily.mockResolvedValue(null);
    const { rerender } = render(view());
    const editor = await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-without-link"));
    const written = state.upsertDaily.mock.calls[0]?.[1] as string;
    // The optimistic update upsertDaily makes is not rolled back.
    state.dailies = (state.dailies as DailyNode[]).map((d) =>
      d.date === YESTERDAY ? { ...d, content: written } : d,
    );
    rerender(view());
    await settle();

    expect(toasts(BODY_FAILED)).toHaveLength(1);
    // Not remounted: the editor that holds the draft is the same one.
    expect(screen.getByTestId("editor")).toBe(editor);
    fireEvent.click(screen.getByTestId("save-with-link"));
    expect(state.upsertDaily).toHaveBeenCalledTimes(2);
  });

  it("stays quiet for a save held in the send-later box", async () => {
    state.upsertDaily.mockResolvedValue(daily(YESTERDAY, { queued: true }));
    render(view());
    await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();

    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });

  it("does not stack a toast per save while the refusals go on", async () => {
    state.upsertDaily.mockResolvedValue(null);
    render(view());
    await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();
    fireEvent.click(screen.getByTestId("save-with-link"));
    await settle();
    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();

    expect(state.upsertDaily).toHaveBeenCalledTimes(3);
    expect(toasts(BODY_FAILED)).toHaveLength(1);
  });

  it("speaks again for a refusal after a save that landed", async () => {
    state.upsertDaily.mockResolvedValueOnce(null);
    render(view());
    await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();
    // Landed (the default stub answer).
    fireEvent.click(screen.getByTestId("save-with-link"));
    await settle();
    state.upsertDaily.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();

    expect(state.upsertDaily).toHaveBeenCalledTimes(3);
    expect(toasts(BODY_FAILED)).toHaveLength(2);
  });

  it("stays quiet when an older save fails after a newer one landed", async () => {
    // Saves of one day run side by side, and the newer one wrote the older
    // one's text too — nothing is lost, so a toast would be a false alarm.
    let failOlder: (v: null) => void = () => {};
    state.upsertDaily.mockReturnValueOnce(
      new Promise<null>((resolve) => {
        failOlder = resolve;
      }),
    );
    render(view());
    await screen.findByTestId("editor");

    fireEvent.click(screen.getByTestId("save-without-link"));
    // Landed (the default stub answer), while the first is still out.
    fireEvent.click(screen.getByTestId("save-with-link"));
    await settle();
    failOlder(null);
    await settle();

    expect(state.upsertDaily).toHaveBeenCalledTimes(2);
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });

  it("says so when a mood write is refused", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    state.dailies = [daily(YESTERDAY)];
    state.upsertDaily.mockResolvedValue(null);
    render(view());
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|3" }),
    );
    await settle();

    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    expect(toasts(MOOD_FAILED)).toHaveLength(1);
    expect(toasts(BODY_FAILED)).toHaveLength(0);
    errors.mockRestore();
  });

  it("stays quiet for a mood write that landed or was held", async () => {
    state.dailies = [daily(YESTERDAY)];
    state.upsertDaily.mockResolvedValue(daily(YESTERDAY, { queued: true }));
    render(view());
    openDetails();

    fireEvent.click(
      screen.getByRole("button", { name: "briefing.evening.moodStar|3" }),
    );
    await settle();

    expect(state.upsertDaily).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
  });
});

/*
 * #3084 — what #3071 left. The list and the calendar say what the server
 * holds, while the editor keeps the refused text (the hook's half is pinned in
 * shared/tests/dailiesRefusedSave.test.tsx). The stars' undo and redo are
 * saves of the day for the notice too, and a publish stamp that fails is told
 * the way the evening paper tells it.
 */
describe("DailyView — after a refused save (#3084)", () => {
  const BODY_FAILED = "materials.daily.saveFailed";
  const MOOD_FAILED = "materials.daily.moodSaveFailed";
  const PUBLISH_FAILED = "briefing.saveFailed.publish";
  const doc = (content: unknown[]) => JSON.stringify({ type: "doc", content });
  const para = (text: string) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  });

  const view = (ds?: DataService) => (
    <ToastProvider>
      <DailyView dataService={ds} />
    </ToastProvider>
  );
  const toasts = (text: string) =>
    screen.queryAllByRole("alert").filter((el) => el.textContent === text);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  /** The content of the Nth upsertDaily call. */
  const saved = (n: number) => state.upsertDaily.mock.calls[n]?.[1] as string;
  const dayCell = (date: string) =>
    document.querySelector(`[data-date="${date}"]`);
  const star = (n: number) =>
    screen.getByRole("button", { name: `briefing.evening.moodStar|${n}` });

  /** A DataService for the figures and the publish stamp. */
  function stampDs(updateDailyUnified: ReturnType<typeof vi.fn>): DataService {
    return {
      fetchScheduleItemsByDate: vi.fn(async () => []),
      fetchTodoTree: vi.fn(async () => []),
      updateDailyUnified,
    } as unknown as DataService;
  }

  it("leaves a day the server has no row for out of the list and the calendar", () => {
    // The hook keeps the refused text in `dailies` (the editor's copy) and
    // leaves the day out of the stored rows.
    state.dailies = [
      daily(TODAY),
      daily(YESTERDAY, { content: "refused text" }),
      daily(LAST_WEEK),
    ];
    state.storedDailies = [daily(TODAY), daily(LAST_WEEK)];
    render(<DailyView />);

    screen.getByText("materials.daily.entriesCount|2");
    expect(
      screen
        .getAllByRole("button")
        .some((b) => b.textContent?.includes("refused text")),
    ).toBe(false);
    expect(dayCell(YESTERDAY)?.getAttribute("aria-label")).not.toContain(
      "materials.daily.calendarDayWithEntry",
    );
    // The editor is still mounted on the written text.
    expect(
      screen.getByTestId("editor").getAttribute("data-initial-content"),
    ).toContain("refused text");
  });

  it("keeps the editor when the day drops out of the stored rows", () => {
    // The refusal changes what the list says, never the text the editor
    // was mounted on: the same editor stays, holding the written text.
    state.dailies = [daily(YESTERDAY, { content: "refused text" })];
    const { rerender } = render(<DailyView />);
    const editor = screen.getByTestId("editor");

    state.storedDailies = [];
    rerender(<DailyView />);

    expect(screen.getByTestId("editor")).toBe(editor);
    expect(editor.getAttribute("data-initial-content")).toContain(
      "refused text",
    );
    screen.getByText("materials.daily.empty");
  });

  it("keeps a day with only its stars stored in the list, unmarked", () => {
    // The row is on the server (it has a mood); only its text was refused.
    const starsOnly = daily(YESTERDAY, {
      content: doc([
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "夕刊" }],
        },
        para("気分: 4/5"),
      ]),
    });
    state.dailies = [
      daily(YESTERDAY, { content: "refused text", isPinned: true }),
    ];
    state.storedDailies = [{ ...starsOnly, isPinned: true }];
    render(<DailyView />);

    screen.getByText("materials.daily.entriesCount|1");
    expect(
      screen
        .getAllByRole("button")
        .some((b) => b.textContent?.includes("refused text")),
    ).toBe(false);
    expect(dayCell(YESTERDAY)?.getAttribute("aria-label")).not.toContain(
      "materials.daily.calendarDayWithEntry",
    );
    expect(
      screen.getByTestId("editor").getAttribute("data-initial-content"),
    ).toContain("refused text");
  });

  it("marks the day in the calendar again once its text is stored", () => {
    state.dailies = [daily(YESTERDAY, { content: "stored text" })];
    render(<DailyView />);

    expect(dayCell(YESTERDAY)?.getAttribute("aria-label")).toContain(
      "materials.daily.calendarDayWithEntry",
    );
  });

  it("stays quiet when an older body save fails after the stars' undo landed", async () => {
    state.dailies = [daily(YESTERDAY)];
    render(view());
    await screen.findByTestId("editor");
    openDetails();

    fireEvent.click(star(3));
    await settle();
    const [, command] = state.pushUndo.mock.calls[0] as [string, UndoCommand];
    state.dailies = [daily(YESTERDAY, { content: saved(0) })];

    // A body save that is still out when the undo writes the day.
    let failBody: (v: null) => void = () => {};
    state.upsertDaily.mockReturnValueOnce(
      new Promise<null>((resolve) => {
        failBody = resolve;
      }),
    );
    fireEvent.click(screen.getByTestId("save-without-link"));
    await act(async () => {
      await command.undo();
    });
    expect(state.upsertDaily).toHaveBeenCalledTimes(3);

    // The undo carried the body too: nothing was lost.
    failBody(null);
    await settle();
    expect(toasts(BODY_FAILED)).toHaveLength(0);
  });

  it("speaks for the next refusal after the stars' undo landed", async () => {
    state.dailies = [daily(YESTERDAY)];
    render(view());
    await screen.findByTestId("editor");
    openDetails();

    fireEvent.click(star(3));
    await settle();
    const [, command] = state.pushUndo.mock.calls[0] as [string, UndoCommand];
    state.dailies = [daily(YESTERDAY, { content: saved(0) })];

    state.upsertDaily.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByTestId("save-without-link"));
    await settle();
    expect(toasts(BODY_FAILED)).toHaveLength(1);

    // The undo's write landed, and it stored the whole day.
    await act(async () => {
      await command.undo();
    });
    state.upsertDaily.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByTestId("save-with-link"));
    await settle();

    expect(toasts(BODY_FAILED)).toHaveLength(2);
  });

  it("leaves a refused undo of the stars to the undo manager", async () => {
    state.dailies = [daily(YESTERDAY)];
    render(view());
    openDetails();

    fireEvent.click(star(3));
    await settle();
    const [, command] = state.pushUndo.mock.calls[0] as [string, UndoCommand];
    state.dailies = [daily(YESTERDAY, { content: saved(0) })];

    state.upsertDaily.mockResolvedValue(null);
    await act(async () => {
      await expect(command.undo()).rejects.toThrow();
    });
    await settle();

    expect(toasts(MOOD_FAILED)).toHaveLength(0);
  });

  it("says so when the publish stamp of a star fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const update = vi.fn(async () => {
      throw new Error("refused");
    });
    state.dailies = [daily(YESTERDAY)];
    state.upsertDaily.mockResolvedValue(
      daily(YESTERDAY, { eveningPublishedAt: null }),
    );
    render(view(stampDs(update)));
    openDetails();

    fireEvent.click(star(3));
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await settle();

    expect(toasts(PUBLISH_FAILED)).toHaveLength(1);
    // The mood line did save.
    expect(toasts(MOOD_FAILED)).toHaveLength(0);
    errors.mockRestore();
  });

  it("says so when an undo's stamp fails too", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const update = vi
      .fn()
      .mockResolvedValueOnce(daily(YESTERDAY))
      .mockRejectedValueOnce(new Error("refused"));
    state.dailies = [daily(YESTERDAY)];
    state.upsertDaily.mockResolvedValueOnce(
      daily(YESTERDAY, { eveningPublishedAt: null }),
    );
    render(view(stampDs(update)));
    openDetails();

    fireEvent.click(star(3));
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await settle();
    expect(toasts(PUBLISH_FAILED)).toHaveLength(0);
    const [, command] = state.pushUndo.mock.calls[0] as [string, UndoCommand];
    state.dailies = [daily(YESTERDAY, { content: saved(0) })];

    // The undo clears the star, so the stamp is cleared with it.
    state.upsertDaily.mockResolvedValueOnce(
      daily(YESTERDAY, { eveningPublishedAt: "2026-12-13T21:00:00.000Z" }),
    );
    await act(async () => {
      await command.undo();
    });
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    await settle();

    expect(update.mock.calls[1]?.[1]).toEqual({ eveningPublishedAt: null });
    expect(toasts(PUBLISH_FAILED)).toHaveLength(1);
    errors.mockRestore();
  });
});

/*
 * #1840 — the three Daily controls the audit read under 44px at 390px: the
 * Today CTA (36), the kebab (36) and the reflection preview (34).
 *
 * jsdom has no layout (CLAUDE.md §7.1), so none of that can be re-measured
 * here. What is pinned is the class contract that produces the size, the same
 * shape web/tests/materialsTapTargets.test.tsx uses.
 *
 * `max-md:` and never a bare floor: one component draws both the Desktop
 * header and the narrow one, so an unconditional min-height would grow the
 * mouse layout too.
 */
describe("#1840 — Daily's controls meet the touch floor", () => {
  it("floors the Today CTA in height, and leaves its width to the label", () => {
    render(<DailyView />);
    const cta = screen.getByRole("button", { name: "materials.daily.toToday" });

    expect(cta.classList.contains("max-md:min-h-11")).toBe(true);
    // A labelled button is already wide enough for a thumb; a min-width would
    // stretch it for no one.
    expect(cta.classList.contains("max-md:min-w-11")).toBe(false);
    // Desktop keeps the mouse height (#2589's row under the calendar), with
    // no unconditional floor.
    expect(cta.classList.contains("h-8")).toBe(true);
    expect(cta.classList.contains("min-h-11")).toBe(false);
  });

  it("floors the kebab both ways — it is a glyph with no label", () => {
    render(<DailyView />);
    const kebab = screen.getByRole("button", {
      name: "materials.daily.moreActions",
    });

    expect(kebab.classList.contains("max-md:min-h-lumen-tap-touch")).toBe(true);
    expect(kebab.classList.contains("max-md:min-w-lumen-tap-touch")).toBe(true);
    // The drawn box is untouched — the hit box is what grew.
    expect(kebab.classList.contains("h-7")).toBe(true);
    expect(kebab.classList.contains("min-h-lumen-tap-touch")).toBe(false);
  });

  it("floors the pin toggle the same way as the kebab beside it (#2596)", () => {
    render(<DailyView />);
    const pin = screen.getByRole("button", {
      name: "materials.daily.pinToggle",
    });

    expect(pin.classList.contains("max-md:min-h-lumen-tap-touch")).toBe(true);
    expect(pin.classList.contains("max-md:min-w-lumen-tap-touch")).toBe(true);
    expect(pin.classList.contains("h-7")).toBe(true);
    expect(pin.classList.contains("min-h-lumen-tap-touch")).toBe(false);
  });

  // #2627: a labelled button, so the floor is height only (mobile-scope §3).
  it("floors the details button in height on both widths", () => {
    for (const wide of [true, false]) {
      state.isWide = wide;
      const { unmount } = render(<DailyView />);
      const open = screen.getByRole("button", {
        name: "materials.daily.details",
      });
      expect(open.classList.contains("max-md:min-h-11")).toBe(true);
      expect(open.classList.contains("min-h-11")).toBe(false);
      unmount();
    }
  });

  // The reflection preview the audit also read (34px) went with the evening
  // card (#2123); the mood stars that replaced it carry the floor.
  it("floors each mood star both ways", () => {
    render(<DailyView />);
    openDetails();
    const star = screen.getByRole("button", {
      name: "briefing.evening.moodStar|1",
    });
    expect(star.classList.contains("max-md:min-h-lumen-tap-touch")).toBe(true);
    expect(star.classList.contains("max-md:min-w-lumen-tap-touch")).toBe(true);
    // #2673: the five touch on a phone.
    expect(star.parentElement?.classList.contains("max-md:gap-0")).toBe(true);
  });
});
