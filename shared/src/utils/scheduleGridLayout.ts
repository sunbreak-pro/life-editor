/*
 * Pure layout + date math for the Schedule week/day time grid (W8).
 *
 * No React, no DataService, no i18n. All date arithmetic constructs LOCAL
 * dates from explicit (y, m, d) parts — it NEVER does `new Date("YYYY-MM-DD")`
 * (which parses as UTC midnight and drifts a day in negative timezones). The
 * schedule_items model is a local `date` (YYYY-MM-DD) + `HH:MM` start/end, so
 * keeping everything in local-part space is the whole point (CalendarView's
 * "no UTC" lesson, Issue 011/017 neighbourhood).
 *
 * Precondition: each item is a SINGLE-DAY span (startTime < endTime). Items
 * bucket by their one `date`, so an overnight/inverted item (endTime <=
 * startTime) is NOT split across day columns — it is clamped to the end of its
 * start day (see effEnd below) rather than drawn as a misleading sliver.
 *
 * Unit-tested in shared/tests/scheduleGridLayout.test.ts.
 */

import { clamp } from "./clamp";

/** Minimal shape the layout needs — a structural subset of ScheduleItem. */
export interface GridLayoutItem {
  id: string;
  date: string; // YYYY-MM-DD (local)
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  isAllDay?: boolean;
}

/** Absolute placement of one timed item within a single day column. */
export interface PositionedItem {
  id: string;
  /** Top offset as a percentage (0–100) of the visible [start,end] window. */
  topPct: number;
  /** Height as a percentage (>0) of the visible window. */
  heightPct: number;
  /**
   * How many steps this item is pushed right (#2221): 0 for an item nothing
   * was already running under, one more than the deepest item still running
   * when it starts, capped at {@link MAX_STACK_DEPTH}.
   */
  depth: number;
  /** Left offset as a percentage of the day column (`depth * 14`). */
  offsetPct: number;
  /** Width as a percentage of the day column (`100 - offsetPct`). */
  widthPct: number;
  /**
   * Paint order within this item's overlap cluster, 0 = bottom. A later start
   * sits on top of an earlier one, so the earlier item's left strip — the part
   * the offset leaves uncovered — stays visible and pressable.
   */
  stackOrder: number;
}

/** How far each overlap step pushes a block right, in % of the column (#2221). */
export const STACK_OFFSET_PCT = 14;

/**
 * The deepest step a block is pushed to (#2221). 4 × 14 = 56%, so however many
 * items overlap, none is narrower than 44% of the column.
 */
export const MAX_STACK_DEPTH = 4;

/** [startHour, endHour] visible window, each 0–24, start < end. */
export type HourRange = readonly [number, number];

// Zero/negative-length items still render this many minutes tall so a click
// target exists (mirrors the frontend grid's MIN_ITEM_HEIGHT intent).
const MIN_ITEM_MINUTES = 20;

export function minutesFromMidnight(hhmm: string): number {
  const parts = hhmm.split(":");
  const hours = Number(parts[0]);
  const mins = Number(parts[1]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins)) return 0;
  return hours * 60 + mins;
}

// ── Agenda row height (#691, moved here by #1642 W11) ────────────────────
//
// The day agenda draws the same fact the week grid does — how long something
// runs, as a height — and had its own copy of the arithmetic. One pixel scale
// per surface is how the two came to disagree about what "an hour tall" means.
// The numbers differ from the grid's on purpose (an agenda row has a floor and
// a ceiling; a grid block is proportional over a fixed window), which is the
// reason they are named here rather than folded into `minutesToPx`.

/** Pixels a minute of duration adds to an agenda row. */
export const AGENDA_PX_PER_MINUTE = 0.4;
/** A row is never shorter than this — below it there is no tap target. */
export const AGENDA_MIN_ROW_PX = 42;
/** …and never taller. A whole afternoon block would otherwise push everything
 *  after it off the screen, so the scale is honest up to 3 hours and flat
 *  beyond it. */
export const AGENDA_MAX_ROW_PX = 84;

