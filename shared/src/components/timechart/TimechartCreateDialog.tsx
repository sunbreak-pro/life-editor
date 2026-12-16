import { useId, useRef, useState } from "react";
import type { GoalKind, GoalPeriodKind } from "../../types/goal";
import { BottomSheet } from "../BottomSheet";
import { Button } from "../Button";
import { cn } from "../cn";
import { Modal } from "../Modal";
import { isImeComposing } from "../../utils/imeGuard";
import { addDaysKey } from "../../utils/scheduleGridLayout";
import {
  TIMECHART_FREE_PERIOD_DAYS,
  type TimechartNewGoal,
} from "./TimechartAddMenu";

/*
 * 「タイムチャートを作る」 (#3004): list a goal as a chart of its own, either
 * one that exists or a new one made here. A centred dialog on Desktop and a
 * sheet from the bottom on a phone, as the prototype draws it.
 *
 * Picking a goal lists it and changes nothing else about it, so its period is
 * only shown. With no goal picked, the dialog makes one, the way the add box
 * does (#3123): a name and a kind; with no kind, a first day (today) and a
 * last day (30 days on) of its own; with a year, month or week, the one that
 * holds today. A new goal goes at the top, with no goal above it.
 *
 * The host does the write and says when it fails; the dialog stays open with
 * what was typed in it. While the write is on its way the dialog does not
 * close (Esc, the backdrop, 「キャンセル」): the host opens the chart when the
 * write lands, which would come after the dialog was gone.
 *
 * Pure presentation (§6.4).
 */

/** What 「作る」 asks the host to do. */
export type TimechartChartDraft =
  | { kind: "existing"; goalId: string }
  | { kind: "new"; goal: TimechartNewGoal };

export interface TimechartCreateGoalOption {
  id: string;
  /** "Year: Pass the exam", as the select lists it. */
  label: string;
  /** The goal's period, shown once it is picked. */
  period: string;
}

export interface TimechartCreateDialogLabels {
  title: string;
  close: string;
  goalLabel: string;
  /** The select's first option: no goal, make a new one. */
  goalNone: string;
  goalHint: string;
  nameLabel: string;
  namePlaceholder: string;
  kindLabel: string;
  /** "None" / "Year" / "Month" / "Week". */
  kinds: Readonly<Record<GoalKind, string>>;
  /** Under the kind while it is none. */
  freeNote: string;
  /** Under the kind while it is a year, month or week: the period it gets. */
  formatPeriodNote: (period: string) => string;
  /** 「今年の目標」 — the period holding today, by kind. */
  periods: Readonly<Record<GoalPeriodKind, string>>;
  rangeLabel: string;
  startLabel: string;
  endLabel: string;
  /** The last day is before the first, so nothing can be made. */
  reversed: string;
  cancel: string;
  submit: string;
  submitting: string;
}

export interface TimechartCreateDialogProps {
  /** The goals that may be listed: live, and not listed yet. */
  goalOptions: readonly TimechartCreateGoalOption[];
  /** Resolves true when the write landed; the host then opens the chart. */
  onCreate: (draft: TimechartChartDraft) => Promise<boolean>;
  onClose: () => void;
  /** `YYYY-MM-DD` — the first day a new goal with no period starts on. */
  todayKey: string;
  narrow: boolean;
  labels: TimechartCreateDialogLabels;
}

const KIND_CHOICES: readonly GoalKind[] = ["free", "year", "month", "week"];

