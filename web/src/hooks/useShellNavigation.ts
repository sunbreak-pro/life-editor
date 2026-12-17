import { useCallback, useEffect, useMemo, useState } from "react";
import {
  resolveInitialSection,
  persistLastSection,
  defaultBriefingTab,
  getConnectTagSelection,
  setConnectItemSelection,
  setConnectTagSelection,
  type BriefingTab,
  type SectionId,
  type NavShortcutId,
} from "@life-editor/shared";

/*
 * Navigation half of the app-shell host (extracted from MainScreen.tsx —
 * hooks split, zero behavior change): the section switch (a local
 * `useState`, no React Router — CLAUDE.md §3.2), the in-section tab states
 * lifted so the standard SectionHeader can render each band, and the
 * pending-intent idiom (new-todo flag / "[[" item-nav stash) that the
 * destination views consume on mount.
 */

/** In-Materials tab — the document surfaces addressed by one section. */
export type MaterialsTab = "notes" | "daily";

/** Schedule's two tabs (#3003): the calendar and the timechart. */
export type ScheduleTab = "calendar" | "timechart";

/**
 * A navigation destination in the CURRENT information architecture (#676 (b)):
 * the section to switch to, plus the in-section tab for the two sections that
 * have one. Every navigation intent — a nav:* shortcut, a Briefing jump, a
 * "[[" link click — speaks this one vocabulary now. It replaces the shared
 * `NavSection` union ("todos" / "daily" / "notes" / "tags"), which named the
 * flat pre-2026-07 sections and so had to be re-translated by hand at each
 * call site.
 */
export type NavDestination =
  | { section: "materials"; tab: MaterialsTab }
  // Schedule has no tab arm. Its todos are the side column's Todo kind, which
  // the section owns, so "show my todos" is an INTENT the section consumes
  // (pendingTodoTray / pendingNewTodo / pendingItemNav), not a destination. Its band came back in
  // #3003 (Calendar / Timechart), and every one of those intents lands on the
  // Calendar tab (showCalendarFor below), so a destination never names it.
  | { section: Exclude<SectionId, "materials"> };

/**
 * Where an item opened as a side trip goes back to when it closes (#2143):
 * the section, and the Materials tab it was showing. The tab is kept whatever
 * the section — restoring a tab nobody is looking at is a no-op, and it saves
 * a per-section branch here.
 */
interface ItemReturnOrigin {
  section: SectionId;
  materialsTab: MaterialsTab;
}

/**
 * One screen the header's back button can return to (#3001): a section, and
 * the tab it was showing for the sections that have a band. A union rather
 * than a loose `tab: string` so a restore can only hand each setter a tab of
 * its own kind.
 */
type ScreenStop =
  | { section: "materials"; tab: MaterialsTab }
  | { section: "briefing"; tab: BriefingTab }
  | { section: "schedule"; tab: ScheduleTab }
  | {
      section: Exclude<SectionId, "materials" | "briefing" | "schedule">;
      tab: null;
    };

/** The prototype keeps the last 20 screens; older ones fall off the front. */
const BACK_TRAIL_LIMIT = 20;

function screenOf(
  section: SectionId,
  materialsTab: MaterialsTab,
  briefingTab: BriefingTab,
  scheduleTab: ScheduleTab,
): ScreenStop {
  switch (section) {
    case "materials":
      return { section, tab: materialsTab };
    case "briefing":
      return { section, tab: briefingTab };
    case "schedule":
      return { section, tab: scheduleTab };
    default:
      return { section, tab: null };
  }
}

function sameScreen(a: ScreenStop, b: ScreenStop): boolean {
  return a.section === b.section && a.tab === b.tab;
}

/**
 * Where each nav:* binding lands. The shared executor only reports WHICH
 * binding fired (§ useGlobalShortcuts) — the IA lives here, in one table.
 */
