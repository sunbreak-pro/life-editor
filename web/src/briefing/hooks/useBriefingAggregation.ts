import { useCallback, useMemo } from "react";
import {
  addDaysKey,
  buildItemTagColors,
  dateKeyOfInstant,
  expandScheduleItems,
  pickAddableTodos,
  readMorningRecord,
  todoScheduleSlot,
  todosToCalendarChips,
  useTranslation,
  type BriefingCarryoverEntry,
  type BriefingData,
  type BriefingScheduleEntry,
  type BriefingTag,
  type BriefingTodoEntry,
  type EveningScheduleEntry,
  type EveningTodoEntry,
  type ItemCreateOption,
  type NoteNode,
  type ScheduleItem,
  type TodoNode,
  type TodoStatus,
  type TodayTodoRow,
  type WikiTagAssignmentUnified,
  type WikiTagConnectionUnified,
  type WikiTagUnified,
} from "@life-editor/shared";

/*
 * Briefing's AGGREGATION half (#892 — split out of useBriefingData, zero
 * behavior change): fetched rows in, the paper's blocks out. Pure derivation —
 * it holds no state and makes no DataService call, so every rule about what
 * belongs on today's paper lives in one place and is testable by handing it a
 * list (web/tests/briefingDataAggregation.test.tsx).
 */

/*
 * LOCAL "YYYY-MM-DD" from a stored scheduledAt (#413 fix). This used to slice
 * the first 10 chars, which reads the UTC day: in JST an all-day todo staged
 * at local midnight is stored as `…T15:00:00Z` on the PREVIOUS date, so the
 * paper filed every such todo under 持ち越し「2日目」 instead of 今日の Todo
 * — including the ones the new rightSidebar tray adds. The tray itself keys
 * on the LOCAL day (todosToCalendarChips), and now so does the paper.
 */
const dateKeyOf = dateKeyOfInstant;

