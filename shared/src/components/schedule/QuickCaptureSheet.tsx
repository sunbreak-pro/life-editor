import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { DIALOG_AUTOFOCUS_SKIP } from "../../hooks/useDialogA11y";
import { BottomSheet } from "../BottomSheet";
import { SegmentedControl } from "../SegmentedControl";
import {
  DISABLED_FILLED_BTN,
  FIELD_LABEL,
  FOCUS_RING_ON_ACCENT,
  FORM_TITLE_FIELD,
  WRAP_BTN_TAP,
} from "../styleTokens";
import { TimeRangeField } from "../TimeRangeField";
import { isImeComposing } from "../../utils/imeGuard";
import { timesWithinOneDay } from "../../utils/scheduleAllDay";
import { laterEndDate } from "../../utils/scheduleSpan";
import { AllDayCheck } from "./AllDayCheck";
import { DateField, DateSpanFields } from "./DateSpanFields";
import {
  ItemCreatePanel,
  type ItemCreatePanelInitial,
  type ItemCreatePanelProps,
  type ItemCreatePanelLabels,
  type ItemCreateSlot,
  type ItemCreateType,
} from "./ItemCreatePanel";

/*
 * QuickCaptureSheet — the Mobile creation frame. Since #299 it is a thin frame
 * around the shared creation fields; since #376 those fields are the unified
 * <ItemCreatePanel> (event / todo tabs), so a phone reaches everything the
 * Desktop overlay does.
 *
 * #2624 put a short sheet in front of that panel, as the Claude Design
 * proposal's 「クイック追加」 draws it. The sheet rises over the lower part of
 * the screen and asks only for the title, the type, the day and (for an
 * event) the times or "all day" (#3212). Its 「詳しく入力」 (#2849) writes nothing: it carries what was
 * typed into the full-screen panel (#874), where a repeat, tags and notes can
 * be added. Before, every add on a phone opened on all of those fields at
 * once (2026-11-04 owner's choice in #2624: the sheet first, the full page
 * only on request).
 *
 * #874 made the panel full height because a partial sheet left the calendar
 * re-flowing behind it each time an input summoned the keyboard. #917 also
 * stopped the shell from dropping its tab bar under the keyboard, which was
 * what moved the calendar, so a short sheet holding three fields is safe
 * again (the Todos quick add stayed a sheet for the same reason).
 *
 * The frame owns which of the two is up, and nothing else: every panel prop is
 * forwarded verbatim (pure presentation — §3.1 / §6.4, lumen-* tokens only —
 * §5). Closing is the host's job: its submit handlers clear the open-panel
 * state, which flips `open` here, so the sheet does not double-close. A close
 * from either stage ends the whole add, and the next opening starts on the
 * short sheet again.
 *
 * `initial.start` / `initial.end` prefill the times (#299): the FAB opens with
 * the defaults, an empty-slot tap opens with the tapped slot's time. The
 * BottomSheet unmounts its children when closed, so the form re-seeds on every
 * open — which is also why a fresh `initial` object per render costs nothing:
 * the fields read it once, at mount.
 */

export type QuickCaptureLabels = ItemCreatePanelLabels;

export interface QuickCaptureSheetProps extends ItemCreatePanelProps {
  open: boolean;
  onClose: () => void;
  /**
   * Already-translated BottomSheet header. Separate from `labels.title` (the
   * title input's aria-label) since #376: the sheet now holds more than one
   * kind of item, so its heading names the panel, not the event.
   */
  sheetTitle: string;
  /**
   * Already-translated name of the SHORT sheet only (「クイック追加」,
   * #2849). Since #3179 it is the dialog's accessible name and is not drawn:
   * the sheet's first row already says what it adds. The full-screen page it
   * leads to keeps `sheetTitle` as a visible heading.
   */
  quickTitle: string;
  /**
   * Already-translated left button of the short sheet (「詳しく入力」, #2849).
   * Not `labels.addEventAndOpen`: that is the full page's footer button, which
   * adds first and then opens, while this one writes nothing — two acts under
   * one wording made the result of a tap unpredictable.
   */
  detailLabel: string;
  /**
   * Already-translated heading of the short sheet's date and time frame
   * (「日時」, #3212), and that group's accessible name. Its own prop rather
   * than one of `labels`: the full page has no such frame to name.
   */
  whenLabel: string;
  /**
   * Already-translated name for the full page's close button (§6.4, #525).
   * The short sheet draws none since #3179 (see below).
   */
  closeLabel: string;
}