const NAV_SHORTCUT_DESTINATION: Readonly<
  Record<NavShortcutId, NavDestination | null>
> = {
  // Both land on Schedule since #1153, and they are NOT the same press:
  // nav:tasks also raises `pendingTodoTray` (see handleNavigate), which is what
  // still makes it mean "my todos" rather than "the calendar".
  "nav:tasks": { section: "schedule" },
  "nav:schedule": { section: "schedule" },
  "nav:daily": { section: "materials", tab: "daily" },
  "nav:notes": { section: "materials", tab: "notes" },
  // The Tags tab was retired in #310 and this binding sat on an explicit null
  // until #1849. Connect has been the tags' entry point since #1171, so it
  // lands there. The id stays "nav:tags": it is the key a user's own rebinding
  // is stored under.
  "nav:tags": { section: "connect" },
};

/**
 * Where a "[[" link target opens (#285; todos added in #370, and moved from
 * Materials to Schedule in #411 — hence a section+tab pair rather than a bare
 * Materials tab). A role absent here has no selectable surface yet, so its
 * link click no-ops.
 */
const ITEM_NAV_TARGET: Record<string, NavDestination | undefined> = {
  note: { section: "materials", tab: "notes" },
  daily: { section: "materials", tab: "daily" },
  task: { section: "schedule" },
  // Events joined in #503 for the palette search (removed in #2719). The
  // Briefing still opens events through this route.
  event: { section: "schedule" },
};

/** A todo or event a link asks Schedule to show (#2393). */
export interface ScheduleLinkTarget {
  id: string;
  role: "task" | "event";
  /** The day, when the caller knows it. Schedule resolves it otherwise. */
  date?: string;
}

/**
 * The navigation half's public surface. Section descriptors take the whole
 * object (`SectionBodyContext.nav`) rather than a dozen individually-drilled
 * props, so adding a section body needs no new plumbing here.
 */
export type ShellNavigation = ReturnType<typeof useShellNavigation>;

export interface ShellNavigationOptions {
  /**
   * #753: asked before the section changes, because a section change unmounts
   * the whole body — draft and all — and the panel inside has no way to see it
   * coming. Resolves `true` when navigation may go ahead (nothing pending, or
   * the user agreed to discard it). Omit and every navigation goes straight
   * through, exactly as before.
   */
  confirmLeave?: () => Promise<boolean>;
}

