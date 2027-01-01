import { useState } from "react";
import { Tag as TagIcon } from "lucide-react";
import {
  EventEditorPane,
  ItemNoteAttach,
  REMINDER_LEAD_CHOICES,
  useToastOptional,
  useTranslation,
  type EventEditorHandlers,
  type EventEditorItem,
  type EventEditorLabels,
  type EventEditorOptions,
  type EventEditorReminder,
  type EventEditorRepeat,
} from "@life-editor/shared";
import { TagPicker } from "../wikitag/TagPicker";
import { useNoteAttachLabels, type ScheduleNoteAttach } from "./noteAttach";
import { TagColorEditButton } from "../wikitag/TagColorControls";
import { useEventTagDraft } from "./useEventTagDraft";
import type { DuplicateOptions } from "./useScheduleMutations";

/*
 * The Calendar's event editor — <EventEditorPane> with the copy, the tag slot
 * and the narrow-only conversion entry this host wires around it. Extracted
 * from CalendarTab by #889, where it was the `editorPane` const feeding both
 * detail frames (the Desktop overlay and the narrow sheet, folded by
 * <ResponsiveDetailFrame>).
 *
 * Renders null when there is no selected item, exactly as the const did. The
 * host still resolves `editorItem` itself: whether the frame is OPEN is read
 * off that same value, and a frame asking its own body "are you empty?" is not
 * a question a React tree can answer.
 *
 * A HOST component, not a shared one: it composes <EventEditorPane>, which
 * already lives in `shared/src/components/schedule/`, with two web-side pieces
 * (<TagPicker> / <TagColorEditButton>) and resolves its own copy with
 * `useTranslation()`. Pushing it into `shared/` would mean drilling the
 * fourteen label strings below through a layer that adds nothing but the
 * composition — the very shape #893 took out of the pane underneath it.
 * `web/src/schedule/` is also where #675 / #889 put every other piece pulled
 * out of CalendarTab.
 *
 * Zero behaviour change (#889): every prop below is the value CalendarTab
 * handed the pane.
 */

export interface ScheduleEventEditorProps {
  /** The selection as the pane sees it (#673 `toEditorItem`), or null. */
  item: EventEditorItem | null;
  isWide: boolean;
  /**
   * `selected.routineId` — the SERIES this occurrence was generated from, or
   * null for a manual item. Only the tag slot reads it, and the long note
   * below says why tagging writes against the series rather than the row.
   */
  routineId?: string | null;
  handlers: EventEditorHandlers;
  options: EventEditorOptions;
  repeat: EventEditorRepeat;
  /**
   * Event → Todo, from the pane on both widths (#998 narrow, #1405 Desktop).
   * The host owns both questions the press can raise — the unsaved-draft
   * discard and, for a series, the this / following / all choice — so this
   * is handed the id and nothing else.
   */
  onConvertToTodo: (id: string) => void;
  /**
   * #2031: Duplicate from the pane. The host passes it on the narrow sheet
   * only — Desktop duplicates from the single-click bubble — and owns the
   * unsaved-draft question the press raises (the copy takes the selection,
   * so the pane moves on to it).
   */
  onDuplicate?: (id: string, options?: DuplicateOptions) => void;
  /**
   * How many tags the item shows (#2005). Above zero the pane offers "with
   * tags" / "without tags", the same pair the Desktop bubble offers.
   */
  duplicateTagCount?: number;
  /** #2219: 「ノートを添付」 at the right end of the tag row. */
  noteAttach?: ScheduleNoteAttach;
  /**
   * #2407: the footer's 「キャンセル」. The host hands in the SAME guarded
   * close its frame runs on ×, Escape and the backdrop — the pane never closes
   * itself, so an unsaved draft still gets the discard question.
   */
  onCancel?: () => void;
  /**
   * 「タグの色を変える」 (#2407, an icon button since #3013) — opens the tag
   * that colours the event on Connect's tag screen. Already guarded by the
   * host. Omit and no button is drawn.
   */
  onOpenTag?: (tagId: string) => void;
}

