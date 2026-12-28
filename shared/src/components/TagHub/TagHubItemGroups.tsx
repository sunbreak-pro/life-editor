import { useEffect, useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  TouchEvent as ReactTouchEvent,
} from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  MoreHorizontal,
  Repeat,
} from "lucide-react";
import { cn } from "../cn";
import { FOCUS_RING_TIGHT, ICON_TAP_NARROW } from "../styleTokens";
import {
  ITEM_ROLE_ICON,
  ITEM_ROLE_ICON_CLASS,
  type ItemRole,
} from "../items/itemRole";
import { SelectCheckbox } from "../SelectCheckbox";
import { TodoStatusCheckbox } from "../TodoStatusCheckbox";
import type { TodoStatus } from "../../types/todoTree";
import type { TagHubGroup, TagHubItem, TagHubLabels } from "./types";

/*
 * The hub's detail column (#1171): one selected tag's items, split by kind.
 *
 * #2224 reworked the rows after the Claude Design prototype:
 *   - each kind is a FRAME of its own, headed by the kind's icon (the same
 *     tint the Schedule gives it — ../items/itemRole), its name and a count —
 *     since #2601 an icon box, a bold name, and a pill at the right end;
 *   - every row starts with its DAY, bold, and a time under it. That pair is
 *     the row's whole date: the right edge carries none any more. On wide the
 *     kind's icon box stands between that column and the title (#2601);
 *   - a todo row leads with the round completion checkbox, and a done todo is
 *     struck through with a green "Done" pill;
 *   - the square selection checkbox (#2217) appears only in selection mode,
 *     left of the day, so an ordinary read of a topic is not a column of boxes;
 *   - a right-click (a long press on a phone) hands the row to the host with
 *     the point it happened at — what opens there is the host's (#2998: a
 *     todo's editor, or a small panel of the row's actions on Desktop).
 *
 * The kind is ANNOUNCED by the frame's heading, once per run; the box on each
 * wide row is decoration for the eye.
 *
 * Rows NAVIGATE (or select, on wide), they do not edit in place — except the
 * todo's round checkbox, the one-tap write the Mobile brief keeps.
 *
 * Pure presentation: copy injected (§6.4), lumen-* tokens only.
 */

/*
 * #2496 — a cramped Desktop frame. The detail column shrinks with the right
 * panel, and a frame under 20rem left the title 3–4 characters between the
 * day column and the Done chip, with the chip pushed onto the frame's clipped
 * edge. Under that width the row turns into two lines: the title takes the
 * whole first line, and the kind box, the day (now inline with its time) and
 * the chip follow on the second. Order only — the DOM, and so the button's
 * name, stays.
 *
 * Wide only, measured on the frame (`@container`): the phone keeps the row it
 * has, and the standard Desktop panel (~24rem frames) is above the line.
 */
const NARROW = {
  button: "@max-[20rem]:flex-wrap @max-[20rem]:gap-y-0.5",
  kind: "@max-[20rem]:order-1",
  when: "@max-[20rem]:order-2 @max-[20rem]:w-auto @max-[20rem]:flex-row @max-[20rem]:items-center @max-[20rem]:gap-1.5",
  title: "@max-[20rem]:basis-full",
  done: "@max-[20rem]:order-3",
  chevron: "@max-[20rem]:order-4 @max-[20rem]:ml-auto",
} as const;

/*
 * #2999 — the "Go to note" button's words cost the title six or seven
 * characters, which a frame squeezed by the right panel cannot spare. Under
 * ~21rem (the prototype's 380px row) the words go and the arrow stays; the
 * button keeps its name either way. Measured on the same frame as NARROW,
 * so the step sits just above the two-line wrap.
 */
const GO_TEXT_HIDDEN = "@max-[21rem]:hidden";

