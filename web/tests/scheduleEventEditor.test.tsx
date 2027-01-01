import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  ResponsiveDetailFrame,
  type EventEditorItem,
} from "@life-editor/shared";
import { ScheduleEventEditor } from "../src/schedule/ScheduleEventEditor";
import type { ScheduleEventEditorProps } from "../src/schedule/ScheduleEventEditor";
import { createBumpableSync } from "./helpers";

/*
 * #889 — the Calendar's event editor, pulled out of CalendarTab where it was
 * the `editorPane` const feeding both detail frames.
 *
 * Four facts live in this wrapper and nowhere else. <EventEditorPane> has its
 * own suite for what the fields do; what is only decidable HERE is:
 *
 *   - it renders NOTHING without an item. The host reads "is the frame open?"
 *     off the same `editorItem`, so a wrapper that returned an empty shell
 *     instead of null would put a frame on screen with nothing in it — and
 *     would mount the tag slot against a stale id on the way (#889 lifted
 *     `!!editorPane` to `!!editorItem` at the call site for exactly this).
 *   - the Event→Todo entry is on BOTH widths (#1405; #998 had it narrow only,
 *     leaving Desktop to the single-click bubble of #625). The Todo panel has
 *     carried its own "to Event" all along, so the Event panel offering nothing
 *     on Desktop read as a one-way street. The wrapper is the only place the
 *     width could silently gate it again.
 *   - the save footer is pinned on BOTH widths (#995 narrow, #1728 Desktop).
 *     A width gate here is what put Save at y=957 on a 900px-tall window once
 *     a Weekdays repeat unfolded its pills, so the absence of one is the fact
 *     worth holding.
 *   - tagging a routine occurrence writes against the SERIES, not the row
 *     (#468). The occurrence rows are regenerated, so a tag put on one of them
 *     disappears the next time the generator materialises the range — silently,
 *     with the lens then unable to find the event at all. Both the id AND the
 *     role have to follow, because the role must match `items_meta.role` of the
 *     row actually being written.
 *
 * `useTranslation` is stubbed to echo its key — these assertions are about
 * wiring, and an echo makes each query read as the key that produced it.
 * <TagPicker> is stubbed because it talks to WikiTagsUnifiedContext, which
 * this component neither owns nor needs to exercise; it echoes the id and role
 * it was pointed at, which is the whole fact under test. With no Provider the
 * tag draft is empty, so 「タグの色を変える」 is not drawn here —
 * eventEditorTagDraft.test.tsx covers it under the real Provider.
 *
 * No jest-dom in web/: presence comes from getBy* throwing, absence from
 * queryBy* being null (same convention as scheduleSidebar.test.tsx).
 */

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}|${Object.values(opts).join(",")}` : key,
  }),
}));

vi.mock("../src/wikitag/TagPicker", () => ({
  TagPicker: ({
    itemId,
    itemRole,
    colorChoice,
  }: {
    itemId: string;
    itemRole: string;
    colorChoice?: boolean;
  }) => (
    <span>{`picker:${itemRole}:${itemId}${colorChoice ? ":colors" : ""}`}</span>
  ),
}));

const ITEM: EventEditorItem = {
  id: "event-1",
  title: "打ち合わせ",
  date: "2026-08-20",
  startTime: "10:00",
  endTime: "11:00",
  isAllDay: false,
  memo: "",
  isRoutine: false,
};

const { wrapper: SyncWrapper } = createBumpableSync();

interface EditorOverrides {
  item?: EventEditorItem | null;
  isWide?: boolean;
  routineId?: string | null;
  onConvertToTodo?: ScheduleEventEditorProps["onConvertToTodo"];
  noteAttach?: ScheduleEventEditorProps["noteAttach"];
  onCancel?: ScheduleEventEditorProps["onCancel"];
  onOpenTag?: ScheduleEventEditorProps["onOpenTag"];
}

function editorProps(over: EditorOverrides = {}): ScheduleEventEditorProps {
  return {
    item: over.item === undefined ? ITEM : over.item,
    isWide: over.isWide ?? true,
    routineId: over.routineId,
    handlers: { onSave: vi.fn() },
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
    onConvertToTodo: over.onConvertToTodo ?? vi.fn(),
    noteAttach: over.noteAttach,
    onCancel: over.onCancel,
    onOpenTag: over.onOpenTag,
  };
}

function renderEditor(over: EditorOverrides = {}) {
  const props = editorProps(over);
  const onConvertToTodo = props.onConvertToTodo;
  const utils = render(<ScheduleEventEditor {...props} />, {
    wrapper: SyncWrapper,
  });
  return {
    ...utils,
    onConvertToTodo,
    props,
    // Typed narrower than RTL's own `rerender` so a case can hand back a
    // modified props bag (#1663 moves the panel to another occurrence).
    rerender: (next: ScheduleEventEditorProps) =>
      utils.rerender(<ScheduleEventEditor {...next} />),
  };
}

describe("ScheduleEventEditor — nothing selected", () => {
  it("renders no node at all, tag slot included", () => {
    const { container } = renderEditor({ item: null });
    expect(container.firstChild).toBeNull();
    // The slot resolves its target from the item, so mounting it here would
    // point the picker at whatever was selected last.
    expect(screen.queryByText(/^picker:/)).toBeNull();
  });
});

describe("ScheduleEventEditor — the Event→Todo entry is on both widths (#998 / #1405)", () => {
  it("offers it on the narrow sheet", () => {
    renderEditor({ isWide: false });
    expect(screen.getByText("itemConvert.toTodo")).toBeTruthy();
  });

  it("offers it on Desktop too, inside the panel (#1405)", () => {
    renderEditor({ isWide: true });
    expect(screen.getByText("itemConvert.toTodo")).toBeTruthy();
  });

  it("hands Desktop's press the same id the narrow one gets", () => {
    const { onConvertToTodo } = renderEditor({ isWide: true });
    fireEvent.click(screen.getByText("itemConvert.toTodo"));
    expect(onConvertToTodo).toHaveBeenCalledWith(ITEM.id);
  });

  /*
   * The id and nothing else: the host owns both questions the press can raise
   * (the unsaved-draft discard and the routine refusal), which is also why the
   * entry is never disabled on a routine occurrence.
   */
  it("hands the conversion this item's id, once", () => {
    const { onConvertToTodo } = renderEditor({ isWide: false });
    fireEvent.click(screen.getByText("itemConvert.toTodo"));
    expect(onConvertToTodo).toHaveBeenCalledTimes(1);
    expect(onConvertToTodo).toHaveBeenCalledWith(ITEM.id);
  });
});

describe("ScheduleEventEditor — the day it ends on (#3181)", () => {
  it("heads the two days, counting from two days on", () => {
    const { unmount } = renderEditor();
    screen.getByLabelText("scheduleScreen.startDate");
    screen.getByLabelText("scheduleScreen.endDate");
    unmount();
    renderEditor({ item: { ...ITEM, endDate: "2026-08-23" } });
    screen.getByLabelText("scheduleScreen.endDateDays|4");
  });
});

describe("ScheduleEventEditor — the save footer sticks on both widths (#1728)", () => {
  /*
   * Asserted on the class, the way the pane's own suite does it
   * (shared/tests/detailSaveFooterSticky.test.tsx): jsdom has no layout, so
   * nothing here can show the row is actually pinned.
   *
   * #995 pinned the sheet's footer and deliberately left Desktop in flow,
   * because the overlay's <Modal> had no scroller for `sticky` to resolve
   * against. #1728 gave it one (ResponsiveDetailFrame passes `fitViewport`),
   * and the width gate is what has to go with it: at 1440x900 a Weekdays
   * repeat grew the panel to 1179px and put Save at y=957, off screen.
   */
  // #3166: Save's parent is the Cancel + Save cluster; the row is the footer.
  const footer = () =>
    screen
      .getByText("scheduleScreen.save")
      .closest("[data-editor-footer]") as HTMLElement;

  it.each([true, false])("pins it at isWide=%s", (isWide) => {
    renderEditor({ isWide });
    expect(footer().className).toContain("sticky");
  });
});

/*
 * #2407 — the prototype's Cancel. The host's press handed through; this file
 * only sees that the copy and the handler arrive at the pane.
 */
describe("ScheduleEventEditor — Cancel (#2407)", () => {
  it("puts 「キャンセル」 just before Save and hands the press up", () => {
    const onCancel = vi.fn();
    renderEditor({ onCancel });
    const cancel = screen.getByRole("button", { name: "common.cancel" });
    expect(cancel.nextElementSibling).toBe(
      screen.getByRole("button", { name: "scheduleScreen.save" }),
    );
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("draws no Cancel when the host passes none", () => {
    renderEditor();
    expect(screen.queryByRole("button", { name: "common.cancel" })).toBeNull();
  });

  it("keeps Cancel and Save together in one cluster (#3166)", () => {
    renderEditor({ onCancel: vi.fn() });
    const commit = screen.getByRole("button", { name: "common.cancel" })
      .parentElement as HTMLElement;
    expect(commit.hasAttribute("data-detail-footer-commit")).toBe(true);
    expect(commit.lastElementChild).toBe(
      screen.getByRole("button", { name: "scheduleScreen.save" }),
    );
  });
});

/*
 * #3166 — the phone sheet's back button. The frame belongs to
 * ScheduleOverlayHost, so it is drawn around the editor here; what this file
 * checks is that the label arrives and the press is the host's Cancel.
 */
describe("ScheduleEventEditor — the back button (#3166)", () => {
  function renderFramed(wide: boolean, onCancel = vi.fn()) {
    const props = editorProps({ isWide: wide, onCancel });
    render(
      <ResponsiveDetailFrame
        wide={wide}
        open
        title="details"
        closeLabel="common.close"
        onClose={() => {}}
      >
        <ScheduleEventEditor {...props} />
      </ResponsiveDetailFrame>,
      { wrapper: SyncWrapper },
    );
    return { onCancel };
  }
  const backButton = () =>
    screen.queryByRole("button", { name: "common.back" });

  it("sits left of the band on the phone sheet and runs Cancel", () => {
    const { onCancel } = renderFramed(false);
    const back = backButton()!;
    expect(back.nextElementSibling).toBe(
      screen.getByRole("heading", { name: "scheduleScreen.editEventHeading" }),
    );
    fireEvent.click(back);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("is not drawn on the Desktop overlay", () => {
    renderFramed(true);
    screen.getByRole("heading", { name: "scheduleScreen.editEventHeading" });
    expect(backButton()).toBeNull();
  });
});

describe("ScheduleEventEditor — what the tag slot writes against (#468)", () => {
  it("tags a routine occurrence through its SERIES", () => {
    renderEditor({ routineId: "routine-1" });
    // Role follows the id: the row being written is a routine, whatever the
    // UI calls the thing on screen (#185 presents it as an Event).
    // #3013: the chips also pick the colour, against the same row.
    expect(screen.getByText("picker:routine:routine-1:colors")).toBeTruthy();
  });

  it("tags a manual item through its own row", () => {
    renderEditor({ routineId: null });
    expect(screen.getByText("picker:event:event-1:colors")).toBeTruthy();
  });
});

/*
 * #3013 — a repeat's panel has neither 「この日はスキップ」 nor the
 * 「すべての回 / この回のみ」 switch (#1663). One day off is the delete
 * dialog's 「この予定のみ」, and a tag always goes on the series.
 */
describe("ScheduleEventEditor — no skip and no tag scope on a repeat (#3013)", () => {
  const ROUTINE_ITEM: EventEditorItem = { ...ITEM, isRoutine: true };

  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])("offers neither on %s", (_name, isWide) => {
    renderEditor({ item: ROUTINE_ITEM, routineId: "routine-1", isWide });
    expect(screen.queryByText("scheduleScreen.skipThisDay")).toBeNull();
    expect(screen.queryByText("scheduleScreen.tagScopeAll")).toBeNull();
    expect(screen.queryByText("scheduleScreen.tagScopeThis")).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("keeps writing tags against the series when the panel moves to another occurrence", () => {
    const { rerender, props } = renderEditor({
      item: ROUTINE_ITEM,
      routineId: "routine-1",
    });
    expect(screen.getByText("picker:routine:routine-1:colors")).toBeTruthy();
    rerender({ ...props, item: { ...ROUTINE_ITEM, id: "event-2" } });
    expect(screen.getByText("picker:routine:routine-1:colors")).toBeTruthy();
    expect(screen.queryByText(/^picker:event:/)).toBeNull();
  });
});

// #2718: the logged-time field is gone from the event editor on both widths.
describe("ScheduleEventEditor — no logged-time field (#2718)", () => {
  it.each([
    ["Desktop", true],
    ["Mobile", false],
  ])("shows none on %s", (_name, isWide) => {
    renderEditor({ isWide });
    expect(screen.queryByLabelText("scheduleScreen.workTime")).toBeNull();
    expect(screen.queryByText("scheduleScreen.workTime")).toBeNull();
  });
});

describe("ScheduleEventEditor — 「ノートを添付」 on the tag row (#2219)", () => {
  it("links a picked note to this occurrence", () => {
    const onAttach = vi.fn();
    renderEditor({
      noteAttach: { notes: [{ id: "note-1", title: "Minutes" }], onAttach },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "scheduleScreen.attachNote" }),
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "scheduleScreen.noteSourceExisting" }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Minutes" }));
    fireEvent.click(
      screen.getByRole("button", { name: "scheduleScreen.noteAttachConfirm" }),
    );
    expect(onAttach).toHaveBeenCalledWith(ITEM.id, {
      kind: "existing",
      id: "note-1",
    });
  });
});

/*
 * #2479 — on a 390px sheet the picker shared its line with 「ノートを添付」,
 * so a one-tag picker was ~165px wide and its 「＋」 wrapped onto a line of
 * its own. Below the breakpoint the picker now takes the whole first line and
 * the attach button drops to the next one, at the right end. jsdom has no
 * layout, so this pins the structure; the positions are checked in a browser.
 */
describe("ScheduleEventEditor — the tag row on narrow (#2479)", () => {
  const classesOf = (el: Element | null) =>
    (el?.getAttribute("class") ?? "").split(" ");

  function renderRow() {
    const utils = renderEditor({
      isWide: false,
      noteAttach: { notes: [], onAttach: vi.fn() },
    });
    const row = utils.container.querySelector("[data-event-tag-row]");
    const picker = row?.querySelector("[data-event-tag-picker]") ?? null;
    const attach = row?.querySelector("[data-event-note-attach]") ?? null;
    return { row, picker, attach };
  }

  it("keeps the picker and 「ノートを添付」 in the one row", () => {
    const { row, picker, attach } = renderRow();
    expect(row).not.toBeNull();
    // The picker's own 「＋」 lives inside the picker's box.
    expect(picker?.textContent).toContain(`picker:`);
    expect(picker?.textContent).toContain(ITEM.id);
    expect(attach?.querySelector("button")?.textContent).toContain(
      "scheduleScreen.attachNote",
    );
  });

  it("wraps the row and gives the picker the whole first line, on narrow only", () => {
    const { row, picker } = renderRow();
    expect(classesOf(row)).toContain("max-md:flex-wrap");
    expect(classesOf(row)).not.toContain("flex-wrap");
    expect(classesOf(picker)).toContain("max-md:basis-full");
    expect(classesOf(picker)).not.toContain("basis-full");
  });

  it("sends 「ノートを添付」 to the right end of the next line", () => {
    const { attach } = renderRow();
    expect(classesOf(attach)).toContain("max-md:ml-auto");
    expect(classesOf(attach)).not.toContain("ml-auto");
  });
});