/** Height an agenda row claims for `minutes` of duration. */
export function agendaRowHeightPx(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return AGENDA_MIN_ROW_PX;
  return Math.min(
    AGENDA_MAX_ROW_PX,
    Math.max(AGENDA_MIN_ROW_PX, minutes * AGENDA_PX_PER_MINUTE),
  );
}

// `clamp` moved to `utils/clamp.ts` (#670 C3 PR 3) — it is plain arithmetic,
// not grid math. Imported (this module uses it 4 times) AND re-exported, so
// the existing schedule call sites and tests keep importing it from here.
// A bare `export { clamp } from "./clamp"` would NOT create a local binding.
export { clamp };

// ── px ↔ minute conversion + slot snapping (W8 interactive grid) ──────────
//
// The scrollable time body is `(endHour - startHour) * hourHeight` px tall and
// covers the [startHour, endHour] window. These pure helpers translate a pixel
// offset within that body to a minute-from-midnight value and back, and snap a
// minute value to a slot grid — the geometry the click-to-create and
// drag-to-move/resize handlers in WeekTimeGrid rely on. Keeping them here (no
// React) makes the snap maths unit-testable on its own (Step 1/5 of the W8
// salvage plan) and mirrors the old web WeekGrid's SLOT_HEIGHT logic, now
// generalised to the variable `hourHeight`/`hourRange` the primitive exposes.

/** Default slot granularity (minutes) for create/move/resize snapping. */
export const DEFAULT_SNAP_MINUTES = 30;

/**
 * Convert a vertical pixel offset within the time body to minutes-from-midnight.
 * `y` is measured from the top of the body (0 = `startHour:00`). The result is
 * clamped to the visible [startHour, endHour] window so a click on the very
 * bottom edge maps to `endHour` rather than overflowing.
 */
export function pxToMinutes(
  y: number,
  hourHeight: number,
  hourRange: HourRange = [0, 24],
): number {
  const [startHour, endHour] = hourRange;
  // Minutes per pixel. When hourHeight is unusable (<= 0) fall back to a
  // 1px-per-minute slope so a click still maps to a sane in-window minute
  // instead of saturating to the bottom edge.
  const minutesPerPx = hourHeight > 0 ? 60 / hourHeight : 1;
  const raw = startHour * 60 + y * minutesPerPx;
  return clamp(raw, startHour * 60, endHour * 60);
}

/**
 * Convert minutes-from-midnight to a vertical pixel offset within the time
 * body (inverse of `pxToMinutes`, before clamping).
 */
export function minutesToPx(
  minutes: number,
  hourHeight: number,
  hourRange: HourRange = [0, 24],
): number {
  const [startHour] = hourRange;
  return ((minutes - startHour * 60) / 60) * hourHeight;
}

/** Snap a minute value to the nearest `slot`-minute boundary (slot > 0). */
export function snapMinutes(
  minutes: number,
  slot: number = DEFAULT_SNAP_MINUTES,
): number {
  const safeSlot = slot > 0 ? slot : DEFAULT_SNAP_MINUTES;
  return Math.round(minutes / safeSlot) * safeSlot;
}

