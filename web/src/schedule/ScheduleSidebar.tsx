import { useId, type ComponentProps } from "react";
import { Plus } from "lucide-react";
import {
  useTranslation,
  cn,
  AgendaList,
  Button,
  CARD_BTN_TAP,
  ScheduleFilterStack,
  ScheduleSidebarTabs,
  TodayTodoTray,
  TodoFocusCard,
  type ScheduleFilterConditions,
  type ScheduleFilterKind,
  type ScheduleKindFilter,
  type TodoFocusCardTodo,
  type AgendaItem,
  type TodayTodoAddableRow,
} from "@life-editor/shared";
import { TagDotNames } from "../wikitag/TagDotNames";
import { formatFilterSummary } from "./scheduleCopy";

/*
 * The Schedule section's side column (#889 pulled it out of CalendarTab).
 *
 * #2990 took its three tabs away (今日の流れ / Todo / 繰り返し). It is one run
 * now, top to bottom: the add button and the row that opens the filters
 * (<ScheduleFilterStack>), the kind tabs すべて / 予定 / Todo (#3007), and the
 * day's list under them. On narrow the add button is the other end instead,
 * pinned to the drawer's bottom edge like the notes drawer's create button
 * (#3214). The kind narrows the list and the calendar together;
 * under "Todo" the list is followed by 「その他の Todo」, the todos with no day
 * or on another day, which is where they are dragged onto the calendar from.
 * The repeat list moved to Settings (#3040).
 *
 * #3006: a row of the day completes a todo when pressed, selects an event on
 * Desktop and opens it on narrow; the edit is the right-click, or a long press
 * on touch. A line above the list says so, worded for the width and, since
 * #3053, for whether the day has a todo row to complete.
 *
 * The <RightSidebarPortal> stays at the CALL SITE rather than wrapping this.
 * Placement is the host's concern, and a portal renders null without the
 * shell's Provider — folding it in here would make every branch below
 * invisible to a test that does not stand up the whole shell.
 *
 * A HOST component, not a shared one: it composes parts that already live in
 * `shared/src/components/schedule/` and resolves its own copy with
 * `useTranslation()`. Pushing it into `shared/` would mean drilling the label
 * strings through a layer that adds nothing but the composition — the very
 * shape #893 took out of the parts underneath it.
 */

/**
 * The day's list. NOT ALWAYS TODAY SINCE #1148: narrow's main area is the
 * month grid alone, so this is where a tapped day is read — the host feeds it
 * the ANCHOR day's agenda and label on narrow, and today's on Desktop.
 */
export interface ScheduleSidebarFlow {
  /** Already-formatted heading day (the host owns the locale). */
  todayLabel: string;
  agenda: AgendaItem[];
  /** Shared AgendaList copy, built once by the host. */
  agendaLabels: ComponentProps<typeof AgendaList>["labels"];
  /**
   * Minutes-from-midnight for the now-line, or null when the day on show is
   * not today (#1148). A now-line on a day that is not today points at an
   * hour that has no meaning there, which is worse than no line at all.
   */
  nowMinutes: number | null;
  selectedId: string | null;
  /**
   * Dismissed occurrences for today — the #296 restore surface. Structural
   * rather than `ScheduleItem[]`: the row prints a title and, unless it is
   * all-day, a start time. `isAllDay` stays optional because that is how it
   * arrives on a ScheduleItem, and narrowing it here would only push a cast
   * onto the call site.
   */
  skipped: Array<{
    id: string;
    title: string;
    startTime: string;
    isAllDay?: boolean;
  }>;
  /** A todo row's checkbox, and its press (#3006). */
  onToggleComplete: (id: string) => void;
  /** Desktop: an event row's click selects it, and nothing opens (#3006). */
  onSelectItem: (id: string) => void;
  /** Narrow: an event row's tap opens its editor, as before #3006. */
  onItemActivate: (id: string, pos: { x: number; y: number }) => void;
  /**
   * Right-click or a long press on a row — the edit (#3006). `row` is the
   * row's element, for placing the panel against it.
   */
  onItemContextMenu: (id: string, row: HTMLElement) => void;
  onRestoreSkipped: (id: string) => void;
  /**
   * Row-duration + free-gap rendering (#691). Narrow stands in for the week
   * grid, so its rows say how long they run and where the day is free;
   * Desktop's column stays one line tall and leaves both off.
   */
  dayflow?: boolean;
  formatGapLabel?: (minutes: number) => string;
}

