import { describe, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import type { EventEditorItem, TodoNode } from "@life-editor/shared";
import { ScheduleTodoDetail } from "../src/schedule/ScheduleTodoDetail";
import type { ScheduleTodoDetailProps } from "../src/schedule/ScheduleTodoDetail";
import { ScheduleEventEditor } from "../src/schedule/ScheduleEventEditor";
import type { ScheduleEventEditorProps } from "../src/schedule/ScheduleEventEditor";

/*
 * #2553 — the todo detail takes the event editor's two columns, and the status
 * is the two-choice row on Desktop as well. The logged-time field #2553 also
 * brought was removed by #2718; this suite pins that it stays gone.
 *
 * `useTranslation` echoes keys; TagPicker / TagColorControls / the editor are
 * stubbed as in scheduleTodoDetail.test.tsx. No jest-dom in web/.
 */

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ja" } }),
  useGoalLinkSnapshot: () => ({ state: null, writeLinks: async () => {} }),
}));

vi.mock("../src/notes/LazyRichTextEditor", () => ({
  LazyRichTextEditor: () => <div data-testid="editor" />,
}));
// `showLabel` echoes the caption the real picker draws for it (no `itemRole`),
// so the #2936 wording case can see the todo's 「タグ」.
vi.mock("../src/wikitag/TagPicker", () => ({
  TagPicker: ({ itemId, showLabel }: { itemId: string; showLabel?: boolean }) => (
    <div data-testid="tag-picker">
      {showLabel && <span>materials.tags.pickerLabel</span>}
      {itemId}
    </div>
  ),
}));
// #3013: 「タグの色を変える」 in the event editor; the colour choice itself is
// on the (stubbed) tag chips.
vi.mock("../src/wikitag/TagColorControls", () => ({
  TagColorEditButton: () => null,
}));

const TODO: TodoNode = {
  id: "task-1",
  type: "task",
  title: "資料をまとめる",
  parentId: null,
  order: 0,
  status: "NOT_STARTED",
  createdAt: "2026-08-16T00:00:00.000Z",
};

function renderDetail(over: Partial<ScheduleTodoDetailProps> = {}) {
  const setStatus = vi.fn();
  const updateNode = vi.fn();
  const props: ScheduleTodoDetailProps = {
    todoId: TODO.id,
    todoNodes: [TODO],
    isWide: true,
    onClose: vi.fn(),
    writes: {
      updateNode,
      toggleStatus: vi.fn(),
      setStatus,
      onDelete: vi.fn(),
    },
    onConvertToEvent: vi.fn(),
    linking: {
      loadLinkTargets: vi.fn(),
      handleResolvedLinkInserted: vi.fn(),
      handleBodySaved: vi.fn(),
    } as unknown as ScheduleTodoDetailProps["linking"],
    askConfirm: vi.fn(() => Promise.resolve(true)),
    ...over,
  };
  render(<ScheduleTodoDetail {...props} />);
  return { setStatus, updateNode };
}

const saveButton = () =>
  screen.getByRole("button", { name: "todoDetail.save" }) as HTMLButtonElement;

describe("ScheduleTodoDetail — the event editor's layout (#2553)", () => {
  it("lays Desktop out in two columns, the sheet in one", () => {
    renderDetail({ isWide: true });
    expect(
      document.querySelector('[data-editor-column="identity"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-editor-column="attachments"]'),
    ).not.toBeNull();
  });

  it("keeps the sheet in one column", () => {
    renderDetail({ isWide: false });
    expect(document.querySelector("[data-editor-column]")).toBeNull();
  });

  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])("offers the two-choice status on %s", (_name, isWide) => {
    const { setStatus } = renderDetail({ isWide });
    const group = screen.getByRole("group", {
      name: "materials.todos.statusGroupLabel",
    });
    expect(group).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "todoDetail.statusDone" }),
    );
    expect(setStatus).toHaveBeenCalledWith(TODO.id, "DONE");
  });

  // #2936: no longer a full-width row above the footer — a text button in
  // the footer, right after Delete, on both widths.
  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])("puts 予定に変換 in the footer beside Delete on %s", (_name, isWide) => {
    renderDetail({ isWide });
    const convert = screen.getByRole("button", { name: "itemConvert.toEvent" });
    const footer = saveButton().closest("[data-editor-footer]") as HTMLElement;
    expect(convert.parentElement).toBe(footer);
    expect(convert.closest("[data-editor-column]")).toBeNull();
    expect(convert.className).not.toContain("w-full");
    // #3166: Cancel and Save are one cluster at the row's right end.
    const commit = saveButton().parentElement as HTMLElement;
    expect(commit.hasAttribute("data-detail-footer-commit")).toBe(true);
    expect(Array.from(footer.children)).toEqual([
      screen.getByRole("button", { name: "scheduleScreen.delete" }),
      convert,
      commit,
    ]);
    expect(Array.from(commit.children).map((el) => el.textContent)).toEqual([
      "common.cancel",
      "todoDetail.save",
    ]);
  });

  it("asks about a pending draft before converting from the footer", async () => {
    const onConvertToEvent = vi.fn();
    const askConfirm = vi.fn(() => Promise.resolve(true));
    renderDetail({ onConvertToEvent, askConfirm });
    fireEvent.change(screen.getByLabelText("todoDetail.titleLabel"), {
      target: { value: "書き換えた" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "itemConvert.toEvent" }),
    );
    await waitFor(() =>
      expect(onConvertToEvent).toHaveBeenCalledWith(TODO.id),
    );
    expect(askConfirm).toHaveBeenCalledTimes(1);
  });

  it("keeps the status in the right-hand column on Desktop", () => {
    renderDetail({ isWide: true });
    const right = document.querySelector('[data-editor-column="attachments"]');
    const status = screen.getByRole("group", {
      name: "materials.todos.statusGroupLabel",
    });
    expect(right!.contains(status)).toBe(true);
  });

  // #2718: the logged-time field is gone from the todo on both widths.
  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])("shows no logged-time field on %s", (_name, isWide) => {
    renderDetail({ isWide });
    expect(screen.queryByLabelText("scheduleScreen.workTime")).toBeNull();
    expect(screen.queryByText("scheduleScreen.workTime")).toBeNull();
  });
});

