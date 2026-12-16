import { useId, useRef, useState } from "react";
import { ListTodo, Plus, Target, X } from "lucide-react";
import { cn } from "../cn";
import { Button } from "../Button";
import { Menu, MenuItem } from "../Menu";
import type { GoalKind, GoalPeriodKind } from "../../types/goal";
import { goalKindOf } from "../../utils/goalAchievement";
import { isImeComposing } from "../../utils/imeGuard";
import { addDaysKey } from "../../utils/scheduleGridLayout";

/*
 * The timechart's 「追加」 (#3068): a menu on the toolbar offering a goal or a
 * todo, and the one-line box that takes it, under the toolbar as the
 * prototype draws it.
 *
 * A goal takes its title, its period (the one holding today, as on the
 * morning paper) and, optionally, a goal above it. Or, with 「期間を決める」
 * (#3123), no period: a first day (today) and a last day (30 days on) of its
 * own, and no goal above it — one with no period is always at the top. A todo takes its title and,
 * optionally, a day; with a goal picked on the chart, it is linked to that
 * goal, and the box says so.
 *
 * On a goal's own chart (#3004) what is added must hang under that goal, or
 * it would not be drawn there: the host links a todo to the goal when no
 * other is picked, and asks a new goal for a goal above (`requireParent`).
 *
 * Pure presentation (§6.4): the host writes and says what failed; a write that
 * fails leaves the box open with the typing in it.
 */

export type TimechartAddKind = "goal" | "todo";

export interface TimechartAddLabels {
  add: string;
  /** Names the menu. */
  menuLabel: string;
  addGoal: string;
  addTodo: string;
  goalBadge: string;
  todoBadge: string;
  /** The badge when the todo goes under the picked goal. */
  formatTodoUnder: (goalTitle: string) => string;
  goalPlaceholder: string;
  todoPlaceholder: string;
  periodLabel: string;
  /**
   * 「今週の目標」 — the period holding today, by kind; 「期間を決める」 for a
   * goal with days of its own (#3123).
   */
  periods: Readonly<Record<GoalKind, string>>;
  /** The two days of a goal with no period. */
  startLabel: string;
  endLabel: string;
  /** The last day is before the first, so it cannot be added. */
  reversed: string;
  parentLabel: string;
  parentNone: string;
  kinds: Readonly<Record<GoalKind, string>>;
  dateLabel: string;
  submit: string;
  submitting: string;
  cancel: string;
}

export interface TimechartAddParentOption {
  id: string;
  title: string;
  periodKind: GoalPeriodKind | null;
}

export interface TimechartAddMenuProps {
  onPick: (kind: TimechartAddKind) => void;
  /**
   * Offer a goal (default). Off on a goal's own chart (#3004) when no new
   * goal could hang under it, so one added there would not be drawn.
   */
  canAddGoal?: boolean;
  narrow: boolean;
  labels: TimechartAddLabels;
}

export function TimechartAddMenu({
  onPick,
  canAddGoal = true,
  narrow,
  labels,
}: TimechartAddMenuProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const pick = (kind: TimechartAddKind): void => {
    setOpen(false);
    onPick(kind);
  };
  return (
    <div className="relative shrink-0">
      <Button
        ref={trigger}
        size="sm"
        variant="primary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        leadingIcon={<Plus size={14} aria-hidden />}
        className={narrow ? "min-h-11" : undefined}
      >
        {labels.add}
      </Button>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={trigger}
        align="end"
        label={labels.menuLabel}
      >
        {canAddGoal && (
          <MenuItem
            icon={<Target size={14} aria-hidden />}
            onSelect={() => pick("goal")}
          >
            {labels.addGoal}
          </MenuItem>
        )}
        <MenuItem
          icon={<ListTodo size={14} aria-hidden />}
          onSelect={() => pick("todo")}
        >
          {labels.addTodo}
        </MenuItem>
      </Menu>
    </div>
  );
}

export interface TimechartNewGoal {
  title: string;
  /** Null for a goal with no period (#3123), which then has `range`. */
  periodKind: GoalPeriodKind | null;
  parentGoalId: string | null;
  /** The days of a goal with no period; null for one with a period. */
  range: { startDate: string; endDate: string } | null;
}