/*
 * The box's face per kind (#2601): the opaque wash of the hue
 * ITEM_ROLE_ICON_CLASS paints the icon with. A note's hue (accent-secondary)
 * has no `-subtle` token; the mint chip face is that hue's wash.
 */
const KIND_BOX_CLASS: Record<ItemRole, string> = {
  task: "bg-lumen-accent-subtle",
  event: "bg-lumen-info-subtle",
  note: "bg-lumen-chip-mint-bg",
  daily: "bg-lumen-warning-subtle",
};

/** The kind's icon in a box of its tint — a frame's heading and a wide row. */
function KindIconBox({
  role,
  size,
  className,
}: {
  role: ItemRole;
  size: "heading" | "row";
  className?: string;
}): React.JSX.Element {
  const Icon = ITEM_ROLE_ICON[role];
  return (
    <span
      aria-hidden
      data-taghub-kind={role}
      className={cn(
        "grid shrink-0 place-items-center rounded-lumen-sm",
        size === "heading" ? "size-5" : "size-[1.375rem]",
        KIND_BOX_CLASS[role],
        className,
      )}
    >
      <Icon size={13} className={ITEM_ROLE_ICON_CLASS[role]} />
    </span>
  );
}

/** How long a touch has to rest on a row before it counts as a long press. */
export const LONG_PRESS_MS = 500;
/** How far a held finger may drift before the hold is read as a scroll. */
const MOVE_TOLERANCE_PX = 10;
/** How long after a long press a stray click is still its tail. */
const PRESS_TAIL_MS = 800;

/** Whether a press that fired at `firedAt` still owns what follows it. */
function inPressTail(firedAt: number): boolean {
  return Date.now() - firedAt < PRESS_TAIL_MS;
}

/** When a press fires — read in the handlers, never during render. */
function pressTime(): number {
  return Date.now();
}

export interface TagHubItemGroupsProps {
  groups: readonly TagHubGroup[];
  onOpenItem: (item: TagHubItem) => void;
  /** Count → its accessible text, for the per-kind heading. */
  formatCount: (count: number) => string;
  /**
   * A row's `dayKey` (YYYY-MM-DD) → the bold day at its left edge. The host
   * owns the locale; without it the key itself is shown.
   */
  formatDay?: (dayKey: string) => string;
  /**
   * Wide = the Desktop detail column; narrow = the whole phone screen. The
   * sizes depend on it (#1561): narrow rows get a 44px floor and their icon
   * buttons the phone's one control size (#3215), wide ones keep their mouse
   * size.
   */
  wide: boolean;
  labels: TagHubLabels;
  /*
   * Bulk selection (#1644 / #2224). The squares are drawn only while
   * `selecting` is on AND a toggle is given; otherwise the rows read exactly
   * as an ordinary list.
   */
  selecting?: boolean;
  checkedIds?: ReadonlySet<string>;
  onToggleChecked?: (itemId: string) => void;
  /** A row's checkbox name ("Select “Standup”"). */
  formatSelectItem?: (title: string) => string;
  /*
   * Relations selection (#1645 / plan assumption 1). With `onSelectItem` the
   * row's CLICK picks the item for the right panel, and leaving the hub is the
   * "Go to …" button at the row's end (#2999) or a double click. Without it a
   * click opens the item, which is what narrow keeps.
   */
  activeItemId?: string | null;
  onSelectItem?: (item: TagHubItem) => void;
  /**
   * The "Go to …" button's name from its printed words and the row's title
   * ("Go to event: “Standup”"). The words lead so the name starts with what
   * the button shows.
   */
  formatGoToItem?: (label: string, title: string) => string;
  /*
   * The narrow row's "…" (#1646 / M3). The host owns what it offers — the
   * sheet holds actions that write, and this component writes nothing.
   */
  onItemMenu?: (item: TagHubItem) => void;
  /** That button's name ("Standup: Item actions"). */
  formatItemMenu?: (title: string) => string;
  /** A todo row's round checkbox (#2224). Omit to draw no checkbox. */
  onToggleTodoStatus?: (item: TagHubItem, next: TodoStatus) => void;
  /**
   * Right-click, or a long press on touch (#2224). The browser's own menu is
   * kept out only when this is given. `at` is the viewport point of the click
   * or of the held finger (#2998), for a panel opened where it happened.
   */
  onItemContextMenu?: (item: TagHubItem, at: { x: number; y: number }) => void;
}

