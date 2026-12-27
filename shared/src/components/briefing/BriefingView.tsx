import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  Plus,
  Sparkles,
  Sun,
  Sunrise,
  Target,
} from "lucide-react";
import type { TodoNode, TodoStatus } from "../../types/todoTree";
import { tagFaceStyle } from "../../utils/scheduleTagColor";
import { SkeletonList } from "../SkeletonList";
import {
  CARD_BTN_TAP,
  FOCUS_RING_ON_ACCENT,
  FOCUS_RING_TIGHT,
  TAP_TARGET_TALL,
} from "../styleTokens";
import { TagHeadingIcon } from "../TagHeadingIcon";
import { TodoStatusCheckbox } from "../TodoStatusCheckbox";
import type { ExtractedBriefing } from "./extractBriefing";
import { BRIEFING_HINT_CLASS } from "./briefingStyles";

/*
 * BriefingView — the morning-paper home surface (Briefing plan Step 1).
 *
 * Pure presentation (§6.4): no DataService, no useTranslation — the host
 * (web/src/briefing/BriefingScreen.tsx) fetches + aggregates and injects
 * everything through props. Layout language is "紙面, not dashboard":
 * a single centered reading column, generous rules (borders), serif display
 * type for the masthead/focus line, and the Briefing accent duo (#269):
 * 朱 lumen-briefing-shu for "today / action" marks, 琥珀 lumen-briefing-kohaku
 * for context / annotations. All colors are lumen-* tokens (no hardcodes).
 *
 * The visual zone —「きのうまでの自分」, the charts once borrowed from the
 * Analytics section (only the Todo completion trend is left, #2754) —
 * used to be one of these sections. It lives in the shared detail panel now
 * (#938 → BriefingVizPanel.tsx): everything the paper prints is about today,
 * and three backward-looking charts in the middle of it kept breaking that
 * thread while pushing 持ち越し below the fold. The host still computes the
 * data from the same BriefingData it passes here.
 *
 * 持ち越し followed it into the panel in #2285 (BriefingSidePanels.tsx): a
 * past day's todo showing through is something to look up, not part of the
 * day the paper prints.
 */

/**
 * One WikiTag on a row of「今日のスケジュール」(#2223) — what the row prints
 * under its title. `color` and `icon` are the tag's own (user data), both
 * nullable the way the tag row stores them.
 */
export interface BriefingTag {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
}

/** One row of「今日のスケジュール」— today's schedule, host-shaped. */
export interface BriefingScheduleEntry {
  id: string;
  title: string;
  /** "HH:MM" (empty for all-day). */
  startTime: string;
  /**
   * "HH:MM" (#2223) — with `startTime`, what tells the table whether the
   * event is over, under way, or still ahead. Optional so a fixture without
   * it reads as a moment rather than a span: over once its start has passed.
   */
  endTime?: string;
  /**
   * The routine it was generated from (#2223). The tags of an occurrence that
   * carries none of its own are the routine's — the same fallback Schedule's
   * colour takes (scheduleViewModels.ts `eventTagColor`).
   */
  routineId?: string | null;
  /** The row's tags (#2223). Undefined / empty = no tag line. */
  tags?: BriefingTag[];
  /**
   * The display colour of an all-day chip (#2223) — the colour Schedule's
   * month view paints the same chip with. Null = the plain event face.
   */
  tagColor?: string | null;
  /**
   * Data only since #1373 — nothing on the paper draws it. An event has no
   * completion in the UI any more, but the `completed` column and the MCP
   * `set_schedule_complete` tool both stay, and 夕刊's「今後の予定」still
   * drops a row that tool has closed.
   */
  completed: boolean;
  /** True when the item was generated from a Routine (shows the tag). */
  isRoutine: boolean;
  isAllDay: boolean;
}

/**
 * One todo row of「今日のスケジュール」— host-shaped, purposes resolved to
 * titles. Since #939 these ride inside the schedule block rather than under a
 * heading of their own.
 */
export interface BriefingTodoEntry {
  id: string;
  title: string;
  status: TodoStatus;
  /**
   * "HH:MM" when the todo carries a clock, "" when it does not — all-day or
   * merely placed on the day (#1369). The host reads it off the same
   * `todoScheduleSlot` the calendar chips do, so the paper and the grid can
   * never disagree about when a todo is.
   */
  startTime: string;
  /** Titles of linked goal/notes (WikiTagsUnified item↔item links). */
  purposes: string[];
  /**
   * Titles of the goals this todo is linked to (#2106) — goal rows, not the
   * note links `purposes` carries. Optional so a host without the goals read
   * (and every fixture written before it) simply draws no mark.
   */
  goals?: string[];
  /** The todo's tags (#2223). Undefined / empty = no tag line. */
  tags?: BriefingTag[];
}

/** One row of「持ち越し」. */
export interface BriefingCarryoverEntry {
  id: string;
  title: string;
  /** Host-formatted "N日目" label (i18n interpolation stays host-side). */
  daysLabel: string;
  /** True once completed today — kept on the board with a strikethrough. */
  completed: boolean;
}

export interface BriefingData {
  /** Host-formatted date line, e.g. "2026年7月13日 月曜日". */
  dateLine: string;
  /** Extracted briefing (null → "no briefing yet" empty state). */
  briefing: ExtractedBriefing | null;
  schedule: BriefingScheduleEntry[];
  todos: BriefingTodoEntry[];
  /**
   * Not read by this view since #2285 — it feeds <BriefingCarryoverPanel> in
   * the detail panel, which the same host mounts from this same aggregate.
   */
  carryover: BriefingCarryoverEntry[];
  /**
   * Full todo tree. Not read by this view since #938 — it feeds
   * <BriefingVizPanel>'s completion trend in the detail panel, which the same
   * host mounts from this same aggregate.
   */
  todoNodes: TodoNode[];
}

