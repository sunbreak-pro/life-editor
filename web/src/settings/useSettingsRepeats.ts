import { useCallback, useMemo, useState } from "react";
import {
  buildWeekdayLabels,
  todayCalendarKey,
  useMinuteClock,
  useRoutineContext,
  useToastOptional,
  useTranslation,
  type ConfirmRequest,
  type FrequencyLabelCopy,
  type RepeatListRow,
  type SettingsRepeatListStatus,
} from "@life-editor/shared";
import { buildRepeatRows } from "../schedule/repeatRows";
import { formatFullDay } from "../schedule/scheduleCopy";
import { deleteRepeatSeries } from "../schedule/repeatSeriesWrites";

/*
 * The Settings "繰り返し" card's host half (#3040). Runs inside the card's own
 * RoutineProvider (SettingsScreen mounts one around the card only, the way
 * ItemPanelHost mounts the Schedule chain outside its section), so the list,
 * its Realtime domain and the delete are the Schedule's own: the Provider's
 * `deleteRoutine` drops the row optimistically, soft-deletes, records the undo
 * and puts the row back when the write is lost.
 */

export interface UseSettingsRepeatsArgs {
  /** The screen's one in-app question (useConfirmDialog). */
  askConfirm: (request: ConfirmRequest) => Promise<boolean>;
  /** The UI language, for the next date's format. */
  language: string;
}

export interface SettingsRepeats {
  status: SettingsRepeatListStatus;
  rows: RepeatListRow[];
  /** The rows whose delete is running — more than one when they overlap. */
  deletingIds: ReadonlySet<string>;
  deleteRepeat: (id: string) => void;
}

/** No calendar is on screen here, so there is no visible range to re-read. */
const NO_RANGE_RELOAD = (): void => {};

export function useSettingsRepeats({
  askConfirm,
  language,
}: UseSettingsRepeatsArgs): SettingsRepeats {
  const { t } = useTranslation();
  const toast = useToastOptional();
  const { routines, isLoading, error, deleteRoutine } = useRoutineContext();
  const { now } = useMinuteClock();
  const listDate = useMemo(() => todayCalendarKey(now), [now]);
  // A set, not one id (#3048): a second delete started while the first runs
  // would otherwise have its busy mark cleared when the first one finishes.
  const [deletingIds, setDeletingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  // A list already on screen stays through a re-read or a failed one: it is
  // at worst one Realtime bump stale, which beats a skeleton or an error card.
  const status: SettingsRepeatListStatus =
    routines.length > 0
      ? "ready"
      : error != null
        ? "error"
        : isLoading
          ? "loading"
          : "ready";

  const rows = useMemo<RepeatListRow[]>(() => {
    const freq: FrequencyLabelCopy = {
      daily: t("scheduleScreen.frequencyDaily"),
      weekdaysFallback: t("scheduleScreen.frequencyWeekdays"),
      intervalEvery: t("scheduleScreen.intervalEvery"),
      intervalDays: t("scheduleScreen.intervalDays"),
    };
    return buildRepeatRows(routines, listDate, {
      freq,
      weekdayLabels: buildWeekdayLabels(t),
      formatFullDay: (key) => formatFullDay(language, key),
      untitled: t("scheduleScreen.untitled"),
      weekly: (days) => t("scheduleScreen.repeatCycleWeekly", { days }),
    });
  }, [routines, listDate, t, language]);

  // The same write as the calendar's own series delete (deleteRepeatSeries,
  // which useRepeatMutations runs too), behind this card's own question.
  const deleteRepeat = useCallback(
    (id: string) => {
      void (async () => {
        const title =
          routines.find((r) => r.id === id)?.title ||
          t("scheduleScreen.untitled");
        const confirmed = await askConfirm({
          message: t("scheduleScreen.repeatDeleteConfirm", { name: title }),
          confirmLabel: t("scheduleScreen.delete"),
          cancelLabel: t("scheduleScreen.scopeCancel"),
          danger: true,
        });
        // Refusing writes nothing and re-reads nothing (#1279).
        if (!confirmed) return;
        setDeletingIds((prev) => new Set(prev).add(id));
        try {
          await deleteRepeatSeries({
            routineId: id,
            deleteRoutine,
            reload: NO_RANGE_RELOAD,
            onFailed: () =>
              toast?.showToast("danger", t("scheduleScreen.repeatDeleteFailed")),
          });
        } finally {
          setDeletingIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }
      })();
    },
    [routines, askConfirm, deleteRoutine, t, toast],
  );

  return { status, rows, deletingIds, deleteRepeat };
}
