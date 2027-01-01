import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Repeat, Trash2 } from "lucide-react";
import { cn } from "../cn";
import {
  DETAIL_FOOTER,
  DETAIL_FOOTER_CANCEL_BTN,
  DETAIL_FOOTER_DELETE_BTN,
  DETAIL_FOOTER_SAVE_BTN,
  DETAIL_FOOTER_TEXT_BTN,
  DETAIL_TITLE_FIELD,
  DetailFooterCommit,
  DetailKindBand,
  useDetailFrameBody,
} from "../ResponsiveDetailFrame";
import { TimeRangeField, parseTimeInput } from "../TimeRangeField";
import { AllDaySwitch } from "./AllDaySwitch";
import {
  DateField,
  DateSpanFields,
  type DateSpanLabels,
} from "./DateSpanFields";
import {
  FrequencyEditor,
  type FrequencyEditorValue,
  type FrequencyEditorLabels,
} from "./FrequencyEditor";
import {
  timedSpanForAllDayOff,
  timesWithinOneDay,
} from "../../utils/scheduleAllDay";
import {
  allDayEndDate,
  laterEndDate,
  timedEndDate,
} from "../../utils/scheduleSpan";
import { seedFrequencyPatch } from "../../utils/routineFrequency";
import { isImeComposing } from "../../utils/imeGuard";
import {
  FIELD,
  FIELD_MULTILINE,
  FIELD_LABEL,
  FOCUS_RING_TIGHT,
  WRAP_BTN_TAP,
} from "../styleTokens";

/*
 * EventEditorPane (W8 target-IA) — the selected-event editor. Backs the
 * Desktop detail overlay and the Mobile detail sheet. Pure presentation (§3.1 /
 * §6.4): copy injected already translated, every mutation is a callback.
 * lumen-* tokens only (§5).
 *
 * SAVE BUTTON (#628, Epic #627 段階 1 — ユーザー裁定 D-20260810-sched-1 = A).
 * Every field on this pane is a DRAFT and nothing reaches the host until the
 * save button is pressed. Blur writes nothing. That replaces the commit-on-blur
 * model this pane shipped with, where:
 *
 *   - "not committed yet" was invisible, and
 *   - Esc / a backdrop click threw some edits away and kept others (the date
 *     had an unmount flush, the rest did not), with no way to tell which.
 *
 * The date's unmount flush is RETIRED with that model rather than kept: it
 * existed only to rescue a blur-committed field from a dismissal that fires no
 * blur, and under "the button is the only commit" it would be a second, silent
 * write path — exactly the double-write the issue set out to remove. Losing an
 * unsaved draft on close is now the host's problem instead: it reads `dirty`
 * through `onDirtyChange` and confirms before it closes.
 *
 * ONE write per save (#553 / #279). The button hands the host a single patch of
 * everything that changed, so a routine occurrence's this/future/all scope
 * dialog is asked once no matter how many fields moved. The start/end pair is
 * still the shared <TimeRangeField>, which owns the start<end invariant; it now
 * writes into the draft instead of straight through to the host.
 *
 * NOT drafted, and deliberately so: the completion toggle and Delete.
 * They are discrete acts rather than field edits — nothing about them is "half
 * typed" — and each already answers for itself.
 *
 * The repeat section IS drafted since #712. It was the one control left
 * committing outside the button, which meant the same panel confirmed in two
 * different ways and "I never pressed save" could still have changed the
 * series. It edits a different row (the routine) through the host's conversion
 * guard (#407 / #434), so the button hands it over FIRST and then sends the
 * field patch — the order the pane had before, where a frequency write always
 * preceded the save press. The field patch is what raises the this/future/all
 * scope dialog (#279), so it stays last and is still asked exactly once.
 *
 * Issue 017 (routine ghost-revival): a routine-generated item is never
 * hard/soft-deleted as a single row — deleting it lets the generator revive
 * it. Since #279 the delete button renders for routine items too, but the
 * host routes it into the this/future/all scope dialog whose "this only"
 * choice performs a Dismiss (revival-safe) — the one way left in this pane to
 * take a single day off since #3013 removed 「この日はスキップ」. A manual item
 * keeps the plain delete.
 *
 * Repeat section (#185 Step 3): when the host wires the `repeat` prop, every
 * event gains a "繰り返し" section backed by the shared <FrequencyEditor>. For a
 * routine-derived occurrence it replaces the old read-only "元 Routine" chip
 * and edits the whole series (host patches the source routine); "なし"
 * (onSelectNone → repeat.onDetach) turns the repeat off. For a manual item the
 * section starts at "なし" (`repeat.value` null) and choosing a frequency asks
 * the host to spin up a routine behind the scenes.
 *
 * Props are grouped rather than flat (#893): `handlers` / `options` / `repeat`.
 * The repeat bundle is the one that buys something beyond tidiness — the
 * section used to appear only when three separate optional props were ALL
 * supplied, so wiring two of them silently rendered nothing. Being one object
 * with required members, a half-wired section is now a compile error.
 */

export interface EventEditorItem {
  id: string;
  title: string;
  /** Calendar day this occurrence sits on (YYYY-MM-DD) — #469. */
  date: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  /**
   * The last day of an event that runs over several (#3181), later than
   * `date`. Absent for a one-day event, and always for an occurrence.
   */
  endDate?: string;
  /** All-day occupies the day rather than a time span (#469). */
  isAllDay: boolean;
  memo: string;
  isRoutine: boolean;
  /**
   * Minutes before the start to notify, or null for no reminder (#1374).
   * Optional so the eight existing item literals across the suites keep
   * compiling — a host that does not wire reminders passes nothing.
   */
  reminderOffset?: number | null;
}