export interface BriefingLabels {
  masthead: string;
  /**
   * Kicker of the top line —「ゆうべの自分から」since #2106 (it was「今日の
   * フォーカス」). Same note, same writer; only the words changed.
   */
  focusLabel: string;
  aiTitle: string;
  aiSource: string;
  /** Empty state of that line — nothing was written last evening (#2106). */
  noFocus: string;
  /** Screen-reader lead of a todo row's goal marks —「目標:」(#2106). */
  goalMark: string;
  /**
   * Heading of the merged「今日のスケジュール」block (#939) — todos and
   * schedule rows share it now, so it is also the heading a day with todos
   * but no events reads under.
   */
  scheduleTitle: string;
  /** Empty state of the block — shown only when neither column has a row. */
  noSchedule: string;
  /**
   * Empty state while the todos column is the only one on screen (#2507) —
   *「今日の Todo はありません」. With the events column up, `noSchedule` stays.
   */
  noTodos: string;
  routineTag: string;
  /** The all-day band's label —「終日」. */
  allDay: string;
  /**
   * The time table (#2223). The three column headings, the last row's time
   * label for todos with no clock, the mark on an event under way, and the
   * screen-reader name of the current-time line.
   */
  timeColumn: string;
  eventsColumn: string;
  todosColumn: string;
  untimed: string;
  ongoing: string;
  nowLine: string;
  /** Group name of the column switch in the block heading. */
  columnSwitch: string;
  /** Accessible name + tooltip of each column heading's「+」. */
  addEvent: string;
  addTodo: string;
  /**
   * 「他 N 件」— the month view's own wording (scheduleScreen.moreCount), for
   * the all-day band and a row's tag line alike.
   */
  moreCount: (count: number) => string;
  /** Folds the opened all-day band back to two chips. */
  close: string;
  /**
   * The carryover block's copy. The block is drawn by <BriefingCarryoverPanel>
   * since #2285; the words stay here so the host resolves the paper's copy as
   * one object and hands the panel the same one.
   */
  carryoverTitle: string;
  /**
   * Copy for the carryover rows' checkbox (#1368) — `todoStatus` names what
   * the control sets, the two `status*` members name each value. The same
   * words 夕刊 and the Todos section use (todoDetail.*), injected rather than
   * re-worded, because the paper draws the same control they do now.
   */
  todoStatus: string;
  statusNotStarted: string;
  statusDone: string;
  /**
   * A carryover row's jump action (#2992) —「Todo で編集」/ "Edit in Todos",
   * printed at every width: the arrow it replaced, with its word shown only
   * in a wide panel, did not say what pressing it would do.
   *
   * `editInTodosFor` is the button's accessible name and carries the row's
   * title (「<題> を Todo で編集」/ "Edit in Todos: <title>"), because five
   * rows would otherwise read as five identical buttons. Each locale keeps
   * the printed words intact inside it, which is what WCAG 2.5.3 (Label in
   * Name) asks.
   *
   * The schedule table carries no row actions since #2223: a row's title
   * opens its editor in place, and deleting is the editor's.
   */
  editInTodos: string;
  editInTodosFor: (title: string) => string;
}

/** Which column of the schedule table a row, a「+」or a switch is about. */
export type BriefingColumn = "event" | "task";

/**
 * One step of the paper read a step at a time (#2989), in reading order:
 * ゆうべの自分から → 昨日へのひとこと → これからの目標 → 今日のスケジュール.
 */
export type BriefingStepId = "focus" | "ai" | "goals" | "schedule";

/** The step reading's own copy (#2989), resolved by the host. */
export interface BriefingStepLabels {
  /** Accessible name of the progress band —「朝刊の目次」. */
  nav: string;
  /**
   * The goals step's name —「これからの目標」. The other three steps are
   * named by the headings already in `BriefingLabels`; this one's heading
   * belongs to the host-built `goalsSlot`, so its words come in here.
   */
  goalsTitle: string;
  /** 「次へ（2 / 4）」— `position` is the NEXT step's number over the total. */
  next: (position: string) => string;
  back: string;
  /** The last step's button —「予定を開いて一日を始める」. */
  finish: string;
}

/** Turns the paper into the step reading (#2989). */
export interface BriefingSteps {
  labels: BriefingStepLabels;
  /** The last step's button: the host moves to the Schedule screen. */
  onFinish: () => void;
}

export interface BriefingViewProps {
  loading: boolean;
  data: BriefingData;
  labels: BriefingLabels;
  /**
   *「ゆうべの自分から」(#1048, renamed in #2106) — written the previous
   * evening on the 夕刊 paper (or by Claude through `write_briefing`) into the
   * reserved focus note (focusSections.ts), NOT read from the daily. Null =
   * nothing was written; the line shows its empty state.
   */
  focusText: string | null;
  /**
   * The period-end review and the goals block (#2106), built by the host —
   * the same shape as EveningView's `editorSlot`, because both need the
   * DataService and this view must not. Null / undefined draws nothing, so a
   * host without the goals read leaves no empty frame behind.
   *
   * The 宣言 field and the free-text 週 / 月 / 年 goal fields that used to
   * sit here are gone from the morning paper (#2106); their stored text is
   * untouched.
   */
  goalsSlot?: ReactNode;
  /** Completes / un-completes a todo or carryover row (host → DataService). */
  onToggleTodo: (id: string) => void;
  /**
   * Opens ONE item's editor (#2223) — a table row's title or an all-day chip.
   * Where it opens is the host's: Briefing hands it to the in-place panel
   * (#2218), so the reader stays on the paper.
   */
  onOpenItem: (id: string, role: BriefingColumn) => void;
  /**
   * A column heading's「+」(#2223): opens the host's creation panel for that
   * column on THIS paper's day. The view holds no creation UI of its own.
   */
  onAddItem: (column: BriefingColumn) => void;
  /**
   * Minutes since 00:00 of the paper's day (#2223) — past 1440 after midnight
   * on a day that starts late. Drives the current-time line and the events'
   * over / under way look. Undefined = neither is drawn.
   */
  nowMinutes?: number;
  /**
   * Phone layout (#2223): the table shows ONE column at a time, switched from
   * the heading. Off = both columns, each of which the heading can hide.
   */
  narrow?: boolean;
  /**
   * Read the paper one step at a time (#2989): a progress band under the
   * date, one block on screen, and back / next buttons under it. The user
   * found the long column of blocks too much to scroll through.
   *
   * Optional, and undefined keeps the single column: only the morning paper's
   * host turns it on, and every test that reads the whole paper at once
   * (the time table, the AI comment, the goals slot) keeps doing so.
   */
  steps?: BriefingSteps;
}

/**
 * Section heading row — 段標 (朱 bar) + small-caps kicker over a hairline.
 *
 * Exported for the goals block (#2106), which the host builds and hands in as
 * `goalsSlot` — it is a block of this paper and wears the same heading. Not
 * on the barrel: it is the paper's own part, not a shared component.
 *
 * `action` is an optional control pinned to the heading's right edge (#623 —
 * the schedule section's「+」). It shares that edge with `hint`, which is
 * annotation rather than a control, so the two never collide: no section
 * carries both.
 *
 * Below `md` a heading with an `action` centres instead of sharing a baseline
 * (#2502). The phone's controls carry a 44px box (`max-md:min-h-11`), and a
 * baseline row with one text item and one `self-center` control left the h3
 * pinned to the top of that box — the schedule's「予定 / Todo」switch sat
 * 11px below its own heading at 390px. Centring puts the kicker on the
 * control's middle; a `hint` row keeps the baseline, since a hint is text that
 * should read on the heading's line. Desktop controls are no taller than the
 * h3, so the wide row is left exactly as it was.
 */
export function BlockHead({
  title,
  hint,
  action,
}: {
  title: string;
  /* A node, not a string, since #1210: every other section passes plain text,
     but the AI comment's hint is an attribution badge with an icon in it. */
  hint?: ReactNode;
  action?: ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-briefing-block-head=""
      className={`mb-3 flex items-baseline justify-between ${
        action !== undefined ? "max-md:items-center" : ""
      }`}
    >
      <h3 className="flex items-center gap-2.5 text-xs font-bold tracking-[0.25em] text-lumen-text-secondary">
        <span
          aria-hidden="true"
          className="inline-block h-3.5 w-[7px] bg-lumen-briefing-shu"
        />
        {title}
      </h3>
      {hint !== undefined && (
        <span className={BRIEFING_HINT_CLASS}>{hint}</span>
      )}
      {action}
    </div>
  );
}

