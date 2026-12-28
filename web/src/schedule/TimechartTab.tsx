import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ArrowLeft, ListFilter } from "lucide-react";
import {
  BottomSheet,
  buildTagMemberIds,
  buildTimechartCards,
  cn,
  DEFAULT_TIMECHART_FILTER,
  formatGoalPeriod,
  GoalDeleteDialog,
  GoalDetailPanel,
  goalDaySpan,
  goalKindChoices,
  goalKindOf,
  goalParentOptions,
  goalPeriodBounds,
  GoalTodoLinkScreen,
  ItemPanelProvider,
  Modal,
  newGoalParentOptions,
  RightSidebarPortal,
  TimechartAddBox,
  TimechartAddMenu,
  TimechartChartHeading,
  TimechartChartList,
  TimechartCreateDialog,
  TimechartFilterPanel,
  timechartFilterCount,
  timechartGoalNode,
  timechartGoalSubtree,
  timechartOpening,
  TimechartView,
  toGoalLinkState,
  todayDateKey,
  useDomainLoad,
  useItemPanelOptional,
  useMediaQuery,
  useRightSidebarOptional,
  useSyncDomains,
  useTranslation,
  WIDE_QUERY,
  WikiTagsUnifiedContext,
  type DataService,
  type Goal,
  type GoalDeleteDialogLabels,
  type GoalKind,
  type GoalPeriodKind,
  type ItemPanelOptions,
  type TimechartAddKind,
  type TimechartChart,
  type TimechartCreateGoalOption,
  type TimechartFilter,
  type TimechartGoalSort,
  type TimechartSelection,
} from "@life-editor/shared";
import { useGoalTreeLabels } from "../goals/useGoalTreeLabels";
import { SectionItemPanel } from "./ItemPanelHost";
import { useTimechartGoalMoves, type GoalRangeFields } from "./useTimechartGoalMoves";
import {
  useTimechartGoalWrites,
  type TimechartSources,
} from "./useTimechartGoalWrites";
import { useTimechartLabels } from "./useTimechartLabels";
import { useTimechartReorder } from "./useTimechartReorder";

/*
 * Schedule's Timechart tab host (#3003): the one place every goal is laid
 * out and edited since Connect's goal tab went (#3005). Reads every live goal,
 * the todo list and the links between them, and hands them to the pure
 * shared `TimechartView`, with the copy resolved here (§6.4). A goal's range
 * is written when its bar is moved (#3067, `useTimechartGoalMoves`), and the
 * order of the rows when one is moved by its grip (#3213,
 * `useTimechartReorder`).
 *
 * The side of the chart (#3068). Pressing a row picks it:
 *   - a goal's details are the shared `GoalDetailPanel`, with the goal's first
 *     and last day and its kind (none / year / month / week, #3123) added; Desktop puts it in the shell's right panel, a phone
 *     in a bottom sheet. Its date fields save through the bar's own path. Its
 *     「Todo をつなぐ」 opens the shared linking screen in a centred dialog at
 *     every width (#3005, as Connect did in #2613).
 *   - a todo opens the app's one todo editor (the ItemPanel the Schedule
 *     draws, #2218), over the chart at both widths.
 * With no goal picked, the right panel (a phone's drawer, opened from the
 * filter button) carries the legend, the goal order (#3005) and the filter.
 * Both are this tab's own state, apart from the calendar's, and start over on
 * each visit. 「追加」 on the toolbar adds a goal or a todo; the new row is
 * picked.
 *
 * Re-read on the `goals` / `todos` sync domains, so a goal set on the morning
 * paper or through MCP shows up without a reload. A re-read keeps the chart on
 * screen; only the first read shows the skeleton.
 *
 * "Today" is the Briefing's `todayDateKey()` (day-start aware), so a bar's
 * state agrees with the paper's.
 *
 * The list of charts (#3004). The tab opens on a list of cards: "all" (every
 * goal and todo, the chart above) and one per listed goal. A goal's chart is
 * that goal and what is under it; it is opened from its card, its row's
 * button or its details, and 「← 一覧」 goes back. Which chart is open is this
 * tab's own state and is not saved: each visit starts on the list, the
 * morning paper's 「タイムチャートで開く」 too. The title row of a goal's
 * chart takes it off the list, or lists one opened from its row or details;
 * opening it from there does not list it. An open goal that a read shows gone
 * (deleted here or elsewhere) sends the tab back to the list. What is added
 * on a goal's chart hangs under that goal, so it stays on that chart.
 */