export function ScheduleEventEditor({
  item,
  isWide,
  routineId,
  handlers,
  options,
  repeat,
  onConvertToTodo,
  onDuplicate,
  duplicateTagCount = 0,
  noteAttach,
  onCancel,
  onOpenTag,
}: ScheduleEventEditorProps) {
  const { t } = useTranslation();
  const noteAttachLabels = useNoteAttachLabels(noteAttach?.notesError);
  const toast = useToastOptional();
  // #2447: the tag picks wait for 「保存」 like every other field, so a
  // cancelled edit throws them away too. #3013: the colour pick as well.
  const tagDraft = useEventTagDraft(() =>
    toast?.showToast("danger", t("materials.tags.assignFailed")),
  );
  /*
   * Adjusted WHILE RENDERING rather than from an effect (React's own pattern
   * for state derived from a prop, and the shape CalendarTab's pendingNewTodo
   * already uses): a synchronous setState inside an effect costs an extra
   * render pass, which is what react-hooks/set-state-in-effect objects to.
   */
  const selectedId = item?.id ?? null;
  const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    // Staged against the row the panel just left, so it goes with it — the
    // pane drops its own draft on the same change (it is keyed by the id).
    tagDraft.reset();
  }
  if (!item) return null;

  /*
   * The row the tags are written to: a repeat's SERIES, always (#3013 took
   * out #1663's 「この回のみ」). Tags it already put on single occurrences
   * stay in the data and still colour those days (eventTagColor), but no new
   * one is made. The role follows the id — it names `items_meta.role` of the
   * row actually written.
   */
  const tagTargetId = routineId ?? item.id;
  const tagTargetRole = routineId != null ? "routine" : "event";
  const stagedTags = tagDraft.stagedFor(tagTargetId);
  // 「タグの色を変える」 opens the tag that colours the event, as the draft
  // has it; with no tag there is nothing to open.
  const colorTagId = stagedTags ? tagDraft.colorTagFor(tagTargetId) : null;

  const editorLabels: EventEditorLabels = {
    title: t("scheduleScreen.title"),
    // #2936: the kind band, which also names the dialog.
    heading: t("scheduleScreen.editEventHeading"),
    date: t("scheduleScreen.date"),
    startDate: t("scheduleScreen.startDate"),
    endDate: (days) =>
      days > 1
        ? t("scheduleScreen.endDateDays", { count: days })
        : t("scheduleScreen.endDate"),
    allDay: t("scheduleScreen.allDay"),
    startTime: t("scheduleScreen.startTime"),
    endTime: t("scheduleScreen.endTime"),
    memo: t("scheduleScreen.memo"),
    save: t("scheduleScreen.save"),
    seriesHint: t("scheduleScreen.seriesEditHint"),
    originRoutine: t("scheduleScreen.originRoutine"),
    delete: t("scheduleScreen.delete"),
  };

  /*
   * The reminder choices (#1374). Built here rather than in the pane because
   * copy is the host's (§6.4), and every t() call is written out LITERALLY —
   * shared/tests/i18nKeys.test.ts scans for literal `t("…")`, and a key held
   * in a table is invisible to it.
   */
  const reminder: EventEditorReminder = {
    label: t("scheduleScreen.reminder"),
    options: [
      { value: null, label: t("schedule.reminderNone") },
      ...REMINDER_LEAD_CHOICES.map((n) => ({
        value: n as number | null,
        label: t("schedule.reminderLead", { n }),
      })),
    ],
  };

  return (
    <EventEditorPane
      item={item}
      // #995 turned this on for the sheet alone, because Desktop's <Modal>
      // had no scroller for `sticky` to resolve against. #1728 gave the
      // overlay one, so the row pins on both widths — which is what keeps
      // Save on screen at 1440x900 when the repeat section unfolds its
      // weekday pills instead of only keeping it scrollable-to.
      stickyFooter
      // #1664: two columns on Desktop, one on the sheet — the sheet is ~360px
      // wide, where a second column is two unusable half-fields.
      twoColumn={isWide}
      labels={editorLabels}
      handlers={handlers}
      options={options}
      repeat={repeat}
      reminder={reminder}
      // #998 put this on the narrow sheet only, leaving Desktop to the
      // single-click bubble (#625). #1405 opens it on both widths: the Todo
      // side has had "convert to Event" INSIDE its edit panel all along
      // (ScheduleTodoDetail), so an Event whose panel offered nothing read as
      // "no way back" — the bubble is a separate gesture the user has to know
      // about. Same handler either way; the host still owns the this /
      // following / all question for a series (#2934) and the undo entry
      // (#997) itself.
      convert={{
        label: t("itemConvert.toTodo"),
        onConvert: onConvertToTodo,
      }}
      // #2031: the same entries as the Desktop bubble (#2005) — two when the
      // event has tags, one when it has none.
      duplicate={
        onDuplicate
          ? {
              entries:
                duplicateTagCount > 0
                  ? [
                      {
                        key: "withTags",
                        label: t("scheduleScreen.duplicateWithTags"),
                        onDuplicate: (id) =>
                          onDuplicate(id, { withTags: true }),
                      },
                      {
                        key: "withoutTags",
                        label: t("scheduleScreen.duplicateWithoutTags"),
                        onDuplicate: (id) =>
                          onDuplicate(id, { withTags: false }),
                      },
                    ]
                  : [
                      {
                        key: "duplicate",
                        label: t("scheduleScreen.duplicate"),
                        onDuplicate: (id) => onDuplicate(id),
                      },
                    ],
            }
          : undefined
      }
      // #2407: Delete / Cancel / Save, as in the prototype. #3166: the phone
      // sheet's back button runs the same guarded close as Cancel.
      cancel={
        onCancel
          ? {
              label: t("common.cancel"),
              onCancel,
              backLabel: t("common.back"),
            }
          : undefined
      }
      // #2447: staged picks ride the save press and the discard question.
      tagDraft={{ dirty: tagDraft.dirty, onSave: tagDraft.save }}
      tagSlot={
        // #468: tagging is what files a row into a calendar, so without this
        // the lens above would have nothing to find. A routine occurrence is
        // tagged through its SERIES (the routine id): the occurrence rows are
        // regenerated, so a tag on one of them would go missing the moment the
        // generator re-materialises the range — and the user thinks of the
        // series as the thing anyway (#185 presents Routine as "an Event with
        // a repeat"). The role follows the id we actually write against, so it
        // matches `items_meta.role` of that row rather than what the UI calls
        // it.
        //
        // #2219: only WHICH tag colours the event is picked here. Changing the
        // tag's own colour is the Connect screen's tag editor — from here it
        // repainted every item wearing the tag. #3013: the pick is the chips
        // themselves (TagPicker's `colorChoice`), not a block of its own.
        //
        // #2219: 「ノートを添付」 at the right end of the tag row. The note
        // links to this occurrence's own row, as the create panel's does — a
        // note is about the day, not the series.
        // #2479: below the breakpoint the picker takes the whole first line and
        // 「ノートを添付」 drops to the next one, kept at the right end (its
        // panel opens leftward from there). Sharing a 390px line, a one-tag
        // picker was left ~165px and its 「＋」 wrapped onto a line of its own.
        <div
          data-event-tag-row=""
          className="flex items-start gap-2 max-md:flex-wrap"
        >
          {/* #2936: 「タグ ＋ タグを付ける」, the todo panel's row. The
              caption is drawn here rather than by the picker's `showLabel`,
              which turns into the kind badge whenever `itemRole` is set —
              and the role has to stay, see the note above. */}
          <div
            data-event-tag-picker=""
            className="flex min-w-0 flex-1 flex-wrap items-center gap-1 max-md:basis-full"
          >
            <span className="inline-flex items-center gap-1 text-xs text-lumen-text-secondary">
              <TagIcon size={14} aria-hidden />
              {t("materials.tags.pickerLabel")}
            </span>
            <TagPicker
              itemId={tagTargetId}
              itemRole={tagTargetRole}
              addLabel={t("todoDetail.addTag")}
              staged={stagedTags}
              colorChoice
            />
          </div>
          {/* #3013: 「タグの色を変える」 as an icon, its name spoken and in
              the tooltip. Wide, it sits at the right of the tags; below the
              breakpoint the picker takes the first line, so it starts the
              next one, left of 「ノートを添付」, at the 44px touch floor. */}
          {onOpenTag && colorTagId !== null && (
            <TagColorEditButton tagId={colorTagId} onOpenTag={onOpenTag} />
          )}
          {noteAttach && (
            <div data-event-note-attach="" className="shrink-0 max-md:ml-auto">
              <ItemNoteAttach
                notes={noteAttach.notes}
                onAttach={(draft) => noteAttach.onAttach(item.id, draft)}
                onOpenChange={noteAttach.onOpenChange}
                labels={noteAttachLabels}
              />
            </div>
          )}
        </div>
      }
    />
  );
}