/**
 * What one press of the save button changes (#628). Only the fields that
 * actually moved are present, and start/end always travel together — the pair
 * is one value (#553), and a host that received half of it would have to guess
 * the other half.
 *
 * #3181: `endDate` travels with `date` once either day of an event of several
 * days moves. Present and undefined says "one day from now on".
 */
export interface EventEditorPatch {
  title?: string;
  date?: string;
  endDate?: string;
  isAllDay?: boolean;
  startTime?: string;
  endTime?: string;
  memo?: string;
  reminderOffset?: number | null;
}

export interface EventEditorLabels extends DateSpanLabels {
  /** The title field's accessible name; no caption is drawn since #2936. */
  title: string;
  /**
   * The kind band at the top — 「予定の編集」 (#2936). Omit to draw no band.
   * Inside a ResponsiveDetailFrame it also names the dialog.
   */
  heading?: string;
  /** Caption for the date picker (#469), where there is no end date (#3181). */
  date: string;
  /** Caption for the all-day switch (#469). */
  allDay: string;
  startTime: string;
  endTime: string;
  memo: string;
  memoPlaceholder?: string;
  /** Primary action — "保存" (#628). */
  save: string;
  /**
   * Shown on a routine occurrence: says that title / time edits ask which part
   * of the series to apply to, while the day and the all-day switch only ever
   * touch this one occurrence (#469 小粒 — the 「系列全体に適用」 hint). Omit to
   * render no hint.
   */
  seriesHint?: string;
  /** Origin chip copy for a routine-generated item. */
  originRoutine: string;
  /** "削除" — manual: plain delete / routine: opens the scope dialog (#279). */
  delete: string;
}

