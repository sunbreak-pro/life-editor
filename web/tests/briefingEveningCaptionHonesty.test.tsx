import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import {
  SyncContext,
  SYNC_DOMAINS,
  todayDateKey,
  type DailyNode,
  type SyncDomain,
  type WebSyncContextValue,
} from "@life-editor/shared";
import { stubDataService } from "./helpers";
import { BriefingScreen } from "../src/briefing/BriefingScreen";

/* The editor is behind lazy() (#991) — import it at collect time so the
 * waitFor below is not racing a TipTap transform (#1079). */
await import("../src/notes/RichTextEditor");

/*
 * 夕刊「CLOSING THE DAY」prints no save caption (#3011).
 *
 * The caption once said「保存済み / 未保存」and had to be kept honest on an
 * untouched day and during the editor's 800ms debounce (#1822). #3011 removed
 * it: saves are automatic, a failed one has its own toast
 * (useSaveFailureReport), and the band speaks when the connection is in
 * trouble. What is pinned here is that no caption comes back in either of
 * those two states, and that the typing is still saved after the debounce.
 *
 * briefingEveningSavedCaption.test.tsx drives the same real ProseMirror
 * through the write landing.
 */

/** Any form the caption took: the en / ja copy, or a key with no copy. */
const SAVE_CAPTION = /\bSaved\b|\bUnsaved\b|保存済み|未保存|materials\.daily\./;

const TODAY = todayDateKey();

/** A daily whose 夕刊 section already holds one line of reflection. */
const WITH_REFLECTION = JSON.stringify({
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "夕刊" }],
    },
    { type: "paragraph", content: [{ type: "text", text: "hello" }] },
  ],
});

const syncValue: WebSyncContextValue = {
  syncVersion: 0,
  domainVersions: Object.fromEntries(SYNC_DOMAINS.map((d) => [d, 0])) as Record<
    SyncDomain,
    number
  >,
  triggerSync: async () => undefined,
};

/** A DataService whose daily starts EMPTY — no 夕刊 section at all. */
function makeDS(initial: string | null) {
  let stored = initial;
  const node = (): DailyNode | null =>
    stored === null
      ? null
      : {
          id: `daily-${TODAY}`,
          date: TODAY,
          content: stored,
          createdAt: "2026-09-21T00:00:00.000Z",
          updatedAt: "2026-09-21T00:00:00.000Z",
        };
  return stubDataService({
    fetchScheduleItemsByDate: vi.fn().mockResolvedValue([]),
    fetchTodoTree: vi.fn().mockResolvedValue([]),
    fetchTimerSessions: vi.fn().mockResolvedValue([]),
    listNotesUnified: vi.fn().mockResolvedValue([]),
    listAllTagConnections: vi.fn().mockResolvedValue([]),
    // #2107: the evening paper's own reads (issue number, goals).
    listDailiesUnified: vi.fn().mockResolvedValue([]),
    fetchGoals: vi.fn().mockResolvedValue([]),
    fetchGoalTodoLinks: vi.fn().mockResolvedValue([]),
    getDailyByDateUnified: vi.fn(() => Promise.resolve(node())),
    upsertDailyByDateUnified: vi.fn((_date: string, content: string) => {
      stored = content;
      const written = node();
      if (written === null) throw new Error("unreachable");
      return Promise.resolve(written);
    }),
  });
}

async function renderEvening(initial: string | null) {
  const ds = makeDS(initial);
  const view = render(
    <SyncContext.Provider value={syncValue}>
      <BriefingScreen dataService={ds} onNavigate={vi.fn()} tab="evening" />
    </SyncContext.Provider>,
  );
  await waitFor(() => expect(screen.getByText("CLOSING THE DAY")).toBeTruthy());
  return { ...view, upsert: vi.mocked(ds.upsertDailyByDateUnified) };
}

/** Swap the reflection preview for the real editor (#1115) and wait for it. */
async function openEditor(container: HTMLElement) {
  fireEvent.click(
    screen.getByRole("button", { name: /^Write today's reflection/ }),
  );
  await waitFor(() => expect(container.querySelector(".tiptap")).toBeTruthy());
}

/** A real document change: ProseMirror's own Enter keymap splits the block. */
function typeInto(container: HTMLElement) {
  const dom = container.querySelector<HTMLElement>(".tiptap");
  if (!dom) throw new Error("editor did not mount");
  act(() => {
    dom.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  });
}

describe("夕刊 save caption (#1822, removed by #3011)", () => {
  afterEach(() => vi.useRealTimers());

  it("prints no caption on a day with nothing written", async () => {
    const { container } = await renderEvening(null);
    expect(container.textContent).not.toMatch(SAVE_CAPTION);
  });

  it("prints no caption while typing, and still saves after the debounce", async () => {
    const { container, upsert } = await renderEvening(WITH_REFLECTION);
    await openEditor(container);
    expect(container.textContent).not.toMatch(SAVE_CAPTION);

    vi.useFakeTimers();
    typeInto(container);
    // The 800ms debounce has not fired: nothing written, nothing said.
    expect(container.textContent).not.toMatch(SAVE_CAPTION);
    expect(upsert).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(800);
    });
    vi.useRealTimers();
    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(1));
    const [date, written] = upsert.mock.calls[0] ?? [];
    expect(date).toBe(TODAY);
    // The Enter split the reflection's paragraph: the stored text gained one.
    expect(written).toContain("hello");
    expect(
      (JSON.parse(written ?? "{}") as { content: unknown[] }).content.length,
    ).toBeGreaterThan(
      (JSON.parse(WITH_REFLECTION) as { content: unknown[] }).content.length,
    );
    expect(container.textContent).not.toMatch(SAVE_CAPTION);
  });
});