export function TimechartCreateDialog({
  goalOptions,
  onCreate,
  onClose,
  todayKey,
  narrow,
  labels,
}: TimechartCreateDialogProps): React.JSX.Element {
  const [goalId, setGoalId] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<GoalKind>("free");
  const [startDate, setStartDate] = useState(todayKey);
  const [endDate, setEndDate] = useState(() =>
    addDaysKey(todayKey, TIMECHART_FREE_PERIOD_DAYS),
  );
  const [busy, setBusy] = useState(false);
  // The state is a render behind a key or a click in the same tick.
  const busyRef = useRef(false);
  const ids = {
    goal: useId(),
    goalHint: useId(),
    name: useId(),
    kind: useId(),
    kindNote: useId(),
    reversed: useId(),
  };

  const picked = goalOptions.find((o) => o.id === goalId) ?? null;
  const free = kind === "free";
  const rangeProblem =
    !picked && free && (startDate === "" || endDate === "" || endDate < startDate);
  const blank = !picked && title.trim() === "";
  const cannot = blank || rangeProblem;

  const close = (): void => {
    if (busyRef.current) return;
    onClose();
  };

  const submit = async (): Promise<void> => {
    if (cannot || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let ok: boolean;
    try {
      ok = await onCreate(
        picked
          ? { kind: "existing", goalId: picked.id }
          : {
              kind: "new",
              goal: {
                title: title.trim(),
                periodKind: free ? null : kind,
                parentGoalId: null,
                range: free ? { startDate, endDate } : null,
              },
            },
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (ok) onClose();
  };

  const field = cn(
    "h-9 w-full rounded-lumen-sm border border-lumen-border bg-lumen-bg px-2 text-sm text-lumen-text",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:min-h-11 max-md:text-base",
  );
  const fieldLabel = "text-xs font-medium text-lumen-text-tertiary";
  const note = "text-xs leading-relaxed text-lumen-text-secondary";

  const body = (
    <div data-timechart-create className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={ids.goal} className={fieldLabel}>
          {labels.goalLabel}
        </label>
        <select
          id={ids.goal}
          value={goalId}
          onChange={(e) => setGoalId(e.target.value)}
          aria-describedby={ids.goalHint}
          className={field}
        >
          <option value="">{labels.goalNone}</option>
          {goalOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        <p id={ids.goalHint} className={note}>
          {picked ? picked.period : labels.goalHint}
        </p>
      </div>

      {!picked && (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.name} className={fieldLabel}>
              {labels.nameLabel}
            </label>
            <input
              id={ids.name}
              // The dialog opens to be typed into.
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
              placeholder={labels.namePlaceholder}
              className={field}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.kind} className={fieldLabel}>
              {labels.kindLabel}
            </label>
            <select
              id={ids.kind}
              value={kind}
              onChange={(e) => {
                const next = KIND_CHOICES.find((k) => k === e.target.value);
                if (next) setKind(next);
              }}
              aria-describedby={ids.kindNote}
              className={field}
            >
              {KIND_CHOICES.map((k) => (
                <option key={k} value={k}>
                  {labels.kinds[k]}
                </option>
              ))}
            </select>
            <p id={ids.kindNote} className={note}>
              {free
                ? labels.freeNote
                : labels.formatPeriodNote(labels.periods[kind])}
            </p>
          </div>
          {free && (
            <fieldset className="flex flex-col gap-1">
              <legend className={cn(fieldLabel, "mb-1")}>
                {labels.rangeLabel}
              </legend>
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label={labels.startLabel}
                  value={startDate}
                  max={endDate || undefined}
                  onChange={(e) => setStartDate(e.target.value)}
                  aria-invalid={rangeProblem ? true : undefined}
                  aria-describedby={rangeProblem ? ids.reversed : undefined}
                  className={cn(field, "min-w-0 flex-1")}
                />
                <span aria-hidden className="shrink-0 text-lumen-text-tertiary">
                  –
                </span>
                <input
                  type="date"
                  aria-label={labels.endLabel}
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(e) => setEndDate(e.target.value)}
                  aria-invalid={rangeProblem ? true : undefined}
                  aria-describedby={rangeProblem ? ids.reversed : undefined}
                  className={cn(field, "min-w-0 flex-1")}
                />
              </div>
              {rangeProblem && (
                <p id={ids.reversed} className="text-xs text-lumen-warning">
                  {labels.reversed}
                </p>
              )}
            </fieldset>
          )}
        </>
      )}

      <div className="flex justify-end gap-2 border-t border-lumen-border pt-3">
        <Button
          size="sm"
          variant="ghost"
          onClick={close}
          disabled={busy}
          className="max-md:min-h-11"
        >
          {labels.cancel}
        </Button>
        <Button
          size="sm"
          variant="primary"
          onClick={() => void submit()}
          disabled={cannot}
          busy={busy}
          busyLabel={labels.submitting}
          className="max-md:min-h-11"
        >
          {labels.submit}
        </Button>
      </div>
    </div>
  );

  return narrow ? (
    <BottomSheet
      open
      onClose={close}
      title={labels.title}
      closeLabel={labels.close}
    >
      {body}
    </BottomSheet>
  ) : (
    <Modal open onClose={close} title={labels.title} size="md">
      {body}
    </Modal>
  );
}