/**
 * The add button and the filter row (#3214). The conditions are the same
 * object the filter screen draws, so the row can never describe a state the
 * screen does not show. The kind is left out because this column has its own
 * control for it, in `kind`.
 */
export interface ScheduleSidebarFilters extends Omit<
  ScheduleFilterConditions,
  "kind"
> {
  onAdd: () => void;
  /** Opens the filter screen. */
  onOpen: () => void;
  /** Filters that are on, the kind included. */
  activeCount: number;
  /** The saved group in use, or null. */
  groupName: string | null;
  tagCount: number;
}

/**
 * 「その他の Todo」 (#1406), shown under the Todo kind only (the 2026-12-13
 * decision). Every open todo that is not on today, already put through the
 * column's tag filter by the host. Desktop drags a row onto the calendar to
 * give it a time (#1627).
 */
export interface ScheduleSidebarTodo {
  addable: TodayTodoAddableRow[];
  onToggleComplete: (id: string) => void;
  /** "Move to today" — the row keeps its time, only the day changes. */
  onAddCandidate: (id: string) => void;
  onOpenAddable: (id: string) => void;
  onDelete: (id: string) => void;
  /** Make a todo with no day yet (#1153) — the heading's button. */
  onAdd: () => void;
  /**
   * The todo a link pointed at (#2393), drawn above the list because the tag
   * filter can hide its row, or null.
   */
  focus?: ScheduleSidebarTodoFocus | null;
  /**
   * The todo just made from `onAdd` or the shortcut, while the tag filter
   * keeps it out of `addable` (#3254), or null.
   */
  hiddenNew?: ScheduleSidebarHiddenTodo | null;
}

/** A new todo the tag filter hides, and the way to see it (#3254). */
export interface ScheduleSidebarHiddenTodo {
  title: string;
  /** Drops the picked tags and no other filter. */
  onClearFilter: () => void;
}

/** The todo a link pointed at, and the two things its card can do (#2393). */
export interface ScheduleSidebarTodoFocus {
  todo: TodoFocusCardTodo;
  /** Open the full detail. */
  onOpen: () => void;
  onDismiss: () => void;
}

export interface ScheduleSidebarProps {
  isWide: boolean;
  filters: ScheduleSidebarFilters;
  /** The kind tabs (#3007): which layer the list and the calendar show. */
  kind: ScheduleFilterKind;
  flow: ScheduleSidebarFlow;
  todo: ScheduleSidebarTodo;
}

/*
 * #2568: the heading's add action is quiet text rather than the accent pill, so
 * it does not compete with the rows — and since #2990 with the column's own
 * 「予定を追加」.
 */
function HeadingAddButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center rounded-lumen-md px-1.5 py-0.5 text-xs font-medium text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
        CARD_BTN_TAP,
      )}
    >
      {label}
    </button>
  );
}

/*
 * #3254: says that the todo just made is hidden, between the heading it was
 * made from and the list it is missing from.
 *
 * The live region stays mounted while it is empty: a screen reader announces a
 * change inside a region it already has, and may skip one that arrives together
 * with its text. The box's margin is inside it, so an empty region takes no
 * room under the heading.
 */
function HiddenNewTodoNotice({
  hidden,
}: {
  hidden: ScheduleSidebarHiddenTodo | null | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div role="status">
      {hidden && (
        <div
          data-hidden-new-todo
          className="mt-1.5 rounded-lumen-md border border-lumen-border-strong bg-lumen-accent-subtle px-3 py-2.5"
        >
          <p className="break-words text-sm text-lumen-text">
            {t("scheduleScreen.todoHiddenByTags", { title: hidden.title })}
          </p>
          <button
            type="button"
            onClick={hidden.onClearFilter}
            className={cn(
              "mt-2 rounded-lumen-md border border-lumen-border-strong bg-lumen-bg px-2 py-0.5 text-xs font-medium text-lumen-accent transition-colors hover:bg-lumen-hover",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
              CARD_BTN_TAP,
            )}
          >
            {t("scheduleScreen.todoHiddenClearTags")}
          </button>
        </div>
      )}
    </div>
  );
}