/** Every mutation the pane can ask its host for. */
export interface EventEditorHandlers {
  /**
   * Commit the pending draft (#628). Fires only from the save button (or Enter
   * in a single-line field), only when something changed, and exactly ONCE per
   * press carrying every changed field — a routine occurrence's scope dialog
   * (#279) must not be asked twice for one gesture (#553).
   */
  onSave: (id: string, patch: EventEditorPatch) => void;
  /**
   * Report whether an unsaved draft is pending. The host owns the close
   * affordances (Esc, backdrop, close button, sheet dismissal) and is the only
   * place that can ask "discard?" before one of them throws the draft away.
   * Fires with `false` on unmount so a host holding this in a ref cannot be
   * left believing a torn-down editor is still dirty.
   */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Delete. Manual items: plain single-item delete. Routine items (#279):
   * the host MUST route this into the this/future/all scope dialog — a
   * plain single-row delete would be revived by the generator (Issue 017).
   */
  onDelete?: (id: string) => void;
}

/** What the host permits, and how it formats. All optional, all off by default. */
export interface EventEditorOptions {
  /** Extra origin detail appended to the routine chip (e.g. "月・水・金"). */
  originDetail?: string;
  /**
   * Allow moving the occurrence to another day (#469). False/omitted renders
   * the date read-only. Unlike the times this never propagates to a series —
   * the routine template has no concrete date — so the host applies it to this
   * row alone.
   */
  canEditDate?: boolean;
  /**
   * Show the all-day switch (#469). Turning it OFF has to hand the row usable
   * times back (an all-day row may carry none at all); the draft fills them in
   * from the shared `timedSpanForAllDayOff` helper, so the saved patch always
   * carries a renderable span.
   */
  canEditAllDay?: boolean;
  /** Formats the duration suffix on the end options (#553). */
  formatDuration?: (minutes: number) => string;
}

/**
 * The repeat section (#185 Step 3). Supplying this object renders the section;
 * omitting it falls back to the read-only origin chip. Everything the section
 * cannot work without is required here on purpose — before #893 these were
 * three independent optional props and wiring only some of them rendered
 * nothing at all, with no warning.
 */
/**
 * Per-event reminder (#1374). Supplying this object renders the field;
 * omitting it renders nothing — the same idiom as the repeat and convert
 * bundles, and the reason no existing host had to change.
 */
export interface EventEditorReminder {
  /** Already-translated field label. */
  label: string;
  /** Choices in order; the `null` entry is "no reminder". */
  options: Array<{ value: number | null; label: string }>;
}

export interface EventEditorRepeat {
  /**
   * The routine's frequency for a routine occurrence, or null for a manual
   * item ("なし").
   */
  value: FrequencyEditorValue | null;
  weekdayLabels: string[];
  labels: FrequencyEditorLabels;
  /** An Event→Repeats conversion is in flight — lock the section (#434). */
  pending?: boolean;
  /**
   * Frequency patch — host applies it to the source routine (or creates one
   * for a manual item). Called by the SAVE BUTTON only (#712), carrying every
   * repeat field the user changed in one patch; while the pane is open the
   * edits live in its draft.
   *
   * `fields` is the SAME press's field patch (empty when only the repeat
   * moved). It travels with the frequency because turning a repeat on spins a
   * routine up out of this occurrence: a host reading the times off the live
   * item would template the series on the values the user just replaced, and
   * every generated day would carry them (#870). The pane cannot send the
   * fields first instead — they are what raises the this/future/all dialog
   * (#279), which must stay last and be asked once.
   */
  onChange: (
    patch: Partial<FrequencyEditorValue>,
    fields: EventEditorPatch,
  ) => void;
  /** "なし" selected — host turns the repeat off (detach the series). Also
   *  deferred to the save button (#712). Omit to hide the "なし" choice. */
  onDetach?: () => void;
  /**
   * A repeat change, or "none", on an item that ALREADY belongs to a series
   * (#2924). One call carries the whole save press, and when it is wired the
   * pane calls nothing else for that press: the host asks this / following /
   * all once and writes nothing until it is answered, so a cancelled question
   * leaves the series, the row and the tags as they were. Omitted, the press
   * keeps the order above.
   */
  onSeriesSave?: (press: {
    /** null = "none" was picked. */
    repeat: Partial<FrequencyEditorValue> | null;
    /** The same press's field patch; empty when only the repeat moved. */
    fields: EventEditorPatch;
    /**
     * The staged tag write, for the host to run once the scope is chosen. It
     * resolves when the writes are done, so the host can hold the split.
     */
    commitTags?: () => Promise<void> | void;
  }) => void;
}

/**
 * Event → Todo conversion entry (#625 / #998). Supplying this object renders
 * the action; omitting it renders nothing. One bundle rather than an optional
 * label plus an optional handler, for the #893 reason: wiring half of a split
 * pair renders nothing at all and says nothing about it.
 */
export interface EventEditorConvert {
  /** Already-translated — 「Todo に変換」 (`itemConvert.toTodo`). */
  label: string;
  /**
   * Hand the id to the host, which owns BOTH questions this press can raise:
   * the unsaved-draft discard (the conversion unmounts this pane, so the draft
   * dies with it) and, for an occurrence of a series, which of the series' days
   * go with it — this / following / all (#2934). That is also why the button
   * is never disabled on a routine occurrence: the host asks first, then
   * converts.
   */
  onConvert: (id: string) => void;
}

/**
 * Duplicate entries (#2031 — the narrow sheet had no way to duplicate at all;
 * Desktop has it on the single-click bubble). Supplying this object renders
 * one button per entry; omitting it renders nothing.
 *
 * A LIST because the host decides how many ways there are to duplicate: an
 * event with tags offers "with tags" / "without tags" (#2005,
 * D-20260923-sched-4), one without tags a single "Duplicate". The pane only
 * draws what it is handed and hands the id back.
 */
export interface EventEditorDuplicate {
  entries: ReadonlyArray<{
    /** Stable React key, e.g. "withTags". */
    key: string;
    /** Already-translated. */
    label: string;
    onDuplicate: (id: string) => void;
  }>;
}

/**
 * The footer's Cancel (#2407 — the prototype's row is Delete / Cancel / Save).
 * Supplying this object renders the button; omitting it renders none.
 *
 * The pane does not close itself. The host owns the close affordances and the
 * "discard?" question in front of them (see `onDirtyChange`), so `onCancel`
 * must be the SAME guarded close the frame's × / Escape / backdrop run — a
 * pane that unmounted itself here would throw an unsaved draft away without
 * asking. For the same reason the button is never disabled: with nothing
 * pending it simply closes, and with a draft the host asks first.
 */
export interface EventEditorCancel {
  /** Already-translated — 「キャンセル」 (`common.cancel`). */
  label: string;
  onCancel: () => void;
  /**
   * Already-translated — 「戻る」 (`common.back`). Given, the phone's sheet
   * puts a back button left of the kind band that runs `onCancel` (#3166). It
   * rides this bundle because it is the same press: a back with a close of its
   * own would skip the "discard?" question.
   */
  backLabel?: string;
}

/**
 * The tag slot's pending edit (#2447). The slot stages its picks rather than
 * writing them, so 「キャンセル」 and the discard answer throw tag changes away
 * with the rest of the draft — the way the create panel's tag field (#2220)
 * already stages its own. The pane only folds `dirty` into its own flag and
 * runs `onSave` from the one save press; what is staged, and how it is
 * written, stays with the host that owns the tag layer.
 */
export interface EventEditorTagDraft {
  dirty: boolean;
  /** May resolve once the writes land; the pane itself never waits. */
  onSave: () => Promise<void> | void;
}

export interface EventEditorPaneProps {
  item: EventEditorItem;
  labels: EventEditorLabels;
  handlers: EventEditorHandlers;
  options?: EventEditorOptions;
  repeat?: EventEditorRepeat;
  /** Reminder field (#1374). Omit to render none. */
  reminder?: EventEditorReminder;
  /** Event → Todo entry (#998). Omit to render no conversion action. */
  convert?: EventEditorConvert;
  /** Duplicate entries (#2031). Omit to render none. */
  duplicate?: EventEditorDuplicate;
  /** The footer's Cancel (#2407). Omit to render none. */
  cancel?: EventEditorCancel;
  /**
   * Tag affordance for this row (#468). Injected rather than built here: the
   * tag layer talks to WikiTagsUnifiedContext, and this pane is pure
   * presentation (§3.1 / §6.4). Omit to render no tag row.
   *
   * It is what makes the calendar lens usable — a calendar is a saved view
   * over one life tag, so without a way to put the tag ON an event there is
   * nothing for the lens to find.
   */
  tagSlot?: ReactNode;
  /** The tag slot's staged edit (#2447). Omit when the slot writes on its own. */
  tagDraft?: EventEditorTagDraft;
  /**
   * Pin the save footer to the bottom of the frame's scroller (#995).
   *
   * A PROP rather than a class the host appends to `className`: `cn` is plain
   * concatenation (rules/frontend.md §Gotchas), so a `sticky` arriving that
   * way would be settled by emission order rather than by the caller.
   *
   * Narrow-only until #1728, because Desktop's <Modal> had no scroller for
   * `sticky` to resolve against — it would have resolved against the VIEWPORT
   * and lifted the footer off the card once the dialog outgrew the window.
   * `fitViewport` gave the overlay that scroller, so a host on either width
   * may now ask for the pin. Still opt-in: a frame WITHOUT a scrolling
   * ancestor must not.
   */
  stickyFooter?: boolean;
  /**
   * Lay the fields out in TWO columns (#1664). Desktop only: the sheet is
   * ~360px wide, where a second column would leave two unusable half-fields.
   *
   * A prop rather than a media query inside the pane, for the reason
   * `stickyFooter` next door is one — the pane is drawn in two frames whose
   * widths are the host's fact, and the host already knows which one it is
   * mounting (`isWide`).
   */
  twoColumn?: boolean;
  className?: string;
}

/** Every field the save button commits, held locally until it is pressed. */
interface EventEditorDraft {
  title: string;
  date: string;
  /** Later than `date`, or undefined for one day. */
  endDate: string | undefined;
  isAllDay: boolean;
  startTime: string;
  endTime: string;
  memo: string;
  reminderOffset: number | null;
}

/**
 * The fields the user has actually touched. Everything absent here keeps
 * following the item.
 *
 * A draft seeded once and then left alone would turn every EXTERNAL change into
 * a fake pending edit: Realtime (or the same account on a phone) rewrites the
 * row, the pane goes on showing the values from when it opened, the button
 * lights up claiming they are unsaved — and pressing it pushes the stale values
 * back over the remote ones. Overlaying only what was typed keeps untouched
 * fields live, so a remote change lands in front of the user instead of being
 * quietly reverted by them.
 */
type EventEditorEdits = Partial<EventEditorDraft>;

function draftFromItem(item: EventEditorItem): EventEditorDraft {
  return {
    title: item.title,
    date: item.date,
    endDate: laterEndDate(item.date, item.endDate),
    isAllDay: item.isAllDay,
    startTime: item.startTime,
    endTime: item.endTime,
    memo: item.memo,
    reminderOffset: item.reminderOffset ?? null,
  };
}

/**
 * The item with the user's edits over it, and its two days and two times made
 * to agree (#3181). Worked out on every render instead of being written back
 * into the edits, so a day on the way to another one destroys nothing.
 */
function draftWithEdits(
  item: EventEditorItem,
  edits: EventEditorEdits,
  repeats: boolean,
): EventEditorDraft {
  const stored = draftFromItem(item);
  const draft = { ...stored, ...edits };
  const endDate = repeats
    ? undefined
    : laterEndDate(draft.date || item.date, draft.endDate);
  // Only for an event that has been longer: a one-day row stored with odd
  // times must not open with the save button already lit.
  const broughtToOneDay =
    endDate === undefined &&
    !draft.isAllDay &&
    (stored.endDate !== undefined || "endDate" in edits);
  return {
    ...draft,
    endDate,
    ...(broughtToOneDay
      ? timesWithinOneDay(draft.startTime, draft.endTime)
      : {}),
  };
}

/**
 * What the save button would write — and, by being empty, whether there is
 * anything to write at all. Dirty state and the payload come from this ONE
 * function on purpose: derive them separately and the button eventually lights
 * up for a change it then declines to send (#434 S-1 — no control that is
 * pressable and does nothing).
 */
function buildPatch(
  item: EventEditorItem,
  draft: EventEditorDraft,
  repeats: boolean,
): EventEditorPatch {
  const patch: EventEditorPatch = {};
  if (draft.title !== item.title) patch.title = draft.title;
  // A cleared date input reports "" — never save that as a day. Mid-typing it
  // is a normal state (the field empties itself while a segment is rewritten),
  // so the pane also puts the stored day back on blur rather than leaving the
  // screen and the state disagreeing.
  if (draft.date && draft.date !== item.date) patch.date = draft.date;
  // #3181: one pair with the day above, or a start moved past the stored end
  // would reach the DB alone and be refused. Turning a repeat on drops the end
  // date by itself, so that alone is not an edit of this field.
  const storedEnd = laterEndDate(item.date, item.endDate);
  if (
    patch.date !== undefined
      ? storedEnd !== undefined || draft.endDate !== undefined
      : !repeats && draft.endDate !== storedEnd
  ) {
    patch.endDate = draft.endDate;
  }
  if (draft.isAllDay !== item.isAllDay) patch.isAllDay = draft.isAllDay;
  // One complete pair (#553): the TimeRangeField may move both ends at once,
  // so either side moving sends both.
  if (draft.startTime !== item.startTime || draft.endTime !== item.endTime) {
    patch.startTime = draft.startTime;
    patch.endTime = draft.endTime;
  }
  if (draft.memo !== item.memo) patch.memo = draft.memo;
  // #1374: dirty-tracked like every other field, so it rides the ONE save
  // press (#628) alongside a concurrent title edit rather than writing on
  // change.
  if (draft.reminderOffset !== (item.reminderOffset ?? null))
    patch.reminderOffset = draft.reminderOffset;
  return patch;
}

/**
 * The pending repeat edit (#712). Three states, not a value plus a flag,
 * because "no repeat" is itself something the user can choose:
 *
 *   undefined — untouched: the section keeps following the live series, so a
 *               change made elsewhere still lands in front of the user (same
 *               reason the field draft overlays rather than snapshots)
 *   null      — "なし" picked: saving detaches the series
 *   patch     — the repeat fields the user changed, overlaid on the live one
 */
type RepeatEdits = Partial<FrequencyEditorValue> | null | undefined;

/**
 * What the section starts from on a manual item that has no series yet. Only
 * the type is ever shown from it — picking one immediately seeds the
 * type-specific fields (see `editRepeat`).
 */
const BLANK_REPEAT: FrequencyEditorValue = {
  frequencyType: "daily",
  frequencyDays: [],
  frequencyInterval: null,
  frequencyStartDate: null,
  frequencyEndDate: null,
};

/**
 * Is the drafted repeat the same one the item already has? This is what keeps
 * the save button honest about the repeat: picking "なし" on an item that has
 * no repeat, or re-picking the type it already had, must not light it up.
 *
 * `frequencyDays` compares in order — the editor keeps it sorted, so two equal
 * sets never disagree here.
 */
function sameRepeat(
  a: FrequencyEditorValue | null,
  b: FrequencyEditorValue | null,
): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.frequencyType === b.frequencyType &&
    (a.frequencyInterval ?? null) === (b.frequencyInterval ?? null) &&
    (a.frequencyStartDate ?? null) === (b.frequencyStartDate ?? null) &&
    (a.frequencyEndDate ?? null) === (b.frequencyEndDate ?? null) &&
    a.frequencyDays.length === b.frequencyDays.length &&
    a.frequencyDays.every((d, i) => d === b.frequencyDays[i])
  );
}