const EMPTY_SOURCES: TimechartSources = { goals: [], links: [], todos: [] };

/** The open chart, and how many charts were opened before it (its key). */
interface OpenChart {
  chart: TimechartChart;
  seq: number;
}

const KIND_ORDER: Readonly<Record<GoalKind, number>> = {
  free: 0,
  year: 1,
  month: 2,
  week: 3,
};

/** The dialog's goals: longest kind first, then the earliest first day. */
function compareForDialog(a: Goal, b: Goal): number {
  const sa = goalDaySpan(a)?.start ?? "";
  const sb = goalDaySpan(b)?.start ?? "";
  return (
    KIND_ORDER[goalKindOf(a.periodKind)] - KIND_ORDER[goalKindOf(b.periodKind)] ||
    (sa === sb ? 0 : sa < sb ? -1 : 1) ||
    a.title.localeCompare(b.title)
  );
}

/** One read, with the link save's fence it started under. */
interface TimechartRead {
  sources: TimechartSources;
  fence: number;
}

interface TimechartTabProps {
  dataService: DataService;
  /** Where the todo editor's 「予定で見る」 and "[[" links go. */
  onNavigateToItem?: (target: {
    id: string;
    role: string;
    date?: string;
  }) => void;
}

/*
 * The todo editor gets a request slot of its own here rather than the app's:
 * the app-wide ItemPanelHost would mount a second Schedule stack, whose
 * unmount expires the section's undo entries (#3079). SectionItemPanel draws
 * the same panel against the Providers the section already has.
 */
export function TimechartTab(props: TimechartTabProps): React.JSX.Element {
  return (
    <ItemPanelProvider>
      <TimechartChart {...props} />
      <SectionItemPanel dataService={props.dataService} />
    </ItemPanelProvider>
  );
}