export function TagHubItemGroups({
  groups,
  onOpenItem,
  formatCount,
  formatDay = (dayKey) => dayKey,
  wide,
  labels,
  selecting = false,
  checkedIds,
  onToggleChecked,
  formatSelectItem,
  activeItemId,
  onSelectItem,
  formatGoToItem,
  onItemMenu,
  formatItemMenu,
  onToggleTodoStatus,
  onItemContextMenu,
}: TagHubItemGroupsProps) {
  const showSelect = selecting && onToggleChecked !== undefined;
  const hasChecked = showSelect && (checkedIds?.size ?? 0) > 0;

  /*
   * The long press (#2224). iOS Safari raises no `contextmenu` for a held
   * finger on an ordinary element, so the timer is the phone's right-click.
   * One touch at a time, so one timer for the whole list.
   *
   * What follows a press that fired is swallowed, so one press is one open:
   *   - the lifted finger: `touchend` is default-prevented, which stops the
   *     compatibility mousedown / click the browser would send next — the
   *     mousedown would otherwise land on the backdrop of the sheet that just
   *     opened and close it;
   *   - Android's own `contextmenu` for the same hold, which can arrive before
   *     or after the timer (its threshold is ~400ms): whichever comes first
   *     opens, the other is dropped;
   *   - a click that still gets through, within PRESS_TAIL_MS.
   * A finger may drift MOVE_TOLERANCE_PX before the hold counts as a scroll.
   */
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedAt = useRef(Number.NEGATIVE_INFINITY);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const cancelPress = () => {
    if (pressTimer.current !== null) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };
  useEffect(() => cancelPress, []);
  const inTail = () => inPressTail(firedAt.current);

  const pressHandlers = (item: TagHubItem) =>
    onItemContextMenu
      ? {
          onTouchStart: (e: ReactTouchEvent) => {
            cancelPress();
            const touch = e.touches[0];
            const at = touch ? { x: touch.clientX, y: touch.clientY } : null;
            pressStart.current = at;
            pressTimer.current = setTimeout(() => {
              pressTimer.current = null;
              firedAt.current = pressTime();
              onItemContextMenu(item, at ?? { x: 0, y: 0 });
            }, LONG_PRESS_MS);
          },
          onTouchMove: (e: ReactTouchEvent) => {
            const start = pressStart.current;
            const touch = e.touches[0];
            if (
              !start ||
              !touch ||
              Math.hypot(touch.clientX - start.x, touch.clientY - start.y) >
                MOVE_TOLERANCE_PX
            ) {
              cancelPress();
            }
          },
          onTouchEnd: (e: ReactTouchEvent) => {
            cancelPress();
            pressStart.current = null;
            if (inTail()) e.preventDefault();
          },
          onTouchCancel: () => {
            cancelPress();
            pressStart.current = null;
          },
          onContextMenu: (e: ReactMouseEvent) => {
            e.preventDefault();
            // The same hold the timer already served.
            if (inTail()) return;
            // Android got there first: the timer must not open it again, and
            // what the lifted finger sends is the tail. A mouse right-click
            // has no tail — the next left click is a click.
            if (pressStart.current !== null) {
              cancelPress();
              firedAt.current = pressTime();
            }
            onItemContextMenu(item, { x: e.clientX, y: e.clientY });
          },
        }
      : {};

  /** Run a row's click unless it is the tail of a long press. */
  const guarded = (run: () => void) => () => {
    if (inTail()) return;
    run();
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-3",
        // #2601 — the narrow selection bar is a card of up to four lines of
        // buttons pinned over the list's end, taller than the room the view
        // leaves for it. Without this the last rows can never be scrolled clear
        // of it. The two add up to that card at the phone's control height
        // (#3215): 11.5rem against 10.8rem and its border.
        !wide && hasChecked && "pb-26",
      )}
    >
      {groups.map((group) => (
        <section
          key={group.role}
          data-taghub-group={group.role}
          className={cn(
            "overflow-hidden rounded-lumen-md border border-lumen-border bg-lumen-bg",
            // #2496 — the frame is what the rows measure (see NARROW below).
            wide && "@container",
          )}
        >
          {/*
           * aria-label rather than the concatenated content: the pill is a
           * bare number, so without it the heading is announced as "Todo 3"
           * with no sense of what 3 counts.
           */}
          <h3
            aria-label={`${labels.roles[group.role]}: ${formatCount(
              group.items.length,
            )}`}
            className="flex items-center gap-2 border-b border-lumen-border bg-lumen-bg-secondary px-2 py-1.5"
          >
            <KindIconBox role={group.role} size="heading" />
            <span
              aria-hidden
              className="min-w-0 truncate text-xs font-bold text-lumen-text"
            >
              {labels.roles[group.role]}
            </span>
            <span
              aria-hidden
              data-taghub-count=""
              className="ml-auto min-w-6 shrink-0 rounded-full border border-lumen-border bg-lumen-bg px-1.5 text-center text-xs tabular-nums text-lumen-text-secondary"
            >
              {group.items.length}
            </span>
          </h3>
          <ul className="flex flex-col p-1">
            {group.items.map((item) => {
              const checked = checkedIds?.has(item.id) ?? false;
              const marked = checked || activeItemId === item.id;
              const done = item.role === "task" && item.status === "DONE";
              const dayText = item.dayKey
                ? formatDay(item.dayKey)
                : item.role === "task"
                  ? labels.noDate
                  : null;
              const timeText = item.allDay ? labels.allDay : item.time;
              const whenText = Boolean(dayText || timeText || item.repeats);
              /*
               * The day and the time under (wide) or after (narrow) it. Wide
               * gives them a fixed column at the left edge; narrow lays them
               * on one line under the title (#2498), where a fixed column
               * left a 390px phone three letters of title.
               *
               * The two glyphs are narrow's: wide shows a daily's kind in its
               * box and a repeat left of the title (#2601).
               */
              const whenParts = (
                <>
                  <span
                    className={cn(
                      "flex items-center gap-1 text-xs tabular-nums",
                      item.dayKey
                        ? "font-semibold text-lumen-text"
                        : "text-lumen-text-tertiary",
                    )}
                  >
                    {!wide && item.role === "daily" && (
                      <CalendarDays
                        size={12}
                        className="shrink-0 text-lumen-warning"
                      />
                    )}
                    {/* Wide never clips the day: another year's is a few px
                        over the column, and spills into the row's gap. */}
                    <span className={wide ? "whitespace-nowrap" : "truncate"}>
                      {dayText}
                    </span>
                  </span>
                  {(timeText || (!wide && item.repeats)) && (
                    <span className="flex items-center gap-1 text-[11px] tabular-nums text-lumen-text-tertiary">
                      {timeText && <span className="truncate">{timeText}</span>}
                      {!wide && item.repeats && (
                        <Repeat size={11} className="shrink-0" />
                      )}
                    </span>
                  )}
                </>
              );
              const doneChip = (extra?: string) => (
                <span
                  data-taghub-done=""
                  className={cn(
                    "shrink-0 whitespace-nowrap rounded-full bg-lumen-success-subtle px-2 py-0.5 text-[11px] font-medium text-lumen-success",
                    extra,
                  )}
                >
                  {labels.done}
                </span>
              );
              /*
               * The row's name, spelled out: title first (a list walked by
               * ear is scanned by name), then the left edge, then the second
               * line and the Done chip. A daily's day IS its title.
               */
              const rowName = [
                item.title,
                ...(item.role === "daily"
                  ? []
                  : [dayText, timeText, item.repeats ? labels.repeats : null]),
                item.detail,
                done ? labels.done : null,
              ]
                .filter(Boolean)
                .join(", ");
              const goLabel = labels.goTo[item.role];
              // The words may be hidden (GO_TEXT_HIDDEN), so the name and the
              // tooltip carry them along with the title.
              const goName =
                formatGoToItem?.(goLabel, item.title) ??
                `${goLabel}: ${item.title}`;
              return (
                <li
                  key={item.id}
                  data-taghub-row={item.id}
                  {...pressHandlers(item)}
                  className={cn(
                    "group/row relative flex items-center rounded-lumen-sm",
                    // #2673 — on narrow the select box, the checkbox and the
                    // "…" touch: each has room around its own glyph, and the
                    // title's own padding keeps it off them. One gap class or
                    // the other — `cn` does not merge.
                    wide ? "gap-1" : "gap-0",
                    // The tint plus the 2px bar (D9), so neither a checked
                    // row nor the selected one is told apart by colour alone.
                    marked && "bg-lumen-accent-subtle",
                  )}
                >
                  {marked && (
                    <span
                      aria-hidden
                      className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-lumen-accent"
                    />
                  )}
                  {showSelect && (
                    <SelectCheckbox
                      checked={checked}
                      onChange={() => onToggleChecked?.(item.id)}
                      label={formatSelectItem?.(item.title) ?? item.title}
                      // The box is 16px; the press target is not (#1561).
                      // One size class or the other — `cn` does not merge.
                      className={wide ? "ml-1 size-7" : ICON_TAP_NARROW}
                    />
                  )}
                  {item.role === "task" && onToggleTodoStatus && (
                    <TodoStatusCheckbox
                      status={item.status ?? "NOT_STARTED"}
                      onChange={(next) => onToggleTodoStatus(item, next)}
                      labels={labels.todoStatusLabels}
                      label={labels.todoStatus}
                      itemName={item.title}
                    />
                  )}
                  <button
                    type="button"
                    aria-label={rowName}
                    aria-current={activeItemId === item.id ? "true" : undefined}
                    onClick={guarded(() =>
                      onSelectItem ? onSelectItem(item) : onOpenItem(item),
                    )}
                    onDoubleClick={
                      onSelectItem ? () => onOpenItem(item) : undefined
                    }
                    className={cn(
                      // #1749 — `min-w-0` is what lets the row end at the
                      // screen edge; truncation only reaches the title once
                      // every flex level above can shrink.
                      "group flex min-w-0 flex-1 items-center rounded-lumen-sm px-2 py-1.5 text-left",
                      // Wide holds one more piece (the kind box) in the width
                      // the wider day column used to take. One gap class or
                      // the other — `cn` does not merge.
                      wide ? "gap-2" : "gap-3",
                      "transition-colors hover:bg-lumen-hover",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                      // #1561 — 44px touch floor on narrow only. `min-h-*`,
                      // never `h-*`: `cn` is a plain string join.
                      !wide && "min-h-11",
                      wide && NARROW.button,
                    )}
                  >
                    {/* The left edge — read through the button's name above.
                        Wide only: narrow moves it under the title (#2498). */}
                    {wide && (
                      <span
                        aria-hidden
                        data-taghub-when=""
                        className={cn(
                          "flex w-[3.25rem] shrink-0 flex-col leading-tight",
                          NARROW.when,
                        )}
                      >
                        {whenParts}
                      </span>
                    )}
                    {wide && (
                      <KindIconBox
                        role={item.role}
                        size="row"
                        className={NARROW.kind}
                      />
                    )}
                    <span
                      data-taghub-title=""
                      className={cn(
                        "flex min-w-0 flex-1 flex-col",
                        wide && NARROW.title,
                      )}
                    >
                      <span
                        className={cn(
                          "min-w-0 truncate text-sm",
                          done
                            ? "text-lumen-text-tertiary line-through"
                            : "text-lumen-text",
                        )}
                        title={item.title}
                      >
                        {/* Inside the title's own line, so it truncates with
                            the title instead of taking a line of its own.
                            Read through the button's name above. */}
                        {wide && item.repeats && (
                          <Repeat
                            size={12}
                            aria-hidden
                            data-taghub-repeat=""
                            className="mr-1 inline-block align-[-0.125em] text-lumen-text-tertiary"
                          />
                        )}
                        {item.title}
                      </span>
                      {/* #2498 — narrow reads the day and the Done chip under
                          the title, so the title keeps the row's width. */}
                      {!wide && (whenText || done) && (
                        <span
                          data-taghub-meta=""
                          className="flex min-w-0 items-center gap-1.5"
                        >
                          {whenText && (
                            <span
                              aria-hidden
                              data-taghub-when=""
                              className="flex min-w-0 items-center gap-1.5 leading-tight"
                            >
                              {whenParts}
                            </span>
                          )}
                          {done && doneChip()}
                        </span>
                      )}
                      {item.detail && (
                        <span
                          className="truncate text-xs text-lumen-text-tertiary"
                          title={item.detail}
                        >
                          {item.detail}
                        </span>
                      )}
                    </span>
                    {wide && done && doneChip(NARROW.done)}
                    {/* Decorative while the row itself opens the item; the
                        button below takes over when it does not. */}
                    {!onSelectItem && (
                      <ChevronRight
                        size={14}
                        aria-hidden
                        className={
                          wide
                            ? cn(
                                "shrink-0 text-lumen-text-tertiary opacity-0 transition-opacity group-hover/row:opacity-100",
                                NARROW.chevron,
                              )
                            : // #2498 — a phone has no hover, so the cue
                              // that the row opens is drawn outright.
                              "shrink-0 text-lumen-text-tertiary"
                        }
                      />
                    )}
                  </button>
                  {onItemMenu && (
                    // M3 — narrow has no hover to reveal anything with, so the
                    // row's actions sit on a button of their own.
                    <button
                      type="button"
                      onClick={() => onItemMenu(item)}
                      aria-label={formatItemMenu?.(item.title) ?? item.title}
                      className={cn(
                        "grid shrink-0 place-items-center rounded-lumen-sm text-lumen-text-secondary",
                        "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
                        FOCUS_RING_TIGHT,
                        ICON_TAP_NARROW,
                      )}
                    >
                      <MoreHorizontal size={16} aria-hidden />
                    </button>
                  )}
                  {onSelectItem && (
                    // Always reachable, never hover-only: with the row's click
                    // taken by selection this is the only pointer route out of
                    // the hub, and a keyboard has no hover to reveal it with.
                    <button
                      type="button"
                      data-taghub-go=""
                      onClick={() => onOpenItem(item)}
                      aria-label={goName}
                      title={goName}
                      className={cn(
                        "mr-1.5 inline-flex min-h-7 shrink-0 items-center gap-1 whitespace-nowrap px-2",
                        "rounded-lumen-sm border border-lumen-border bg-lumen-bg",
                        "text-xs font-medium text-lumen-text-secondary",
                        "transition-colors duration-150",
                        "hover:bg-lumen-hover hover:text-lumen-text",
                        FOCUS_RING_TIGHT,
                      )}
                    >
                      <span data-taghub-go-text="" className={GO_TEXT_HIDDEN}>
                        {goLabel}
                      </span>
                      <ArrowRight
                        aria-hidden
                        className="size-[0.8rem] shrink-0"
                      />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