/** Format minutes-from-midnight as a zero-padded `HH:MM` (00:00–24:00). */
export function minutesToTime(minutes: number): string {
  const clamped = clamp(Math.round(minutes), 0, 24 * 60);
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Pointer travel (px) below which a drag still counts as a click. */
export const DRAG_THRESHOLD_PX = 4;

/*
 * Where the week body has to scroll for a block to be on screen (#1830).
 *
 * "Show the next one" moved the week and left the scroll where it was, so an
 * 08:00 occurrence sat above the top of a body scrolled to the afternoon and
 * nothing appeared to happen. Moving the scroll unconditionally is the other
 * half of that fault: every ordinary selection would yank the grid under a
 * user who could already see what they clicked.
 *
 * So: null when the target is comfortably inside the visible band, and
 * otherwise the same "one hour of context above it" the mount scroll uses.
 * A viewport of zero is a body that has not been laid out (jsdom has no
 * layout at all) — unmeasurable, so it counts as "not showing it", and the
 * answer is the scroll rather than a silent no-op.
 */
export function revealScrollTop(args: {
  /** The block's top, in px from the 00:00 line. */
  targetPx: number;
  /** The body's current scrollTop. */
  scrollTop: number;
  /** The body's visible height (clientHeight), or 0 when unmeasurable. */
  viewportPx: number;
  hourHeight: number;
}): number | null {
  const { targetPx, scrollTop, viewportPx, hourHeight } = args;
  if (viewportPx > 0) {
    // The bottom edge is pulled in by an hour so a block that only just fits
    // is still brought up with its context rather than left on the rail.
    const bottom = scrollTop + Math.max(viewportPx - hourHeight, 0);
    if (targetPx >= scrollTop && targetPx <= bottom) return null;
  }
  return Math.max(0, targetPx - hourHeight);
}

/*
 * How many lines a week block may give its title (#1835).
 *
 * The block was one truncated line whatever its height, so a two-hour event
 * (96px) printed "Lorem ipsum do…" over 78px of empty fill while the title it
 * cut was 121px long. Wrapping it unconditionally is the other half of the
 * same fault: a 30-minute block has room for one line and the time under it,
 * and a second line there would push the time out of a box that clips.
 *
 * So the count comes from the block's own height. The two figures below are
 * ESTIMATES — the type is rem-based and follows the Settings font-size step,
 * and jsdom has no layout to measure with — which is safe in one direction:
 * the block already clips, so guessing a line too many costs a cut line and
 * guessing one too few costs an ellipsis. Three is the ceiling; past that a
 * block is holding a paragraph and the detail panel is the place to read it.
 */
const TITLE_LINE_PX = 16;
/** The time line under the title, plus the block's own vertical padding. */
const TITLE_CHROME_PX = 20;
export const MAX_BLOCK_TITLE_LINES = 3;

/** Lines the title may use inside a block `heightPx` tall (at least one). */
export function blockTitleLines(heightPx: number): number {
  const room = Math.floor((heightPx - TITLE_CHROME_PX) / TITLE_LINE_PX);
  return Math.min(MAX_BLOCK_TITLE_LINES, Math.max(1, room));
}

/*
 * How a week block fits its title into its WIDTH as well as its height (#2478).
 *
 * `blockTitleLines` only looks at the height, so a tall block in a narrow
 * column (Desktop 1280px with the right sidebar open leaves a day about 50px)
 * wrapped its title a character or two per line: "仕 / 事". Below a width
 * where three full-width characters fit on a line, wrapping stops helping and
 * the title goes back to one truncated line, which ends in an ellipsis instead.
 *
 * The provenance glyph (the routine's Repeat, the todo's CheckSquare) gives
 * way first, because it takes the width the title needs and the block keeps
 * other cues: the routine's left band and the todo's face colour.
 *
 * The figures follow the real type. Every length in the block is rem-based
 * and the Settings font-size step moves the root from 12px to 25px, so a
 * fixed px guess is wrong at most steps: a 12px character judged at the 18px
 * root (text-xs = 14.625px) let a 54px block "fit" three characters it could
 * only hold two of, and the title still broke two characters a line. The grid
 * therefore measures one title character and the root size and passes them in
 * as `metrics`; until it has (jsdom, the first paint) the defaults below stand.
 * `widthPx` null means the width is not known, and the block keeps the
 * height-only behaviour of #1835.
 */
/** The title needs at least this many characters on a line to wrap. */
const MIN_TITLE_CHARS_PER_LINE = 3;
/** The block's left and right padding (px-1 each), in rem. */
const BLOCK_PADDING_REM = 0.5;
/** What the routine's band adds to the left padding (pl-1.5 over px-1). */
const BAND_EXTRA_PADDING_REM = 0.125;
/** The event face's 1px border on each side. */
const BLOCK_BORDER_PX = 2;
/** The glyph (size-3) and the gap after it (gap-1), in rem. */
const TITLE_GLYPH_REM = 1;
/** Sub-pixel rounding of the column and the text, kept on the safe side. */
const TITLE_SLACK_PX = 1;

/** The measured type a block title is judged with. */
export interface BlockTitleMetrics {
  /** The px width of one full-width character in the title's font. */
  charPx: number;
  /** The root font size (1rem) in px. */
  remPx: number;
}

/** text-xs (0.8125rem in tokens.css) at the default 16px root. */
export const DEFAULT_BLOCK_TITLE_METRICS: BlockTitleMetrics = {
  charPx: 13,
  remPx: 16,
};

/** What the block draws beside its title, which takes from the title's width. */
export interface BlockTitleChrome {
  /** The variant draws a provenance glyph (routine, todo). */
  glyph: boolean;
  /** The routine's left band, which widens the left padding. */
  band: boolean;
  /** The event face's border (a tag-coloured face has none). */
  border: boolean;
}

export interface BlockTitleFit {
  /** Lines the title may use (1 = a single truncated line). */
  lines: number;
  /** Whether the provenance glyph is drawn before the title. */
  showGlyph: boolean;
}

/**
 * Lines and glyph for a block `heightPx` tall and `widthPx` wide (the block's
 * own box, the 1px gaps beside it already taken off).
 */
export function blockTitleFit(
  heightPx: number,
  widthPx: number | null,
  chrome: BlockTitleChrome,
  metrics: BlockTitleMetrics = DEFAULT_BLOCK_TITLE_METRICS,
): BlockTitleFit {
  const byHeight = blockTitleLines(heightPx);
  if (widthPx == null) return { lines: byHeight, showGlyph: chrome.glyph };
  const { charPx, remPx } = metrics;
  const paddingPx =
    (BLOCK_PADDING_REM + (chrome.band ? BAND_EXTRA_PADDING_REM : 0)) * remPx;
  const textRoom =
    widthPx -
    paddingPx -
    (chrome.border ? BLOCK_BORDER_PX : 0) -
    TITLE_SLACK_PX;
  const minLinePx = charPx * MIN_TITLE_CHARS_PER_LINE;
  const glyphPx = TITLE_GLYPH_REM * remPx;
  const showGlyph = chrome.glyph && textRoom - glyphPx >= minLinePx;
  const titleRoom = showGlyph ? textRoom - glyphPx : textRoom;
  return {
    lines: titleRoom >= minLinePx ? byHeight : 1,
    showGlyph,
  };
}

/**
 * What the grid knew when the pointer went down. Everything here is captured
 * once at drag start — the geometry that can only be read from the DOM
 * (`colWidth`) included.
 */
export interface DragOrigin {
  /** "move" = whole block, "resize" = bottom edge, "place" = all-day chip
   *  dropped into the time body (#298 — no time origin of its own), "shift" =
   *  a whole-day chip of a several-day event, which moves by days only. */
  mode: "move" | "resize" | "place" | "shift";
  /**
   * The block is the first or the last day of an event of several days
   * (#3181), and this is the one end of the event it shows. Its other edge is
   * only midnight, so a "move" slides this end and the host carries the rest.
   */
  edge?: "start" | "end";
  startX: number;
  startY: number;
  /**
   * Width of one day column in px; 0 disables the horizontal day remap.
   *
   * #1831: "place" reads this too. Its chip is grabbed in the all-day lane,
   * whose cells share the time body's column template, so one column of
   * travel is one day on both.
   */
  colWidth: number;
  /** Index of the dragged item's day within `dayKeys`. */
  origDayIdx: number;
  origStartMin: number;
  durationMin: number;
  /** Whether the threshold was already crossed earlier in this same drag. */
  moved: boolean;
}

/**
 * The measurements the resolver needs from the live DOM. The caller reads them
 * (getBoundingClientRect) and passes numbers, which is what keeps the decision
 * itself testable: jsdom has no layout, so every rect it could read is zero.
 */
export interface DragGeometry {
  /** Date keys of the rendered columns, left to right. */
  dayKeys: string[];
  hourHeight: number;
  hourRange: HourRange;
  snapStep: number;
  /** Viewport Y of the all-day lane's bottom edge; null when there is no lane. */
  allDayLaneBottom: number | null;
  /** Viewport Y of the time grid's 00:00 line; null when it is not mounted. */
  timeGridTop: number | null;
  /** The host accepts a drop back onto the all-day lane ("move" only). */
  canDropAllDay: boolean;
}

/** Where the drag currently says the item belongs. */
export interface DragResolution {
  dateISO: string;
  startMin: number;
  endMin: number;
  /** Released here, the item becomes (or stays) all-day. */
  allDay: boolean;
  /** What the optimistic preview should claim about all-day-ness; undefined
   *  leaves the item's own value alone. */
  previewIsAllDay: boolean | undefined;
  /** How far an event of several days has moved, as a whole. */
  shift?: { days: number; minutes: number };
}

/**
 * Pointer position + captured geometry → the item's new placement (#673 / C6).
 *
 * Lifted out of WeekTimeGrid's pointermove listener, which is where every
 * schedule drag bug so far has come from (#562's inverted 00:00 full-day bands,
 * #563's lane boundary) and which no test could reach: it needs a live pointer
 * sequence over an element tree with real rects, and jsdom has neither.
 *
 * Returns null while the pointer is still inside the click threshold — the
 * caller keeps treating the gesture as a click until this says otherwise.
 */
export function resolveDrag(
  drag: DragOrigin,
  pointer: { x: number; y: number },
  geo: DragGeometry,
): DragResolution | null {
  const dx = pointer.x - drag.startX;
  const dy = pointer.y - drag.startY;
  if (!drag.moved && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD_PX) {
    return null;
  }
  const [startHour, endHour] = geo.hourRange;
  const deltaMin = (dy / geo.hourHeight) * 60;
  const remapDay = (): number => {
    if (!(drag.colWidth > 0 && geo.dayKeys.length > 1)) return drag.origDayIdx;
    const offset = Math.round(dx / drag.colWidth);
    return Math.min(
      geo.dayKeys.length - 1,
      Math.max(0, drag.origDayIdx + offset),
    );
  };
  const dateOf = (idx: number): string =>
    geo.dayKeys[idx] ?? geo.dayKeys[drag.origDayIdx];

  if (drag.mode === "shift") {
    const idx = remapDay();
    return {
      dateISO: dateOf(idx),
      startMin: drag.origStartMin,
      endMin: drag.origStartMin + drag.durationMin,
      allDay: false,
      previewIsAllDay: undefined,
      shift: { days: idx - drag.origDayIdx, minutes: 0 },
    };
  }

  // All-day zone (#562): the pointer left the time body upward, i.e. it is over
  // the all-day lane (or the header just above it). A "move" becomes a
  // drop-to-all-day when the host opted in; a "place" reverts — the chip is
  // still all-day, so releasing here must write nothing. Without this branch
  // the lane's y used to be clamped into a time, which is how the 00:00
  // inverted full-day bands were minted.
  const overAllDayLane =
    (drag.mode === "place" || (drag.mode === "move" && geo.canDropAllDay)) &&
    geo.allDayLaneBottom != null &&
    pointer.y < geo.allDayLaneBottom;
  if (overAllDayLane) {
    return {
      dateISO: dateOf(drag.mode === "move" ? remapDay() : drag.origDayIdx),
      startMin: 0,
      endMin: 0,
      allDay: true,
      previewIsAllDay: true,
    };
  }

  if (drag.mode === "move" && drag.edge) {
    const idx = remapDay();
    const origEndMin = drag.origStartMin + drag.durationMin;
    const origin = drag.edge === "start" ? drag.origStartMin : origEndMin;
    // The end stays on the day it was grabbed on, with a slot of the block
    // left to hold. An end already past that line may stay where it is, or a
    // plain sideways drag would pull it back.
    const min = startHour * 60 + (drag.edge === "end" ? geo.snapStep : 0);
    const max = endHour * 60 - (drag.edge === "start" ? geo.snapStep : 0);
    // The TRAVEL is what snaps, not the end itself: 07:10 dragged to another
    // day is still 07:10.
    const moved = clamp(
      origin + snapMinutes(deltaMin, geo.snapStep),
      Math.min(min, origin),
      Math.max(max, origin),
    );
    return {
      dateISO: dateOf(idx),
      startMin: drag.edge === "start" ? moved : drag.origStartMin,
      endMin: drag.edge === "end" ? moved : origEndMin,
      allDay: false,
      previewIsAllDay: undefined,
      shift: { days: idx - drag.origDayIdx, minutes: moved - origin },
    };
  }

  let dayIdx = drag.origDayIdx;
  let startMin = drag.origStartMin;
  let endMin: number;
  if (drag.mode === "place") {
    /*
     * Absolute drop: map the pointer's Y over the scroll body to a start time
     * (same mapping as empty-slot create), and the block is kept fully
     * in-window. The time grid scrolls WITH the content, so its rect top
     * already is the 00:00 line — no scrollTop term (#563).
     *
     * #1831: the day follows the pointer as well. It used to stay the chip's
     * own, which made a chip dropped on Wednesday's 15:00 land on its own day
     * at 15:00 — the gesture crossed a column the grid then ignored, so the
     * result contradicted where the user let go. Nothing stopped the drop
     * going wide, and a timed block dragged the same distance moves its day,
     * so the two gestures now agree.
     */
    const mins =
      geo.timeGridTop != null
        ? pxToMinutes(
            pointer.y - geo.timeGridTop,
            geo.hourHeight,
            geo.hourRange,
          )
        : drag.origStartMin;
    startMin = Math.min(
      Math.max(snapMinutes(mins, geo.snapStep), startHour * 60),
      endHour * 60 - drag.durationMin,
    );
    endMin = startMin + drag.durationMin;
    dayIdx = remapDay();
  } else if (drag.mode === "move") {
    // Clamp inside the visible window (#562): an unclamped overshoot past
    // either edge used to snap to a negative / >24:00 start, and minutesToTime
    // then flattened both ends onto the same minute — the inverted span the
    // grid draws as an uneditable full-day band.
    startMin = clamp(
      snapMinutes(drag.origStartMin + deltaMin, geo.snapStep),
      startHour * 60,
      Math.max(startHour * 60, endHour * 60 - drag.durationMin),
    );
    endMin = startMin + drag.durationMin;
    dayIdx = remapDay();
  } else {
    endMin = Math.max(
      snapMinutes(
        drag.origStartMin + drag.durationMin + deltaMin,
        geo.snapStep,
      ),
      drag.origStartMin + geo.snapStep,
    );
  }
  return {
    dateISO: dateOf(dayIdx),
    startMin,
    endMin,
    allDay: false,
    // "place" flips the previewed chip to timed so it leaves the all-day lane.
    previewIsAllDay: drag.mode === "place" ? false : undefined,
  };
}

/**
 * Lay out the TIMED items of a single day (all-day items are filtered out —
 * callers render those in a separate lane). Returns positions in the SAME
 * order as the input array.
 *
 * Overlapping items are stacked, not split into columns (#2221). Equal columns
 * made every block in an overlap cluster narrow, even a block that touched only
 * one other, and three overlaps left a title a few characters wide. Now the
 * earliest item takes the full width, and an item that starts while others are
 * still running is pushed {@link STACK_OFFSET_PCT}% right of the deepest of
 * them and painted above it. The push stops at {@link MAX_STACK_DEPTH} steps.
 *
 * "Deepest still running", not "how many are running": an item that ran under
 * one which has since ended would otherwise land on the same offset as the
 * block it covers and hide that block's strip completely.
 */
export function layoutDayItems(
  items: GridLayoutItem[],
  hourRange: HourRange = [0, 24],
): PositionedItem[] {
  const [startHour, endHour] = hourRange;
  const rangeStart = startHour * 60;
  const rangeEnd = endHour * 60;
  const span = Math.max(rangeEnd - rangeStart, 1);

  const timed = items
    .map((it, idx) => ({ it, idx }))
    .filter(({ it }) => !it.isAllDay)
    .map(({ it, idx }) => {
      const rawStart = minutesFromMidnight(it.startTime);
      const rawEnd = minutesFromMidnight(it.endTime);
      // Overnight / inverted times (end <= start) don't span columns; treat
      // them as running to the end of the visible window instead of folding
      // into a min-height sliver at the bottom of the start day.
      const effEnd = rawEnd <= rawStart ? rangeEnd : rawEnd;
      const start = clamp(rawStart, rangeStart, rangeEnd);
      const end = clamp(
        Math.max(effEnd, rawStart + MIN_ITEM_MINUTES),
        rangeStart,
        rangeEnd,
      );
      return { id: it.id, idx, start, end };
    });

  // Sweep order: earliest start first. On a tie the LONGER item goes first, so
  // it lies underneath and the shorter one on top stays readable in full.
  const order = timed
    .slice()
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const depthByItem = new Map<string, number>();
  const stackByItem = new Map<string, number>();

  let running: { end: number; depth: number }[] = [];
  let stack = 0;
  for (const g of order) {
    running = running.filter((r) => r.end > g.start);
    // Nothing running = a new overlap cluster, whose paint order restarts.
    if (running.length === 0) stack = 0;
    const depth =
      running.length === 0
        ? 0
        : Math.min(
            Math.max(...running.map((r) => r.depth)) + 1,
            MAX_STACK_DEPTH,
          );
    depthByItem.set(g.id, depth);
    stackByItem.set(g.id, stack++);
    running.push({ end: g.end, depth });
  }

  // Emit back in original input order (timed only).
  return order
    .slice()
    .sort((a, b) => a.idx - b.idx)
    .map((g) => {
      const depth = depthByItem.get(g.id) ?? 0;
      const offsetPct = depth * STACK_OFFSET_PCT;
      return {
        id: g.id,
        topPct: ((g.start - rangeStart) / span) * 100,
        heightPct: ((g.end - g.start) / span) * 100,
        depth,
        offsetPct,
        widthPct: 100 - offsetPct,
        stackOrder: stackByItem.get(g.id) ?? 0,
      };
    });
}

// ── Local date-key arithmetic (YYYY-MM-DD, no UTC) ────────────────────────

export function parseDateKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d };
}

