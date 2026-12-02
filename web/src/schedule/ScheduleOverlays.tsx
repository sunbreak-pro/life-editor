import {
  useState,
  type ComponentProps,
  type JSX,
  type ReactNode,
} from "react";
import {
  CalendarPlus,
  CalendarSearch,
  Copy,
  CopyMinus,
  Flag,
  SquareCheck,
  Trash2,
} from "lucide-react";
import {
  BubbleKindBadge,
  ConfirmDialog,
  HOLIDAY_ITEM_PREFIX,
  holidaysInRange,
  ItemActionPopover,
  ItemCreatePanel,
  ItemDetailOverlay,
  Modal,
  QuickCaptureSheet,
  RepeatScopeDialog,
  type RepeatScope,
  TagFilterPanel,
  TagPill,
  useTranslation,
  type BubbleKind,
  type ConfirmRequest,
  type ItemCreatePanelHandlers,
  type ItemCreatePanelLabels,
  type ItemCreatePanelPools,
  type ItemAction,
  type ItemCreateRepeatField,
  type RepeatListRow,
  type ScheduleItem,
  type TagFilterPanelProps,
  type TodoCalendarChip,
} from "@life-editor/shared";
import { formatDayParts } from "./scheduleCopy";
import {
  SCHEDULE_ITEM_PANEL_WIDTH,
  eventQuickEditPatch,
  eventQuickEditValue,
  todoChipPanelModel,
  type ScheduleBubbleTag,
} from "./todoChipPanel";
import type {
  SchedulePopover,
  ScheduleCreatePanel,
} from "./useScheduleOverlays";
import type { DuplicateOptions } from "./useScheduleMutations";

/*
 * Everything the Calendar mounts ON TOP of the grid, in one place (#889).
 *
 * The two layouts used to hand-list their own overlays at the end of their own
 * return, and the lists had drifted apart: Desktop never mounted the
 * <ConfirmDialog>. `useConfirmDialog().ask()` returns a promise that only
 * settles when that dialog answers, so on Desktop every question simply never
 * came back — closing a dirty editor did nothing at all (the overlay stayed put
 * with no way out but a reload), a todo delete with children never ran, and the
 * Event↔Todo conversion stopped at the confirm. On Mobile all three worked.
 *
 * That is the failure mode a duplicated mount list produces, so the fix is not
 * to add one dialog back but to leave the layouts nothing to list: the host
 * renders <ScheduleOverlays> once and both branches get the same set.
 *
 * The ORDER here carries one rule: the confirm dialog is last, so it portals
 * above the editor overlay / sheet it is usually asked from (#707) — a discard
 * question has to sit on top of the thing it is about. The rest is free; the
 * creation surface and the detail frames are never open together (every submit
 * runs `finishCreatePanel()` before it selects or opens — see
 * useScheduleCreateFlow, #889).
 *
 * i18n is resolved here rather than injected: this is a web host module that
 * only arranges shared parts, and threading two dozen labels through it is the
 * shape #893 removed from the parts underneath (§6.4 allows the host side to
 * call `useTranslation()`).
 */

/** The single-click bubble's item actions (#299 / #551 / #625). */
export interface ScheduleItemPopoverActions {
  /**
   * #2222: the in-place edit of the bubble's summary — title, day and time in
   * one patch. Routed through the host's update path, so a routine occurrence
   * raises the scope dialog once and the write lands on the undo history
   * exactly as an edit from the detail panel does (#1664 did the same for the
   * time row this replaces).
   */
  onQuickEdit: (
    id: string,
    patch: Partial<
      Pick<ScheduleItem, "title" | "date" | "startTime" | "endTime">
    >,
  ) => void;
  /**
   * #2005: `options` says whether the copy takes the source's tags. The
   * bubble only asks when the source has any, so a tagless event keeps the
   * single "Duplicate" it always had.
   */
  onDuplicate: (id: string, options?: DuplicateOptions) => void;
  onConvertToTodo: (id: string) => void;
  onDelete: (id: string) => void;
}