/**
 * Secondary full-width action inside the pane (duplicate).
 * Outline rather than accent: it is not the pane's primary act — the save
 * button is (#628). The convert left this style for the footer in #2936.
 */
const SECONDARY_BTN = cn(
  "rounded-lumen-md border border-lumen-border-strong py-2 text-center text-sm font-medium text-lumen-text transition-colors hover:bg-lumen-hover",
  FOCUS_RING_TIGHT,
);

/** Inner fields, keyed by item.id from the pane so a selection change drops
 *  the pending edits cleanly. (The all-day flip used to be part of that key;
 *  since #628 it is a draft field of its own, and remounting on it would throw
 *  the rest of the pending edits away.) */
function EventEditorFields({
  twoColumn,
  item,
  labels,
  handlers,
  options,
  repeat,
  reminder,
  convert,
  duplicate,
  cancel,
  tagSlot,
  tagDraft,
  stickyFooter,
  framed,
}: Omit<EventEditorPaneProps, "className"> & {
  /** The frame is the card (#2660); see EventEditorPane. */
  framed: boolean;
}) {
  // Unpacked back into the flat names the body has always used, so the #893
  // bundles stay a wire-format change and nothing below has to know about them.
  const { onSave, onDirtyChange, onDelete } = handlers;
  const { originDetail, canEditDate, canEditAllDay, formatDuration } =
    options ?? {};
  const [edits, setEdits] = useState<EventEditorEdits>({});

  // The repeat draft (#712), overlaid on the live series the same way.
  const [repeatEdits, setRepeatEdits] = useState<RepeatEdits>(undefined);
  const liveRepeat = repeat?.value ?? null;
  const repeatDraft: FrequencyEditorValue | null =
    repeatEdits === undefined
      ? liveRepeat
      : repeatEdits === null
        ? null
        : { ...(liveRepeat ?? BLANK_REPEAT), ...repeatEdits };
  const repeatDirty =
    repeatEdits !== undefined && !sameRepeat(repeatDraft, liveRepeat);

  // Live item underneath, the user's own edits on top (see EventEditorEdits).
  const repeats = item.isRoutine || repeatDraft !== null;
  const draft = draftWithEdits(item, edits, repeats);
  const patch = buildPatch(item, draft, repeats);
  const fieldsDirty = Object.keys(patch).length > 0;
  const tagsDirty = tagDraft?.dirty === true;
  const dirty = fieldsDirty || repeatDirty || tagsDirty;

  // Tell the host about the pending draft so its close affordances can confirm
  // first. The ref keeps the unmount report from pinning a stale callback (and
  // from forcing every host to memoise the prop); refreshing it in an effect
  // rather than during render is what `react-hooks/refs` asks for — a render
  // React throws away must not leave a write behind.
  const onDirtyChangeRef = useRef(onDirtyChange);
  useEffect(() => {
    onDirtyChangeRef.current = onDirtyChange;
  });
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);
  // Unmount clears the flag: the draft dies with the component, so a host that
  // parked `dirty` in a ref must not go on guarding a pane that no longer
  // exists (the next open would confirm before it had anything to discard).
  useEffect(() => () => onDirtyChangeRef.current?.(false), []);

  // The repeat section renders only when the host wires it. Hosts/tests that
  // omit the bundle keep the legacy read-only origin chip. (Before #893 this
  // was three optional props ANDed together; the bundle makes "wired" a single
  // fact the type system can hold.)
  const showRepeat = !!repeat;

  /*
   * Seed the type-specific fields at the moment the TYPE changes, and only
   * then (#712). The segmented control emits `{ frequencyType }` alone, so
   * "weekdays" with no day and "interval" with no interval both read as "fires
   * never" — the same hole `seedFrequencyPatch` was written for on the host
   * side, now filled one step earlier so the section SHOWS what saving would
   * write. Re-seeding on every derive instead would make the last weekday
   * impossible to clear, and clearing it is the user's own choice to make.
   */
  const editRepeat = (patch: Partial<FrequencyEditorValue>) =>
    setRepeatEdits((prev) => {
      const base = prev ?? {};
      const seeded = seedFrequencyPatch(
        patch,
        { ...(liveRepeat ?? BLANK_REPEAT), ...base },
        item.date,
      );
      return { ...base, ...seeded };
    });

  const repeatSection = repeat ? (
    <div className="flex flex-col gap-2 border-t border-lumen-border pt-3">
      <FrequencyEditor
        value={repeatDraft}
        onChange={editRepeat}
        onSelectNone={repeat.onDetach ? () => setRepeatEdits(null) : undefined}
        weekdayLabels={repeat.weekdayLabels}
        labels={repeat.labels}
        pending={repeat.pending}
      />
    </div>
  ) : null;

  const save = () => {
    if (!dirty) return;
    // #2924: a series' repeat changed — the host takes the whole press, and
    // the question it asks covers the fields and the tags too, so nothing is
    // written here (the three calls below are what asked twice and half-saved
    // on a cancel). A row with no series still turns its repeat ON unasked.
    if (repeatDirty && liveRepeat !== null && repeat?.onSeriesSave) {
      repeat.onSeriesSave({
        repeat: repeatEdits ?? null,
        fields: patch,
        ...(tagsDirty && tagDraft ? { commitTags: tagDraft.onSave } : {}),
      });
      return;
    }
    // The repeat goes first: it edits the SERIES — a different row, through the
    // host's own in-flight guard (#407 / #434) — and sending it ahead keeps the
    // order this pane had before #712, when a frequency click wrote on the
    // spot and the save press always came after it.
    if (repeatDirty) {
      if (repeatEdits === null) repeat?.onDetach?.();
      // The field patch rides along (#870). Going first means the host has not
      // seen the new times yet when it builds the routine template, so the
      // press has to hand them over rather than leave them to be read off the
      // item a moment later.
      else if (repeatEdits) repeat?.onChange(repeatEdits, patch);
    }
    // #2447: the staged tags, before the field patch, which can stop on the
    // scope dialog (#279) — that dialog is about the row's fields, and tags are
    // written against their own target.
    if (tagsDirty) void tagDraft?.onSave();
    // Last, and skipped when only the repeat moved: an empty patch would still
    // raise the this/future/all scope dialog (#279) on a routine occurrence,
    // asking about an edit that does not exist.
    if (fieldsDirty) onSave(item.id, patch);
  };

  // Enter in a single-line field saves rather than blurs. Blur no longer
  // commits anything (#628), so the old "Enter blurs to commit" would have left
  // the key doing nothing visible at all.
  const saveOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    // IME guard: the Enter that CONFIRMS a Japanese conversion is not a save.
    // `isComposing` alone misses exactly that keypress on WebKit (#737) — the
    // shared helper is what knows both halves of the answer.
    if (e.key === "Enter" && !isImeComposing(e)) {
      e.preventDefault();
      save();
    }
  };

  const edit = (patch: EventEditorEdits) =>
    setEdits((prev) => ({ ...prev, ...patch }));

  const toggleAllDay = () => {
    // #3181: the days the event is on stay as they are, which for an end at
    // 0:00 means another end date. Left out when it does not move: an end date
    // among the edits is what has a one-day row's odd times corrected.
    const placed = { ...draft, date: draft.date || item.date };
    const endDate = repeats
      ? undefined
      : (draft.isAllDay ? timedEndDate : allDayEndDate)(placed);
    const moved = endDate === draft.endDate ? {} : { endDate };
    if (!draft.isAllDay) {
      edit({ isAllDay: true, ...moved });
      return;
    }
    // Turning it OFF has to hand back a usable span: a row created as all-day
    // can carry no times at all, and a blank start leaves it unrenderable on
    // the time grid. Same shared helper the host used to call.
    const span = timedSpanForAllDayOff(draft.startTime, draft.endTime);
    // The end of a later day may come before the start, so a usable one stays
    // as it is.
    const keepsEnd =
      endDate !== undefined && parseTimeInput(draft.endTime) !== null;
    edit({
      isAllDay: false,
      ...moved,
      startTime: span.startTime,
      endTime: keepsEnd ? draft.endTime : span.endTime,
    });
  };

  // A cleared date input reports "" — the save ignores it (there is no such
  // day), so leaving the field blank would show one thing and mean another,
  // with the button insisting everything is saved. Dropping the edit puts the
  // stored day back on screen, which is what the pane is actually holding.
  const restoreClearedDate = () => {
    if (draft.date) return;
    setEdits((prev) => {
      const next = { ...prev };
      // Dropping the key (rather than writing item.date into it) is what puts
      // the field back under the item, so a later remote change still reaches
      // it.
      delete next.date;
      return next;
    });
  };

  /*
   * #1664: the fields in two columns on Desktop.
   *
   * WHAT the row is (title, when, how often) on the left; what is ATTACHED to
   * it (tags, memo, reminder) on the right. The panel was one
   * tall column of eleven blocks, so the repeat settings and the memo could
   * not be seen at once and the save button sat below a scroll.
   *
   * The actions and the save footer stay full width under both columns: they
   * commit or tear down the whole row, and a delete in one column would read
   * as belonging to that column's fields.
   *
   * At one column the two render back to back in exactly the old order, so the
   * sheet (and every existing assertion) is unchanged.
   */
  const identityFields = (
    <>
      {/* Title. #2936: no caption, as on the todo — the band above says what
          is being edited, and the field is the item's own name. */}
      <input
        value={draft.title}
        onChange={(e) => edit({ title: e.target.value })}
        onKeyDown={saveOnEnter}
        aria-label={labels.title}
        className={DETAIL_TITLE_FIELD}
      />

      {/* Date + all-day (#469). Before this the day could only be changed by
          dragging the item across the grid, which is impossible for a day the
          grid is not showing. A date input steps its value once per segment
          press, which is why it was never committed on change; since #628 no
          field is, and both live in the draft until the save button. */}
      <div className={cn("flex items-end gap-3", !repeats && "flex-wrap")}>
        {/* The switch is `shrink-0`, so a single day gives the width instead
            (#1036) and `gap-3` keeps the two apart even when its column
            bottoms out (#1403). Two days wrap: the switch goes under them. */}
        {repeats ? (
          <DateField
            label={labels.date}
            value={draft.date}
            onChange={(date) => edit({ date })}
            onBlur={restoreClearedDate}
            onKeyDown={saveOnEnter}
            readOnly={!canEditDate}
          />
        ) : (
          <DateSpanFields
            date={draft.date}
            // As picked, not as `draft` has settled it: the field is what
            // decides when an end the start overtook is really gone.
            endDate={"endDate" in edits ? edits.endDate : item.endDate}
            onChange={edit}
            onDateCleared={restoreClearedDate}
            onKeyDown={saveOnEnter}
            labels={labels}
            readOnly={!canEditDate}
          />
        )}
        {canEditAllDay && (
          // Shared with ItemCreatePanel (#940) so "all day" is the same
          // control whether the row is being made or edited.
          <AllDaySwitch
            checked={draft.isAllDay}
            onToggle={toggleAllDay}
            label={labels.allDay}
          />
        )}
      </div>

      {/* Start / End — an all-day occurrence has no time span to edit. Hidden
          rather than disabled: the switch that hides them keeps the focus, and
          a locked pair of inputs would leave the times looking authoritative
          while the row ignores them. The pair is the shared TimeRangeField
          (#553): typed entry + snapped lists, one combined value — now written
          into the draft instead of straight to the host. */}
      {!draft.isAllDay && (
        <TimeRangeField
          start={draft.startTime}
          end={draft.endTime}
          endsOnLaterDay={draft.endDate !== undefined}
          onChange={(next) =>
            edit({ startTime: next.start, endTime: next.end })
          }
          labels={{ start: labels.startTime, end: labels.endTime }}
          formatDuration={formatDuration}
        />
      )}

      {/* Provenance + its action (Issue 017), routine items only. The repeat
          section (#185) replaces the read-only routine chip when the host
          wires it; otherwise the legacy chip renders.
          #1044: a MANUAL event no longer says 「予定」 here — the kind moved to
          a one-glyph cue in the frame's header. 「ルーチンから生成」 stays,
          because it is provenance rather than a kind, and it carries a detail
          (「月・水・金」) that cannot be compressed into a glyph. */}
      {item.isRoutine ? (
        <>
          {/* #469 小粒: the fields above behave differently on a series, and
              until now the only way to find out was to edit one and watch a
              scope dialog appear. Say it before the edit instead. */}
          {labels.seriesHint && (
            <p className="text-xs leading-relaxed text-lumen-text-secondary">
              {labels.seriesHint}
            </p>
          )}
          {showRepeat ? (
            repeatSection
          ) : (
            <div className="flex items-start gap-1.5 rounded-lumen-md bg-lumen-chip-routine-bg px-2.5 py-2 text-xs leading-relaxed text-lumen-chip-routine-fg">
              <Repeat
                aria-hidden
                className="mt-0.5 size-3 shrink-0"
                strokeWidth={2.5}
              />
              <span>
                {labels.originRoutine}
                {originDetail ? ` — ${originDetail}` : ""}
              </span>
            </div>
          )}
        </>
      ) : (
        repeatSection
      )}
    </>
  );
  const attachmentFields = (
    <>
      {/* Tags (#468). Sits right under the origin block because that is where
          "what kind of thing is this" is already being answered — the calendar
          a row belongs to is the same kind of fact. */}
      {tagSlot}

      {/* Memo */}
      <label className="flex flex-col gap-1.5">
        <span className={FIELD_LABEL}>{labels.memo}</span>
        <textarea
          value={draft.memo}
          onChange={(e) => edit({ memo: e.target.value })}
          placeholder={labels.memoPlaceholder}
          aria-label={labels.memo}
          // #2936: the height the todo's memo is drawn at in the agreed design.
          className={cn(FIELD_MULTILINE, "min-h-[120px] resize-y")}
        />
      </label>

      {/* Reminder (#1374). Hidden rather than disabled while all-day is on:
          an all-day row has no clock time to lead, so "30 minutes before"
          would be a control that is present and means nothing — the same rule
          the time pair follows two fields up.

          A native <select> rather than a SettingsSegment: six choices are too
          many for an equal-width pill strip, and it keeps the suites'
          getByRole("radio") queries unambiguous. */}
      {reminder && !draft.isAllDay && (
        <label className="flex flex-col gap-1.5">
          <span className={FIELD_LABEL}>{reminder.label}</span>
          <select
            value={
              draft.reminderOffset === null ? "" : String(draft.reminderOffset)
            }
            onChange={(e) =>
              edit({
                reminderOffset:
                  e.target.value === "" ? null : Number(e.target.value),
              })
            }
            aria-label={reminder.label}
            className={FIELD}
          >
            {reminder.options.map((o) => (
              <option key={o.value ?? "none"} value={o.value ?? ""}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-3.5">
      {/* #2936: the kind band, first on both widths and on the todo panel too,
          so the two editors can be laid out alike and still told apart. */}
      {labels.heading && (
        <DetailKindBand
          kind="event"
          label={labels.heading}
          back={
            cancel?.backLabel
              ? { label: cancel.backLabel, onBack: cancel.onCancel }
              : undefined
          }
        />
      )}
      {twoColumn ? (
        <div className="flex items-start gap-4">
          {/* Named in the DOM so a suite can ask which column a field landed
              in — jsdom has no layout, so the attribute is the only thing that
              can answer it. */}
          <div
            data-editor-column="identity"
            className="flex min-w-0 flex-1 flex-col gap-3.5"
          >
            {identityFields}
          </div>
          <div
            data-editor-column="attachments"
            className="flex min-w-0 flex-1 flex-col gap-3.5"
          >
            {attachmentFields}
          </div>
        </div>
      ) : (
        <>
          {identityFields}
          {attachmentFields}
        </>
      )}
      {/* #2031: Duplicate — the narrow sheet is the only place a phone can
          reach it (the Desktop bubble is not drawn on that width). Two
          entries sit side by side when the event has tags (#2005), where
          their long labels may wrap, so the phone height is a floor. */}
      {duplicate && duplicate.entries.length > 0 && (
        <div className="flex gap-2">
          {duplicate.entries.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => entry.onDuplicate(item.id)}
              className={cn(SECONDARY_BTN, "flex-1", WRAP_BTN_TAP)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      )}

      {/* Save footer (#628) — the only commit. Disabled while there is nothing
          to write (#434 S-1: a control that is pressable and does nothing is
          worse than one that is visibly off). #2219 took the 「保存済み /
          未保存」 line beside it out: the button's own state already says it,
          and the prototype keeps the row to Delete and Save.

          #2080: Delete rides the same row, at the left end. It used to sit
          above the footer at the end of the fields, so on both widths it was
          below the fold whenever the pane scrolled — the footer is pinned
          (#995 / #1728) and the delete was not. Save stays at the right end;
          the two ends keep the destructive act and the commit apart.

          #2407: Cancel sits just before Save, as in the prototype. It is the
          host's guarded close (see EventEditorCancel), so it stays enabled
          whether or not anything is pending.

          #2936: the convert joins Delete at the left end, as text. It was a
          full-width outlined row of its own above the footer, which on Desktop
          stretched one secondary action across the whole panel. It tears the
          pane down rather than committing it, so it sits on the destructive
          side, away from Save; the host still asks about a pending draft
          first. The row is the same one the todo panel draws. */}
      <div
        data-editor-footer=""
        className={cn(
          DETAIL_FOOTER,
          // Opaque, and the CARD's own token, so the fields scroll UNDER the
          // pinned row rather than showing through it (§5 bans transparency on
          // a primary surface anyway).
          //
          // No z-index on purpose: TagPicker's popover and TimeRangeField's
          // listbox are `absolute z-20`, and a footer above them would bury an
          // open dropdown. Last-in-DOM already puts it over ordinary flow.
          //
          // `-mb-4 pb-4` is height-neutral — the negative margin gives back
          // exactly what the padding adds. It exists so the pinned row keeps
          // the card's own breathing room instead of sitting flush on the
          // scroll edge. Framed (#2660) the pane has no padding to borrow
          // from; the frame's own padding sits below the scroller instead.
          stickyFooter && "sticky bottom-0 bg-lumen-bg-secondary",
          stickyFooter && !framed && "-mb-4 pb-4",
        )}
      >
        {/* Manual: plain single-item delete. Routine (#279): the host opens
            the this/future/all scope dialog instead of deleting directly —
            "this only" maps to Dismiss there, so the Issue 017 ghost-revival
            guard (a deleted occurrence would be regenerated) still holds. */}
        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(item.id)}
            className={DETAIL_FOOTER_DELETE_BTN}
          >
            <Trash2 aria-hidden className="size-3.5" />
            {labels.delete}
          </button>
        )}
        {/* #998 / #1405: Event → Todo. Never disabled on a routine occurrence
            — the host asks this / following / all before converting (#2934). */}
        {convert && (
          <button
            type="button"
            onClick={() => convert.onConvert(item.id)}
            className={DETAIL_FOOTER_TEXT_BTN}
          >
            {convert.label}
          </button>
        )}
        {/* #3166: one cluster, so a row that wraps on a phone moves Cancel
            and Save together instead of dropping Save alone. */}
        <DetailFooterCommit>
          {cancel && (
            <button
              type="button"
              onClick={cancel.onCancel}
              className={DETAIL_FOOTER_CANCEL_BTN}
            >
              {cancel.label}
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={!dirty}
            className={DETAIL_FOOTER_SAVE_BTN}
          >
            {labels.save}
          </button>
        </DetailFooterCommit>
      </div>
    </div>
  );
}

export function EventEditorPane({ className, ...rest }: EventEditorPaneProps) {
  // #2660: inside a ResponsiveDetailFrame, with a Cancel to stand in for the
  // frame's ×, the frame becomes this card — drawing it here too was the
  // second outline. Anywhere else the pane keeps its own card.
  const framed = useDetailFrameBody(rest.cancel !== undefined);
  return (
    <div
      className={cn(
        framed
          ? null
          : "rounded-md border border-lumen-border bg-lumen-bg-secondary p-4",
        className,
      )}
    >
      {/* Keyed on the id alone: pending edits belong to the row they were typed
          against, so switching rows has to drop them via a remount. (#628
          dropped isAllDay from the key — the flip is a draft field now, and
          remounting on it would discard whatever else was pending.) */}
      <EventEditorFields key={rest.item.id} {...rest} framed={framed} />
    </div>
  );
}