/**
 * LOCAL `Date` for a `YYYY-MM-DD` key, optionally at a `HH:MM` wall time.
 *
 * Always build day-keyed dates through this — never `new Date(key)`, which
 * parses the key as UTC midnight and lands on the previous day in negative
 * timezones. Ten call sites across `shared/` and `web/` hand-wrote
 * `const [y, m, d] = key.split("-").map(Number); new Date(y, m - 1, d)`
 * (#670 C3 PR 3); the `m - 1` is the part that is easy to get wrong, so it
 * is spelled once here.
 */
export function dateFromKey(key: string, timeHHMM?: string): Date {
  const { y, m, d } = parseDateKey(key);
  if (timeHHMM === undefined) return new Date(y, m - 1, d);
  const [hh, mm] = timeHHMM.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm);
}

// Renamed from `formatDateKey` (C6): the old name collided with the 1-arg
// Date formatter in utils/dateKey.ts that the root barrel exports.
export function formatDateKeyFromParts(
  y: number,
  m: number,
  d: number,
): string {
  const mm = String(m).padStart(2, "0");
  const dd = String(d).padStart(2, "0");
  return `${y}-${mm}-${dd}`;
}

/** Day-of-week for a local date key: 0 (Sun) – 6 (Sat). */
export function dayOfWeek(key: string): number {
  const { y, m, d } = parseDateKey(key);
  return new Date(y, m - 1, d).getDay();
}