export interface TimechartNewTodo {
  title: string;
  /** `YYYY-MM-DD`, or null for none. */
  date: string | null;
}

export interface TimechartAddBoxProps {
  kind: TimechartAddKind;
  /** The goal picked on the chart: a todo is linked to it. */
  linkGoal: {
    id: string;
    title: string;
    periodKind: GoalPeriodKind | null;
  } | null;
  /** The goals a new goal of `periodKind` may hang under. */
  parentOptions: (periodKind: GoalPeriodKind) => TimechartAddParentOption[];
  /**
   * A new goal must hang under one of `parentOptions` (#3004: on a goal's own
   * chart, so it is drawn there). Only the kinds with a goal to hang under
   * are offered, never 「期間を決める」 (a goal with no period has none),
   * and the goal above has no "none".
   */
  requireParent?: boolean;
  /** Resolves true when the write landed. */
  onCreateGoal: (goal: TimechartNewGoal) => Promise<boolean>;
  onCreateTodo: (todo: TimechartNewTodo) => Promise<boolean>;
  onClose: () => void;
  /** `YYYY-MM-DD` — the first day a goal with no period starts on. */
  todayKey: string;
  narrow: boolean;
  labels: TimechartAddLabels;
}

/**
 * The next shorter period: what a goal added under `kind` usually is. Under a
 * goal with no period (#3123), a month.
 */
function shorterKind(kind: GoalPeriodKind | null): GoalPeriodKind {
  if (kind === null) return "month";
  return kind === "year" ? "month" : "week";
}

const ADD_KINDS: readonly GoalKind[] = ["year", "month", "week", "free"];
const PERIOD_KINDS: readonly GoalPeriodKind[] = ["year", "month", "week"];

/**
 * A new goal with no period runs for this many days after today (#3123), here
 * and in 「タイムチャートを作る」 (#3004).
 */
export const TIMECHART_FREE_PERIOD_DAYS = 30;