/** The todo-chip variant of the same bubble (#564 / #626 / #625). */
export interface ScheduleTodoPopoverActions {
  onRename: (id: string, title: string) => void;
  /** #2222: a new start from the in-place edit, carried to a whole slot. */
  onRetime: (
    id: string,
    slot: { date: string; start: string; end: string },
  ) => void;
  onDelete: (id: string) => void;
  onConvertToEvent: (id: string) => void;
}

/**
 * The repeat tab's row panel (#1678). `row` is the pressed series as the list
 * already formatted it. Since #2574 the panel says the series the way a bubble
 * does — the cycle with its time — and the next date stays on the row.
 */
export interface ScheduleRepeatPanel {
  state: { id: string; x: number; y: number } | null;
  row: Pick<
    RepeatListRow,
    "title" | "cycleLabel" | "timeLabel" | "endTimeLabel" | "nextLabel"
  > | null;
  /** #2574: the series' own tags. Left out reads as none. */
  tags?: readonly ScheduleBubbleTag[];
  onClose: () => void;
  /** Move the calendar to the next occurrence (the press's old behaviour). */
  onShowNext: (id: string) => void;
  /** Open that occurrence's editor — where the repeat settings live. */
  onEditDetail: (id: string) => void;
  /** Request deletion of the whole series (Desktop only, like the row's icon). */
  onDelete?: (id: string) => void;
}

/*
 * #2397: what a bubble says about its item — the kind, the title, when it is,
 * the tags and the memo on one line, as in the Claude Design proposal. #2574
 * gave the todo's and the repeat row's bubbles the same part. The tag and memo
 * rows are left out entirely when there is nothing to put in them, so a bare
 * item's bubble closes up instead of keeping two empty rows.
 *
 * The bubble grows with the tag row, which is fine: ItemActionPopover measures
 * what it drew and holds the panel inside the viewport (clampToViewport), and
 * a panel taller than that scrolls inside itself.
 */
function BubbleSummary({
  kind,
  kindLabel,
  title,
  when,
  note,
  tags = [],
  memo: rawMemo,
}: {
  kind: BubbleKind;
  kindLabel: string;
  title: string;
  when: string;
  /** A second line under `when`, for what the item cannot do. */
  note?: string;
  tags?: readonly ScheduleBubbleTag[];
  memo?: string | null;
}): JSX.Element {
  // One line: a memo written over several lines reads as one run of words,
  // and a memo of nothing but spaces and line breaks is no memo.
  const memo = (rawMemo ?? "").replace(/\s+/g, " ").trim();
  return (
    <div className="flex flex-col gap-0.5">
      <BubbleKindBadge
        kind={kind}
        label={kindLabel}
        className="mb-0.5 self-start"
      />
      <p className="line-clamp-2 break-words font-semibold text-lumen-text">
        {title}
      </p>
      <p className="text-lumen-text-secondary">{when}</p>
      {note && <p className="text-lumen-text-secondary">{note}</p>}
      {tags.length > 0 && (
        <div data-bubble-tags="" className="mt-1 flex flex-wrap gap-1">
          {tags.map((tag) => (
            <TagPill
              key={tag.id}
              name={tag.name}
              color={tag.color}
              icon={tag.icon}
            />
          ))}
        </div>
      )}
      {memo && (
        <p
          data-bubble-memo=""
          title={memo}
          className="mt-1 truncate text-lumen-text-secondary"
        >
          {memo}
        </p>
      )}
    </div>
  );
}