function TimechartChart({
  dataService,
  onNavigateToItem,
}: TimechartTabProps): React.JSX.Element {
  const { t } = useTranslation();
  const narrow = !useMediaQuery(WIDE_QUERY, true);
  const syncVersion = useSyncDomains("goals", "todos");
  const [reloadTick, setReloadTick] = useState(0);
  const [sources, setSources] = useState<TimechartSources>(EMPTY_SOURCES);
  const [hasLoaded, setHasLoaded] = useState(false);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const todayKey = todayDateKey();
  const copy = useTimechartLabels();
  // Before the read: its result lands through the writes' fence and ticks.
  const writes = useTimechartGoalWrites({
    dataService,
    sources,
    setSources,
    todayKey,
    reload,
  });

  const { isLoading, error } = useDomainLoad<TimechartRead>({
    domain: "Schedule timechart",
    dataService,
    version: syncVersion,
    anchor: reloadTick,
    // Until one read has landed there is no chart to keep, so a retry reports
    // its wait and the error card's button can say it is working (#2871).
    refetchReportsLoading: !hasLoaded,
    load: async (service) => {
      const fence = writes.readFence();
      const [goals, todos] = await Promise.all([
        service.fetchGoals(),
        service.fetchTodoTree(),
      ]);
      const links =
        goals.length > 0
          ? await service.fetchGoalTodoLinks(goals.map((g) => g.id))
          : [];
      return { sources: { goals, links, todos }, fence };
    },
    apply: ({ sources: next, fence }) => {
      // A read dropped by the fence brought nothing, and another is on its way:
      // calling the chart loaded would show it empty until then. An order saved
      // from before the tab was left can end under this mount's first read.
      if (writes.applyRead(next, fence)) setHasLoaded(true);
    },
    fallbackMessage: "Failed to load the timechart",
  });
  // Only when nothing ever arrived: after one good read, a failed re-read
  // keeps the last chart on screen.
  const loadFailed = error !== null && !hasLoaded;

  const patchGoal = useCallback(
    (goalId: string, fields: GoalRangeFields) =>
      setSources((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === goalId ? { ...g, ...fields } : g,
        ),
      })),
    [],
  );
  // The sources with the orders still being saved drawn over them. Only the
  // chart reads the order, so everything else here keeps to `sources`.
  const { sources: arranged, moveRow } = useTimechartReorder({
    dataService,
    sources,
    setSources,
    moveReadFence: writes.moveReadFence,
    reload,
  });
  const { goals, moveGoal, saveRange } = useTimechartGoalMoves({
    dataService,
    goals: arranged.goals,
    patchGoal,
    reload,
  });

  // ---- the filter: kinds, done, tags; and the goal order ----
  const [filter, setFilter] = useState<TimechartFilter>(
    DEFAULT_TIMECHART_FILTER,
  );
  const [sort, setSort] = useState<TimechartGoalSort>("standard");
  // The tags live in the Schedule section's WikiTags Provider; without it (a
  // standalone render) the tag filter simply has no tags to offer.
  const wikiTags = useContext(WikiTagsUnifiedContext);
  const allTags = wikiTags?.allTags;
  const allAssignments = wikiTags?.allAssignments;
  const filterTags = useMemo(
    () =>
      (allTags ?? [])
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((tag) => ({ id: tag.id, name: tag.name, color: tag.color })),
    [allTags],
  );
  // A tag deleted meanwhile stays out of the filter rather than emptying it.
  const liveTagIds = useMemo(() => {
    const live = new Set(filterTags.map((tag) => tag.id));
    return filter.tagIds.filter((id) => live.has(id));
  }, [filter.tagIds, filterTags]);
  const shownFilter = useMemo(
    () =>
      liveTagIds.length === filter.tagIds.length
        ? filter
        : { ...filter, tagIds: liveTagIds },
    [filter, liveTagIds],
  );
  const tagMembers = useMemo(
    () =>
      shownFilter.tagIds.length > 0
        ? buildTagMemberIds(allAssignments ?? [], shownFilter.tagIds)
        : null,
    [allAssignments, shownFilter.tagIds],
  );
  const filterCount = timechartFilterCount(shownFilter);

  // ---- the pick ----
  const [selection, setSelection] = useState<TimechartSelection | null>(null);
  const rightSidebar = useRightSidebarOptional();
  const sidebarOpen = rightSidebar?.isOpen ?? false;
  const itemPanel = useItemPanelOptional();
  const panelOptions = useMemo<ItemPanelOptions>(
    () =>
      onNavigateToItem
        ? {
            onOpenInSchedule: (target) =>
              onNavigateToItem(
                target.date === null
                  ? { id: target.id, role: target.role }
                  : { id: target.id, role: target.role, date: target.date },
              ),
            onNavigateToItem,
          }
        : {},
    [onNavigateToItem],
  );
  const openTodo = useCallback(
    (todoId: string) => {
      itemPanel?.openEdit({ role: "task", id: todoId }, panelOptions);
    },
    [itemPanel, panelOptions],
  );

  // The goal whose linking dialog is open.
  const [linkingGoalId, setLinkingGoalId] = useState<string | null>(null);
  const select = useCallback(
    (next: TimechartSelection | null) => {
      setSelection(next);
      setLinkingGoalId(null);
      if (!next) return;
      if (next.kind === "todo") {
        openTodo(next.todoId);
        return;
      }
      // Picking a goal with the panel shut would look like nothing happened.
      if (!narrow && !rightSidebar?.isOpen) rightSidebar?.open();
    },
    [narrow, rightSidebar, openTodo, setSelection],
  );
  const pickGoal = useCallback(
    (goalId: string) =>
      select({ key: `g:${goalId}`, kind: "goal", goalId }),
    [select],
  );

  // ---- which chart is open (#3004) ----
  const [adding, setAdding] = useState<{
    kind: TimechartAddKind;
    seq: number;
  } | null>(null);
  const [open, setOpen] = useState<OpenChart | null>(null);
  const [creating, setCreating] = useState(false);
  const showChart = useCallback(
    (chart: TimechartChart | null) => {
      // Another chart starts with nothing picked and nothing half-added.
      setSelection(null);
      setLinkingGoalId(null);
      setAdding(null);
      setOpen((prev) =>
        chart ? { chart, seq: (prev?.seq ?? 0) + 1 } : null,
      );
    },
    [setSelection, setAdding],
  );
  const openGoalChart = useCallback(
    (goalId: string) => showChart({ kind: "goal", goalId }),
    [showChart],
  );
  const openGoalId = open?.chart.kind === "goal" ? open.chart.goalId : null;
  const openGoal = openGoalId
    ? (goals.find((g) => g.id === openGoalId && !g.isDeleted) ?? null)
    : null;
  // An open goal deleted (here or elsewhere) sends the tab back to the list
  // once a read shows it gone — but not before the read that brings a goal
  // just made, as with the pick above.
  const seenOpenGoal = useRef<string | null>(null);
  const openGoalKnown = openGoal !== null;
  useEffect(() => {
    if (openGoalId === null) {
      seenOpenGoal.current = null;
      return;
    }
    if (openGoalKnown) {
      seenOpenGoal.current = openGoalId;
    } else if (seenOpenGoal.current === openGoalId) {
      seenOpenGoal.current = null;
      showChart(null);
    }
  }, [openGoalId, openGoalKnown, showChart]);
  // On a goal's chart, the goals under it: what is added there hangs under
  // one of them, or it would not be drawn.
  const openSubtree = useMemo(
    () => (openGoalId ? timechartGoalSubtree(goals, openGoalId) : null),
    [goals, openGoalId],
  );

  // The todo editor writes through the section's Providers, which this chart
  // does not read from; once it shuts, re-read and let its row go, so the pick
  // lasts as long as the editor.
  const editorOpen = itemPanel?.request != null;
  const wasEditorOpen = useRef(editorOpen);
  useEffect(() => {
    if (wasEditorOpen.current && !editorOpen) {
      reload();
      setSelection((current) => (current?.kind === "todo" ? null : current));
    }
    wasEditorOpen.current = editorOpen;
  }, [editorOpen, reload]);

  const goalNode = useMemo(
    () =>
      selection?.kind === "goal"
        ? timechartGoalNode({
            goalId: selection.goalId,
            goals,
            links: sources.links,
            todos: sources.todos,
            untitled: t("common.untitled"),
          })
        : null,
    [selection, goals, sources.links, sources.todos, t],
  );
  // A picked goal deleted (here or elsewhere) lets go once a read shows it
  // gone — but not before the read that brings a goal just added. "Seen" is
  // kept per goal: a goal added while another was picked has not been read
  // yet, and the other one having been seen must not let it go.
  const pickedGoalId = selection?.kind === "goal" ? selection.goalId : null;
  const pickedGoalKnown = goals.some((g) => g.id === pickedGoalId);
  const seenPickedGoal = useRef<string | null>(null);
  useEffect(() => {
    if (pickedGoalId === null) {
      seenPickedGoal.current = null;
      return;
    }
    if (pickedGoalKnown && goalNode) {
      seenPickedGoal.current = pickedGoalId;
    } else if (seenPickedGoal.current === pickedGoalId) {
      seenPickedGoal.current = null;
      setSelection(null);
    }
  }, [pickedGoalId, pickedGoalKnown, goalNode]);

  // ---- 「追加」 ----
  // On a goal's chart with nothing (or a todo) picked, the chart's goal.
  const linkTarget: Goal | null =
    goalNode && selection?.kind === "goal" ? goalNode.goal : openGoal;
  const linkGoal = linkTarget
    ? {
        id: linkTarget.id,
        title: linkTarget.title || t("common.untitled"),
        periodKind: linkTarget.periodKind,
      }
    : null;
  const addParentOptions = useCallback(
    (periodKind: GoalPeriodKind) =>
      newGoalParentOptions(goals, periodKind, todayKey)
        .filter((g) => openSubtree === null || openSubtree.has(g.id))
        .map((g) => ({
          id: g.id,
          title: g.title || t("common.untitled"),
          periodKind: g.periodKind,
        })),
    [goals, todayKey, t, openSubtree],
  );
  // A goal's chart offers a goal only when one could hang under it there.
  const canAddGoal =
    openSubtree === null ||
    (["year", "month", "week"] as const).some(
      (kind) => addParentOptions(kind).length > 0,
    );
  const addBox = adding && (
    <TimechartAddBox
      key={adding.seq}
      kind={adding.kind}
      linkGoal={linkGoal}
      parentOptions={addParentOptions}
      requireParent={openSubtree !== null}
      onCreateGoal={async (goal) => {
        const id = await writes.createGoal(goal);
        if (id) pickGoal(id);
        return id !== null;
      }}
      onCreateTodo={async (todo) => {
        const linkTo = linkGoal?.id ?? null;
        const id = await writes.createTodo(todo, linkTo);
        // Its row is marked without opening the editor over the chart.
        if (id) {
          setSelection({
            key: linkTo ? `g:${linkTo}:t:${id}` : `loose:t:${id}`,
            kind: "todo",
            todoId: id,
            goalId: linkTo,
          });
        }
        return id !== null;
      }}
      onClose={() => setAdding(null)}
      todayKey={todayKey}
      narrow={narrow}
      labels={copy.add}
    />
  );

  // ---- the goal's details ----
  const { treeLabels, detailLabels, linkLabels, kindLabels } =
    useGoalTreeLabels(todayKey);
  // A goal with no period (#3123) has no period's days to go back to.
  const pickedGoal = goalNode?.goal ?? null;
  const periodBounds =
    pickedGoal && pickedGoal.periodKind !== null && pickedGoal.periodKey !== null
      ? goalPeriodBounds(pickedGoal.periodKind, pickedGoal.periodKey)
      : null;
  const goalPanel = goalNode && (
    <GoalDetailPanel
      // The title too: renamed elsewhere, the field would keep the old name
      // and write it back on its next blur (the panel keys its days itself).
      key={`${goalNode.goal.id}:${goalNode.goal.title}`}
      node={goalNode}
      range={{
        periodStart: periodBounds?.start ?? null,
        periodEnd: periodBounds?.end ?? null,
        // The goal as read, not as drawn mid-save: its days are what an undo
        // goes back to.
        onSave: (next) =>
          void saveRange(
            sources.goals.find((g) => g.id === goalNode.goal.id) ??
              goalNode.goal,
            next,
          ),
        labels: copy.range,
      }}
      kind={{
        // The goals as read: the kind's write and its undo start from them.
        choices: goalKindChoices(
          sources.goals.find((g) => g.id === goalNode.goal.id) ??
            goalNode.goal,
          sources.goals,
        ),
        onChange: (kind) => writes.changeKind(goalNode.goal.id, kind),
        labels: kindLabels,
      }}
      parentOptions={goalParentOptions(sources.goals, goalNode.goal)}
      parentGoal={
        goalNode.goal.parentGoalId
          ? (goals.find((g) => g.id === goalNode.goal.parentGoalId) ?? null)
          : null
      }
      // No tree to drag here, so the goal above is chosen from the list.
      parentSelect
      onLinkTodos={() => setLinkingGoalId(goalNode.goal.id)}
      // Opening it from here does not list it (#3004).
      openChart={
        goalNode.goal.id === openGoalId
          ? undefined
          : {
              onOpen: () => openGoalChart(goalNode.goal.id),
              label: copy.openChart,
            }
      }
      onRename={(title) => writes.renameGoal(goalNode.goal.id, title)}
      onChangeParent={(parentGoalId) =>
        writes.changeParent(goalNode.goal.id, parentGoalId)
      }
      onSetManualAchieved={(achieved) =>
        writes.setManualAchieved(goalNode.goal.id, achieved)
      }
      onDelete={() => writes.askDeleteGoal(goalNode.goal)}
      onSelectGoal={pickGoal}
      onSetTodoStatus={writes.setTodoStatus}
      onOpenTodo={openTodo}
      labels={detailLabels}
    />
  );

  // ---- 「Todo をつなぐ」 ----
  const linkState = useMemo(
    () => toGoalLinkState(sources.goals, sources.links, sources.todos),
    [sources],
  );
  const linkTodoOptions = useMemo(
    () =>
      sources.todos
        .filter((n) => n.type === "task" && !n.isDeleted)
        .map((n) => ({
          id: n.id,
          title: n.title || t("common.untitled"),
          done: n.status === "DONE",
        })),
    [sources.todos, t],
  );
  const closeLinkDialog = (): void => setLinkingGoalId(null);
  const linkingNode =
    goalNode && linkingGoalId === goalNode.goal.id ? goalNode : null;
  /*
   * A sibling of the panel and the sheet, never inside them: React bubbles a
   * portal's events through its JSX parent, so a press in this dialog would
   * otherwise also run the sheet's handlers underneath. Cancel, Esc and the
   * backdrop all close it, and an unsaved pick goes with it.
   */
  const linkDialog = linkingNode && (
    <Modal
      open
      onClose={closeLinkDialog}
      title={linkLabels.heading}
      // The preview grows the screen; the buttons must stay on screen.
      fitViewport
    >
      <GoalTodoLinkScreen
        key={linkingNode.goal.id}
        goalId={linkingNode.goal.id}
        state={linkState}
        todos={linkTodoOptions}
        onSave={(diff) => writes.saveLinks(linkingNode.goal.id, diff)}
        onClose={closeLinkDialog}
        // The dialog's title says "Link todos"; the screen's own header then
        // reads as its subtitle, the goal's period and name.
        headingShown={false}
        labels={{
          ...linkLabels,
          // Here only: the morning paper's screen keeps the shared "Save".
          save: t("connect.goals.linkSave"),
          periodLabel: formatGoalPeriod(linkingNode.goal, detailLabels),
        }}
      />
    </Modal>
  );

  const filterPanel = (
    <TimechartFilterPanel
      filter={shownFilter}
      onChange={setFilter}
      sort={sort}
      onSortChange={setSort}
      tags={filterTags}
      tagsLoading={wikiTags?.loading ?? false}
      unavailable={loadFailed}
      labels={copy.filter}
    />
  );

  const showFilters = (): void => {
    // Wide, the right panel shows the filter only while no goal is picked.
    if (!narrow) setSelection(null);
    rightSidebar?.open();
  };
  const filterButton = rightSidebar && (
    <button
      type="button"
      aria-label={
        filterCount > 0
          ? t("timechart.filter.openActive", { count: filterCount })
          : t("timechart.filter.open")
      }
      aria-pressed={filterCount > 0}
      onClick={showFilters}
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-lumen-md border transition-colors hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
        narrow ? "size-11" : "size-[2.0833rem]",
        filterCount > 0
          ? "border-lumen-accent bg-lumen-accent-subtle text-lumen-accent"
          : "border-lumen-border-strong text-lumen-text-secondary hover:text-lumen-text",
      )}
    >
      <ListFilter aria-hidden className="size-4" />
      {filterCount > 0 && (
        <span
          aria-hidden
          data-filter-count={filterCount}
          // The calendar's badge (CalendarNarrowLayout): opaque accent, a
          // 1rem floor, hanging off the top-right corner.
          className="pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-lumen-accent px-1 text-[0.625rem] font-semibold leading-none text-lumen-on-accent tabular-nums"
        >
          {filterCount}
        </span>
      )}
    </button>
  );

  const deleteLabels = useMemo<GoalDeleteDialogLabels>(
    () => ({
      kinds: treeLabels.kinds,
      title: t("connect.goals.deleteGoal"),
      close: t("common.close"),
      formatMessage: (title) =>
        t("connect.goals.deleteDialog.message", { title }),
      chooseHint: t("connect.goals.deleteDialog.chooseHint"),
      keepNote: t("connect.goals.deleteDialog.keepNote"),
      listLabel: t("connect.goals.deleteDialog.listLabel"),
      alwaysDeleted: t("connect.goals.deleteDialog.alwaysDeleted"),
      alsoLinked: t("connect.goals.deleteDialog.alsoLinked"),
      formatNestedTodos: (count) =>
        t("connect.goals.deleteDialog.nestedTodos", { count }),
      formatGoalRow: (kind, title) =>
        t("connect.goals.deleteDialog.goalRow", { kind, title }),
      formatTodoRow: (title) =>
        t("connect.goals.deleteDialog.todoRow", { title }),
      formatGoalKind: treeLabels.formatChildGoal,
      todoKind: t("connect.goals.deleteDialog.todoKind"),
      kept: t("connect.goals.deleteDialog.kept"),
      untickAll: t("connect.goals.deleteDialog.untickAll"),
      tickAll: t("connect.goals.deleteDialog.tickAll"),
      formatSummary: (goalCount, todoCount) =>
        t("connect.goals.deleteDialog.summary", {
          goals: goalCount,
          todos: todoCount,
        }),
      formatConfirm: (count) =>
        t("connect.goals.deleteDialog.confirmCount", { count }),
      formatPeriod: detailLabels.formatPeriod,
      formatDateRange: treeLabels.formatDateRange,
      deleting: t("connect.goals.deleteDialog.deleting"),
      cancel: t("common.cancel"),
    }),
    [t, treeLabels, detailLabels],
  );

  // Wide: the right panel is open beside the chart and shows the legend, so
  // the chart's own line of it would say the same thing twice. A phone keeps
  // the legend in its drawer, as the prototype does.
  const legendShown = rightSidebar ? !narrow && !sidebarOpen : true;

  // ---- the list of charts and 「タイムチャートを作る」 (#3004) ----
  const cards = useMemo(
    () =>
      buildTimechartCards({
        goals,
        links: sources.links,
        todos: sources.todos,
        todayKey,
        allTitle: copy.allTitle,
        untitled: t("common.untitled"),
      }),
    [goals, sources.links, sources.todos, todayKey, copy.allTitle, t],
  );
  const createOptions = useMemo<TimechartCreateGoalOption[]>(
    () =>
      sources.goals
        .filter((g) => !g.isDeleted && g.hasTimechart !== true)
        .sort(compareForDialog)
        .map((g) => ({
          id: g.id,
          label: copy.formatGoalOption(
            copy.chart.kinds[goalKindOf(g.periodKind)],
            g.title || t("common.untitled"),
          ),
          period: copy.formatGoalPeriod(formatGoalPeriod(g, detailLabels)),
        })),
    [sources.goals, copy, detailLabels, t],
  );
  const createDialog = creating && (
    <TimechartCreateDialog
      goalOptions={createOptions}
      onCreate={async (draft) => {
        const goalId = await writes.createChart(draft);
        if (goalId) openGoalChart(goalId);
        return goalId !== null;
      }}
      onClose={() => setCreating(false)}
      todayKey={todayKey}
      narrow={narrow}
      labels={{ ...copy.create, kinds: kindLabels.options }}
    />
  );

  const [listSaving, setListSaving] = useState(false);
  const toggleListed = (): void => {
    if (!openGoal || listSaving) return;
    setListSaving(true);
    void writes
      .setGoalListed(openGoal.id, openGoal.hasTimechart !== true)
      .finally(() => setListSaving(false));
  };

  if (!open) {
    return (
      <>
        <TimechartChartList
          cards={cards}
          isLoading={isLoading}
          loadFailed={loadFailed}
          onRetry={reload}
          retrying={isLoading}
          onOpen={showChart}
          onCreate={() => setCreating(true)}
          narrow={narrow}
          labels={copy.list}
        />
        {createDialog}
      </>
    );
  }

  const heading = (
    <TimechartChartHeading
      title={
        openGoalId === null
          ? copy.allTitle
          : openGoal?.title || t("common.untitled")
      }
      kind={
        openGoal
          ? copy.list.kinds[goalKindOf(openGoal.periodKind)]
          : copy.list.allKind
      }
      onBack={() => showChart(null)}
      listing={
        openGoal
          ? {
              listed: openGoal.hasTimechart === true,
              onToggle: toggleListed,
              busy: listSaving,
            }
          : undefined
      }
      narrow={narrow}
      labels={copy.heading}
    />
  );
  // Read once by the chart, which is mounted afresh for each chart opened,
  // and again when a goal just made arrives.
  const opening = timechartOpening(openGoal, todayKey);

  return (
    <>
      <RightSidebarPortal>
        {!narrow && goalPanel ? (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setSelection(null)}
              className="inline-flex items-center gap-1 self-start rounded-lumen-sm px-1.5 py-1 text-xs font-medium text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
            >
              <ArrowLeft aria-hidden className="size-3.5" />
              {t("timechart.panel.back")}
            </button>
            {goalPanel}
          </div>
        ) : (
          filterPanel
        )}
      </RightSidebarPortal>
      <TimechartView
        key={`${open.seq}:${openGoalId === null || openGoal !== null}`}
        goals={goals}
        links={arranged.links}
        todos={arranged.todos}
        todayKey={todayKey}
        narrow={narrow}
        // A goal's chart waits for its goal, as one just made may still be
        // on its way.
        isLoading={isLoading || (openGoalId !== null && openGoal === null)}
        loadFailed={loadFailed}
        onRetry={reload}
        retrying={isLoading}
        labels={copy.chart}
        onMoveGoal={moveGoal}
        onMoveRow={moveRow}
        filter={shownFilter}
        sort={sort}
        tagMembers={tagMembers}
        selectedKey={selection?.key ?? null}
        onSelect={select}
        legendShown={legendShown}
        heading={heading}
        rootGoalId={openGoalId}
        initialScale={opening.scale}
        initialAnchorKey={opening.anchorKey}
        openGoalChart={{
          onOpen: openGoalChart,
          label: copy.openGoalChart,
        }}
        toolbarEnd={
          <>
            <TimechartAddMenu
              onPick={(kind) =>
                setAdding((prev) => ({ kind, seq: (prev?.seq ?? 0) + 1 }))
              }
              canAddGoal={canAddGoal}
              narrow={narrow}
              labels={copy.add}
            />
            {filterButton}
          </>
        }
        belowToolbar={addBox}
      />
      {narrow && goalPanel && (
        <BottomSheet
          open
          onClose={() => setSelection(null)}
          title={t("connect.goals.sheetTitle")}
          closeLabel={t("connect.sheetClose")}
        >
          {goalPanel}
        </BottomSheet>
      )}
      {linkDialog}
      {writes.deleteTree && (
        <GoalDeleteDialog
          tree={writes.deleteTree}
          busy={writes.deleting}
          onConfirm={(keptIds) => {
            void writes.confirmDelete(keptIds).then((deleted) => {
              setSelection((current) =>
                current?.kind === "goal" && deleted.includes(current.goalId)
                  ? null
                  : current,
              );
            });
          }}
          onCancel={writes.cancelDelete}
          labels={deleteLabels}
        />
      )}
    </>
  );
}
