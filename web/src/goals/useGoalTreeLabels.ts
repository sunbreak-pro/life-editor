import { useMemo } from "react";
import {
  useTranslation,
  type GoalDetailLabels,
  type GoalPeriodKind,
  type GoalTodoLinkScreenLabels,
  type GoalTreeLabels,
} from "@life-editor/shared";

/*
 * The goal panel's copy (#2108), resolved once for both hosts that show
 * `GoalDetailPanel`: the Schedule timechart (#3068) and the morning paper's
 * goals panel (#2286). Both open the linking screen too, whose `periodLabel`
 * is the linked goal's own, filled in where it opens. The keys keep their
 * `connect.goals.*` names from when Connect held the goal tree (#3005).
 */
export function useGoalTreeLabels(todayKey: string): {
  treeLabels: GoalTreeLabels;
  detailLabels: GoalDetailLabels;
  linkLabels: GoalTodoLinkScreenLabels;
} {
  const { t, i18n } = useTranslation();

  const treeLabels = useMemo<GoalTreeLabels>(() => {
    const kinds = ["year", "month", "week"] as const;
    const map = (fn: (kind: GoalPeriodKind) => string) =>
      Object.fromEntries(kinds.map((k) => [k, fn(k)])) as Record<
        GoalPeriodKind,
        string
      >;
    const locale = i18n.language.startsWith("ja") ? "ja-JP" : "en-US";
    // "10/28", or "2027/1/5" for a day outside this year (#2366).
    const formatDay = (dayKey: string): string => {
      const [y, m, d] = dayKey.split("-").map(Number);
      if (!y || !m || !d) return dayKey;
      return new Date(y, m - 1, d).toLocaleDateString(locale, {
        ...(dayKey.slice(0, 4) === todayKey.slice(0, 4)
          ? {}
          : { year: "numeric" }),
        month: "numeric",
        day: "numeric",
      });
    };
    return {
      kinds: map((k) => t(`connect.goals.kinds.${k}`)),
      formatDateRange: (startDate, endDate) =>
        t("connect.goals.dateRange", {
          start: formatDay(startDate),
          end: formatDay(endDate),
        }),
      achieved: t("connect.goals.achieved"),
      unconnected: t("connect.goals.unconnected"),
      formatProgress: (done, total) =>
        t("connect.goals.progress", { done, total }),
      status: t("todoDetail.status"),
      statusLabels: {
        statusNotStarted: t("todoDetail.statusNotStarted"),
        statusDone: t("todoDetail.statusDone"),
      },
      formatOpenTodo: (title) => t("connect.goals.openTodo", { title }),
      formatMarkTodoDone: (title) => t("connect.goals.markTodoDone", { title }),
      formatMarkTodoOpen: (title) => t("connect.goals.markTodoOpen", { title }),
      formatChildGoal: (kind) => t("connect.goals.childGoal", { kind }),
    };
  }, [t, i18n.language, todayKey]);

  const detailLabels = useMemo<GoalDetailLabels>(
    () => ({
      titleLabel: t("connect.goals.titleLabel"),
      parentLabel: t("connect.goals.parentLabel"),
      parentNone: t("connect.goals.parentNone"),
      unlinkParent: t("connect.goals.unlinkParent"),
      formatUnlinkParent: (title) =>
        t("connect.goals.unlinkParentLabel", { title }),
      todosHeading: t("connect.goals.todosHeading"),
      todosEmpty: t("connect.goals.todosEmpty"),
      linkTodos: t("goalLink.heading"),
      childrenHeading: t("connect.goals.childrenHeading"),
      formatEarlierChildren: (count) =>
        t("connect.goals.earlierChildren", { count }),
      markAchieved: t("connect.goals.markAchieved"),
      unmarkAchieved: t("connect.goals.unmarkAchieved"),
      manualHint: t("connect.goals.manualHint"),
      deleteGoal: t("connect.goals.deleteGoal"),
      formatPeriod: (kind, key) => t("connect.goals.period", { kind, key }),
      tree: treeLabels,
    }),
    [t, treeLabels],
  );

  const linkLabels = useMemo<GoalTodoLinkScreenLabels>(
    () => ({
      heading: t("goalLink.heading"),
      periodLabel: "",
      search: t("goalLink.search"),
      listLabel: t("goalLink.todoList"),
      empty: t("goalLink.empty"),
      noMatch: t("goalLink.noMatch"),
      done: t("goalLink.done"),
      previewHeading: t("goalLink.previewHeading"),
      achievementLost: t("goalLink.achievementLost"),
      save: t("goalLink.save"),
      saving: t("goalLink.saving"),
      cancel: t("goalLink.cancel"),
      saveFailed: t("goalLink.saveFailed"),
      unconnected: t("goalLink.unconnected"),
      achieved: t("goalLink.achieved"),
      becomesAchieved: t("goalLink.becomesAchieved"),
      losesAchievement: t("goalLink.losesAchievement"),
    }),
    [t],
  );

  return { treeLabels, detailLabels, linkLabels };
}
