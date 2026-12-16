import { useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { CalendarRange, Link2, Pencil, Trash2 } from "lucide-react";
import { cn } from "../cn";
import { Button } from "../Button";
import { ICON_TAP_NARROW, TITLE_LINE_FIELD } from "../styleTokens";
import { TodoStatusCheckbox, toggledTodoStatus } from "../TodoStatusCheckbox";
import type { Goal, GoalKind, GoalPeriodKind } from "../../types/goal";
import type { TodoStatus } from "../../types/todoTree";
import { goalKindOf } from "../../utils/goalAchievement";
import { isImeComposing } from "../../utils/imeGuard";
import { goalProgress, type GoalTreeNode } from "./buildGoalTreeModel";
import type { GoalKindChoice } from "./goalPeriodChange";
import { GoalStatus } from "./GoalStatus";
import type { GoalTreeLabels } from "./goalTreeLabels";

/*
 * The panel for a picked goal (#2108 — design C4): the Schedule timechart's
 * right panel (a bottom sheet on a phone, #3068) and the morning paper's
 * goals panel (#2286). Everything a goal can be told from here: its title,
 * the hand mark that only an unconnected goal may carry (brief §1.2), and
 * delete. Its todos and child goals are listed so the progress number can be
 * read back to its parts: the node holds only the children its host draws, so
 * the ones from earlier periods (which the progress counts too) are given as a
 * number. A todo's name ticks it and its pencil opens it (#2388); no bin here.
 *
 * The goal above is a link that picks it (#2410). Both hosts also ask for the
 * select with `parentSelect`, which is the way to change it. Without the
 * select, a "Remove" button beside the link is how the goal goes back to
 * having none.
 *
 * Linking todos FROM the goal is #2109's screen, not this one: the button only
 * tells the host to open it (`onLinkTodos`).
 *
 * The timechart asks, with `range`, for the goal's first and last day as well,
 * with `kind`, for the choice of none / year / month / week (#3123), and with
 * `openChart`, for a button that opens the goal's own chart (#3004); the
 * morning paper passes none of them.
 *
 * Pure presentation (§6.4). The host mounts it keyed by the goal's id and
 * title, so the title draft starts over when another goal is picked or the
 * name changes elsewhere.
 */

export interface GoalDetailLabels {
  titleLabel: string;
  parentLabel: string;
  parentNone: string;
  /** The button beside the link that takes the goal above off (#2410). */
  unlinkParent: string;
  /** Its name for a screen reader, naming the goal it is taken off. */
  formatUnlinkParent: (parentTitle: string) => string;
  todosHeading: string;
  todosEmpty: string;
  /** The button that opens the linking screen. */
  linkTodos: string;
  childrenHeading: string;
  /** "2 more from earlier periods" — child goals the tree does not draw. */
  formatEarlierChildren: (count: number) => string;
  markAchieved: string;
  unmarkAchieved: string;
  /** Why the hand mark is offered only here (brief §1.2). */
  manualHint: string;
  deleteGoal: string;
  formatPeriod: (kind: string, key: string) => string;
  tree: GoalTreeLabels;
}

export interface GoalParentOption {
  id: string;
  title: string;
  /**
   * Named in the option: a week's parents can be months, years and goals
   * with no period (#3123) alike.
   */
  periodKind?: GoalPeriodKind | null;
}

/** "Week · 2026-09-27"; a range of its own (#2366) says more than the key. */
export function formatGoalPeriod(
  goal: Goal,
  labels: Pick<GoalDetailLabels, "formatPeriod" | "tree">,
): string {
  return labels.formatPeriod(
    labels.tree.kinds[goalKindOf(goal.periodKind)],
    // A goal with no period (#3123) always has days of its own.
    goal.startDate && goal.endDate
      ? labels.tree.formatDateRange(goal.startDate, goal.endDate)
      : (goal.periodKey ?? ""),
  );
}

/** A goal's own first and last day, or both null for its period's. */
export interface GoalDetailRangeValue {
  startDate: string | null;
  endDate: string | null;
}

export interface GoalDetailRangeLabels {
  heading: string;
  start: string;
  end: string;
  /** Under the fields while the goal has days of its own. */
  ownNote: string;
  /** Under the fields while the goal keeps its period's days. */
  periodNote: string;
  /** Under the fields of a goal with no period (#3123): its days are its own. */
  freeNote: string;
  /** Both fields emptied on a goal with no period: it has no days to go back to. */
  freeCleared: string;
  /** One day is in and the other is not, so nothing is saved. */
  incomplete: string;
  /** The last day is before the first, so nothing is saved. */
  reversed: string;
}

/**
 * The first and last day of the goal (#3068), for a host where the dates are
 * what the screen is about (the Schedule timechart). A host without them
 * passes none and the panel draws no fields.
 */
export interface GoalDetailRange {
  /**
   * The goal's period, shown while it has no days of its own; both null for a
   * goal with no period (#3123), whose two fields cannot both be emptied.
   */
  periodStart: string | null;
  periodEnd: string | null;
  /**
   * Save both days, or both null to go back to the period's. Called once the
   * focus leaves the two fields with a pair that changed something.
   */
  onSave: (range: GoalDetailRangeValue) => void;
  labels: GoalDetailRangeLabels;
}

export interface GoalDetailKindLabels {
  heading: string;
  /** "Year" / "Month" / "Week" / "None" — the select's options. */
  options: Readonly<Record<GoalKind, string>>;
  /**
   * Why some kinds cannot be picked, one sentence for one child kind: "A
   * month goal sits under this goal, so it cannot be a month or a week."
   */
  formatBlocked: (childKind: string, kinds: string) => string;
  /** Joins the blocked kinds' names: "month and week". */
  joinKinds: (names: readonly string[]) => string;
}

/**
 * The choice of the goal's kind (#3123). `onChange` gets a kind that may be
 * picked and is not the current one; the host writes it as one update.
 */
export interface GoalDetailKind {
  choices: readonly GoalKindChoice[];
  onChange: (kind: GoalKind) => void;
  labels: GoalDetailKindLabels;
}

export interface GoalDetailPanelProps {
  node: GoalTreeNode;
  /** Draw the first and last day. Absent, no fields are drawn. */
  range?: GoalDetailRange;
  /** Draw the choice of the goal's kind. Absent, none is drawn. */
  kind?: GoalDetailKind;
  /** The longer-period goals this one may hang under; empty for a year. */
  parentOptions: readonly GoalParentOption[];
  /**
   * The goal above, for the link. Apart from `parentOptions`: a goal added
   * under last month's goal keeps a parent that is no longer on offer.
   */
  parentGoal?: GoalParentOption | null;
  /** Also offer the select; without it the goal above is only a link. */
  parentSelect?: boolean;
  /** Opens the linking screen. Absent, no button is drawn. */
  onLinkTodos?: () => void;
  /**
   * Opens the goal's own timechart (#3004), and the button's words. Absent,
   * no button is drawn (the morning paper, and the goal whose chart is open).
   */
  openChart?: { onOpen: () => void; label: string };
  onRename: (title: string) => void;
  onChangeParent: (parentGoalId: string | null) => void;
  onSetManualAchieved: (achieved: boolean) => void;
  onDelete: () => void;
  onSelectGoal: (goalId: string) => void;
  onSetTodoStatus: (todoId: string, status: TodoStatus) => void;
  onOpenTodo: (todoId: string) => void;
  labels: GoalDetailLabels;
}

const SUB_HEADING = "mb-1.5 text-xs font-medium text-lumen-text-tertiary";

/**
 * A linked todo's pencil: on hover or focus on desktop, always on a phone,
 * with the icon-only floor there.
 */
const TODO_ROW_ICON = cn(
  "ml-0.5 grid shrink-0 place-items-center rounded-lumen-sm text-lumen-text-tertiary transition-[color,background-color,opacity] hover:bg-lumen-hover hover:text-lumen-text",
  "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
  ICON_TAP_NARROW,
  "opacity-0 group-hover/todo:opacity-100 group-focus-within/todo:opacity-100 max-md:opacity-100",
);

export function GoalDetailPanel({
  node,
  range,
  kind,
  parentOptions,
  parentGoal = null,
  parentSelect = false,
  onLinkTodos,
  openChart,
  onRename,
  onChangeParent,
  onSetManualAchieved,
  onDelete,
  onSelectGoal,
  onSetTodoStatus,
  onOpenTodo,
  labels,
}: GoalDetailPanelProps): React.JSX.Element {
  const { goal, achievement } = node;
  const [title, setTitle] = useState(goal.title);
  const commitTitle = (): void => {
    const next = title.trim();
    if (next && next !== goal.title) onRename(next);
    else setTitle(goal.title);
  };
  const { done, total } = goalProgress(achievement);
  // Progress counts every live child; the node holds only the shown ones.
  const earlierChildren = Math.max(
    0,
    achievement.children.total - node.children.length,
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="text-xs text-lumen-briefing-kohaku">
          {formatGoalPeriod(goal, labels)}
        </span>
        {/* A plain input, not <Input>: its box classes cannot be overridden
            through `cn`, and the title draws the editors' underline (#3024). */}
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          aria-label={labels.titleLabel}
          className={cn(
            TITLE_LINE_FIELD,
            "h-9 text-sm font-medium max-md:text-base",
          )}
        />
        <div className="flex items-center gap-2">
          <GoalStatus node={node} labels={labels.tree} />
          {achievement.connected && achievement.achieved && (
            <span className="text-xs tabular-nums text-lumen-text-tertiary">
              {labels.tree.formatProgress(done, total)}
            </span>
          )}
        </div>
        {openChart && (
          <Button
            size="sm"
            variant="secondary"
            onClick={openChart.onOpen}
            leadingIcon={<CalendarRange size={14} aria-hidden />}
            className="self-start max-md:min-h-11"
          >
            {openChart.label}
          </Button>
        )}
      </div>

      {kind && <GoalKindField goal={goal} kind={kind} />}

      {range && (
        <GoalRangeFields
          // A new saved pair (a bar dragged meanwhile) starts the draft over.
          key={`${goal.startDate ?? ""}:${goal.endDate ?? ""}:${range.periodStart ?? ""}`}
          saved={
            goal.startDate && goal.endDate
              ? { startDate: goal.startDate, endDate: goal.endDate }
              : null
          }
          range={range}
        />
      )}

      {(parentGoal !== null || parentOptions.length > 0) && (
        <div className="flex flex-col items-start gap-1.5">
          <span className="text-xs font-medium text-lumen-text-tertiary">
            {labels.parentLabel}
          </span>
          {parentGoal !== null ? (
            <div className="flex max-w-full items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectGoal(parentGoal.id)}
                className={cn(
                  "min-w-0 max-w-full truncate rounded-lumen-sm text-left text-[13px] text-lumen-accent hover:underline max-md:min-h-11",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                )}
              >
                {parentGoal.title}
              </button>
              {/* The link alone cannot take a goal back to none (#2410,
                  D-20261102-connect-1 = A): the select's "None", without it. */}
              {!parentSelect && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onChangeParent(null)}
                  aria-label={labels.formatUnlinkParent(parentGoal.title)}
                  className="shrink-0 max-md:min-h-11"
                >
                  {labels.unlinkParent}
                </Button>
              )}
            </div>
          ) : (
            !parentSelect && (
              <span className="text-[13px] text-lumen-text-secondary">
                {labels.parentNone}
              </span>
            )
          )}
          {parentSelect && parentOptions.length > 0 && (
            <select
              aria-label={labels.parentLabel}
              value={goal.parentGoalId ?? ""}
              onChange={(e) => onChangeParent(e.target.value || null)}
              className={cn(
                "h-9 w-full rounded-md border border-lumen-border bg-lumen-bg px-2 text-sm text-lumen-text",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-h-11 max-md:text-base",
              )}
            >
              <option value="">{labels.parentNone}</option>
              {parentOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.periodKind !== undefined
                    ? `${labels.tree.kinds[goalKindOf(option.periodKind)]}: ${option.title}`
                    : option.title}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      <section aria-label={labels.todosHeading}>
        <h3 className={SUB_HEADING}>
          {labels.todosHeading}{" "}
          <span data-goal-todo-count className="tabular-nums">
            {node.todos.length}
          </span>
        </h3>
        {node.todos.length === 0 ? (
          <p className="text-xs text-lumen-text-secondary">
            {labels.todosEmpty}
          </p>
        ) : (
          <ul className="flex flex-col">
            {node.todos.map((todo) => (
              <li
                key={todo.id}
                className="group/todo flex items-center gap-1 rounded-lumen-sm transition-colors hover:bg-lumen-hover"
              >
                <TodoStatusCheckbox
                  status={todo.status}
                  onChange={(next) => onSetTodoStatus(todo.id, next)}
                  labels={labels.tree.statusLabels}
                  label={labels.tree.status}
                  itemName={todo.title}
                />
                {/* The name ticks the todo (#2388). */}
                <button
                  type="button"
                  onClick={() =>
                    onSetTodoStatus(todo.id, toggledTodoStatus(todo.status))
                  }
                  aria-label={(todo.status === "DONE"
                    ? labels.tree.formatMarkTodoOpen
                    : labels.tree.formatMarkTodoDone)(todo.title)}
                  // The whole row carries the hover, so the name adds none.
                  className={cn(
                    "min-w-0 flex-1 cursor-pointer truncate rounded-lumen-sm px-2 py-1.5 text-left text-[13px] max-md:min-h-11",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                    todo.status === "DONE"
                      ? "text-lumen-text-tertiary line-through"
                      : "text-lumen-text",
                  )}
                >
                  {todo.title}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTodo(todo.id)}
                  aria-label={labels.tree.formatOpenTodo(todo.title)}
                  title={labels.tree.formatOpenTodo(todo.title)}
                  className={TODO_ROW_ICON}
                >
                  <Pencil size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        {onLinkTodos && (
          <Button
            size="sm"
            variant="secondary"
            onClick={onLinkTodos}
            leadingIcon={<Link2 size={14} aria-hidden />}
            className="mt-2 max-md:min-h-11"
          >
            {labels.linkTodos}
          </Button>
        )}
      </section>

      {(node.children.length > 0 || earlierChildren > 0) && (
        <section aria-label={labels.childrenHeading}>
          <h3 className={SUB_HEADING}>{labels.childrenHeading}</h3>
          {earlierChildren > 0 && (
            <p className="mb-1 text-xs text-lumen-text-secondary">
              {labels.formatEarlierChildren(earlierChildren)}
            </p>
          )}
          <ul className="flex flex-col">
            {node.children.map((child) => (
              <li key={child.goal.id}>
                <button
                  type="button"
                  onClick={() => onSelectGoal(child.goal.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lumen-sm px-2 py-1.5 text-left hover:bg-lumen-hover max-md:min-h-11",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-[13px] text-lumen-text">
                    {child.goal.title}
                  </span>
                  <GoalStatus node={child} labels={labels.tree} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-col items-start gap-2 border-t border-lumen-border pt-4">
        {!achievement.connected && (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onSetManualAchieved(goal.manualAchievedAt === null)
              }
              className="max-md:min-h-11"
            >
              {goal.manualAchievedAt === null
                ? labels.markAchieved
                : labels.unmarkAchieved}
            </Button>
            <p className="text-xs text-lumen-text-tertiary">
              {labels.manualHint}
            </p>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          leadingIcon={<Trash2 size={14} aria-hidden />}
          onClick={onDelete}
          className="text-lumen-danger max-md:min-h-11"
        >
          {labels.deleteGoal}
        </Button>
      </div>
    </div>
  );
}

/**
 * The goal's kind (#3123). A kind its child goals could not sit under is
 * offered disabled, and the sentence under the select says why — one sentence
 * per child kind in the way.
 */
function GoalKindField({
  goal,
  kind,
}: {
  goal: Goal;
  kind: GoalDetailKind;
}): React.JSX.Element {
  const noteId = useId();
  const current = goalKindOf(goal.periodKind);
  const blockedByChild = new Map<GoalKind, GoalKind[]>();
  for (const choice of kind.choices) {
    if (choice.blockedBy === null) continue;
    const list = blockedByChild.get(choice.blockedBy) ?? [];
    list.push(choice.kind);
    blockedByChild.set(choice.blockedBy, list);
  }
  const notes = [...blockedByChild].map(([child, kinds]) =>
    kind.labels.formatBlocked(
      kind.labels.options[child],
      kind.labels.joinKinds(kinds.map((k) => kind.labels.options[k])),
    ),
  );
  return (
    <div className="flex flex-col items-start gap-1.5">
      <label
        htmlFor={`${noteId}-select`}
        className="text-xs font-medium text-lumen-text-tertiary"
      >
        {kind.labels.heading}
      </label>
      <select
        id={`${noteId}-select`}
        data-goal-kind
        value={current}
        onChange={(e) => {
          const next = kind.choices.find((c) => c.kind === e.target.value);
          if (next && !next.current && next.blockedBy === null) {
            kind.onChange(next.kind);
          }
        }}
        aria-describedby={notes.length > 0 ? noteId : undefined}
        className={cn(
          "h-9 w-full rounded-md border border-lumen-border bg-lumen-bg px-2 text-sm text-lumen-text",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-h-11 max-md:text-base",
        )}
      >
        {kind.choices.map((choice) => (
          <option
            key={choice.kind}
            value={choice.kind}
            disabled={choice.blockedBy !== null}
          >
            {kind.labels.options[choice.kind]}
          </option>
        ))}
      </select>
      {notes.length > 0 && (
        <p
          id={noteId}
          className="text-xs leading-relaxed text-lumen-text-secondary"
        >
          {notes.join(" ")}
        </p>
      )}
    </div>
  );
}

/**
 * The two days as a draft, saved as a pair when the focus leaves them (or on
 * Enter): saving each field on its own change would write a half-moved range,
 * and the column's CHECK refuses one day alone (0044). A pair that is
 * incomplete or backwards is said and not saved; clearing both goes back to
 * the period's days — except on a goal with no period (#3123), which has none
 * to go back to, so that is said and not saved either.
 */
function GoalRangeFields({
  saved,
  range,
}: {
  saved: { startDate: string; endDate: string } | null;
  range: GoalDetailRange;
}): React.JSX.Element {
  const free = range.periodStart === null || range.periodEnd === null;
  const [start, setStart] = useState(
    saved?.startDate ?? range.periodStart ?? "",
  );
  const [end, setEnd] = useState(saved?.endDate ?? range.periodEnd ?? "");
  const noteId = useId();
  const problem =
    (start === "") !== (end === "")
      ? range.labels.incomplete
      : free && start === ""
        ? range.labels.freeCleared
        : start !== "" && end < start
          ? range.labels.reversed
          : null;

  // Enter saves, and the blur that follows would save the same pair again
  // (a second undo step) before the saved value comes back. Editing a field
  // clears it, so a failed save can be retried after a change.
  const sent = useRef<string | null>(null);
  const save = (value: GoalDetailRangeValue): void => {
    const signature = `${value.startDate ?? ""}|${value.endDate ?? ""}`;
    if (sent.current === signature) return;
    sent.current = signature;
    range.onSave(value);
  };
  const commit = (): void => {
    if (problem) return;
    if (start === "" && end === "") {
      if (saved) {
        save({ startDate: null, endDate: null });
      } else {
        // Nothing of its own to clear: show the period's days again, which
        // is what the note under the fields says they are.
        setStart(range.periodStart ?? "");
        setEnd(range.periodEnd ?? "");
      }
      return;
    }
    const unchanged = saved
      ? start === saved.startDate && end === saved.endDate
      : start === range.periodStart && end === range.periodEnd;
    if (!unchanged) save({ startDate: start, endDate: end });
  };

  const field = cn(
    "h-9 min-w-0 flex-1 rounded-md border bg-lumen-bg px-2 text-sm tabular-nums text-lumen-text",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-h-11 max-md:text-base",
    problem ? "border-lumen-warning" : "border-lumen-border",
  );
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (isImeComposing(e)) return;
    if (e.key === "Enter") commit();
  };

  return (
    <fieldset
      data-goal-range
      className="flex flex-col gap-1.5"
      onBlur={(e) => {
        // Moving between the two fields is still editing the pair.
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        commit();
      }}
    >
      <legend className="mb-1.5 text-xs font-medium text-lumen-text-tertiary">
        {range.labels.heading}
      </legend>
      <div className="flex items-center gap-1.5">
        <input
          type="date"
          value={start}
          max={end || undefined}
          onChange={(e) => {
            sent.current = null;
            setStart(e.target.value);
          }}
          onKeyDown={onKeyDown}
          aria-label={range.labels.start}
          aria-describedby={noteId}
          aria-invalid={problem ? true : undefined}
          className={field}
        />
        <span aria-hidden className="shrink-0 text-lumen-text-tertiary">
          –
        </span>
        <input
          type="date"
          value={end}
          min={start || undefined}
          onChange={(e) => {
            sent.current = null;
            setEnd(e.target.value);
          }}
          onKeyDown={onKeyDown}
          aria-label={range.labels.end}
          aria-describedby={noteId}
          aria-invalid={problem ? true : undefined}
          className={field}
        />
      </div>
      <p
        id={noteId}
        className={cn(
          "text-xs leading-relaxed",
          problem ? "text-lumen-warning" : "text-lumen-text-secondary",
        )}
      >
        {problem ??
          (free
            ? range.labels.freeNote
            : saved
              ? range.labels.ownNote
              : range.labels.periodNote)}
      </p>
    </fieldset>
  );
}