export interface ScheduleOverlaysProps {
  isWide: boolean;
  /**
   * The two detail frames, built by the host because their bodies need the
   * editor draft and the todo panel wiring. Passed as nodes so the mounting
   * order above still lives in one place.
   */
  frames: { editor: ReactNode; todoDetail: ReactNode };
  popover: {
    state: SchedulePopover | null;
    /** The schedule item behind the bubble, or null when it is a todo chip. */
    selected: ScheduleItem | null;
    /**
     * #2005: how many tags `selected` carries. Above zero, the bubble's
     * Duplicate splits into "with tags" / "without tags". Left out reads as
     * none.
     */
    selectedTagCount?: number;
    /**
     * #2397: the tags `selected` shows (its own and, on a repeat's occurrence,
     * the series'), drawn as chips in the bubble's summary. Left out reads as
     * none.
     */
    selectedTags?: readonly ScheduleBubbleTag[];
    /** The todo chip behind the bubble, when the bubble belongs to one. */
    todoChip: TodoCalendarChip | null;
    /**
     * #2574: that todo's tags and memo line. The chip is what the grid draws
     * and holds neither. Left out reads as none.
     */
    todoTags?: readonly ScheduleBubbleTag[];
    todoMemo?: string;
    onClose: () => void;
    onOpenDetail: (id: string) => void;
    itemActions: ScheduleItemPopoverActions;
    todoActions: ScheduleTodoPopoverActions;
    /**
     * #2565: the holiday bubble's one action. Optional because only the host
     * that owns the holiday-visibility pref can write it; left out, the
     * holiday bubble opens with no action.
     */
    onHideHolidays?: () => void;
  };
  /** #1678: the repeat tab's row panel. */
  repeatPanel: ScheduleRepeatPanel;
  create: {
    panel: ScheduleCreatePanel | null;
    /** Stands in for the day while the sheet is mounted but closed. */
    anchorDate: string;
    onClose: () => void;
    pools: ItemCreatePanelPools;
    handlers: ItemCreatePanelHandlers;
    formatDuration: (minutes: number) => string;
    labels: ItemCreatePanelLabels;
    /** #2406: the event tab's repeat field. Omitted, no repeat is offered. */
    repeat?: ItemCreateRepeatField;
  };
  /** #1173 — the tag-filter panel the toolbar's filter button opens. */
  tagFilter: {
    open: boolean;
    onClose: () => void;
    panel: TagFilterPanelProps;
  };
  scope: {
    /**
     * #2924: a "repeat" request names what the press did to the repeat
     * (`repeat` null = "none") and the choices to offer.
     */
    request: {
      mode: "edit" | "delete" | "repeat" | "convert";
      repeat?: unknown;
      scopes?: readonly RepeatScope[];
      /** #2934: the row a "convert" request names in its title. */
      item?: { title: string };
    } | null;
    onChoose: ComponentProps<typeof RepeatScopeDialog>["onChoose"];
    onClose: () => void;
  };
  confirm: {
    request: ConfirmRequest | null;
    onResolve: (confirmed: boolean) => void;
  };
}

