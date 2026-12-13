import { useDeferredValue, useEffect, useRef } from "react";
import type { ScheduleKindFilter } from "@life-editor/shared";

/*
 * The shell's four intents into the Schedule (#503 / #1153), extracted from
 * CalendarTab by #1642 P2: "open this event", "show the todo tray", "make a
 * new todo" and "open this todo". Each arrives as a pending PROP and is
 * consumed once, so coming back to the section later never re-fires it.
 *
 * All four are setStates in an effect — the shape the cascading-render rule
 * (react-hooks/set-state-in-effect) exists to catch. They are deliberate: they
 * fire once per arrival (a user navigating from the palette or the shell, not
 * a render loop), and the intent exists only as a prop, so there is no event
 * handler to move them into. The rule only sees LOCAL useState setters, and
 * every setter here arrives from another hook, so there is nothing for it to
 * report and no directive to suppress it.
 *
 * The one piece of local state an intent moves — the create dialog opening on
 * global:new-task — is not here: useTodoAddDialog adjusts it while rendering.
 *
 * A LINK's arrival is not one of these four either (#2393): it has its own
 * intent and its own destination, in useScheduleLinkFocus. "Open this todo"
 * below is still what the Briefing, the palette and Connect ask for.
 */

export interface ScheduleShellIntents {
  /**
   * "Open this event" from the command palette (#503) — plus the date: the
   * grid shows one window at a time, so an id alone would select a row that
   * is not on screen.
   */
  pendingSelectEvent?: { id: string; date: string } | null;
  onConsumePendingEvent?: () => void;
  /** global:new-task — show the todos (the dialog is useTodoAddDialog's). */
  pendingNewTodo: boolean;
  onConsumeNewTodo?: () => void;
  /** A todo to open, from a "[[" link click or the palette (#370 / #507). */
  pendingSelectTodoId: string | null;
  onConsumePendingSelect?: () => void;
  /** nav:tasks — just show the todos. */
  pendingTodoTray: boolean;
  onConsumeTodoTray?: () => void;
}

export interface ScheduleShellIntentTargets {
  /** #520: clears whatever is filtering the grid. */
  revealOnGrid: () => void;
  setAnchorDate: (key: string) => void;
  setSelectedId: (id: string | null) => void;
  /**
   * The side column's kind (#2990). The two todo intents set it to "todos",
   * which is where 「その他の Todo」 shows.
   */
  setKind: (kind: ScheduleKindFilter) => void;
  /** Undefined outside the shell's RightSidebar Provider. */
  openSidebar: (() => void) | undefined;
  /**
   * The programmatic close (no unsaved-draft question). Undefined outside the
   * shell's RightSidebar Provider. Only called on narrow (#2506).
   */
  closeSidebar: (() => void) | undefined;
  /** Desktop's push-in panel vs. narrow's drawer that covers the screen. */
  isWide: boolean;
  setTodoDetailId: (id: string | null) => void;
}