/**
 * 「+」on a heading (#623) — opens the host's creation panel. Since #2223 it
 * sits on each COLUMN heading of the schedule table; the block heading has
 * none. The measurements below were taken on the block heading and hold for
 * the column headings, which sit on the same hairline.
 *
 * Icon-only, unlike the row actions, because a heading has no column of
 * sibling buttons to be mistaken for a label of: the accessible name carries
 * the whole meaning and `title` shows it on hover. The padding puts the box at
 * 26×26 with the icon at 14px, and `-my-1` spends the VERTICAL half of that
 * growth on the heading's own whitespace so the rule below it does not move.
 *
 * The horizontal half (`-mr-1.5`) is gone since #1514: these sections carry no
 * side padding, so a row's right edge IS the block's, and a negative margin
 * there hung the box 6px outside its own container. The icon sits 6px in now,
 * exactly where `RowActions` puts the row actions below it — the straight
 * column down the right edge was the only thing that margin bought.
 *
 * The touch floor (#1559, the icon-only one since #2673) is bought in two
 * different ways on purpose, because the two directions cost different things:
 *
 *   WIDTH  — `max-md:min-w-lumen-tap-touch` grows the box. A heading is one
 *            short kicker and a control, so the extra comes out of slack the
 *            h3 was never using, and the icon lands in the middle of the same
 *            box the row actions below use, so the straight column the comment
 *            above describes is preserved.
 *   HEIGHT — `TAP_TARGET_TALL` instead of a min-height, so the painted box
 *            stays 26px tall and the rule below it still does not move. The
 *            7px it overhangs at each end on a phone lands in the section's
 *            own `py-5` above and in `BlockHead`'s 12px `mb-3` below, clear of
 *            the first row's own target — the check that token's doc-comment
 *            asks for.
 */
function BlockHeadAddButton({
  onClick,
  label,
}: {
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`-my-1 flex flex-shrink-0 items-center justify-center self-center rounded-lumen-sm p-1.5 text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-briefing-shu focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-w-lumen-tap-touch ${TAP_TARGET_TALL} max-md:after:h-lumen-tap-touch`}
    >
      <Plus size={14} aria-hidden="true" />
    </button>
  );
}

/**
 * Right-edge action cluster of a row (#585 — was the jump button's own
 * `ml-auto` before a second action joined it).
 *
 * Only the carryover rows draw it since #2223: the schedule table's rows
 * carry no actions (the title opens the editor, deleting is the editor's), so
 * the「編集 / 削除」pair this history below talks about is gone. Exported for
 * those rows, which moved to the detail panel in #2285 (BriefingSidePanels).
 * Since #2992 the one button in it is the labelled「Todo で編集」, which is
 * wider than the icon pair the history below measured, so the wrap below `@md`
 * matters more, not less.
 *
 * `ml-auto` pins the cluster to the row's right edge, so the buttons line up
 * in one straight column whatever the titles measure; the old icon-only jump
 * button sat immediately after the title and drifted with it, row by row.
 *
 * `-my-1` lives here rather than on each button: it cancels the vertical half
 * of the padding the buttons need for their 24×24 targets (WCAG 2.5.8), so
 * the boxes grow into the row's own whitespace instead of pushing the row
 * height around.
 *
 * There is no `-mr-1.5` twin any more (#1514). This block has no side padding,
 * so a row's right edge is the block's right edge and there was no whitespace
 * on that side to grow into — the cluster just hung 6px past its own
 * container, which is the 349px-of-content-in-a-343px-box the 390px audit
 * measured. `BlockHeadAddButton` dropped its own in the same change, so the
 *「+」above and the actions below still line up in one straight column.
 *
 * `max-md:w-full` is what puts the cluster on a LINE OF ITS OWN below `md`
 * (#1820). The 44px floor #1559 bought cost the pair 101px of a 343px row, and
 * the only thing left free to shrink was the title: a five-character event
 * title broke across two lines and an 22-character todo across three. A flex
 * item asking for the full width cannot sit beside anything, so it wraps —
 * and the row above it keeps the whole width minus the time column, which is
 * ~200px, enough for ten CJK characters even at the 18px root step. The rows
 * grow taller on a phone in exchange; that is the trade this Issue chose,
 * because a title that cannot be read is not a row at all.
 *
 * `justify-end` rather than the `ml-auto` above, which does nothing once the
 * item IS the line: the cluster still lands on the right edge, under the
 * actions of the row above, so the straight column survives the wrap.
 *
 * Both are CONTAINER variants (`@max-md:`) since the rows moved into the
 * detail panel: the 320px Desktop panel is as narrow as a phone while the
 * viewport is wide, and a viewport `max-md:` left its title a five-line
 * column. The rows' list is the `@container`; without one the cluster never
 * takes the full width.
 */
export function RowActions({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="-my-1 ml-auto flex flex-shrink-0 items-center gap-0.5 self-center max-md:gap-0 @max-md:w-full @max-md:justify-end">
      {children}
    </div>
  );
}

/**
 * A carryover row's「Todo で編集」(#2992) — an ordinary bordered button with
 * its words printed at every width. It replaced an arrow whose word「編集」
 * showed only in a wide panel (#410 / #1514), which left the reader guessing
 * what pressing it would do.
 *
 * The words never hide, so the button stays about 100px wide even in the
 * 320px panel; `RowActions` is what keeps that from squeezing the title,
 * by dropping the button to a line of its own below `@md`.
 *
 * The phone floor is the labelled-button one (`max-md:min-h-11`), not the
 * icon-only token: the words already make the box wider than a finger.
 * `min-h-8` is the Desktop box the prototype drew.
 */
export function EditInTodosButton({
  onClick,
  label,
  name,
}: {
  onClick: () => void;
  /** The printed words —「Todo で編集」. */
  label: string;
  /** The accessible name —「<題> を Todo で編集」, which contains `label`. */
  name: string;
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={name}
      className={`inline-flex min-h-8 flex-shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lumen-md border border-lumen-border-strong bg-lumen-bg px-2.5 py-1 text-xs font-medium text-lumen-text transition-colors duration-150 hover:bg-lumen-hover ${FOCUS_RING_TIGHT} ${CARD_BTN_TAP}`}
    >
      {label}
    </button>
  );
}