// The footer pair of the full panel, at the same phone height. Equal halves, so
// the two read as one row.
const SUBMIT_BTN = `flex-1 rounded-lumen-md bg-lumen-accent py-2 text-center text-sm font-medium text-lumen-on-accent transition-colors hover:bg-lumen-accent-hover ${WRAP_BTN_TAP} ${FOCUS_RING_ON_ACCENT} ${DISABLED_FILLED_BTN}`;
const DETAIL_BTN = `flex-1 rounded-lumen-md border border-lumen-border-strong py-2 text-center text-sm font-medium text-lumen-text transition-colors hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent ${WRAP_BTN_TAP}`;

/**
 * The short sheet's fields (#2624): the title first, then the type tabs, then
 * one 「日時」 frame for the day, the times and "all day" (#3212). A todo takes
 * a day and no time, so it is sent all-day — the way the Todos tray's "add to
 * today" writes one.
 */
function QuickCaptureFields({
  initial,
  pools,
  handlers,
  labels,
  formatDuration,
  detailLabel,
  whenLabel,
  onDetail,
}: Pick<
  ItemCreatePanelProps,
  "initial" | "pools" | "handlers" | "labels" | "formatDuration"
> & {
  /** Already-translated name of the left button (see QuickCaptureSheetProps). */
  detailLabel: string;
  /** Already-translated name of the date and time frame (same place). */
  whenLabel: string;
  /** 「詳しく入力」: the draft, to seed the full panel with. */
  onDetail: (draft: ItemCreatePanelInitial) => void;
}) {
  const [type, setType] = useState<ItemCreateType>(initial.type ?? "event");
  const [title, setTitle] = useState(initial.title ?? "");
  const [date, setDate] = useState(initial.date);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [start, setStart] = useState(initial.start ?? "09:00");
  const [end, setEnd] = useState(initial.end ?? "10:00");
  // The event's own choice, kept apart from `isAllDay` below so a look at the
  // todo tab and back does not leave the event all-day.
  const [allDay, setAllDay] = useState(initial.isAllDay ?? false);
  const isTodo = type === "task";
  const isAllDay = isTodo || allDay;
  const lastDate = isTodo
    ? undefined
    : laterEndDate(date || initial.date, endDate);
  // Worked out rather than written back, so an event looked at as one day and
  // returned to several still ends when it did.
  const times =
    lastDate === undefined
      ? timesWithinOneDay(start, end)
      : { startTime: start, endTime: end };
  const whenId = useId();

  /*
   * The host keeps the tags and goals the full panel last staged until a
   * submit takes them (useCreatePanelTags). The full panel reports `[]` when
   * it mounts, which is what used to clear a set left by a cancelled add.
   * This sheet replaces that mount, so it reports the same: it stages
   * nothing, and a quick add must not pick up the last add's tags.
   */
  const onStagedTags = pools.tags?.onStagedChange;
  const onStagedGoals = pools.goals?.onStagedChange;
  useEffect(() => {
    onStagedTags?.([]);
  }, [onStagedTags]);
  useEffect(() => {
    onStagedGoals?.([]);
  }, [onStagedGoals]);

  const trimmed = title.trim();
  const submit = () => {
    if (!trimmed) return;
    const slot: ItemCreateSlot = {
      date,
      start: times.startTime,
      end: times.endTime,
      isAllDay,
      ...(lastDate !== undefined ? { endDate: lastDate } : {}),
    };
    (isTodo ? handlers.onCreateTodo : handlers.onSubmitEvent)(
      trimmed,
      slot,
      [],
    );
  };
  const restoreDate = () => setDate(initial.date);
  // Never the Enter that confirms an IME conversion (rules/frontend.md).
  const submitOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !isImeComposing(e)) submit();
  };

  return (
    <div data-quick-capture="" className="flex flex-col gap-3">
      {/* First, so skipped for the opening focus: landing on it would raise
          the keyboard before the user has looked at the sheet. */}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={submitOnEnter}
        placeholder={labels.title}
        aria-label={labels.title}
        {...DIALOG_AUTOFOCUS_SKIP}
        className={FORM_TITLE_FIELD}
      />
      <SegmentedControl
        options={[
          { id: "event", label: labels.typeEvent },
          { id: "task", label: labels.typeTodo },
        ]}
        value={type}
        onChange={(id) => setType(id as ItemCreateType)}
        label={labels.typeLabel}
        size="compact"
      />
      {/* The days on one line and the times under them, each start over the
          other start (#3181; #3212 had the one day beside the start time). The
          phone's large text (22px) widens everything but the screen, so the
          days stack there rather than lose their last digits.
          No `overflow-hidden`: the time lists hang out of the frame. */}
      <div
        role="group"
        aria-labelledby={whenId}
        className="flex flex-wrap items-center gap-2 rounded-lumen-md border border-lumen-border bg-lumen-bg-secondary p-2.5"
      >
        {/* The check's height with or without the check, so the fields below
            do not move when the type tab changes. */}
        <div className="flex min-h-lumen-control-narrow basis-full items-center justify-between">
          <span id={whenId} className={FIELD_LABEL}>
            {whenLabel}
          </span>
          {!isTodo && (
            // The margin takes back the check's own side padding, so its label
            // ends in line with the fields below.
            <div className="-mr-1.5">
              <AllDayCheck
                checked={allDay}
                onToggle={() => setAllDay((v) => !v)}
                label={labels.allDay}
              />
            </div>
          )}
        </div>
        {isTodo ? (
          <DateField
            label={labels.date}
            value={date}
            onChange={setDate}
            onBlur={() => {
              if (!date) restoreDate();
            }}
            onKeyDown={submitOnEnter}
          />
        ) : (
          <DateSpanFields
            date={date}
            endDate={endDate}
            onChange={(next) => {
              if (next.date !== undefined) setDate(next.date);
              if ("endDate" in next) setEndDate(next.endDate);
            }}
            onDateCleared={restoreDate}
            onKeyDown={submitOnEnter}
            labels={labels}
          />
        )}
        {!isAllDay && (
          <TimeRangeField
            start={times.startTime}
            end={times.endTime}
            endsOnLaterDay={lastDate !== undefined}
            onChange={(next) => {
              setStart(next.start);
              setEnd(next.end);
            }}
            labels={{ start: labels.startTime, end: labels.endTime }}
            formatDuration={formatDuration}
            listAlign="right"
            className="min-w-0 basis-full"
          />
        )}
      </div>
      <div className="flex items-stretch gap-2">
        {/* Not gated on the title: it writes nothing, and the title can as
            well be typed on the next screen. */}
        <button
          type="button"
          onClick={() =>
            onDetail({ type, title, date, endDate, start, end, isAllDay })
          }
          className={DETAIL_BTN}
        >
          {detailLabel}
        </button>
        <button
          type="button"
          disabled={!trimmed}
          onClick={submit}
          className={SUBMIT_BTN}
        >
          {isTodo ? labels.addTodo : labels.addEvent}
        </button>
      </div>
    </div>
  );
}