export function useScheduleShellIntents(
  {
    pendingSelectEvent,
    onConsumePendingEvent,
    pendingNewTodo,
    onConsumeNewTodo,
    pendingSelectTodoId,
    onConsumePendingSelect,
    pendingTodoTray,
    onConsumeTodoTray,
  }: ScheduleShellIntents,
  {
    revealOnGrid,
    setAnchorDate,
    setSelectedId,
    setKind,
    openSidebar,
    closeSidebar,
    isWide,
    setTodoDetailId,
  }: ScheduleShellIntentTargets,
): void {
  /*
   * Palette "open this event" intent (#503). Three moves, in this order: clear
   * whatever is filtering the grid (#520), put the event's day in the window,
   * then select it. The row itself may not be in the range for another moment
   * — the anchor change triggers the fetch and nothing pre-loads outside the
   * window — but selection is by id, so it simply starts showing once the
   * range lands.
   *
   * #467 retired the Mobile month agenda and the separate `mobileSelectedDay`
   * it read, so the anchor is now the only day either layout draws from —
   * moving it is the whole job.
   *
   * #2506: on narrow the right sidebar is a drawer that covers the screen, and
   * its open state lives in the shell, not in a section. An intent arriving
   * from another section (the evening paper's「この日の予定へ移動」, pressed
   * with that drawer open) would otherwise land on the Schedule with the
   * drawer still over it. Closing it is part of putting the day on screen —
   * the same move a repeat's jump makes (#467). Desktop's panel is pushed in
   * beside the grid, so it is left alone there.
   *
   * `setSelectedId` is in the deps and is inert: it is React's own useState
   * dispatch, handed straight out of a hook, so it never changes identity —
   * exhaustive-deps simply cannot prove that through a custom hook.
   */
  useEffect(() => {
    if (!pendingSelectEvent) return;
    revealOnGrid();
    setAnchorDate(pendingSelectEvent.date);
    setSelectedId(pendingSelectEvent.id);
    if (!isWide) closeSidebar?.();
    onConsumePendingEvent?.();
  }, [
    pendingSelectEvent,
    isWide,
    closeSidebar,
    setAnchorDate,
    onConsumePendingEvent,
    revealOnGrid,
    setSelectedId,
  ]);

  /*
   * #1153: the todo intents. They open the side column rather than only
   * switching state, because on narrow it is a drawer: narrowing a list
   * nobody can see would make them read as doing nothing. #2990: the Todo tab
   * is gone, so "show the todos" is the Todo kind, under which the column
   * lists today's todos and 「その他の Todo」.
   */
  useEffect(() => {
    if (!pendingTodoTray) return;
    setKind("todos");
    openSidebar?.();
    onConsumeTodoTray?.();
  }, [onConsumeTodoTray, openSidebar, pendingTodoTray, setKind]);

  useEffect(() => {
    if (!pendingNewTodo) return;
    setKind("todos");
    openSidebar?.();
    onConsumeNewTodo?.();
  }, [onConsumeNewTodo, openSidebar, pendingNewTodo, setKind]);

  useEffect(() => {
    if (!pendingSelectTodoId) return;
    // The detail is an overlay, so this one does not touch the side column:
    // a "[[" click asks for one todo, not for the list.
    setTodoDetailId(pendingSelectTodoId);
    onConsumePendingSelect?.();
  }, [onConsumePendingSelect, pendingSelectTodoId, setTodoDetailId]);
}

export interface RepeatRevealIntent {
  /** The routine whose next occurrence Settings asked to show (#3040). */
  pendingRepeatReveal?: string | null;
  onConsumeRepeatReveal?: () => void;
  /** RoutineContext's list — the jump needs the routine to find its next day. */
  routines: readonly { id: string }[];
  /**
   * The routine list has answered (confirmed by the server, or failed). Until
   * then a routine missing from the list may simply not be loaded yet.
   */
  routinesSettled: boolean;
  /** useScheduleRepeats' "show the next one" — materialise, move, select. */
  requestReveal: (id: string) => void;
}

/*
 * The fifth intent (#3040): the Settings repeat list's「次の回を表示」. Not in
 * the hook above because it needs `requestReveal`, which CalendarTab gets from
 * useScheduleRepeats further down.
 *
 * It waits for the routine to be in the list. The section was just mounted,
 * and RoutineProvider starts with whatever its boot snapshot held, so an
 * immediate requestReveal would find no routine, jump nowhere, and still eat
 * the intent. A routine the settled list does not hold (deleted elsewhere in
 * the meantime) is dropped rather than left pending.
 *
 * "Settled" is read one render late. A mount that may skip its read (a fresh
 * snapshot — exactly what the Settings card leaves behind a moment before the
 * jump) reports `confirmed` from its first render, while the snapshot's list
 * is only handed over in a layout effect, one render later. Trusting the flag
 * in that first effect pass saw an empty, "settled" list and dropped every
 * jump Settings asked for. The deferred value starts false and turns true in
 * a later render, by which time the list is in.
 *
 * The ref runs the jump once per intent. The consume is the shell's state, so
 * the intent can still be up when a dependency moves again (the routine list
 * re-reading, StrictMode's doubled effect), and each jump runs a materialising
 * pass — two concurrent ones could both create the day.
 */
export function useRepeatRevealIntent({
  pendingRepeatReveal,
  onConsumeRepeatReveal,
  routines,
  routinesSettled,
  requestReveal,
}: RepeatRevealIntent): void {
  const handledRef = useRef<string | null>(null);
  const settled = useDeferredValue(routinesSettled, false);
  useEffect(() => {
    if (!pendingRepeatReveal) {
      handledRef.current = null;
      return;
    }
    if (handledRef.current === pendingRepeatReveal) return;
    const known = routines.some((r) => r.id === pendingRepeatReveal);
    if (!known && !settled) return;
    handledRef.current = pendingRepeatReveal;
    if (known) requestReveal(pendingRepeatReveal);
    onConsumeRepeatReveal?.();
  }, [
    pendingRepeatReveal,
    onConsumeRepeatReveal,
    routines,
    settled,
    requestReveal,
  ]);
}