/** Add `delta` days to a local date key (handles month/year rollover). */
export function addDaysKey(key: string, delta: number): string {
  const { y, m, d } = parseDateKey(key);
  const dt = new Date(y, m - 1, d + delta);
  return formatDateKeyFromParts(
    dt.getFullYear(),
    dt.getMonth() + 1,
    dt.getDate(),
  );
}

/**
 * Calendar days from `from` to `to`; negative when `to` is the earlier one.
 * Counted in UTC, where every day is 24 hours: across a DST change two local
 * midnights are 23 or 25 hours apart.
 */
export function daysBetweenKeys(from: string, to: string): number {
  const utcDay = (key: string): number => {
    const { y, m, d } = parseDateKey(key);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utcDay(to) - utcDay(from)) / 86_400_000);
}

/**
 * Week start day: 0 = Sunday, 1 = Monday.
 *
 * The app runs on Sunday and nothing switches it (#1102) — the stored
 * week-start pref (#217) and its hook are gone. The type stays because the
 * grid math below still takes the day as a parameter.
 */
export type WeekStartsOn = 0 | 1;

/**
 * The one week start the whole app reads (#1102). Consumers pass this to the
 * grid math instead of resolving a preference.
 *
 * The math keeps its parameter rather than hardcoding 0 inside: the Monday case
 * is the only thing that exercises the step-back arithmetic, and that
 * arithmetic is exactly what drifted in #860 (the Work tab kept a private
 * Monday-only copy). A test that can only ask for Sunday cannot tell a correct
 * implementation from `return key`.
 */