/** "HH:MM" → minutes since 00:00; null for anything else. */
function toMinutes(time: string | undefined): number | null {
  if (time === undefined) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (m === null) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Where an event stands against the clock (#2223). */
type EventPhase = "past" | "ongoing" | "upcoming";

/*
 * Over once its end has passed, under way from its start up to its end. An
 * event with no usable end (none at all, or one at or before its start) runs
 * to the end of the day — the span Schedule's grid draws it with
 * (scheduleGridLayout), so the two screens agree on when it is over.
 */
function eventPhase(
  startTime: string,
  endTime: string | undefined,
  now: number,
): EventPhase {
  const start = toMinutes(startTime);
  if (start === null) return "upcoming";
  const rawEnd = toMinutes(endTime);
  const end = rawEnd !== null && rawEnd > start ? rawEnd : 24 * 60;
  if (now >= end) return "past";
  if (now >= start) return "ongoing";
  return "upcoming";
}

/** "HH:MM" of a minute count, wrapped to the 24-hour face. */
function formatMinutes(total: number): string {
  const day = ((Math.floor(total) % 1440) + 1440) % 1440;
  const h = Math.floor(day / 60);
  const m = day % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Tags printed before a row's line folds the rest into「他 N 件」. */
const TAGS_SHOWN_WHEN_FOLDED = 2;
/** A line of this many tags or more folds (#2223 — 4+ show 2 and the fold). */
const TAGS_FOLD_AT = 4;

/**
 * A row's tag line (#2223) — right-aligned under the title, each tag's icon in
 * the tag's own colour. Four or more fold to the first two and「他 N 件」in the
 * third place; the fold's tooltip names the ones it hides.
 *
 * The tooltip is `title`, a pointer affordance, so the hidden names also ride
 * in the fold's own text as screen-reader-only words: a `title` or an
 * `aria-label` on a list item is not read out everywhere.
 */
function TagLine({
  tags,
  moreCount,
}: {
  tags: BriefingTag[] | undefined;
  moreCount: (count: number) => string;
}) {
  if (tags === undefined || tags.length === 0) return null;
  const folded = tags.length >= TAGS_FOLD_AT;
  const shown = folded ? tags.slice(0, TAGS_SHOWN_WHEN_FOLDED) : tags;
  const hidden = folded ? tags.slice(TAGS_SHOWN_WHEN_FOLDED) : [];
  const hiddenNames = hidden.map((tag) => tag.name).join(" ・ ");
  return (
    <ul
      data-briefing-tags=""
      className="mt-0.5 flex flex-wrap justify-end gap-x-2 gap-y-0.5"
    >
      {shown.map((tag) => (
        <li
          key={tag.id}
          className="inline-flex min-w-0 items-center gap-0.5 text-xs text-lumen-text-secondary"
        >
          <TagHeadingIcon icon={tag.icon} color={tag.color} size={12} />
          <span className="truncate">{tag.name}</span>
        </li>
      ))}
      {folded && (
        <li
          data-briefing-tags-more=""
          title={hiddenNames}
          className="text-xs text-lumen-text-secondary"
        >
          {moreCount(hidden.length)}
          <span className="sr-only">: {hiddenNames}</span>
        </li>
      )}
    </ul>
  );
}

/** All-day chips shown before the band folds the rest away. */
const ALL_DAY_SHOWN_WHEN_FOLDED = 2;
/** A band of this many chips or more folds (#2223 — 4+ show 2 and the fold). */
const ALL_DAY_FOLD_AT = 4;

/**
 * The all-day band above the table (#2223). All-day events are not a time of
 * day, so they leave the table for a strip of their own: the sun, the word
 * 「終日」, then one chip per event in the colour Schedule's month view gives
 * the same chip (its display tag colour, else the plain event face).
 *
 * Four or more fold to two chips and「他 N 件」; pressing it shows every chip
 * and「閉じる」folds them back. No tags and no repeat glyph on a chip: the band
 * is a list of names, and its row in Schedule carries the rest.
 */
function AllDayBand({
  items,
  labels,
  onOpenItem,
}: {
  items: BriefingScheduleEntry[];
  labels: BriefingLabels;
  onOpenItem: (id: string, role: BriefingColumn) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) return null;
  const folds = items.length >= ALL_DAY_FOLD_AT;
  const shown =
    folds && !expanded ? items.slice(0, ALL_DAY_SHOWN_WHEN_FOLDED) : items;
  const rest = items.length - shown.length;
  // The 44px floor grows the BOX below `md` rather than hanging the
  // invisible ::after of TAP_TARGET_TALL: the chips wrap onto several lines,
  // where an extension would reach over the chip below.
  const foldButtonClass =
    "rounded-lumen-sm px-1.5 py-0.5 text-xs text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-h-11";
  return (
    <div
      data-briefing-allday=""
      className="mb-3 flex flex-wrap items-center gap-2 rounded-lumen-md bg-lumen-bg-secondary px-3 py-2"
    >
      <span className="inline-flex flex-shrink-0 items-center gap-1 text-xs font-bold text-lumen-text-secondary">
        <Sun size={14} aria-hidden="true" />
        {labels.allDay}
      </span>
      {shown.map((item) => {
        const face = tagFaceStyle(item.tagColor);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onOpenItem(item.id, "event")}
            style={face}
            // Outside: a tag's own colour fills the chip and can hide the accent.
            className={`focus-ring-outside flex min-w-0 max-w-full items-center rounded-lumen-sm px-2 py-0.5 text-left text-xs transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-h-11 ${
              face === undefined
                ? "bg-lumen-chip-event-bg text-lumen-chip-event-fg"
                : ""
            }`}
          >
            {/* The clip lives on the title, not the button, so the box keeps
                its full height. */}
            <span className="block truncate">{item.title}</span>
          </button>
        );
      })}
      {folds && !expanded && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-expanded={false}
          className={foldButtonClass}
        >
          {labels.moreCount(rest)}
        </button>
      )}
      {folds && expanded && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-expanded={true}
          className={foldButtonClass}
        >
          {labels.close}
        </button>
      )}
    </div>
  );
}

/**
 * The column switch in the block heading (#2223).
 *
 * Desktop: each button shows or hides its column, and the last column showing
 * cannot be hidden — its button is disabled while the other is off. Phone:
 * the table shows one column at a time and the two buttons pick which.
 * `aria-pressed` answers "is this column on screen" in both cases.
 */