/** Whole-day difference between two "YYYY-MM-DD" keys (b - a). */
function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00`) - Date.parse(`${a}T00:00:00`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/**
 * The paper's rows with their WikiTags on (#2223) — a pure join, run by the
 * host over the tags it reads beside the paper's own fetch.
 *
 * An event's tags are its own; an occurrence with none of its own takes its
 * routine's, the same fallback Schedule's chip colour makes
 * (web/src/schedule/scheduleViewModels.ts `eventTagColor`). An all-day chip
 * also gets the colour Schedule paints it with (`buildItemTagColors`, same
 * fallback). Deleted tags and assignments drop out; a row's tags keep the
 * order they were attached in.
 */
export function attachBriefingTags(
  data: BriefingData,
  tags: readonly WikiTagUnified[],
  assignments: readonly WikiTagAssignmentUnified[],
): BriefingData {
  const tagById = new Map<string, WikiTagUnified>();
  for (const tag of tags) if (!tag.isDeleted) tagById.set(tag.id, tag);
  const byItem = new Map<string, WikiTagAssignmentUnified[]>();
  for (const a of assignments) {
    if (a.isDeleted || !tagById.has(a.tagId)) continue;
    const list = byItem.get(a.itemId);
    if (list === undefined) byItem.set(a.itemId, [a]);
    else list.push(a);
  }
  const tagsOf = (itemId: string): BriefingTag[] =>
    (byItem.get(itemId) ?? [])
      .slice()
      .sort(
        (x, y) =>
          x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id),
      )
      .map((a) => {
        const tag = tagById.get(a.tagId) as WikiTagUnified;
        return {
          id: tag.id,
          name: tag.name,
          color: tag.color,
          icon: tag.icon,
        };
      });
  const colors = buildItemTagColors(assignments, tags);
  return {
    ...data,
    schedule: data.schedule.map((item) => {
      const own = tagsOf(item.id);
      const routineId = item.routineId ?? null;
      return {
        ...item,
        tags: own.length > 0 || routineId === null ? own : tagsOf(routineId),
        tagColor:
          colors.get(item.id) ??
          (routineId === null ? undefined : colors.get(routineId)) ??
          null,
      };
    }),
    todos: data.todos.map((todo) => ({ ...todo, tags: tagsOf(todo.id) })),
  };
}

export interface BriefingAggregationInput {
  todayKey: string;
  scheduleItems: ScheduleItem[];
  tomorrowItems: ScheduleItem[];
  todoNodes: TodoNode[];
  dailyContent: string | null;
  /** The day's morning_comment (0035); read before the body's 朝刊 section. */
  morningComment: string[] | null;
  notes: NoteNode[];
  connections: WikiTagConnectionUnified[];
}

export interface BriefingAggregation {
  data: BriefingData;
  dateLine: string;
  remainingTodos: EveningTodoEntry[];
  upcoming: EveningScheduleEntry[];
  noteOptions: ItemCreateOption[];
  todoPlaced: TodayTodoRow[];
  todoUnplaced: TodayTodoRow[];
  todoAddable: ReturnType<typeof pickAddableTodos>;
}

export function useBriefingAggregation({
  todayKey,
  scheduleItems,
  tomorrowItems,
  todoNodes,
  dailyContent,
  morningComment,
  notes,
  connections,
}: BriefingAggregationInput): BriefingAggregation {
  const { t, i18n } = useTranslation();

  const noteTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of notes) {
      if (n.isDeleted !== true) map.set(n.id, n.title || "");
    }
    return map;
  }, [notes]);

  /** Titles of notes linked to an item (either link direction). */
  const purposesOf = useCallback(
    (itemId: string): string[] => {
      const titles: string[] = [];
      for (const link of connections) {
        const other =
          link.fromItemId === itemId
            ? link.toItemId
            : link.toItemId === itemId
              ? link.fromItemId
              : null;
        if (other === null) continue;
        const title = noteTitleById.get(other);
        if (title !== undefined && title !== "") titles.push(title);
      }
      return titles;
    },
    [connections, noteTitleById],
  );

  const schedule = useMemo<BriefingScheduleEntry[]>(
    () =>
      // #3181: today's part of an event that runs over several days — a middle
      // day is all day, and the last one starts at 0:00.
      expandScheduleItems(scheduleItems, todayKey, todayKey)
        .filter((s) => s.isDeleted !== true && s.isDismissed !== true)
        .sort((a, b) => {
          const aAll = a.isAllDay === true ? 0 : 1;
          const bAll = b.isAllDay === true ? 0 : 1;
          if (aAll !== bAll) return aAll - bAll;
          return a.startTime.localeCompare(b.startTime);
        })
        .map((s) => ({
          id: s.id,
          title: s.title,
          startTime: s.startTime,
          // The span's end (#2223): the table reads an event as over or under
          // way from it.
          endTime: s.endTime,
          completed: s.completed,
          isRoutine: s.routineId !== null,
          routineId: s.routineId,
          isAllDay: s.isAllDay === true,
        })),
    [scheduleItems, todayKey],
  );

  const liveTodos = useMemo(
    () => todoNodes.filter((n) => n.type === "task" && n.isDeleted !== true),
    [todoNodes],
  );

  // Not started / In progress / Done by todo id (#796). The paper's rows and
  // the tray's chips both flattened status to a boolean; this is what they read
  // it back from, so neither has to carry its own copy of the rule.
  const statusById = useMemo(() => {
    const map = new Map<string, TodoStatus>();
    for (const n of liveTodos) map.set(n.id, n.status ?? "NOT_STARTED");
    return map;
  }, [liveTodos]);

  /*
   * HH:MM for the paper's todo rows (#1369). The paper used to drop the clock
   * a todo was placed at, so a 09:00 todo and a someday-today todo printed
   * identically — the reader had to open Schedule to tell them apart.
   *
   * `todoScheduleSlot` is the same selector the calendar chips and the tray
   * read, so "is this todo timed, and at what?" is answered once: it folds
   * an unparseable instant and a degenerate span into the all-day case, which
   * is why the paper cannot print "Invalid Date" or an inverted span here. An
   * all-day slot's "00:00" is deliberately NOT surfaced — midnight is the
   * placeholder the grid draws all-day bands with, not a time the todo has —
   * so those rows pass "" and keep the empty column they have always had.
   */
  const todayTodos = useMemo<BriefingTodoEntry[]>(
    () =>
      liveTodos
        .filter((n) => dateKeyOf(n.scheduledAt) === todayKey)
        .map((n) => {
          const slot = todoScheduleSlot(n);
          return {
            id: n.id,
            title: n.title,
            status: n.status ?? "NOT_STARTED",
            startTime: slot !== null && !slot.isAllDay ? slot.startTime : "",
            purposes: purposesOf(n.id),
          };
        }),
    [liveTodos, todayKey, purposesOf],
  );

  const carryover = useMemo<BriefingCarryoverEntry[]>(
    () =>
      liveTodos
        .filter((n) => {
          const key = dateKeyOf(n.scheduledAt);
          if (key === null || key >= todayKey) return false;
          if (n.status !== "DONE") return true;
          return (
            n.completedAt !== undefined &&
            Date.parse(n.completedAt) >= Date.parse(`${todayKey}T00:00:00`)
          );
        })
        .map((n) => ({
          node: n,
          days: daysBetween(dateKeyOf(n.scheduledAt) ?? todayKey, todayKey),
        }))
        .sort((a, b) => b.days - a.days)
        .slice(0, 5)
        .map(({ node, days }) => ({
          id: node.id,
          title: node.title,
          daysLabel: t("briefing.carryoverDays", { count: days + 1 }),
          completed: node.status === "DONE",
        })),
    [liveTodos, todayKey, t],
  );

  const dateLine = useMemo(() => {
    const locale = i18n.language.startsWith("ja") ? "ja-JP" : "en-US";
    return new Date(`${todayKey}T00:00:00`).toLocaleDateString(locale, {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    });
  }, [todayKey, i18n.language]);

  // 「昨日へのひとこと」: the comment column first, the body's 朝刊 section on
  // an older day (D-20261007-briefing-1). No paragraph → null, and the paper
  // leaves the block out rather than showing an empty one.
  const briefing = useMemo(() => {
    const { comment } = readMorningRecord({
      content: dailyContent,
      morningComment,
    });
    return comment.length > 0 ? { paragraphs: comment } : null;
  }, [dailyContent, morningComment]);

  const data = useMemo<BriefingData>(
    () => ({
      dateLine,
      briefing,
      schedule,
      todos: todayTodos,
      carryover,
      todoNodes: liveTodos,
    }),
    [dateLine, briefing, schedule, todayTodos, carryover, liveTodos],
  );

  //「残りの Todo」— today's unfinished + open carryover, each carrying its real
  // Not started / In progress / Done status (#796).
  //
  // A row moved to DONE **today** stays on the list (struck through) instead of
  // vanishing under the finger that tapped it: a control you cannot see the
  // result of is not a control, and taking a mis-tap back must not mean going
  // to another screen. Same "completed today still counts" rule the carryover
  // block already used, so a todo closed yesterday is still gone.
  const remainingTodos = useMemo<EveningTodoEntry[]>(() => {
    const dayStart = Date.parse(`${todayKey}T00:00:00`);
    return [
      ...liveTodos
        .filter((n) => dateKeyOf(n.scheduledAt) === todayKey)
        .filter(
          (n) =>
            n.status !== "DONE" ||
            (n.completedAt !== undefined &&
              Date.parse(n.completedAt) >= dayStart),
        )
        .map((n) => ({
          id: n.id,
          title: n.title,
          status: n.status ?? "NOT_STARTED",
        })),
      ...carryover.map((item) => ({
        id: item.id,
        title: item.title,
        meta: item.daysLabel,
        status: statusById.get(item.id) ?? "NOT_STARTED",
      })),
    ];
  }, [liveTodos, todayKey, carryover, statusById]);

  //「今後の予定」— the rest of today (after now) + all of tomorrow.
  //
  // Today's all-day events and anything starting this very minute belong to
  //「今日の出来事」(#2107, eveningEvents keeps `at <= now`), so they stop here:
  // one row per event on the paper, never both blocks at once. That only
  // holds if both sides cut at the same instant: the start is compared as a
  // real time on `todayKey` (as eveningEvents does), not as "HH:MM" text —
  // past midnight with a late day start, "19:00" > "01:00" would print the
  // evening's event in both blocks — and `now` is read on every render, the
  // same `new Date()` the host hands eveningEvents.
  const nowMs = new Date().getTime();
  const todayRest: EveningScheduleEntry[] = schedule
    .filter(
      (s) =>
        !s.completed &&
        !s.isAllDay &&
        new Date(`${todayKey}T${s.startTime}:00`).getTime() > nowMs,
    )
    .map((s) => ({
      id: s.id,
      title: s.title,
      startTime: s.startTime,
      isAllDay: s.isAllDay,
      isTomorrow: false,
      date: todayKey,
      isRoutine: s.isRoutine,
    }));
  const tomorrowRows = useMemo<EveningScheduleEntry[]>(() => {
    const tomorrowKey = addDaysKey(todayKey, 1);
    return expandScheduleItems(tomorrowItems, tomorrowKey, tomorrowKey)
      .filter((s) => s.isDeleted !== true && s.isDismissed !== true)
      .sort((a, b) => {
        const aAll = a.isAllDay === true ? 0 : 1;
        const bAll = b.isAllDay === true ? 0 : 1;
        if (aAll !== bAll) return aAll - bAll;
        return a.startTime.localeCompare(b.startTime);
      })
      .map((s) => ({
        id: s.id,
        title: s.title,
        startTime: s.startTime,
        isAllDay: s.isAllDay === true,
        isTomorrow: true,
        date: s.date,
        isRoutine: s.routineId !== null,
      }));
  }, [tomorrowItems, todayKey]);
  const upcoming = [...todayRest, ...tomorrowRows];

  /** The pool the create panel's "existing note" picker offers (live, newest first). */
  const noteOptions = useMemo<ItemCreateOption[]>(
    () =>
      notes
        .filter((n) => n.isDeleted !== true)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((n) => ({ id: n.id, title: n.title })),
    [notes],
  );

  // ── Today's Todo tray (rightSidebar — #413) ──────────────────────────
  // The SAME <TodayTodoTray> the Schedule rightSidebar mounts (#298), backed
  // by the same pure selectors: today's todo chips split into placed (has a
  // time) and unplaced (all-day candidate), plus pickAddableTodos for the
  // "add from todos" picker. One implementation, two hosts — a second copy
  // here would drift the moment one side is fixed.
  //
  // "Today" here is Briefing's own todayKey (todayDateKey — day-start-hour
  // aware, #373), NOT Schedule's plain calendar key: the tray sits beside the
  // paper's 今日の Todo list and has to agree with it. The two definitions
  // differ only between midnight and the configured day-start hour.
  const todayChips = useMemo(
    () => todosToCalendarChips(liveTodos, todayKey, todayKey),
    [liveTodos, todayKey],
  );
  // The chips carry a completed flag, not the three-way status the tray now
  // shows (#796) — read it back off the todo the chip came from (statusById).
  const todoPlaced = useMemo<TodayTodoRow[]>(
    () =>
      todayChips
        .filter((c) => !c.isAllDay)
        .map((c) => ({
          id: c.id,
          title: c.title,
          timeLabel: c.startTime,
          completed: c.completed,
          status: statusById.get(c.id) ?? "NOT_STARTED",
        })),
    [todayChips, statusById],
  );
  const todoUnplaced = useMemo<TodayTodoRow[]>(
    () =>
      todayChips
        .filter((c) => c.isAllDay)
        .map((c) => ({
          id: c.id,
          title: c.title,
          completed: c.completed,
          status: statusById.get(c.id) ?? "NOT_STARTED",
        })),
    [todayChips, statusById],
  );
  const todoAddable = useMemo(() => pickAddableTodos(liveTodos), [liveTodos]);

  return {
    data,
    dateLine,
    remainingTodos,
    upcoming,
    noteOptions,
    todoPlaced,
    todoUnplaced,
    todoAddable,
  };
}