export function ScheduleOverlays({
  isWide,
  frames,
  popover,
  repeatPanel,
  create,
  tagFilter,
  scope,
  confirm,
}: ScheduleOverlaysProps) {
  const { t, i18n } = useTranslation();
  // #2396: the create panel's note picker, open beside the form. The panel
  // reports it (and `false` again when it unmounts), and the Desktop overlay
  // widens while it is open — see `createFrame`.
  const [notePickerOpen, setNotePickerOpen] = useState(false);

  // #2397: the kind badge at the head of both bubbles. The Schedule's own
  // words, the ones the add dialog's type switch uses, so the badge and the
  // switch cannot drift apart.
  const kindLabels = {
    event: t("scheduleScreen.typeEvent"),
    task: t("scheduleScreen.typeTodo"),
    // #2574: no type switch offers a repeat, so this one is the month chip's
    // own word for it.
    routine: t("scheduleScreen.chipKindRoutine"),
  };

  // #2397: the day and time line, the same on every bubble that names a day.
  const bubbleWhen = (dateKey: string, time: string): string =>
    t("scheduleScreen.bubbleWhen", {
      ...formatDayParts(i18n.language, dateKey),
      time,
    });

  // #2564: the todo rows come from todoChipPanelModel, which stays free of
  // React nodes; the icons are a look this bubble adds, so they are put on
  // here by id.
  const todoActionIcons: Record<string, ReactNode> = {
    convertToEvent: <CalendarPlus aria-hidden />,
    delete: <Trash2 aria-hidden />,
  };
  const withTodoIcons = (actions: ItemAction[]): ItemAction[] =>
    actions.map((action) => ({
      ...action,
      icon: action.icon ?? todoActionIcons[action.id],
    }));

  // #2222: the in-place edit's copy, the same for both variants.
  const quickEditLabels = {
    hint: t("scheduleScreen.quickEditHint"),
    title: t("scheduleScreen.title"),
    date: t("scheduleScreen.date"),
    start: t("scheduleScreen.startTime"),
    end: t("scheduleScreen.endTime"),
    save: t("scheduleScreen.save"),
    cancel: t("common.cancel"),
  };

  // The todo action set. Deliberately not the event one: a todo has no
  // duplicate write and its detail lives in another section (todoChipPanel.ts).
  const todoChipPanel = popover.todoChip
    ? todoChipPanelModel(
        popover.todoChip,
        {
          // NOT scheduleScreen.untitled — that one reads "無題の繰り返し",
          // written for the repeat list. A todo is neither.
          untitled: t("common.untitled"),
          allDay: t("scheduleScreen.allDay"),
          when: bubbleWhen,
          delete: t("todoDetail.todoDelete"),
          convertToEvent: t("itemConvert.toEvent"),
        },
        {
          onRename: (title) =>
            popover.todoActions.onRename(popover.todoChip!.id, title),
          onRetime: (slot) =>
            popover.todoActions.onRetime(popover.todoChip!.id, slot),
          onDelete: () => popover.todoActions.onDelete(popover.todoChip!.id),
          onConvertToEvent: () =>
            popover.todoActions.onConvertToEvent(popover.todoChip!.id),
        },
        { tags: popover.todoTags, memo: popover.todoMemo },
      )
    : null;

  // #299 single-click bubble (Desktop): summary + quick actions + "詳細を編集".
  // #2935: every bubble here stacks those three at SCHEDULE_ITEM_PANEL_WIDTH.
  // `selected` is the popover's item (activate sets selectedId + popover to the
  // same id); guard against a transient mismatch. Portalled to body → does not
  // touch the rightSidebar contentCount invariant.
  const selectedQuickEdit = popover.selected
    ? eventQuickEditValue(popover.selected)
    : null;
  const selectedKind =
    popover.selected?.routineId != null ? "routine" : "event";

  /*
   * #2565: a holiday has no row (#1626), so `selected` and `todoChip` are both
   * null for it and the bubble reads the day straight off the id. Checked
   * first: no quick edit and no "edit detail", because the holiday is the
   * law's, not the user's. An id whose day is not a holiday opens nothing.
   */
  const popoverId = popover.state?.id ?? "";
  const holidayDate = popoverId.startsWith(HOLIDAY_ITEM_PREFIX)
    ? popoverId.slice(HOLIDAY_ITEM_PREFIX.length)
    : null;
  const holidayName = holidayDate
    ? holidaysInRange(holidayDate, holidayDate)[0]?.name
    : undefined;

  const bubble =
    !isWide || !popover.state ? null : holidayDate ? (
      holidayName ? (
        <ItemActionPopover
          key={popover.state.id}
          position={{ x: popover.state.x, y: popover.state.y }}
          autoFocus={popover.state.focus}
          summary={
            <div className="flex flex-col gap-0.5">
              <BubbleKindBadge
                kind="holiday"
                label={t("scheduleScreen.typeHoliday")}
                className="mb-0.5 self-start"
              />
              <p className="line-clamp-2 break-words font-semibold text-lumen-text">
                {holidayName}
              </p>
              <p className="text-lumen-text-secondary">
                {t("scheduleScreen.bubbleWhen", {
                  ...formatDayParts(i18n.language, holidayDate),
                  time: t("scheduleScreen.allDay"),
                })}
              </p>
            </div>
          }
          actions={
            popover.onHideHolidays
              ? [
                  {
                    id: "hideHolidays",
                    label: t("scheduleScreen.holidayFilterHide"),
                    icon: <Flag aria-hidden />,
                    onSelect: () => popover.onHideHolidays?.(),
                  },
                ]
              : []
          }
          label={t("scheduleScreen.holidayActionsLabel")}
          onClose={popover.onClose}
          width={SCHEDULE_ITEM_PANEL_WIDTH}
        />
      ) : null
    ) : todoChipPanel ? (
      <ItemActionPopover
        key={popover.state.id}
        position={{ x: popover.state.x, y: popover.state.y }}
        // #2049: opened from the keyboard in the month "他 N 件" panel.
        autoFocus={popover.state.focus}
        summary={
          <BubbleSummary
            kind="task"
            kindLabel={kindLabels.task}
            title={todoChipPanel.title}
            when={todoChipPanel.when}
            tags={todoChipPanel.tags}
            memo={todoChipPanel.memo}
          />
        }
        actions={withTodoIcons(todoChipPanel.actions)}
        quickEdit={{
          value: todoChipPanel.quickEditValue,
          labels: quickEditLabels,
          onCommit: todoChipPanel.commitQuickEdit,
        }}
        onEditDetail={() => popover.onOpenDetail(popover.state!.id)}
        // #626: the primary hand-off now opens the in-Schedule todo detail
        // (tags editable in place); "open in Todos" moved inside that panel.
        editDetailLabel={t("scheduleScreen.editDetail")}
        // #1834: the todo's own name. This panel holds "Convert to event" and
        // "Delete todo", so announcing it as "Event actions" told a screen
        // reader the opposite of what the row is.
        label={t("scheduleScreen.todoActionsLabel")}
        onClose={popover.onClose}
        width={SCHEDULE_ITEM_PANEL_WIDTH}
      />
    ) : popover.selected && popover.selected.id === popover.state.id ? (
      <ItemActionPopover
        // Remount per item: without a mousedown in between (e.g. the keyboard
        // contextmenu key) the id can swap while the bubble stays mounted,
        // and a rename draft from the previous item would survive the swap.
        key={popover.state.id}
        position={{ x: popover.state.x, y: popover.state.y }}
        autoFocus={popover.state.focus}
        summary={
          <BubbleSummary
            // #2574: an occurrence of a series says so, as the grid's icon does.
            kind={selectedKind}
            kindLabel={kindLabels[selectedKind]}
            title={popover.selected.title || t("scheduleCalendar.newEvent")}
            when={bubbleWhen(
              popover.selected.date,
              popover.selected.isAllDay
                ? t("scheduleScreen.allDay")
                : `${popover.selected.startTime}–${popover.selected.endTime}`,
            )}
            tags={popover.selectedTags}
            memo={popover.selected.memo}
          />
        }
        // #2222: the title, day and time are edited where they are printed
        // (double-click, or Enter on the focused summary) — the "Rename" and
        // "Change the time" rows (#551 / #1664) are gone.
        quickEdit={
          selectedQuickEdit
            ? {
                value: selectedQuickEdit,
                labels: quickEditLabels,
                formatDuration: create.formatDuration,
                onCommit: (next) => {
                  const patch = eventQuickEditPatch(popover.selected!, next);
                  if (patch)
                    popover.itemActions.onQuickEdit(popover.state!.id, patch);
                },
              }
            : undefined
        }
        actions={[
          /*
           * #2005 (D-20260923-sched-4 = C): the choice is made at the press.
           * Two entries rather than a checkbox in front of one: the bubble
           * already closes on a single pick, and a second step would make the
           * plain case slower. An event with no tags has nothing to choose,
           * so it keeps the one entry.
           */
          ...((popover.selectedTagCount ?? 0) > 0
            ? [
                {
                  id: "duplicateWithTags",
                  // #2564: the proposal's 「複製（タグごと）」. New keys, because
                  // the editor's Duplicate menu keeps the old wording.
                  label: t("scheduleScreen.bubbleDuplicateWithTags"),
                  icon: <Copy aria-hidden />,
                  onSelect: () =>
                    popover.itemActions.onDuplicate(popover.state!.id, {
                      withTags: true,
                    }),
                },
                {
                  id: "duplicateWithoutTags",
                  label: t("scheduleScreen.bubbleDuplicateWithoutTags"),
                  icon: <CopyMinus aria-hidden />,
                  onSelect: () =>
                    popover.itemActions.onDuplicate(popover.state!.id, {
                      withTags: false,
                    }),
                },
              ]
            : [
                {
                  id: "duplicate",
                  label: t("scheduleScreen.duplicate"),
                  icon: <Copy aria-hidden />,
                  onSelect: () =>
                    popover.itemActions.onDuplicate(popover.state!.id),
                },
              ]),
          // #625: stays enabled for a routine occurrence too — selecting it
          // then explains why a Todo cannot hold a repeat (D-20260810-sched-5,
          // user-specified shape).
          {
            id: "convertToTodo",
            label: t("itemConvert.toTodo"),
            icon: <SquareCheck aria-hidden />,
            onSelect: () =>
              popover.itemActions.onConvertToTodo(popover.state!.id),
          },
          {
            id: "delete",
            label: t("scheduleScreen.delete"),
            icon: <Trash2 aria-hidden />,
            danger: true,
            onSelect: () => popover.itemActions.onDelete(popover.state!.id),
          },
        ]}
        onEditDetail={() => popover.onOpenDetail(popover.state!.id)}
        editDetailLabel={t("scheduleScreen.editDetail")}
        label={t("scheduleScreen.itemActionsLabel")}
        onClose={popover.onClose}
        width={SCHEDULE_ITEM_PANEL_WIDTH}
      />
    ) : null;

  // Either end may be missing on a series, and a lone one takes no dash.
  const repeatTime = repeatPanel.row
    ? [repeatPanel.row.timeLabel, repeatPanel.row.endTimeLabel]
        .filter(Boolean)
        .join("–")
    : "";

  /*
   * #1678 — the repeat row's panel. Desktop only, for the same reason the
   * grid's bubble is (#299): on narrow the list lives in the drawer that
   * covers the calendar, so a floating panel would sit over its own list.
   * Narrow's press goes straight to the series' editor instead
   * (useScheduleRepeats.handleRepeatRowPress, #2083).
   *
   * A row with no occurrence opens this too — the actions that need one are
   * disabled rather than missing, so the panel can be the place that says why.
   */
  const repeatBubble =
    !isWide || !repeatPanel.state || !repeatPanel.row ? null : (
      <ItemActionPopover
        key={repeatPanel.state.id}
        position={{ x: repeatPanel.state.x, y: repeatPanel.state.y }}
        summary={
          <BubbleSummary
            kind="routine"
            kindLabel={kindLabels.routine}
            title={repeatPanel.row.title}
            when={
              repeatTime
                ? t("scheduleScreen.repeatBubbleWhen", {
                    cycle: repeatPanel.row.cycleLabel,
                    time: repeatTime,
                  })
                : repeatPanel.row.cycleLabel
            }
            // #2574 took the next date out (the row says it), not this: the
            // disabled "show the next one" needs its reason beside it.
            note={
              repeatPanel.row.nextLabel == null
                ? t("scheduleScreen.repeatNeverFires")
                : undefined
            }
            tags={repeatPanel.tags}
          />
        }
        actions={[
          {
            id: "showNext",
            label: t("scheduleScreen.repeatShowNext"),
            icon: <CalendarSearch aria-hidden />,
            disabled: repeatPanel.row.nextLabel == null,
            onSelect: () => repeatPanel.onShowNext(repeatPanel.state!.id),
          },
          ...(repeatPanel.onDelete
            ? [
                {
                  id: "deleteSeries",
                  label: t("scheduleScreen.delete"),
                  icon: <Trash2 aria-hidden />,
                  danger: true,
                  onSelect: () => repeatPanel.onDelete?.(repeatPanel.state!.id),
                },
              ]
            : []),
        ]}
        // The occurrence's editor IS the series editor — it holds the repeat
        // settings (#185 presents a Routine as "an Event with a repeat"), so a
        // row with no occurrence has nothing to open.
        onEditDetail={
          repeatPanel.row.nextLabel == null
            ? undefined
            : () => repeatPanel.onEditDetail(repeatPanel.state!.id)
        }
        editDetailLabel={t("scheduleScreen.editDetail")}
        label={t("scheduleScreen.repeatPanelLabel")}
        onClose={repeatPanel.onClose}
        width={SCHEDULE_ITEM_PANEL_WIDTH}
      />
    );

  /*
   * #299 → #376 creation surface. One panel, two frames — the Desktop overlay
   * and the Mobile sheet — picked by width, the same fold <ResponsiveDetailFrame>
   * already does for the editor. Both frames get the identical pools, handlers
   * and labels; what differs is only how the day reaches the panel.
   *
   * Desktop guards the panel with `create.panel &&`, so it can read the day
   * straight off it. The sheet cannot: <QuickCaptureSheet> takes `initial` as
   * its own prop and passes it down, so the value has to exist even on the
   * renders where nothing is open (`initial.date` is required since #940 — the
   * day is an input now, not a printed label). The anchor day is the stand-in;
   * it is never the day a user sees, because a sheet only ever opens with a
   * panel behind it.
   *
   * #2624: on Mobile the sheet opens short (type, title, day, times) and goes
   * on to this same full panel only from its 「詳しく入力」. That second
   * step lives inside <QuickCaptureSheet>, so this host still opens and
   * closes one frame.
   */
  /*
   * #2406: the footer's Cancel is the frame's own close, on both frames. It
   * deliberately is not a committer (useScheduleCreateFlow's
   * finishCreatePanel): nothing new is on the grid, so the lens stays put.
   */
  const panelProps = {
    pools: create.pools,
    handlers: create.handlers,
    formatDuration: create.formatDuration,
    labels: create.labels,
    onCancel: create.onClose,
    repeat: create.repeat,
  };
  /*
   * #2396: the note picker opens as a 20rem panel BESIDE the form. Hung off
   * the 512px overlay's right edge it would run off any screen narrower than
   * about 1176px, so instead the overlay itself widens to the 860px "panel"
   * size while the picker is open and holds the form and the picker as one
   * centred pair — on a 768px screen the Modal's own gutter still keeps both
   * on it, with the form giving up the width.
   */
  const createFrame = isWide ? (
    <ItemDetailOverlay
      open={!!create.panel}
      title={t("scheduleScreen.addItem")}
      onClose={create.onClose}
      size={notePickerOpen && create.panel ? "panel" : "lg"}
      // #2566: the corner ×, as the other Schedule panels have had since
      // #2219. The footer's キャンセル stays; the × is where a dialog's close
      // is looked for first.
      closeLabel={t("common.close")}
    >
      {create.panel && (
        <ItemCreatePanel
          // Keyed on the prefill so a new empty-slot click while open re-seeds
          // the fields.
          key={`${create.panel.date}-${create.panel.start}-${create.panel.end}`}
          initial={{
            date: create.panel.date,
            start: create.panel.start,
            end: create.panel.end,
          }}
          {...panelProps}
          notePicker="side"
          onNotePickerOpenChange={setNotePickerOpen}
        />
      )}
    </ItemDetailOverlay>
  ) : (
    <QuickCaptureSheet
      open={!!create.panel}
      onClose={create.onClose}
      sheetTitle={t("scheduleScreen.addItem")}
      quickTitle={t("scheduleScreen.quickAddTitle")}
      detailLabel={t("scheduleScreen.openFullForm")}
      closeLabel={t("common.close")}
      initial={{
        date: create.panel?.date ?? create.anchorDate,
        start: create.panel?.start,
        end: create.panel?.end,
      }}
      {...panelProps}
    />
  );

  return (
    <>
      <Modal
        open={tagFilter.open}
        onClose={tagFilter.onClose}
        title={t("scheduleScreen.filterTitle")}
        // #2155: the compact width of the Claude Design proposal — a list of
        // tag rows and group rows reads best narrow, not as a wide form.
        size="sm"
        // #2142: on a phone the panel covers most of the screen, so it gets a
        // corner ×, and is held to the viewport with its body scrolling.
        fitViewport
        closeLabel={t("common.close")}
      >
        {/* The panel also gets the close, for the Close button it draws at
            its foot on narrow — the corner × is out of the thumb's reach. */}
        <TagFilterPanel {...tagFilter.panel} onClose={tagFilter.onClose} />
      </Modal>
      {bubble}
      {repeatBubble}
      {createFrame}
      {frames.editor}
      {frames.todoDetail}
      {/* #279: this/future/all chooser — centered on every layout per the issue. */}
      <RepeatScopeDialog
        open={!!scope.request}
        mode={scope.request?.mode === "delete" ? "delete" : "edit"}
        // #2924: the series' first day has no "this and following" of its own.
        scopes={scope.request?.scopes}
        labels={{
          title:
            scope.request?.mode === "delete"
              ? t("scheduleScreen.deleteScopeTitle")
              : scope.request?.mode === "repeat"
                ? scope.request.repeat === null
                  ? t("scheduleScreen.repeatOffScopeTitle")
                  : t("scheduleScreen.repeatChangeScopeTitle")
                : scope.request?.mode === "convert"
                  ? t("itemConvert.toTodoScopeTitle", {
                      title:
                        scope.request.item?.title ||
                        t("scheduleCalendar.newEvent"),
                    })
                  : t("scheduleScreen.editScopeTitle"),
          // #2934: the conversion's question is about the rest of the
          // series, not about where an edit lands.
          description:
            scope.request?.mode === "convert"
              ? t("itemConvert.toTodoScopeDescription")
              : t("scheduleScreen.scopeDescription"),
          thisOnly: t("scheduleScreen.scopeThisOnly"),
          thisAndFuture: t("scheduleScreen.scopeThisAndFuture"),
          // #2924: "all" here keeps the past days (2026-11-30), so it does
          // not say "including past" as the edit and delete dialogs do. The
          // conversion's "all" keeps them too (#2934).
          all:
            scope.request?.mode === "repeat" ||
            scope.request?.mode === "convert"
              ? t("scheduleScreen.repeatScopeAll")
              : t("scheduleScreen.scopeAll"),
          cancel: t("scheduleScreen.scopeCancel"),
          confirm:
            scope.request?.mode === "delete"
              ? t("scheduleScreen.delete")
              : scope.request?.mode === "repeat"
                ? t("scheduleScreen.repeatScopeConfirm")
                : scope.request?.mode === "convert"
                  ? t("itemConvert.toTodo")
                  : t("scheduleScreen.save"),
          // #1801: only the DELETE side splits the series and hands its tags
          // to the survivors. The edit side propagates a patch and takes
          // nothing away, so the warning would be false there.
          thisAndFutureNote:
            scope.request?.mode === "delete"
              ? t("scheduleScreen.scopeDeleteFutureTagNote")
              : undefined,
        }}
        onChoose={scope.onChoose}
        onClose={scope.onClose}
        // #2219: a corner close as well as Cancel — every panel on the
        // Schedule now closes from its top-right corner.
        closeLabel={t("common.close")}
      />
      {/* #707: mounted last so it portals ABOVE the editor overlay / sheet it
          is usually asked from — the discard question has to sit on top of the
          thing it is about. It holds no place in the tree while nothing is
          being asked. */}
      {confirm.request && (
        <ConfirmDialog
          open
          message={confirm.request.message}
          confirmLabel={confirm.request.confirmLabel}
          cancelLabel={confirm.request.cancelLabel}
          danger={confirm.request.danger}
          onConfirm={() => confirm.onResolve(true)}
          onCancel={() => confirm.onResolve(false)}
          closeLabel={t("common.close")}
        />
      )}
    </>
  );
}