export const WEEK_STARTS_ON: WeekStartsOn = 0;

/**
 * Snap a date key back to the first day of its week.
 * `weekStartsOn`: 0 = Sunday (default), 1 = Monday.
 */
export function startOfWeekKey(key: string, weekStartsOn: 0 | 1 = 0): string {
  const dow = dayOfWeek(key);
  const diff = (dow - weekStartsOn + 7) % 7;
  return addDaysKey(key, -diff);
}

/** The `days` consecutive date keys starting at `weekStartKey`. */
export function weekDayKeys(weekStartKey: string, days = 7): string[] {
  return Array.from({ length: days }, (_, i) => addDaysKey(weekStartKey, i));
}

// ── Month-grid date math (W8 month view) ─────────────────────────────────
//
// Same "no UTC" discipline as the week helpers: all arithmetic goes through
// `new Date(y, m-1, d)` (LOCAL parts) so a YYYY-MM-DD key never drifts a day
// in a negative timezone. The month grid backs MonthGrid (Desktop cells +
// Mobile dots).

/** Snap a date key to the first day of its month (YYYY-MM-01). */
export function startOfMonthKey(key: string): string {
  const { y, m } = parseDateKey(key);
  return formatDateKeyFromParts(y, m, 1);
}

/**
 * Add `delta` months to a date key, landing on the FIRST of the resulting
 * month (the day is dropped — the only use is month navigation, where a
 * clamped day would be ambiguous across 28–31-day months). Handles year
 * rollover via the local Date constructor's normalization.
 */