function ColumnSwitch({
  narrow,
  showEvents,
  showTodos,
  onPress,
  labels,
}: {
  narrow: boolean;
  showEvents: boolean;
  showTodos: boolean;
  onPress: (column: BriefingColumn) => void;
  labels: BriefingLabels;
}) {
  const options: {
    column: BriefingColumn;
    label: string;
    shown: boolean;
    icon: ReactNode;
  }[] = [
    {
      column: "event",
      label: labels.eventsColumn,
      shown: showEvents,
      icon: <CalendarDays size={13} aria-hidden="true" />,
    },
    {
      column: "task",
      label: labels.todosColumn,
      shown: showTodos,
      icon: <CheckSquare size={13} aria-hidden="true" />,
    },
  ];
  return (
    <div
      role="group"
      aria-label={labels.columnSwitch}
      data-briefing-column-switch=""
      className="-my-1 flex flex-shrink-0 items-center gap-0.5 self-center"
    >
      {options.map((option) => {
        // Desktop only: the one column still showing has nothing to give way
        // to, so hiding it is refused rather than leaving an empty table.
        const locked = !narrow && option.shown && !(showEvents && showTodos);
        return (
          <button
            key={option.column}
            type="button"
            aria-pressed={option.shown}
            disabled={locked}
            onClick={() => onPress(option.column)}
            className={`flex items-center gap-1 rounded-lumen-sm px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent disabled:cursor-default max-md:min-h-11 ${
              option.shown
                ? "bg-lumen-bg-secondary font-semibold text-lumen-text"
                : "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text"
            }`}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** One time row of the table: the events and the todos that start then. */
interface TableRow {
  /** "HH:MM", or "" for the last row — the items with no clock. */
  time: string;
  minutes: number | null;
  events: BriefingScheduleEntry[];
  todos: BriefingTodoEntry[];
}

/*
 * Rows in time order, then one「時間なし」row for whatever has no clock.
 * A row exists only for what the visible columns hold, so hiding a column
 * also drops the times only it had.
 */
function buildRows(
  timed: BriefingScheduleEntry[],
  todos: BriefingTodoEntry[],
  showEvents: boolean,
  showTodos: boolean,
): TableRow[] {
  const byTime = new Map<string, TableRow>();
  const rowAt = (time: string): TableRow => {
    const minutes = toMinutes(time) as number;
    const key = String(minutes);
    let row = byTime.get(key);
    if (row === undefined) {
      row = { time: formatMinutes(minutes), minutes, events: [], todos: [] };
      byTime.set(key, row);
    }
    return row;
  };
  const untimed: TableRow = { time: "", minutes: null, events: [], todos: [] };
  if (showEvents) {
    for (const item of timed) {
      if (toMinutes(item.startTime) === null) untimed.events.push(item);
      else rowAt(item.startTime).events.push(item);
    }
  }
  if (showTodos) {
    for (const todo of todos) {
      if (toMinutes(todo.startTime) === null) untimed.todos.push(todo);
      else rowAt(todo.startTime).todos.push(todo);
    }
  }
  // By minutes, not by the label: "9:05" and "09:05" are one time.
  const rows = [...byTime.values()].sort(
    (a, b) => (a.minutes ?? 0) - (b.minutes ?? 0),
  );
  if (untimed.events.length > 0 || untimed.todos.length > 0) rows.push(untimed);
  return rows;
}

/** An event in its cell: calendar glyph, title, the routine and 進行中 marks. */
function EventCell({
  item,
  phase,
  labels,
  onOpenItem,
}: {
  item: BriefingScheduleEntry;
  phase: EventPhase;
  labels: BriefingLabels;
  onOpenItem: (id: string, role: BriefingColumn) => void;
}) {
  // An event that is over steps back to the secondary ink — a colour, not an
  // opacity, so nothing behind the row shows through it.
  const ink =
    phase === "past"
      ? "text-lumen-text-secondary"
      : phase === "ongoing"
        ? "font-semibold text-lumen-briefing-shu"
        : "text-lumen-text";
  return (
    <li data-briefing-event={item.id} data-phase={phase} className="py-1">
      <div className="flex min-h-11 items-center gap-2 md:min-h-0 md:py-1">
        <CalendarDays
          size={14}
          aria-hidden="true"
          className={`flex-shrink-0 ${
            phase === "ongoing"
              ? "text-lumen-briefing-shu"
              : "text-lumen-text-secondary"
          }`}
        />
        <button
          type="button"
          onClick={() => onOpenItem(item.id, "event")}
          className={`min-w-0 flex-1 text-left text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent ${ink}`}
        >
          {item.title}
        </button>
        {item.isRoutine && (
          <span className="flex-shrink-0 rounded-full border border-lumen-briefing-kohaku bg-lumen-briefing-kohaku-subtle px-2 text-xs text-lumen-briefing-kohaku">
            {labels.routineTag}
          </span>
        )}
        {phase === "ongoing" && (
          <span className="flex-shrink-0 rounded-full border border-lumen-briefing-shu bg-lumen-briefing-shu-subtle px-2 text-xs font-semibold text-lumen-briefing-shu">
            {labels.ongoing}
          </span>
        )}
      </div>
      <TagLine tags={item.tags} moreCount={labels.moreCount} />
    </li>
  );
}

/*
 * Where a todo's title starts: the checkbox's box plus the row's `gap-1`. The
 * box is 2.75rem on Desktop and the icon-only floor on a phone (#2673).
 */
const TODO_TITLE_INDENT =
  "ml-12 max-md:ml-[calc(var(--spacing-lumen-tap-touch)+var(--spacing))]";

/**
 * A todo in its cell. The round mark at the head toggles it done — the same
 * control the carryover rows draw — and the title opens its editor (#2223:
 * the title used to toggle as well).
 */
function TodoCell({
  todo,
  labels,
  onToggleTodo,
  onOpenItem,
}: {
  todo: BriefingTodoEntry;
  labels: BriefingLabels;
  onToggleTodo: (id: string) => void;
  onOpenItem: (id: string, role: BriefingColumn) => void;
}) {
  return (
    <li data-briefing-todo={todo.id} className="py-0.5">
      {/* The row keeps its 2.75rem on a phone, where the checkbox is the
          smaller icon-only floor (#2673): the time beside it is centred in a
          box of that height. */}
      <div className="flex items-center gap-1 max-md:min-h-11">
        {/* `itemName` is the row's own title (#1486): a column of checkboxes
            that only say「ステータス: 未着手」cannot be told apart. 朱 rather
            than the app accent, as on the carryover rows and 夕刊. */}
        <TodoStatusCheckbox
          status={todo.status}
          onChange={() => onToggleTodo(todo.id)}
          labels={labels}
          label={labels.todoStatus}
          itemName={todo.title}
          accentClassName="text-lumen-briefing-shu"
        />
        <button
          type="button"
          onClick={() => onOpenItem(todo.id, "task")}
          className={`min-w-0 flex-1 text-left text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent ${
            todo.status === "DONE"
              ? "text-lumen-text-secondary line-through"
              : "text-lumen-text"
          }`}
        >
          {todo.title}
        </button>
      </div>
      {/* The goals it serves (#2106), then the notes it links (◈). Hung
          under the title, past the checkbox (TODO_TITLE_INDENT). */}
      {todo.goals !== undefined && todo.goals.length > 0 && (
        <p
          data-briefing-goals=""
          className={`${TODO_TITLE_INDENT} flex items-center gap-1 text-xs text-lumen-text-secondary`}
        >
          <Target size={12} aria-hidden="true" className="shrink-0" />
          <span className="sr-only">{labels.goalMark}</span>
          <span className="min-w-0">{todo.goals.join(" ・ ")}</span>
        </p>
      )}
      {todo.purposes.length > 0 && (
        <p
          data-briefing-purposes=""
          className={`${TODO_TITLE_INDENT} text-xs font-semibold text-lumen-briefing-kohaku`}
        >
          ◈ {todo.purposes.join(" ・ ")}
        </p>
      )}
      <TagLine tags={todo.tags} moreCount={labels.moreCount} />
    </li>
  );
}

/**
 * A column heading: its glyph, its name, and its「+」at the right edge.
 * Schedule's meaning for each glyph — a calendar for events, a check for
 * todos — so the two screens read the same way.
 */
function ColumnHead({
  icon,
  label,
  addLabel,
  onAdd,
}: {
  icon: ReactNode;
  label: string;
  addLabel: string;
  onAdd: () => void;
}) {
  return (
    <th
      scope="col"
      className="border-b border-lumen-border pb-1 pl-2 text-left align-bottom font-normal"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-xs font-bold text-lumen-text-secondary">
          {icon}
          {label}
        </span>
        <BlockHeadAddButton onClick={onAdd} label={addLabel} />
      </div>
    </th>
  );
}

/**
 * 「今日のスケジュール」as a time table (#2223) — rebuilt from the one-column
 * list of #939. Rows run by time; a row holds every event and todo that
 * starts then, side by side, so the day reads as one flow. Todos with no
 * clock close the table under「時間なし」, and the all-day events sit apart in
 * the band above it.
 *
 * A real <table>: the column headings name what each cell is to assistive
 * tech, and the time column sizes itself to its widest label (`w-px` +
 * `whitespace-nowrap`), so「時間なし」never wraps.
 */
function ScheduleTable({
  data,
  labels,
  narrow,
  nowMinutes,
  onToggleTodo,
  onOpenItem,
  onAddItem,
}: {
  data: BriefingData;
  labels: BriefingLabels;
  narrow: boolean;
  nowMinutes: number | undefined;
  onToggleTodo: (id: string) => void;
  onOpenItem: (id: string, role: BriefingColumn) => void;
  onAddItem: (column: BriefingColumn) => void;
}) {
  // Desktop: which column the reader has hidden (never both). Phone: which
  // one column is on screen — events first.
  const [hiddenWide, setHiddenWide] = useState<BriefingColumn | null>(null);
  const [shownNarrow, setShownNarrow] = useState<BriefingColumn>("event");
  const showEvents = narrow ? shownNarrow === "event" : hiddenWide !== "event";
  const showTodos = narrow ? shownNarrow === "task" : hiddenWide !== "task";

  const pressColumn = (column: BriefingColumn) => {
    if (narrow) {
      setShownNarrow(column);
      return;
    }
    // Hide a showing column only while the other one is still up; bring a
    // hidden one back unconditionally.
    if (hiddenWide === column) setHiddenWide(null);
    else if (hiddenWide === null) setHiddenWide(column);
  };

  const allDay = data.schedule.filter((item) => item.isAllDay);
  const timed = data.schedule.filter((item) => !item.isAllDay);
  const rows = buildRows(timed, data.todos, showEvents, showTodos);
  const columnCount = (showEvents ? 1 : 0) + (showTodos ? 1 : 0);

  // The current-time line goes before the first row that starts after now —
  // or after the last timed row once the day's clock has passed them all.
  // No timed row, no line: there is nothing for it to stand between.
  const timedRows = rows.filter((row) => row.minutes !== null);
  let nowIndex = -1;
  if (nowMinutes !== undefined && timedRows.length > 0) {
    const after = rows.findIndex(
      (row) => row.minutes !== null && row.minutes > nowMinutes,
    );
    nowIndex = after === -1 ? timedRows.length : after;
  }

  const visibleAllDay = showEvents ? allDay : [];
  const empty = rows.length === 0 && visibleAllDay.length === 0;

  const nowRow =
    nowMinutes === undefined ? null : (
      <tr key="now" data-briefing-now-line="">
        <th
          scope="row"
          className="w-px whitespace-nowrap py-0 pr-2 text-left align-middle text-[10px] font-bold tabular-nums text-lumen-briefing-shu"
        >
          <span className="sr-only">{labels.nowLine} </span>
          {formatMinutes(nowMinutes)}
        </th>
        <td colSpan={columnCount} className="py-0 align-middle">
          <div
            aria-hidden="true"
            className="relative h-0.5 bg-lumen-briefing-shu"
          >
            <span className="absolute -left-1 -top-[3px] size-2 rounded-full bg-lumen-briefing-shu" />
          </div>
        </td>
      </tr>
    );

  return (
    <section className="border-b border-lumen-border py-5">
      <BlockHead
        title={labels.scheduleTitle}
        action={
          <ColumnSwitch
            narrow={narrow}
            showEvents={showEvents}
            showTodos={showTodos}
            onPress={pressColumn}
            labels={labels}
          />
        }
      />
      {showEvents && (
        <AllDayBand
          items={visibleAllDay}
          labels={labels}
          onOpenItem={onOpenItem}
        />
      )}
      {/* `relative` keeps the table's sr-only labels (`position: absolute`)
          inside the page's scroll area: without it their containing block
          sits outside, and on a phone the now-line's label, at the table's
          foot, stretched the root and scrolled the whole screen (#2504). */}
      <table
        data-briefing-table=""
        className="relative w-full border-collapse"
      >
        <thead>
          <tr>
            <th
              scope="col"
              className="w-px whitespace-nowrap border-b border-lumen-border pb-1 pr-2 text-left align-bottom text-xs font-bold text-lumen-text-secondary"
            >
              {labels.timeColumn}
            </th>
            {showEvents && (
              <ColumnHead
                icon={<CalendarDays size={13} aria-hidden="true" />}
                label={labels.eventsColumn}
                addLabel={labels.addEvent}
                onAdd={() => onAddItem("event")}
              />
            )}
            {showTodos && (
              <ColumnHead
                icon={<CheckSquare size={13} aria-hidden="true" />}
                label={labels.todosColumn}
                addLabel={labels.addTodo}
                onAdd={() => onAddItem("task")}
              />
            )}
          </tr>
        </thead>
        <tbody>
          {rows.flatMap((row, index) => {
            const tr = (
              <tr
                key={row.time === "" ? "untimed" : row.time}
                data-briefing-row={row.time === "" ? "untimed" : row.time}
                className="border-b border-lumen-border last:border-b-0"
              >
                {/* Below `md` the time copies the first item's head box
                    (#2502): the same top padding as its `li`, then a 44px box
                    with the label centred, so the time and the title share a
                    middle whatever the root font step. The phone shows one
                    column, hence one padding: the event `li` is `py-1`, the
                    todo `li` `py-0.5`. Desktop keeps its `py-2` and an inline
                    label, untouched. */}
                <th
                  scope="row"
                  className={`w-px whitespace-nowrap py-2 pr-2 text-left align-top text-xs font-bold tabular-nums max-md:pb-0 ${
                    showEvents ? "max-md:pt-1" : "max-md:pt-0.5"
                  } ${
                    row.time === ""
                      ? "text-lumen-text-secondary"
                      : "text-lumen-briefing-shu"
                  }`}
                >
                  <span
                    data-briefing-row-time=""
                    className="max-md:flex max-md:min-h-11 max-md:items-center"
                  >
                    {row.time === "" ? labels.untimed : row.time}
                  </span>
                </th>
                {showEvents && (
                  <td className="pl-2 align-top">
                    {row.events.length > 0 && (
                      <ul>
                        {row.events.map((item) => (
                          <EventCell
                            key={item.id}
                            item={item}
                            phase={
                              nowMinutes === undefined
                                ? "upcoming"
                                : eventPhase(
                                    item.startTime,
                                    item.endTime,
                                    nowMinutes,
                                  )
                            }
                            labels={labels}
                            onOpenItem={onOpenItem}
                          />
                        ))}
                      </ul>
                    )}
                  </td>
                )}
                {showTodos && (
                  <td className="pl-2 align-top">
                    {row.todos.length > 0 && (
                      <ul>
                        {row.todos.map((todo) => (
                          <TodoCell
                            key={todo.id}
                            todo={todo}
                            labels={labels}
                            onToggleTodo={onToggleTodo}
                            onOpenItem={onOpenItem}
                          />
                        ))}
                      </ul>
                    )}
                  </td>
                )}
              </tr>
            );
            return index === nowIndex && nowRow !== null ? [nowRow, tr] : [tr];
          })}
          {nowIndex === rows.length && nowRow}
        </tbody>
      </table>
      {empty && (
        <p className="pt-3 text-sm text-lumen-text-secondary">
          {showEvents ? labels.noSchedule : labels.noTodos}
        </p>
      )}
    </section>
  );
}

type StepDirection = "next" | "prev";

/**
 * The nearest ancestor that scrolls vertically — the section's PageContainer,
 * which sits outside this view, so no ref reaches it (#2989).
 */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/**
 * The progress band under the date line (#2989): one segment per step, each
 * a button that jumps to its step.
 *
 * A segment is either full or empty — the current step and every step before
 * it are full, the rest empty. The user asked for this after a prototype band
 * that filled to the reading position showed a half-full bar, which read as
 * "half of something" rather than "step 2 of 4".
 *
 * The step names wrap at phrase boundaries (`word-break: auto-phrase`) instead
 * of being cut or ellipsised: four names share a 343px phone row, so「今日の
 * スケジュール」needs two lines, and the user saw it break mid-word. Browsers
 * without auto-phrase (Safari) fall back to ordinary wrapping; `line-break:
 * strict` at least keeps small kana off the start of a line there.
 */
function StepBand({
  steps,
  current,
  label,
  onSelect,
}: {
  steps: readonly { id: BriefingStepId; name: string }[];
  current: number;
  label: string;
  onSelect: (id: BriefingStepId) => void;
}) {
  return (
    <nav
      aria-label={label}
      data-briefing-steps=""
      className="flex gap-1.5 pb-1 pt-3.5"
    >
      {steps.map((step, index) => (
        <button
          key={step.id}
          type="button"
          aria-current={index === current ? "step" : undefined}
          onClick={() => onSelect(step.id)}
          className={`flex min-w-0 flex-1 flex-col gap-1.5 rounded-lumen-sm py-1 text-left ${FOCUS_RING_TIGHT} max-md:min-h-11`}
        >
          <span
            aria-hidden="true"
            className="block h-[3px] overflow-hidden rounded-full bg-lumen-border"
          >
            <span
              data-briefing-step-fill={index <= current ? "full" : "empty"}
              className={`block h-full bg-lumen-briefing-shu transition-[width] duration-(--duration-lumen-slow) ease-lumen-out ${
                index <= current ? "w-full" : "w-0"
              }`}
            />
          </span>
          <span
            className={`whitespace-normal text-xs leading-[1.35] [line-break:strict] [word-break:auto-phrase] md:tracking-[0.05em] ${
              index === current
                ? "font-bold text-lumen-text"
                : "font-medium text-lumen-text-tertiary"
            }`}
          >
            {step.name}
          </span>
        </button>
      ))}
    </nav>
  );
}

/** The filled look the next and finish buttons share (#2989). */
const STEP_FORWARD_BTN = `inline-flex min-h-12 min-w-0 items-center gap-3 rounded-lumen-md bg-lumen-accent py-2 pl-[1.125rem] pr-4 text-left text-lumen-on-accent shadow-lumen-sm transition-colors hover:bg-lumen-accent-hover ${FOCUS_RING_ON_ACCENT}`;

export function BriefingView({
  loading,
  data,
  labels,
  focusText,
  goalsSlot,
  onToggleTodo,
  onOpenItem,
  onAddItem,
  nowMinutes,
  narrow = false,
  steps,
}: BriefingViewProps): React.JSX.Element {
  // The step reading's state (#2989). Held above the loading branch so a
  // skeleton in between (a refetch) does not send the reader back to the top.
  // `dir` is the way the reader last moved — it picks the side the body
  // slides in from; null is the paper as it opened, which does not slide.
  const [step, setStep] = useState<{
    id: BriefingStepId;
    dir: StepDirection | null;
  }>({ id: "focus", dir: null });
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Set by back / next only: the button pressed is gone once the step
  // changes (the row remounts to replay its rise), so focus moves to the new
  // step's body rather than falling to <body>. The band's buttons survive a
  // change, so a press there keeps its focus.
  const focusBodyNext = useRef(false);
  useEffect(() => {
    if (!focusBodyNext.current) return;
    focusBodyNext.current = false;
    bodyRef.current?.focus({ preventScroll: true });
  }, [step]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl py-8">
        <SkeletonList rows={8} rowHeight={44} gap={12} />
      </div>
    );
  }

  const { briefing } = data;
  const hasAiComment = briefing !== null && briefing.paragraphs.length > 0;

  const stepList: { id: BriefingStepId; name: string }[] =
    steps === undefined
      ? []
      : [
          { id: "focus", name: labels.focusLabel },
          ...(hasAiComment
            ? [{ id: "ai" as const, name: labels.aiTitle }]
            : []),
          // The goals step exists once the host has a block to put in it: the
          // slot is null while the goals read is pending and when it failed.
          ...(goalsSlot !== null && goalsSlot !== undefined
            ? [{ id: "goals" as const, name: steps.labels.goalsTitle }]
            : []),
          { id: "schedule", name: labels.scheduleTitle },
        ];
  let currentIndex = stepList.findIndex((s) => s.id === step.id);
  if (steps !== undefined && currentIndex === -1) {
    // The step on screen left the list (the goals read failed on a refetch,
    // the AI comment was cleared): start over from the first, like the
    // prototype does. A render-phase adjustment, so no frame shows nothing.
    currentIndex = 0;
    setStep({ id: "focus", dir: null });
  }

  const goTo = (id: BriefingStepId, moveFocus: boolean) => {
    const target = stepList.findIndex((s) => s.id === id);
    if (target === -1 || target === currentIndex) return;
    // Back to the top of the paper, as the prototype does: a step read from
    // its first line, not from wherever the previous one was scrolled to.
    const scroller =
      rootRef.current === null ? null : scrollParentOf(rootRef.current);
    if (scroller !== null) scroller.scrollTop = 0;
    focusBodyNext.current = moveFocus;
    setStep({ id, dir: target > currentIndex ? "next" : "prev" });
  };

  const focusBlock = (
    <section className="border-b border-lumen-border px-2 py-6 text-center">
      <p className="mb-2 text-xs font-bold tracking-[0.3em] text-lumen-briefing-shu">
        {labels.focusLabel}
      </p>
      {focusText !== null ? (
        focusText.split("\n").map((line, i) => (
          <p
            key={i}
            className="font-serif text-xl font-semibold leading-relaxed text-lumen-text"
          >
            {line}
          </p>
        ))
      ) : (
        /* `items-start` and not `items-center` (#1826). The sentence wraps
           to three lines at 390px, and a centred icon floated beside the
           SECOND one — it read as a bullet on the middle of the sentence
           rather than as the mark in front of it. Starting the cross axis
           puts it beside the first line at every width; `mt-0.5` is the 2px
           that lines the 16px glyph up with the cap height of 20px text
           instead of with its ascender. */
        <p className="flex items-start justify-center gap-2 text-sm text-lumen-text-secondary">
          <Sunrise size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          {labels.noFocus}
        </p>
      )}
    </section>
  );

  const aiBlock = hasAiComment && (
    <section className="border-b border-lumen-border py-5">
      {/*
       * Attribution badge (#1210). The wording is untouched — `aiSource`
       * has said "Claude ・ from the Briefing section" since the block
       * shipped — but it said it in the same small grey type every other
       * section's hint uses, so the one paragraph on this page that was
       * not written by the user read exactly like the ones that were. The
       * icon and the bordered pill are the whole change: the same words,
       * given a shape that separates them from an annotation.
       */}
      <BlockHead
        title={labels.aiTitle}
        hint={
          <span
            /* Colour and size come from BlockHead's own hint span, which
               already wears BRIEFING_HINT_CLASS — this adds only shape. */
            className="inline-flex items-center gap-1 rounded-full border border-lumen-briefing-kohaku px-2 py-0.5"
          >
            <Sparkles size={11} aria-hidden="true" />
            {labels.aiSource}
          </span>
        }
      />
      <div className="rounded-lumen-md border-l-2 border-lumen-briefing-kohaku bg-lumen-briefing-kohaku-subtle px-4 py-3">
        {briefing.paragraphs.map((text, i) => (
          <p
            key={i}
            className="text-sm leading-relaxed text-lumen-text [&+&]:mt-2"
          >
            {text}
          </p>
        ))}
      </div>
    </section>
  );

  /* Today's schedule — a time table of events and todos (#2223), rebuilt
     from the one merged list of #939. In the step reading its column
     switch and all-day fold start over on each visit, since the step's body
     remounts to replay its slide. */
  const scheduleBlock = (
    <ScheduleTable
      data={data}
      labels={labels}
      narrow={narrow}
      nowMinutes={nowMinutes}
      onToggleTodo={onToggleTodo}
      onOpenItem={onOpenItem}
      onAddItem={onAddItem}
    />
  );

  return (
    <div ref={rootRef} className="mx-auto w-full max-w-2xl pb-16">
      {/* The narrow 朝刊/夕刊 band used to open the paper from inside it
          (#318 / #879). It sits in the shell header now, like every other
          section's, so it stays on screen while the paper scrolls (#2223). */}

      {/* ── Masthead — the title and the focus line below deliberately keep
          the newspaper serif (#269) regardless of the Settings font; body
          copy follows the global preference (#556).

          `break-keep` because the nameplate reads 「LIFE EDITOR 朝刊」and CJK
          text may wrap between ANY two characters by default. At 390px the
          line ran out one glyph early and the paper printed 「LIFE EDITOR 夕」
          over 「刊」— a two-character word cut in half (#1513). keep-all
          removes those inter-character break points, leaving the space before
          the paper's name as the only one, so a narrow screen gets
          「LIFE EDITOR」over 「朝刊」and a wide screen is untouched. The
          English nameplate ("LIFE EDITOR BRIEFING") already broke at spaces
          only, so en sees no change. ────────────────────────────── */}
      <header className="border-b-4 border-double border-lumen-border-strong pb-4 pt-6 text-center">
        <h2 className="break-keep font-serif text-2xl font-semibold tracking-[0.3em] text-lumen-text">
          {labels.masthead}
        </h2>
        <p className="mt-2 text-xs tracking-[0.2em] text-lumen-text-secondary">
          {data.dateLine}
        </p>
      </header>

      {steps === undefined ? (
        <>
          {/* ── ゆうべの自分から — written last evening on the 夕刊 (#1048;
              renamed from「今日のフォーカス」in #2106, same note) ── */}
          {focusBlock}

          {/* ── AI comment (rest of the briefing section) ────────────── */}
          {aiBlock}

          {/* ── Goals: the period-end review, then this week's goals
              (#2106). Host-built — see `goalsSlot`. ─────────────────── */}
          {goalsSlot}

          {scheduleBlock}
        </>
      ) : (
        <SteppedBody
          steps={steps}
          stepList={stepList}
          currentIndex={currentIndex}
          dir={step.dir}
          bodyRef={bodyRef}
          onGo={goTo}
        >
          {
            {
              focus: focusBlock,
              ai: aiBlock,
              goals: goalsSlot,
              schedule: scheduleBlock,
            }[stepList[currentIndex].id]
          }
        </SteppedBody>
      )}
    </div>
  );
}

/**
 * The step reading's band, body and buttons (#2989). Only the current step's
 * block is mounted.
 *
 * The body and the button row are keyed by the step, so each change remounts
 * them and replays their motion: the body slides in from the side the reader
 * is heading to, and the row rises a beat later, carrying the eye down to the
 * next press. The first step as the paper opens does not slide — the section
 * already rises as a whole (`.lumen-section-in`).
 *
 * 「次へ（2 / 4）」counts the step the button leads TO, not the one on
 * screen: the button names where it goes, with that step's name under it.
 */
function SteppedBody({
  steps,
  stepList,
  currentIndex,
  dir,
  bodyRef,
  onGo,
  children,
}: {
  steps: BriefingSteps;
  stepList: readonly { id: BriefingStepId; name: string }[];
  currentIndex: number;
  dir: StepDirection | null;
  bodyRef: React.RefObject<HTMLDivElement | null>;
  onGo: (id: BriefingStepId, moveFocus: boolean) => void;
  children: ReactNode;
}) {
  const current = stepList[currentIndex];
  const next = stepList[currentIndex + 1] ?? null;
  const prev = currentIndex > 0 ? stepList[currentIndex - 1] : null;
  return (
    <>
      <StepBand
        steps={stepList}
        current={currentIndex}
        label={steps.labels.nav}
        onSelect={(id) => onGo(id, false)}
      />
      {/* A group named after its step, focusable from script only: back /
          next move the focus here so a screen reader announces the new step
          instead of losing its place with the pressed button. */}
      <div
        key={current.id}
        ref={bodyRef}
        role="group"
        aria-label={current.name}
        tabIndex={-1}
        data-briefing-step={current.id}
        className={`focus:outline-none ${
          dir === "next" ? "le-step-next" : dir === "prev" ? "le-step-prev" : ""
        }`}
      >
        {children}
      </div>
      <div
        key={`controls-${current.id}`}
        data-briefing-step-controls=""
        className="le-step-late flex items-center justify-between gap-3 pt-5"
      >
        {prev === null ? (
          /* Holds the left edge so the forward button stays on the right. */
          <span aria-hidden="true" />
        ) : (
          <button
            type="button"
            onClick={() => onGo(prev.id, true)}
            className={`inline-flex h-10 flex-shrink-0 items-center gap-1 rounded-lumen-md border border-lumen-border-strong bg-transparent px-3.5 text-sm font-medium text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text ${FOCUS_RING_TIGHT} max-md:min-h-11`}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            {steps.labels.back}
          </button>
        )}
        {next !== null ? (
          <button
            type="button"
            onClick={() => onGo(next.id, true)}
            className={STEP_FORWARD_BTN}
          >
            <span className="flex min-w-0 flex-col">
              <span className="text-xs font-medium opacity-85">
                {steps.labels.next(
                  `${currentIndex + 2} / ${stepList.length}`,
                )}
              </span>
              <span className="text-[0.9375rem] font-semibold">
                {next.name}
              </span>
            </span>
            <ArrowRight
              size={18}
              aria-hidden="true"
              className="le-step-nudge shrink-0"
            />
          </button>
        ) : (
          <button
            type="button"
            onClick={steps.onFinish}
            className={STEP_FORWARD_BTN}
          >
            <span className="min-w-0 text-[0.9375rem] font-semibold">
              {steps.labels.finish}
            </span>
            <CalendarClock size={18} aria-hidden="true" className="shrink-0" />
          </button>
        )}
      </div>
    </>
  );
}