export function TimechartAddBox({
  kind,
  linkGoal,
  parentOptions,
  requireParent = false,
  onCreateGoal,
  onCreateTodo,
  onClose,
  todayKey,
  narrow,
  labels,
}: TimechartAddBoxProps): React.JSX.Element {
  const isGoal = kind === "goal";
  // With a goal picked, a new goal starts as its child: one period shorter,
  // under it — when it may hang there at all.
  const [pickedKind, setGoalKind] = useState<GoalKind>(() =>
    linkGoal ? shorterKind(linkGoal.periodKind) : "week",
  );
  const kindChoices: readonly GoalKind[] = requireParent
    ? PERIOD_KINDS.filter((k) => parentOptions(k).length > 0)
    : ADD_KINDS;
  const goalKind: GoalKind = kindChoices.includes(pickedKind)
    ? pickedKind
    : (kindChoices[0] ?? pickedKind);
  const periodKind: GoalPeriodKind | null =
    goalKind === "free" ? null : goalKind;
  const [startDate, setStartDate] = useState(todayKey);
  const [endDate, setEndDate] = useState(() =>
    addDaysKey(todayKey, TIMECHART_FREE_PERIOD_DAYS),
  );
  const [parentId, setParentId] = useState<string>(() =>
    linkGoal &&
    parentOptions(shorterKind(linkGoal.periodKind)).some(
      (o) => o.id === linkGoal.id,
    )
      ? linkGoal.id
      : "",
  );
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  // A goal with no period takes no goal above it, so none is offered.
  const options = isGoal && periodKind !== null ? parentOptions(periodKind) : [];
  // A parent the new period cannot hang under is dropped, not sent; where one
  // is required, the first that may hold it stands in.
  const parent = options.some((o) => o.id === parentId)
    ? parentId
    : requireParent
      ? (options[0]?.id ?? "")
      : "";
  const blank = title.trim() === "" || (isGoal && requireParent && !parent);
  const free = isGoal && periodKind === null;
  const rangeProblem =
    free && (startDate === "" || endDate === "" || endDate < startDate);
  const reversedNoteId = useId();

  const submit = async (): Promise<void> => {
    const text = title.trim();
    if (!text || busy || rangeProblem) return;
    setBusy(true);
    const ok = isGoal
      ? await onCreateGoal({
          title: text,
          periodKind,
          parentGoalId: periodKind === null ? null : parent || null,
          range: periodKind === null ? { startDate, endDate } : null,
        })
      : await onCreateTodo({ title: text, date: date || null });
    setBusy(false);
    if (ok) onClose();
  };

  const field = cn(
    "rounded-lumen-sm border border-lumen-border bg-lumen-bg px-2 text-sm text-lumen-text",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
    narrow ? "h-11 text-base" : "h-7",
  );
  const badge = isGoal
    ? labels.goalBadge
    : linkGoal
      ? labels.formatTodoUnder(linkGoal.title)
      : labels.todoBadge;

  return (
    <div
      role="group"
      aria-label={isGoal ? labels.addGoal : labels.addTodo}
      data-timechart-add-box={kind}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || isImeComposing(e)) return;
        e.stopPropagation();
        onClose();
      }}
      className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-lumen-md border border-lumen-border bg-lumen-bg-secondary p-2"
    >
      <span className="inline-flex max-w-full shrink-0 items-center gap-1 truncate rounded-full border border-lumen-border px-2 py-0.5 text-xs text-lumen-briefing-kohaku">
        {isGoal ? (
          <Target aria-hidden className="size-3.5 shrink-0" />
        ) : (
          <ListTodo aria-hidden className="size-3.5 shrink-0" />
        )}
        <span className="truncate">{badge}</span>
      </span>
      {isGoal && (
        <select
          aria-label={labels.periodLabel}
          value={goalKind}
          onChange={(e) => {
            const next = ADD_KINDS.find((k) => k === e.target.value);
            if (next) setGoalKind(next);
          }}
          className={field}
        >
          {kindChoices.map((k) => (
            <option key={k} value={k}>
              {labels.periods[k]}
            </option>
          ))}
        </select>
      )}
      {free && (
        <>
          <input
            type="date"
            aria-label={labels.startLabel}
            value={startDate}
            max={endDate || undefined}
            onChange={(e) => setStartDate(e.target.value)}
            aria-invalid={rangeProblem ? true : undefined}
            aria-describedby={rangeProblem ? reversedNoteId : undefined}
            className={field}
          />
          <input
            type="date"
            aria-label={labels.endLabel}
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => setEndDate(e.target.value)}
            aria-invalid={rangeProblem ? true : undefined}
            aria-describedby={rangeProblem ? reversedNoteId : undefined}
            className={field}
          />
        </>
      )}
      {isGoal && options.length > 0 && (
        <select
          aria-label={labels.parentLabel}
          value={parent}
          onChange={(e) => setParentId(e.target.value)}
          className={cn(field, "max-w-[14rem]")}
        >
          {!requireParent && <option value="">{labels.parentNone}</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {`${labels.kinds[goalKindOf(o.periodKind)]}: ${o.title}`}
            </option>
          ))}
        </select>
      )}
      <input
        id={titleId}
        // The box opens to be typed into.
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={isGoal ? labels.goalPlaceholder : labels.todoPlaceholder}
        aria-label={isGoal ? labels.addGoal : labels.addTodo}
        className={cn(field, "min-w-[8rem] flex-1", narrow && "basis-full")}
      />
      {!isGoal && (
        <input
          type="date"
          aria-label={labels.dateLabel}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={field}
        />
      )}
      <Button
        size="sm"
        variant="primary"
        onClick={() => void submit()}
        disabled={blank || rangeProblem}
        busy={busy}
        busyLabel={labels.submitting}
        className={narrow ? "min-h-11" : undefined}
      >
        {labels.submit}
      </Button>
      <button
        type="button"
        onClick={onClose}
        aria-label={labels.cancel}
        title={labels.cancel}
        className="grid size-7 shrink-0 place-items-center rounded-lumen-sm text-lumen-text-tertiary hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:size-11"
      >
        <X aria-hidden className="size-3.5" />
      </button>
      {rangeProblem && (
        <p
          id={reversedNoteId}
          className="basis-full text-xs text-lumen-warning"
        >
          {labels.reversed}
        </p>
      )}
    </div>
  );
}