export function QuickCaptureSheet({
  open,
  onClose,
  sheetTitle,
  quickTitle,
  detailLabel,
  whenLabel,
  closeLabel,
  ...panel
}: QuickCaptureSheetProps) {
  // The draft the short sheet went on with; null while the short sheet is up.
  const [detail, setDetail] = useState<ItemCreatePanelInitial | null>(null);
  // Dropped when the host closes the add, so the next opening starts short.
  // Adjusted while rendering, React's pattern for state that follows a prop.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setDetail(null);
  }

  return (
    <>
      <BottomSheet
        open={open && !detail}
        onClose={onClose}
        title={quickTitle}
        closeLabel={closeLabel}
        /*
         * #3179: no heading and no ×, so the title field sits right under the
         * handle (owner's request, 2026-12-19). A partial sheet keeps three
         * exits without the button: a swipe down on the handle, a tap on the
         * backdrop above it, and Escape. The full page below keeps its own
         * exit, since at full height there is no handle and no backdrop.
         */
        hideTitle
        hideClose
        // The buttons are at the sheet's foot, which is where the keyboard
        // comes up (#3212).
        avoidKeyboard
      >
        <QuickCaptureFields
          initial={panel.initial}
          pools={panel.pools}
          handlers={panel.handlers}
          labels={panel.labels}
          formatDuration={panel.formatDuration}
          detailLabel={detailLabel}
          whenLabel={whenLabel}
          onDetail={setDetail}
        />
      </BottomSheet>
      <BottomSheet
        open={open && !!detail}
        onClose={onClose}
        title={sheetTitle}
        closeLabel={closeLabel}
        /*
         * Full height (#874). This is the create FORM — date, times, a repeat
         * section, a tab row — not a one-field quick add, and every field in it
         * summons the keyboard. Partial, it left a live strip of calendar
         * showing that re-flowed on each focus.
         */
        fullScreen
      >
        {/* #2396: on a phone the note picker is a sheet of its own, over this
            one — there is no room beside the form. */}
        {detail && (
          <ItemCreatePanel
            {...panel}
            initial={detail}
            notePicker={panel.notePicker ?? "sheet"}
          />
        )}
      </BottomSheet>
    </>
  );
}