/*
 * #2936 — the two Schedule panels say the same thing in the same place. The
 * words are the hosts' (§6.4), so this is where "same wording" is decidable:
 * with `t` echoing its key, the same key reads as the same text.
 */
describe("the todo detail and the event editor share their wording (#2936)", () => {
  const EVENT: EventEditorItem = {
    id: "event-1",
    title: "打ち合わせ",
    date: "2026-08-20",
    startTime: "10:00",
    endTime: "11:00",
    isAllDay: false,
    memo: "",
    isRoutine: false,
  };
  const TIMED_TODO: TodoNode = {
    ...TODO,
    scheduledAt: new Date(2026, 7, 20, 10, 0).toISOString(),
    scheduledEndAt: new Date(2026, 7, 20, 11, 0).toISOString(),
    isAllDay: false,
  };

  function renderEvent(over?: Partial<typeof EVENT>) {
    const props: ScheduleEventEditorProps = {
      item: { ...EVENT, ...over },
      isWide: true,
      handlers: { onSave: vi.fn(), onDelete: vi.fn() },
      options: { canEditDate: true, canEditAllDay: true },
      repeat: {
        value: null,
        weekdayLabels: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        labels: {
          frequency: "frequency",
          frequencyDaily: "frequencyDaily",
          frequencyWeekdays: "frequencyWeekdays",
          frequencyInterval: "frequencyInterval",
          intervalEvery: "intervalEvery",
          intervalDays: "intervalDays",
          startDate: "startDate",
        },
        onChange: vi.fn(),
      },
      onConvertToTodo: vi.fn(),
      onCancel: vi.fn(),
    };
    return within(render(<ScheduleEventEditor {...props} />).container);
  }

  function renderTodo() {
    renderDetail({ todoNodes: [TIMED_TODO] });
    // The todo detail sits in a portalled dialog.
    return within(screen.getByRole("dialog"));
  }

  it.each([
    ["the memo caption", "scheduleScreen.memo"],
    ["the delete", "scheduleScreen.delete"],
    ["the tag caption", "materials.tags.pickerLabel"],
  ])("both say %s with the same key", (_what, key) => {
    renderEvent().getByText(key);
    renderTodo().getByText(key);
  });

  // #3181: an event has two days to name; where it has one, on an occurrence of
  // a series, it says so in the todo's word.
  it("say the date caption with the same key wherever there is one day", () => {
    const event = renderEvent();
    event.getByText("scheduleScreen.startDate");
    event.getByText("scheduleScreen.endDate");
    expect(event.queryByText("scheduleScreen.date")).toBeNull();
    renderEvent({ isRoutine: true }).getByText("scheduleScreen.date");
    renderTodo().getByText("scheduleScreen.date");
  });

  it("both use the all-day switch", () => {
    renderEvent().getByRole("switch", { name: "scheduleScreen.allDay" });
    renderTodo().getByRole("switch", { name: "scheduleScreen.allDay" });
  });

  it("open on their own kind band", () => {
    renderEvent().getByRole("heading", {
      name: "scheduleScreen.editEventHeading",
    });
    renderTodo().getByRole("heading", { name: "todoDetail.editHeading" });
  });
});