export function ScheduleSidebar({
  isWide,
  filters,
  kind,
  flow,
  todo,
}: ScheduleSidebarProps) {
  const { t } = useTranslation();
  const todosOnly = kind.value === "todos";
  const pressHintId = useId();
  // #3053: only a todo row completes (AgendaList's own `variant === "task"`
  // test), so a day of events alone is not told it can complete anything.
  const hasTodoRow = flow.agenda.some((row) => row.variant === "task");
  const pressHint = hasTodoRow
    ? isWide
      ? t("scheduleScreen.agendaPressHint")
      : t("scheduleScreen.agendaPressHintTouch")
    : isWide
      ? t("scheduleScreen.agendaPressHintEditOnly")
      : t("scheduleScreen.agendaPressHintEditOnlyTouch");

  const addLabel = t("scheduleScreen.addEvent");
  const summary = formatFilterSummary(t, {
    kind: kind.value,
    holidaysShown: filters.holidaysShown,
    repeatsShown: filters.repeatsShown,
    groupName: filters.groupName,
    tagCount: filters.tagCount,
  });

  const column = (
    <div
      className={cn(
        "flex flex-col gap-3",
        // The pinned bar below is its button, 1.5rem of padding and a hairline
        // tall, and the browser counts a row under it as already in view. This
        // keeps a focused row clear of it (#3176).
        !isWide &&
          "pb-3 [&_*]:scroll-mb-[calc(var(--spacing-lumen-control-narrow)+1.75rem)]",
      )}
    >
      <ScheduleFilterStack
        add={isWide ? { label: addLabel, onAdd: filters.onAdd } : undefined}
        onOpen={filters.onOpen}
        activeCount={filters.activeCount}
        hiddenCount={filters.hiddenCount}
        labels={{
          title: t("scheduleScreen.filterTitle"),
          summary: summary.text,
          open: t("scheduleScreen.filterRowName", { summary: summary.spoken }),
          hidden: t("scheduleScreen.filterStackHidden", {
            count: filters.hiddenCount,
          }),
        }}
      />
      <ScheduleSidebarTabs
        tabs={kind.tabs}
        value={kind.value}
        onChange={(id) => kind.onChange(id as ScheduleKindFilter)}
        label={t("scheduleScreen.kindTabsLabel")}
      >
        <div className="flex flex-col gap-3">
          {/* #1440: the day alone. #2990 took narrow's add pill off this row:
              the column's 「予定を追加」 does the same thing. */}
          <p className="min-w-0 truncate text-xs text-lumen-text-secondary">
            {flow.todayLabel}
          </p>
          {/* #3006: how a row answers a press, for as long as there is a
              row to press. Each row's button is described by it too. */}
          {flow.agenda.length > 0 && (
            <p
              id={pressHintId}
              className="-mt-2 text-xs text-lumen-text-tertiary"
            >
              {pressHint}
            </p>
          )}
          <AgendaList
            items={flow.agenda}
            nowMinutes={flow.nowMinutes}
            onToggleComplete={flow.onToggleComplete}
            // #3006: Desktop's click on an event selects it and nothing more;
            // narrow's tap still opens the editor (the 2026-12-13 answer).
            {...(isWide
              ? { onSelectItem: flow.onSelectItem }
              : { onItemActivate: flow.onItemActivate })}
            onItemContextMenu={flow.onItemContextMenu}
            hideTodoIcon={todosOnly}
            rowDescriptionId={
              flow.agenda.length > 0 ? pressHintId : undefined
            }
            selectedId={flow.selectedId}
            dayflow={flow.dayflow}
            formatGapLabel={flow.formatGapLabel}
            labels={flow.agendaLabels}
          />
          {/* Restore surface for skipped (dismissed) items — #296. */}
          {flow.skipped.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-md border border-lumen-border bg-lumen-bg-secondary px-3 py-2">
              <h4 className="text-xs font-semibold text-lumen-text-secondary">
                {t("scheduleScreen.skippedTitle", {
                  count: flow.skipped.length,
                })}
              </h4>
              <ul className="flex flex-col gap-1">
                {flow.skipped.map((i) => (
                  <li
                    key={i.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="min-w-0 flex-1 truncate text-xs text-lumen-text-secondary line-through">
                      {i.isAllDay ? i.title : `${i.startTime} ${i.title}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => flow.onRestoreSkipped(i.id)}
                      className={cn(
                        "shrink-0 rounded-lumen-md border border-lumen-border-strong px-2 py-0.5 text-xs font-medium text-lumen-text transition-colors hover:bg-lumen-hover",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                        CARD_BTN_TAP,
                      )}
                    >
                      {t("scheduleScreen.restoreSkipped")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {todosOnly && todo.focus && (
            <TodoFocusCard
              todo={todo.focus.todo}
              onOpen={todo.focus.onOpen}
              onDismiss={todo.focus.onDismiss}
              labels={{
                heading: t("materials.todos.detailTitle"),
                open: t("scheduleScreen.todoOpenDetail"),
                dismiss: t("common.close"),
              }}
            />
          )}
          {todosOnly && (
            <TodayTodoTray
              // Today's todos are rows of the list above, so only the "other"
              // group is drawn here.
              placed={[]}
              unplaced={[]}
              addable={todo.addable}
              hideToday
              onToggleComplete={todo.onToggleComplete}
              onAddCandidate={todo.onAddCandidate}
              onOpenTodo={todo.onOpenAddable}
              onOpenAddable={todo.onOpenAddable}
              onDelete={todo.onDelete}
              singleList
              hoverActions
              // #1627: the rows get the checkbox and delete too, and on
              // Desktop they drag onto the week / month grid beside them.
              // Narrow has no grid next to the drawer, so they stay put there.
              addableControls
              draggableAddable={isWide}
              // #2408: the icon cluster on Desktop. Narrow leaves it off and
              // keeps the buttons it had: hover cannot reveal anything there.
              rowActions={
                isWide
                  ? {
                      edit: t("scheduleScreen.todoRowEdit"),
                      moveToTodayHint: t(
                        "scheduleScreen.todoRowMoveToTodayHint",
                      ),
                      editHint: t("scheduleScreen.todoRowEditHint"),
                      deleteHint: t("scheduleScreen.todoRowDeleteHint"),
                    }
                  : undefined
              }
              metaLine
              // #2568: the rows read their tags on the same line as the date.
              renderRowExtra={(row) => <TagDotNames itemId={row.id} />}
              strongHeadings
              headingActions={{
                addable: (
                  <HeadingAddButton
                    onClick={todo.onAdd}
                    label={t("scheduleScreen.todoAddLink")}
                  />
                ),
              }}
              addableNotice={<HiddenNewTodoNotice hidden={todo.hiddenNew} />}
              labels={{
                placedHeading: "",
                emptyPlaced: "",
                allDay: t("scheduleScreen.allDay"),
                addHeading: t("scheduleScreen.todoOthersHeading"),
                addAction: t("scheduleScreen.todoMoveToToday"),
                emptyAddable: t("scheduleScreen.todoEmptyOthers"),
                // The tray's rows draw the same checkbox the paper does
                // (#1368), so they name themselves with the same words.
                status: t("todoDetail.status"),
                statusLabels: {
                  statusNotStarted: t("todoDetail.statusNotStarted"),
                  statusDone: t("todoDetail.statusDone"),
                },
                openInTodos: t("scheduleScreen.todoOpenDetail"),
                openAddable: t("scheduleScreen.todoOpenDetail"),
                delete: t("todoDetail.todoDelete"),
              }}
            />
          )}
        </div>
      </ScheduleSidebarTabs>
    </div>
  );

  if (isWide) return column;

  return (
    /* `data-fill-well` asks the drawer for its whole height
       (RightSidebarContents), so the bar is at the bottom under a short list
       too, and sticks there over a long one. */
    <div data-fill-well="" className="flex flex-1 flex-col">
      {column}
      {/* The notes drawer's create bar, box for box (NotesSidebarList has the
          reason for each margin). Nothing is added for the home indicator: the
          drawer keeps that inset below its scroller, so the bar already ends
          above it. The section tabs are under the drawer, not beside it. */}
      <div
        data-schedule-add-bar=""
        className="sticky bottom-0 z-10 -mx-3 -mb-3 mt-auto border-t border-lumen-border bg-lumen-bg-subsidebar p-3"
      >
        <Button
          size="lg"
          className="w-full"
          leadingIcon={<Plus aria-hidden className="size-4" />}
          onClick={filters.onAdd}
        >
          {addLabel}
        </Button>
      </div>
    </div>
  );
}
