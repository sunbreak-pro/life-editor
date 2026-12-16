import { useState } from "react";
import type { DataService } from "@life-editor/shared";
import type {
  ScheduleLinkTarget,
  ScheduleTab,
} from "../hooks/useShellNavigation";
import { RoutineScheduleSync } from "./RoutineScheduleSync";
import { CalendarTab } from "./CalendarTab";
import { TimechartTab } from "./TimechartTab";
import { createCalendarNavMemory } from "./useCalendarNav";

/*
 * Schedule section host.
 *
 * ONE surface again since #1153. #408 retired the Routines header tab (repeat
 * settings moved into the item editor, with the rightSidebar "繰り返し" tab as
 * the route to routines whose occurrences are off screen) and #411 put a band
 * back for Calendar / Todo — the Kanban having come over from Materials so the
 * list and the calendar it gets scheduled onto sat in one section (Epic #290).
 *
 * #1153 finished that move rather than reversing it: the board is retired and
 * what the daily loop actually used — "which of these am I doing today" — is
 * the rightSidebar tray, which was already there. So the section had no band
 * until #3003 put one back (see the end of this comment),
 * and this file is the mount point for the two things that must not be tied to
 * a tab: the calendar and the generator.
 *
 * The headless RoutineScheduleSync stays mounted here (verbatim from the old
 * MainScreen schedule block) so the Routine→schedule_items generator keeps
 * running. DataService is injected (§6.4) and only reaches the shared hooks
 * through the domain Providers MainScreen wraps around this screen — including
 * the TodoTree + WikiTags pair, which the calendar was already using for its
 * todo chips and which 「その他の Todo」 and the todo detail now read too.
 *
 * The four pending-intent props are the shell's todo entries (#1153). They used
 * to be consumed by the Kanban; they pass straight through to CalendarTab,
 * which owns the sidebar and the detail overlay they address.
 *
 * #3003 put a band back: Calendar / Timechart, the tab held by the shell
 * (`useShellNavigation`). The tab not shown is unmounted, as in Materials, so
 * the two never put a panel in the rightSidebar at once. The shell switches to
 * the Calendar whenever it raises one of the intents above, since only
 * CalendarTab consumes them. The generator stays outside the tabs.
 *
 * #3081: unmounting the Calendar dropped the month it was on, so a look at the
 * Timechart cost the place in the calendar. This host outlives both tabs and
 * keeps that place; it is gone with the section, so coming back from another
 * section still opens on today. An intent that names a day lands after the
 * mount and moves the anchor as before, so it wins over what was kept.
 */
export function ScheduleScreen({
  dataService,
  tab = "calendar",
  pendingNewTodo,
  onConsumeNewTodo,
  pendingTodoTray,
  onConsumeTodoTray,
  pendingSelectTodoId,
  onConsumePendingSelect,
  pendingSelectEvent,
  onConsumePendingEvent,
  pendingLinkFocus,
  onConsumeLinkFocus,
  pendingRepeatReveal,
  onConsumeRepeatReveal,
  onNavigateToItem,
  onTodoDetailClose,
  onOpenTag,
}: {
  dataService: DataService;
  /** Which tab is shown (#3003). */
  tab?: ScheduleTab;
  /** Shell "new todo" intent (global:new-task). */
  pendingNewTodo?: boolean;
  onConsumeNewTodo?: () => void;
  /** Shell "show me my todos" intent (nav:tasks). */
  pendingTodoTray?: boolean;
  onConsumeTodoTray?: () => void;
  /** A todo to open, arrived from a "[[" link click (#370). */
  pendingSelectTodoId?: string | null;
  onConsumePendingSelect?: () => void;
  /** An event to open, arrived from a palette search hit (#503). */
  pendingSelectEvent?: { id: string; date: string } | null;
  onConsumePendingEvent?: () => void;
  /** A todo or event to show from a link: marked, and in the panel (#2393). */
  pendingLinkFocus?: ScheduleLinkTarget | null;
  onConsumeLinkFocus?: () => void;
  /** A repeat whose next occurrence Settings asked to show (#3040). */
  pendingRepeatReveal?: string | null;
  onConsumeRepeatReveal?: () => void;
  /**
   * Navigate to a "[[" link target from a todo body (#507) — the detail needs
   * it for the same reason Notes and Daily do: only MainScreen knows how to
   * switch sections.
   */
  onNavigateToItem?: (target: { id: string; role: string }) => void;
  /**
   * The todo detail was closed by the user (#2143) — the shell's cue to go
   * back to where that todo was opened from, if it was opened as a side trip.
   */
  onTodoDetailClose?: (todoId: string) => void;
  /**
   * Open a tag on Connect's tag screen (#2407) — the event editor's 「タグの色
   * を変える →」. Only the shell can switch sections; omit and the link is not
   * drawn.
   */
  onOpenTag?: (tagId: string) => void;
}): React.JSX.Element {
  const [calendarNavMemory] = useState(createCalendarNavMemory);
  /*
   * #3004: the Timechart tab opens on its list of charts — except when this
   * screen mounts straight onto the tab. Only the shell does that (the
   * morning paper's 「タイムチャートで開く」, #3005, and the history coming
   * back to the tab), and it keeps opening the chart of every goal, as it did
   * before the list. The tab band always switches tabs inside a mounted
   * screen, so once the Calendar has been shown the next visit is the list.
   */
  const [timechartStartsOnAll, setTimechartStartsOnAll] = useState(
    tab === "timechart",
  );
  if (tab !== "timechart" && timechartStartsOnAll) {
    setTimechartStartsOnAll(false);
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Headless generator — mount continuity (Issue: infinite-loop history in
          RoutineScheduleSync.tsx). Renders nothing. */}
      <RoutineScheduleSync dataService={dataService} />
      {tab === "timechart" ? (
        <TimechartTab
          dataService={dataService}
          onNavigateToItem={onNavigateToItem}
          initialView={timechartStartsOnAll ? "all" : "list"}
        />
      ) : (
        <CalendarTab
          dataService={dataService}
          pendingNewTodo={pendingNewTodo}
          onConsumeNewTodo={onConsumeNewTodo}
          pendingTodoTray={pendingTodoTray}
          onConsumeTodoTray={onConsumeTodoTray}
          pendingSelectTodoId={pendingSelectTodoId}
          onConsumePendingSelect={onConsumePendingSelect}
          pendingSelectEvent={pendingSelectEvent}
          onConsumePendingEvent={onConsumePendingEvent}
          pendingLinkFocus={pendingLinkFocus}
          onConsumeLinkFocus={onConsumeLinkFocus}
          pendingRepeatReveal={pendingRepeatReveal}
          onConsumeRepeatReveal={onConsumeRepeatReveal}
          onNavigateToItem={onNavigateToItem}
          onTodoDetailClose={onTodoDetailClose}
          onOpenTag={onOpenTag}
          navMemory={calendarNavMemory}
        />
      )}
    </div>
  );
}