export function addMonthsKey(key: string, delta: number): string {
  const { y, m } = parseDateKey(key);
  const dt = new Date(y, m - 1 + delta, 1);
  return formatDateKeyFromParts(dt.getFullYear(), dt.getMonth() + 1, 1);
}

/**
 * Build the calendar grid for the month containing `key`: a 7-column × N-row
 * (N = 4–6) matrix of date keys, aligned so each row starts on `weekStartsOn`
 * (0 = Sunday default, 1 = Monday). The grid is padded with the trailing days
 * of the previous month and the leading days of the next month so every cell
 * is filled (callers dim the out-of-month cells). Rows are added until the
 * whole month is covered AND the last row completes its week.
 */
export function monthGridKeys(
  key: string,
  weekStartsOn: 0 | 1 = 0,
): string[][] {
  const first = startOfMonthKey(key);
  const { y, m } = parseDateKey(first);
  // Last day of this month = day 0 of the next month.
  const lastDay = new Date(y, m, 0).getDate();
  const gridStart = startOfWeekKey(first, weekStartsOn);
  // Days from gridStart to the last of the month, then round up to a full week.
  const lastKey = formatDateKeyFromParts(y, m, lastDay);
  let cursor = gridStart;
  const flat: string[] = [];
  // Emit at least until we pass the month's last day, then finish the week.
  do {
    flat.push(cursor);
    cursor = addDaysKey(cursor, 1);
  } while (cursor <= lastKey || flat.length % 7 !== 0);
  const rows: string[][] = [];
  for (let i = 0; i < flat.length; i += 7) rows.push(flat.slice(i, i + 7));
  return rows;
}