export function useShellNavigation({
  confirmLeave,
}: ShellNavigationOptions = {}) {
  // Startup section (§216): resolve the initial section from the user's
  // preference (resume last-visited / a fixed section), falling back to the
  // default. Lazy init so the localStorage read runs once.
  const [section, setSectionNow] = useState<SectionId>(() =>
    resolveInitialSection(),
  );
  const [materialsTab, setMaterialsTab] = useState<MaterialsTab>("notes");
  // Briefing's 朝刊/夕刊 tab (#263 F-6), lifted here so the standard
  // SectionHeader renders the band — same tabs-as-title pattern as
  // materialsTab. Lazy init: the initial tab follows the clock
  // (evening from 17:00, honoring the day-start pref's post-midnight tail).
  const [briefingTab, setBriefingTab] = useState<BriefingTab>(() =>
    defaultBriefingTab(),
  );
  // Schedule's カレンダー / タイムチャート tab (#3003), lifted for the same
  // reason. Opens on the Calendar — the surface the section had before.
  const [scheduleTab, setScheduleTab] = useState<ScheduleTab>("calendar");
  // The tag Connect should show (#2395), consumed once by ConnectScreen.
  const [pendingConnectTag, setPendingConnectTag] = useState<string | null>(
    null,
  );
  // global:new-task intent, consumed once by the Schedule section (see
  // handleNewTodo). A boolean "pending" flag — not a nonce — so returning to
  // the section later never re-opens the add dialog.
  const [pendingNewTodo, setPendingNewTodo] = useState(false);
  /*
   * nav:tasks intent (#1153). "Go to my todos" used to be a tab switch; it now
   * means the side column's Todo kind, which the Schedule section owns, so the
   * shell asks rather than sets. Same consume-once flag shape as pendingNewTodo —
   * without it, arriving at Schedule by any other route would keep re-opening
   * the drawer.
   */
  const [pendingTodoTray, setPendingTodoTray] = useState(false);
  /*
   * Profile intent (#1624). The sidebar's account row opens Settings on its
   * Profile category, which is SettingsScreen's own state — so, like the todos
   * flag above, the shell asks and the screen consumes.
   */
  const [pendingProfile, setPendingProfile] = useState(false);
  /*
   * "Show this repeat's next occurrence" (#3040), raised by the Settings
   * repeat list. The jump itself lives in the Schedule (useScheduleRepeats'
   * requestReveal materialises the destination day before moving there), and
   * Settings sits outside every Schedule Provider, so the shell carries the
   * routine id across and CalendarTab consumes it once.
   */
  const [pendingRepeatReveal, setPendingRepeatReveal] = useState<
    string | null
  >(null);

  /*
   * #3048: the Schedule's intents only mean something while the Schedule is
   * up. The repeat jump waits, unconsumed, for a routine list that has not
   * answered, and a move to another section used to keep it — so the next
   * visit to Schedule jumped to a repeat the user had walked away from. The
   * todos and new-todo flags are consumed on CalendarTab's mount and do not
   * stand today; they are dropped with it so no Schedule flag can outlive the
   * section. Dropped by WATCHING the section, like the back trail below, so no
   * route away (nav rail, applyDestination, returnFromItem) can forget it.
   * Every move that raises one lands on Schedule in the same batch, so this
   * never sees a fresh intent off the Schedule.
   *
   * #3140: the repeat jump also goes when the Timechart tab comes up, because
   * only CalendarTab reads it and a move to the Timechart is a walk away just
   * the same. showRepeatNext switches to the Calendar in the same batch as it
   * raises the jump, so a jump pressed with the Timechart last open is never
   * seen beside it. The todos and new-todo flags keep the section-only rule.
   */
  if (section !== "schedule" && (pendingTodoTray || pendingNewTodo)) {
    setPendingTodoTray(false);
    setPendingNewTodo(false);
  }
  if (
    (section !== "schedule" || scheduleTab !== "calendar") &&
    pendingRepeatReveal !== null
  ) {
    setPendingRepeatReveal(null);
  }

  // Startup section (§216): remember the last-visited section so the "resume"
  // startup preference can restore it on the next launch. Writes on every
  // section change (localStorage only — no re-render).
  useEffect(() => {
    persistLastSection(section);
  }, [section]);

  /*
   * The back button's trail (#3001). Recorded by WATCHING the screen rather
   * than at each move: the section and the tabs change from a dozen places
   * (the nav rail, every applyDestination caller, returnFromItem, the tab
   * bands, openGoalsTimechart), and one that forgot to push would silently
   * skip a stop.
   *
   * Adjusted during render, not in an effect, so the trail is never one render
   * behind the screen (and react-hooks/set-state-in-effect stays quiet). A
   * refused guard changes nothing, so it records nothing. `goBack` moves
   * `shown` to its target in the same batch as the move, which is how going
   * back keeps itself off the trail.
   */
  const screen = screenOf(section, materialsTab, briefingTab, scheduleTab);
  const [trail, setTrail] = useState<{
    shown: ScreenStop;
    back: ScreenStop[];
  }>(() => ({ shown: screen, back: [] }));
  if (!sameScreen(trail.shown, screen)) {
    setTrail({
      shown: screen,
      back: [...trail.back, trail.shown].slice(-BACK_TRAIL_LIMIT),
    });
  }
  const previousScreen: ScreenStop | null =
    trail.back[trail.back.length - 1] ?? null;

  /*
   * #753: the one gate every navigation passes through. Leaving a section
   * tears its body down, so a pending draft has to be asked about first — and
   * asking is asynchronous (the answer is an in-app dialog), which is why the
   * move itself is handed in as a callback rather than returned as a verdict.
   *
   * Without a `confirmLeave` this is a plain call, so the hook keeps working
   * unchanged for any host that does not mount the guard.
   */
  const guarded = useCallback(
    (move: () => void) => {
      if (!confirmLeave) {
        move();
        return;
      }
      void confirmLeave().then((ok) => {
        if (ok) move();
      });
    },
    [confirmLeave],
  );

  /*
   * Where closing an opened item goes back to (#2143). Set only by
   * `navigateToItemWithReturn`, and keyed on the item it opened: the detail
   * that closes says WHICH item it was showing, so a todo the user opened
   * later from the calendar itself never sends them back to Connect.
   *
   * Any other move drops it (applyDestination / setSection below). Without
   * that, a return point left behind by an item the user wandered away from
   * would fire the next time any detail with that id closed.
   */
  const [itemReturn, setItemReturn] = useState<{
    itemId: string;
    from: ItemReturnOrigin;
  } | null>(null);

  // The one place a destination is applied. Everything that navigates — the
  // nav:* shortcuts, Briefing's jump links, "[[" link clicks — routes through
  // here, so section and tab can never be set out of step. Unguarded: the
  // public entry points below are what ask.
  const applyDestination = useCallback((dest: NavDestination) => {
    setSectionNow(dest.section);
    if (dest.section === "materials") setMaterialsTab(dest.tab);
    setItemReturn(null);
  }, []);

  const navigateTo = useCallback(
    (dest: NavDestination) => guarded(() => applyDestination(dest)),
    [guarded, applyDestination],
  );

  /*
   * #3003: every intent addressed to Schedule (the todos, the new-todo
   * dialog, a todo or event to open, a repeat to reveal) is consumed by
   * CalendarTab alone. Raised while the Timechart tab is up, it would sit
   * unconsumed and fire whenever the user next opened the Calendar, so the
   * move that raises one also switches to the Calendar. Called inside the
   * same guard as the intent, so a refused move leaves the tab alone too.
   */
  const showCalendarFor = useCallback((dest: NavDestination) => {
    if (dest.section === "schedule") setScheduleTab("calendar");
  }, []);

  /*
   * The bare section switch (nav rail, bottom bar, shortcuts). Not the
   * raw setState any more, so it takes a section id rather than a React
   * updater — every caller already passed one.
   */
  const setSection = useCallback(
    (next: SectionId) =>
      guarded(() => {
        setSectionNow(next);
        setItemReturn(null);
      }),
    [guarded],
  );

  // nav:* shortcut executor. The shared hook reports which binding fired; the
  // table above says where it lands (null would be a retired binding, no-op).
  const handleNavigate = useCallback(
    (id: NavShortcutId) => {
      const dest = NAV_SHORTCUT_DESTINATION[id];
      if (!dest) return;
      // #1153: nav:tasks and nav:schedule now share a destination, so the
      // intent is what tells them apart. Raised INSIDE the guard for the same
      // reason handleNewTodo does it — a refused navigation must not leave a
      // flag that shows the todos on the user's next visit.
      guarded(() => {
        applyDestination(dest);
        if (id === "nav:tasks") {
          setPendingTodoTray(true);
          showCalendarFor(dest);
        }
      });
    },
    [applyDestination, guarded, showCalendarFor],
  );

  /*
   * "Open this tag on Connect" (#2407 — the Schedule event editor's 「タグの
   * 色を変える →」, since the tag's own colour is edited there alone, #2219;
   * #2395 — the note header's tag panel). ConnectScreen seeds its open tag from
   * the module-level store (#1473) on every mount, and the section switch below
   * mounts it fresh — so writing the store FIRST and switching after lands on
   * that tag. The row the panel was reading goes, as it does when a tag is
   * picked on the screen itself (ConnectScreen's commitSelection): it belonged
   * to the old tag.
   *
   * The seed cannot reach a screen that is already up, so the same move also
   * raises `pendingConnectTag` (#2395), which ConnectScreen consumes either way.
   *
   * All the moves sit INSIDE the guard like handleNewTodo: a refused
   * navigation must not leave Connect re-pointed at a tag the user never got
   * to.
   */
  const openTagInConnect = useCallback(
    (tagId: string) => {
      guarded(() => {
        if (getConnectTagSelection() !== tagId) setConnectItemSelection(null);
        setConnectTagSelection(tagId);
        setPendingConnectTag(tagId);
        applyDestination({ section: "connect" });
      });
    },
    [guarded, applyDestination],
  );
  const consumeConnectTag = useCallback(() => setPendingConnectTag(null), []);

  /*
   * "Open the goals" (#3005 — the morning paper's goals panel): Schedule's
   * Timechart tab, where every goal is laid out since Connect's goal tab
   * went. The tab is set INSIDE the guard with the section, like
   * openTagInConnect: a refused navigation must not leave the Schedule
   * switched to a tab the user never got to.
   */
  const openGoalsTimechart = useCallback(() => {
    guarded(() => {
      applyDestination({ section: "schedule" });
      setScheduleTab("timechart");
    });
  }, [guarded, applyDestination]);

  // global:new-task executor. Todo creation lives behind the TodoTree
  // Provider, which only the Schedule section mounts, so the shell can't call
  // the create API directly. Instead it navigates to Schedule and raises a
  // "pending new todo" flag; the section consumes it, shows the todos and
  // opens the create dialog (which auto-focuses the title input and creates the todo
  // on submit). That is the app's own create-and-focus entry — no new
  // DataService API, no title-less junk rows.
  //
  // #753: the intent and the move are raised together INSIDE the guard — a
  // refused navigation that still set the flag would open the create dialog
  // the next time the user went to Todos of their own accord.
  const handleNewTodo = useCallback(() => {
    guarded(() => {
      applyDestination({ section: "schedule" });
      setPendingNewTodo(true);
      showCalendarFor({ section: "schedule" });
    });
  }, [guarded, applyDestination, showCalendarFor]);
  // The Schedule section calls this once it has acted on the flag.
  const consumeNewTodo = useCallback(() => setPendingNewTodo(false), []);
  const consumeTodoTray = useCallback(() => setPendingTodoTray(false), []);

  // Account-row executor (#1624). Raised inside the guard like handleNewTodo:
  // a refused navigation must not leave a flag that drags the next visit to
  // Settings onto Profile.
  const openProfile = useCallback(() => {
    guarded(() => {
      applyDestination({ section: "settings" });
      setPendingProfile(true);
    });
  }, [guarded, applyDestination]);
  const consumeProfile = useCallback(() => setPendingProfile(false), []);

  // Repeat-row executor (#3040). Inside the guard like handleNewTodo: a
  // refused navigation must not leave a jump waiting for the next visit.
  const showRepeatNext = useCallback(
    (routineId: string) => {
      guarded(() => {
        applyDestination({ section: "schedule" });
        setPendingRepeatReveal(routineId);
        showCalendarFor({ section: "schedule" });
      });
    },
    [guarded, applyDestination, showCalendarFor],
  );
  const consumeRepeatReveal = useCallback(
    () => setPendingRepeatReveal(null),
    [],
  );

  // "[[" wiki-link navigation (Issue #285). A resolved link click in the Notes
  // or Daily editor routes here; the shell owns the section + tab switch (the
  // target view lives behind a different domain Provider), then stashes a
  // pending selection the destination view consumes on mount — the same idiom
  // as pendingNewTodo. Todos joined note / daily in #370; since #1153 a task
  // lands on Schedule and opens the todo DETAIL overlay rather than a tab (the
  // tab is retired). Any other role has no selectable surface yet, so it
  // no-ops.
  //
  // `viaLink` (#2393) says which of the two Schedule destinations this is: see
  // `navigateToLinkedItem` below.
  const [pendingItemNav, setPendingItemNav] = useState<{
    id: string;
    role: string;
    date?: string;
    viaLink?: boolean;
  } | null>(null);
  const navigateToItem = useCallback(
    (target: { id: string; role: string; date?: string }) => {
      const dest = ITEM_NAV_TARGET[target.role];
      if (!dest) return;
      // Stashed inside the guard, like handleNewTodo: a refused jump must not
      // leave a pending selection waiting to fire on the next visit.
      guarded(() => {
        applyDestination(dest);
        setPendingItemNav(target);
        showCalendarFor(dest);
      });
    },
    [guarded, applyDestination, showCalendarFor],
  );
  /*
   * The jump a LINK makes (#2393: the "[[" in a body, and the note header's
   * link panel). A note or a daily lands exactly as above. A todo or an event
   * lands differently: on the week its day is in, with a mark on it and the todo
   * in the right panel, rather than in the todo detail overlay.
   *
   * A second entry point rather than a new default, because the other callers
   * asked for something else. Connect's side trip (#2143 below) is built around
   * that overlay: closing it is what takes the user back. The Briefing has
   * not been asked about. So the descriptors say which one each
   * section gets.
   *
   * `date` is optional. The inline "[[" click only knows the id and the role, so
   * Schedule resolves the day itself (useScheduleLinkFocus).
   */
  const navigateToLinkedItem = useCallback(
    (target: { id: string; role: string; date?: string }) => {
      const dest = ITEM_NAV_TARGET[target.role];
      if (!dest) return;
      // Inside the guard, like navigateToItem.
      guarded(() => {
        applyDestination(dest);
        setPendingItemNav({ ...target, viaLink: true });
        showCalendarFor(dest);
      });
    },
    [guarded, applyDestination, showCalendarFor],
  );
  /*
   * The same jump, remembering where it came from (#2143). Connect opens its
   * todos in Schedule's detail, and closing that detail used to leave the user
   * on the calendar underneath — a one-way trip out of the tab they were
   * working in.
   *
   * Opt-in per caller rather than built into `navigateToItem`: Connect is the
   * one surface whose items open in ANOTHER section's overlay as a side trip.
   * Whether a Briefing or "[[" jump should come back too is a separate
   * product call, so those routes keep their old one-way behavior.
   */
  const navigateToItemWithReturn = useCallback(
    (target: { id: string; role: string; date?: string }) => {
      const dest = ITEM_NAV_TARGET[target.role];
      if (!dest) return;
      // Read now, at the click: by the time the guard answers, this IS still
      // where the user is — no section can change while the dialog is up.
      const from: ItemReturnOrigin = { section, materialsTab };
      guarded(() => {
        applyDestination(dest);
        setPendingItemNav(target);
        showCalendarFor(dest);
        // After applyDestination, which clears it.
        setItemReturn({ itemId: target.id, from });
      });
    },
    [
      guarded,
      applyDestination,
      showCalendarFor,
      section,
      materialsTab,
    ],
  );
  /*
   * The destination's "I closed this item" (#2143). Goes back only when the
   * item is the one a return point was left for; otherwise it is an ordinary
   * close and the user stays where they are.
   */
  const returnFromItem = useCallback(
    (itemId: string) => {
      if (!itemReturn || itemReturn.itemId !== itemId) return;
      const { from } = itemReturn;
      guarded(() => {
        setSectionNow(from.section);
        setMaterialsTab(from.materialsTab);
        setItemReturn(null);
      });
    },
    [guarded, itemReturn],
  );
  const consumeItemNav = useCallback(() => setPendingItemNav(null), []);

  /*
   * The header's 「前画面に戻る」 (#3001): one stop back per press. Guarded like
   * every other move, since it unmounts the body just the same.
   *
   * Only the section and its tab come back. The intents a forward move raised
   * are dropped, not replayed: they were consumed on arrival, and one still up
   * would reopen a dialog or re-point a screen the user is only passing back
   * through. A side trip's return point (#2143) goes for the same reason as in
   * applyDestination.
   */
  const goBack = useCallback(() => {
    const target = previousScreen;
    if (!target) return;
    guarded(() => {
      setTrail((t) => ({ shown: target, back: t.back.slice(0, -1) }));
      setSectionNow(target.section);
      switch (target.section) {
        case "materials":
          setMaterialsTab(target.tab);
          break;
        case "briefing":
          setBriefingTab(target.tab);
          break;
        case "schedule":
          setScheduleTab(target.tab);
          break;
      }
      setItemReturn(null);
      setPendingItemNav(null);
      setPendingNewTodo(false);
      setPendingTodoTray(false);
      setPendingProfile(false);
      setPendingConnectTag(null);
      setPendingRepeatReveal(null);
    });
  }, [guarded, previousScreen]);

  const pendingNoteSelect =
    pendingItemNav?.role === "note" ? pendingItemNav.id : null;
  const pendingDailySelect =
    pendingItemNav?.role === "daily"
      ? pendingItemNav.id.replace(/^daily-/, "")
      : null;
  // Not for a link (#2393): this is the intent that opens the todo overlay.
  const pendingTodoSelect =
    pendingItemNav?.role === "task" && !pendingItemNav.viaLink
      ? pendingItemNav.id
      : null;
  /*
   * An event carries its DATE alongside its id (#503), unlike the other three.
   * The Calendar shows one window at a time and its navigation does not fetch
   * outside it, so selecting the id alone would highlight a row on whatever
   * week happens to be open — i.e. nothing. The searcher already knows the
   * date (it is on the row the user clicked), so it travels with the intent
   * rather than costing the Calendar a lookup on mount.
   */
  // Memoised because it is an OBJECT, unlike its three string siblings: the
  // consumer keys an effect on it, and a fresh identity every render would
  // re-fire that effect for as long as the intent is up.
  const pendingEventSelect = useMemo(
    () =>
      pendingItemNav?.role === "event" &&
      pendingItemNav.date &&
      !pendingItemNav.viaLink
        ? { id: pendingItemNav.id, date: pendingItemNav.date }
        : null,
    [pendingItemNav],
  );
  // What a link asks of Schedule (#2393). Memoised for the same reason.
  const pendingLinkFocus = useMemo<ScheduleLinkTarget | null>(() => {
    if (!pendingItemNav?.viaLink) return null;
    const { id, role, date } = pendingItemNav;
    if (role !== "task" && role !== "event") return null;
    return date ? { id, role, date } : { id, role };
  }, [pendingItemNav]);

  return {
    section,
    setSection,
    materialsTab,
    setMaterialsTab,
    pendingTodoTray,
    consumeTodoTray,
    pendingProfile,
    openProfile,
    consumeProfile,
    pendingRepeatReveal,
    showRepeatNext,
    consumeRepeatReveal,
    openTagInConnect,
    pendingConnectTag,
    consumeConnectTag,
    openGoalsTimechart,
    briefingTab,
    setBriefingTab,
    scheduleTab,
    setScheduleTab,
    pendingNewTodo,
    consumeNewTodo,
    navigateTo,
    handleNavigate,
    handleNewTodo,
    navigateToItem,
    navigateToLinkedItem,
    navigateToItemWithReturn,
    returnFromItem,
    canGoBack: previousScreen !== null,
    goBack,
    consumeItemNav,
    pendingNoteSelect,
    pendingDailySelect,
    pendingTodoSelect,
    pendingEventSelect,
    pendingLinkFocus,
  };
}
