import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from "react";
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import {
  useDailiesUnifiedContext,
  currentDailyMergeSeq,
  dailyMergeSince,
  mergeDocBlocks,
  sameDocContent,
  useLocalStorage,
  useMediaQuery,
  useRightSidebarOptional,
  useTranslation,
  ConfirmDialog,
  useConfirmDialog,
  Menu,
  MenuItem,
  RightSidebarPortal,
  DailyEntriesPanel,
  DailyDetailDialog,
  LoadErrorCard,
  SidebarListControls,
  useUndoRedoOptional,
  afterSettled,
  cn,
  contentExcerpt,
  dailyContentHasRenderedContent,
  extractEveningSection,
  mergeEveningSection,
  readDailyText,
  writeDailyText,
  filterAndSortDailyEntries,
  jsonDocEquals,
  createPendingItemLinks,
  queuePendingItemLink,
  takePendingItemLinks,
  extractItemLinkTargets,
  type DailyNode,
  type DailyEntriesPanelEntry,
  type DailyListDirection,
  type DailyListSortMode,
  type DataService,
  type LoadErrorCardProps,
  FOCUS_RING_TIGHT as FOCUS_RING,
  ICON_TAP_NARROW,
  formatDateKey,
  WIDE_QUERY,
  dateFromKey,
} from "@life-editor/shared";
import { LazyRichTextEditor } from "../notes/LazyRichTextEditor";
import {
  useItemLinkTargets,
  type LoadItemLinkTargets,
} from "../notes/useItemLinkTargets";
import {
  useAttachmentUpload,
  type AttachmentWiring,
} from "../notes/useAttachmentUpload";
import { AttachmentUploadStatus } from "../notes/AttachmentUploadStatus";
import { useInlineItemLinks } from "../hooks/useInlineItemLinks";
import { useDayFigures } from "./useDayFigures";
import { useDailySaveNotice } from "./useDailySaveNotice";

/*
 * Web Daily tab (Materials mini-plan Step 4). Re-shaped to the target-IA
 * ClaudeDesign import:
 *
 *   - Desktop (isWide): a centered "‹ date ›" row (1.25rem date, arrows to the
 *     previous / next day, #2591) with the kebab on its right, over a
 *     rich-text body wired to upsertDaily. No saved-state caption (#3011):
 *     saves are automatic, and the band says when the connection is in
 *     trouble.
 *   - Mobile (narrow): the same "‹ date ›" row (compact date) with the kebab,
 *     over the same body.
 *
 * The past-entries UI — the shared <DailyEntriesPanel> (month calendar, the
 * "今日へ" + "絞り込み" row folding the filter and sort, the chronological
 * entry list) — is PUSHED INTO
 * THE SHARED detail panel via RightSidebarPortal at BOTH
 * widths since #876 (ユーザー裁定 D-20260815-materials-2 = A): the push-in
 * rightSidebar on Desktop, the hamburger's <MobileDrawer> on narrow. It is
 * always-present content, not selection-driven.
 *
 * What #876 retired on narrow: the "過去のエントリ" teaser of the two most
 * recent other entries, which sat under the editor. It was a fixed 2-row
 * stand-in for a list there was nowhere to put (#369); the drawer is that
 * place, and it carries the whole list with the sort and filter controls.
 *
 * What #1189 retired: the rightSidebar's "今日 / 昨日" pair and the narrow
 * body's <DateStrip> of the last two weeks. Both moved the same selected date
 * the entry rows and the date picker move, so both read as filters that did
 * nothing — and the strip could only ever reach the last 14 days, which is the
 * range the entry list covers best. Arbitrary days are reached through the
 * picker, and "today" through the CTA that was always there.
 *
 * #2589 moved that CTA off the body, under the panel's calendar, where it is
 * pale on today. The body's own way to step between days is the date arrows
 * (#2591).
 *
 * The body is the shared Notes TipTap editor (F-1 #258 — headings are what
 * makes handwritten 朝刊/夕刊 sections visible to extractBriefing). The title
 * stays the fixed date ("date IS the identity"). Legacy plain-text dailies are
 * converted to a TipTap doc AT READ TIME only (dailyContentToEditorContent);
 * JSON is persisted lazily on the user's first edit, so untouched entries are
 * never rewritten. Password-lock / tags / links / trash subsystems remain out
 * of scope. Data stays context-side (useDailiesUnifiedContext); this view is
 * DataService-free (§3.1) and takes all copy from useTranslation → props
 * (§6.4). No hex — lumen-* only.
 *
 * #2123 (plan Step 13): the editor holds the day's ONE text — the body minus
 * the 朝刊 / 宣言 sections, the「夕刊」heading and the mood line, read and
 * written only through readDailyText / writeDailyText, the pair the evening
 * paper's「一日の締めくくり」uses too. So the old body and the evening
 * reflection read as one document on both screens. Nothing sits under it:
 * the mood stars and the day's figures open from the 「詳細」 button on the
 * date row (#2627). #2228 took the read-only 朝の記録 (the 朝刊 comment and
 * the 宣言) off this screen; the data stays stored.
 */

function isoDay(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return formatDateKey(d);
}

// `date` is a validated DailyNode.date (`YYYY-MM-DD`), so the old
// `y ?? 1970` / `(m ?? 1) - 1` fallbacks guarded a shape the mapper already
// rejects (#670 C3 PR 3).
const parseIso = dateFromKey;

// How many of one date's emissions are remembered as "ours" (#2289). Each
// 800ms debounce adds one; an echo older than the last 32 saves is no longer
// in flight, so dropping it costs nothing.
const MAX_PENDING_EMITS = 32;

/*
 * Whether the caret is in the body editor (#2289). Read off the DOM at the
 * moment the remount is decided rather than mirrored in state: an editor that
 * leaves the tree (a date switch, the skeleton) takes the focus with it and
 * fires no blur, and a mirrored flag would stay true and hold the next change
 * for no one.
 */
const editorHasFocus = (): boolean =>
  document.activeElement?.closest("[data-daily-editor-slot]") != null;

// ---- Editor card (shared between Desktop / Mobile, size via props) --------

/*
 * The box clips its children (overflow-hidden), and the header kebab's <Menu>
 * is NOT portalled — it hangs below the trigger INSIDE this box. With min-h-0
 * the flex column squeezed a short day's box under the evening card until the
 * menu's lower row (delete) was cut off and unclickable (#1679). The floor is
 * about twice the open menu's reach (header pt-4 + 28px trigger + 2 rows ≈
 * 122px), so a third row still fits. Both widths share it: narrow draws the
 * kebab outside the box, but an editor that short is also hard to type into.
 * It replaces min-h-0 rather than joining it — `cn` does not merge, so two
 * min-h classes would resolve by stylesheet order, not by argument order.
 */
export const DAILY_EDITOR_CARD_MIN_HEIGHT = "min-h-60";

/*
 * #2661: the body draws no card, so its text lines up with the page gutter.
 * The box still clips, and a box exactly as wide as the text would cut the
 * focus rings at its edges: it reaches out over the gutter (BLEED) and its
 * rows pad the same amount back in (INSET). Gutter tokens rather than rem
 * steps, so a large root font size cannot push the box past the fixed-px
 * gutter.
 */
const EDITOR_BLEED = "-mx-lumen-gutter md:-mx-lumen-gutter-wide";
const EDITOR_INSET = "px-lumen-gutter md:px-lumen-gutter-wide";

function EditorCard({
  header,
  editorKey,
  date,
  initialContent,
  onUpdate,
  onDirty,
  placeholder,
  loadLinkTargets,
  onNavigateToItem,
  onResolvedLinkInserted,
  attachments,
  uploadingFile,
  uploadingLabel,
  bodyPending = false,
  pendingLabel,
  loadError = null,
  onEditorBlur,
}: {
  /** The date row (#2591). Omitted where the screen draws it above the card. */
  header?: ReactNode;
  editorKey: string;
  date: string;
  initialContent?: string;
  onUpdate: (content: string) => void;
  /** Raised on the keystroke, before the debounce (#1954). */
  onDirty?: () => void;
  placeholder: string;
  loadLinkTargets?: LoadItemLinkTargets;
  onNavigateToItem?: (target: { id: string; role: string }) => void;
  onResolvedLinkInserted?: (targetId: string) => void;
  /** The "/" menu's image / file entries (#1404). Undefined hides them. */
  attachments?: AttachmentWiring;
  /** The file uploading right now, or null — drawn above the body (#1674). */
  uploadingFile: string | null;
  uploadingLabel: string;
  /**
   * The day's body is still being fetched (#2325). The editor is not mounted
   * until it lands: an editor opened over the light row's "" would save that
   * emptiness over the day.
   */
  bodyPending?: boolean;
  /** Names the pending skeleton as the screen's loading status (#2582). */
  pendingLabel?: string;
  /**
   * The first list read failed (#2582): the failure card stands where the
   * editor would, since an editor opened over a day not read could save its
   * emptiness over it.
   */
  loadError?: LoadErrorCardProps | null;
  /** The caret left the body: a change held back for it can land now (#2289). */
  onEditorBlur?: (event: FocusEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      data-testid="daily-editor-card"
      className={cn(
        "flex flex-1 flex-col overflow-hidden",
        EDITOR_BLEED,
        DAILY_EDITOR_CARD_MIN_HEIGHT,
      )}
    >
      {header != null && (
        <div className={cn("pb-1 pt-4", EDITOR_INSET)}>{header}</div>
      )}
      {/* Same band as the Notes body: outside the document, so nothing
          mid-upload can reach the autosave (D-20260902-materials-1 = B). */}
      <div className={EDITOR_INSET}>
        <AttachmentUploadStatus
          fileName={uploadingFile}
          uploadingLabel={uploadingLabel}
        />
      </div>
      {/* TipTap (F-1 #258). IME composition is handled natively by
          ProseMirror (no manual keydown here — the isComposing gotcha cannot
          be broken); persistence is the editor's 800ms debounce + flush on
          unmount/beforeunload, the onBlur-commit equivalent. The key remounts
          the editor on date switch / external content change only — never on
          our own save echo — so typing keeps cursor + IME state. */}
      {loadError ? (
        <div className={cn("pb-5 pt-1", EDITOR_INSET)}>
          <LoadErrorCard {...loadError} />
        </div>
      ) : bodyPending ? (
        <div
          data-testid="daily-body-pending"
          // Named only when a label arrives, so a missing one cannot mint a
          // nameless status (the rule SkeletonList keeps).
          role={pendingLabel ? "status" : undefined}
          aria-busy={pendingLabel ? true : undefined}
          aria-label={pendingLabel || undefined}
          className={cn("min-h-0 flex-1 pb-5 pt-1", EDITOR_INSET)}
        >
          <div aria-hidden="true" className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-5 animate-pulse rounded-lumen-sm bg-lumen-hover"
              />
            ))}
          </div>
        </div>
      ) : (
        // `contents`: no box of its own, so the editor stays the card's flex
        // child. It is here to say where the body's focus begins and ends.
        <div className="contents" data-daily-editor-slot onBlur={onEditorBlur}>
          <LazyRichTextEditor
            key={editorKey}
            noteId={`daily-${date}`}
            initialContent={initialContent}
            onUpdate={onUpdate}
            onDirty={onDirty}
            placeholder={placeholder}
            // "[[" wiki-link autocomplete + click navigation (Issue #285). No
            // create-note row here (Daily has no note-create path) — the daily
            // editor only links to EXISTING items.
            loadLinkTargets={loadLinkTargets}
            onNavigateToItem={onNavigateToItem}
            onResolvedLinkInserted={onResolvedLinkInserted}
            attachments={attachments}
            className={cn(
              "daily-editor min-h-0 flex-1 overflow-y-auto pb-5 pt-1",
              EDITOR_INSET,
            )}
          />
        </div>
      )}
    </div>
  );
}

interface DailyViewProps {
  /** Injected for the "[[" link-target pool (notes + dailies, cross-domain). */
  dataService?: DataService;
  /** Navigate to a link target (MainScreen owns section + tab switching). */
  onNavigateToItem?: (target: { id: string; role: string }) => void;
  /** A pending daily date to open (arrived via a link click from another tab). */
  pendingSelectDate?: string | null;
  /** Clear the pending selection once consumed. */
  onConsumePendingSelect?: () => void;
}

export function DailyView({
  dataService,
  onNavigateToItem,
  pendingSelectDate,
  onConsumePendingSelect,
}: DailyViewProps = {}) {
  const {
    dailies,
    storedDailies,
    isLoading,
    error,
    reload,
    selectedDate,
    setSelectedDate,
    selectedDaily,
    lastMerge,
    upsertDaily,
    deleteDaily,
    togglePin,
    getDailyForDate,
  } = useDailiesUnifiedContext();
  const pushUndo = useUndoRedoOptional()?.push;
  // "[[" → item_links, shared with Notes and Todos (#776). Daily differs only
  // in WHEN the edge can be written (see the park / flush below); the write
  // itself and the save-time delete-sync are the shared ones.
  const { mirrorInlineLink, syncSavedBody } = useInlineItemLinks("DailyView");
  const { t, i18n } = useTranslation();
  // A save the server refused is told on screen (#3071); see the hook.
  const saveNotice = useDailySaveNotice();
  const isWide = useMediaQuery(WIDE_QUERY, true);
  // Null-safe, like RightSidebarPortal's own read: this tab renders standalone
  // in tests and has never required the panel Provider to draw its editor.
  const rightSidebar = useRightSidebarOptional();

  // "[[" link-target pool (notes + dailies + todos, cross-domain). A loader,
  // not a list: nothing is fetched until the first "[[" (#430).
  const loadLinkTargets = useItemLinkTargets(dataService);

  // Image / file embedding for the "/" menu — the same pair Notes wires
  // (#1404 / #1674). Undefined without a DataService, which keeps the two
  // entries out of the picker. The evening reflection editor does not get
  // it: its closed state is a text-line preview that cannot draw a node.
  const [uploadingFile, setUploadingFile] = useState<string | null>(null);
  const attachments = useAttachmentUpload(dataService, setUploadingFile);

  // A link click from the Notes tab lands here with a pending date — open it
  // once, then clear.
  useEffect(() => {
    if (!pendingSelectDate) return;
    setSelectedDate(pendingSelectDate);
    onConsumePendingSelect?.();
    // setSelectedDate / onConsumePendingSelect are stable; rerun on new date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSelectDate]);

  // Mirror a resolved "[[" link into the item_links graph as an edge from the
  // current daily to the target. `wiki_tag_connections.from_item_id` is a NOT
  // NULL FK to items_meta, and a brand-new day has no row there until its first
  // save lands — the previous guard therefore dropped that first edge for good
  // (#371). Local presence is no help either: the optimistic DailyNode appears
  // well before the write completes, so `selectedDaily` being set was never
  // proof the FK target existed.
  //
  // So every insertion parks under its DATE (the row's id isn't knowable yet)
  // and is written by the save that persists the text carrying the link —
  // inserting a link dirties the editor, so a save always follows within the
  // 800ms debounce. Parking is the whole of what is Daily-specific: strip it
  // away and the remainder is the shared mirrorInlineLink / syncSavedBody pair.
  const pendingLinksRef = useRef(createPendingItemLinks());

  const handleResolvedLinkInserted = useCallback(
    (targetId: string) => {
      if (!targetId) return;
      queuePendingItemLink(pendingLinksRef.current, selectedDate, targetId);
    },
    [selectedDate],
  );

  // Drain one date's parked edges once its row is known to exist. A failed
  // save resolves to null, and a held one is `queued` (#2336): leave the queue
  // alone so the next save retries. If no save follows, the sender writes the
  // edges from the body when the entry lands.
  // `bodyJson` is the body that save persisted: a queued target the user
  // already removed again (insert → delete within one debounce window) is
  // dropped instead of minting an edge its text no longer carries (#372).
  const flushPendingLinks = useCallback(
    (date: string, saved: DailyNode | null, bodyJson: string) => {
      if (!saved || saved.queued) return;
      const present = extractItemLinkTargets(bodyJson);
      for (const targetId of takePendingItemLinks(
        pendingLinksRef.current,
        date,
      )) {
        if (present !== null && !present.includes(targetId)) continue;
        // Duplicate guard, self-link skip and the "inline" origin all come from
        // the shared hook — a day linking to itself is dropped there.
        mirrorInlineLink(saved.id, targetId);
      }
    },
    [mirrorInlineLink],
  );

  // Header actions kebab (#284) — collapsed pin / delete menu.
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  // 「この日の詳細」(#2627) — the mood stars and the day's figures.
  const [detailsOpen, setDetailsOpen] = useState(false);

  const isJa = i18n.language.startsWith("ja");
  const localeTag = isJa ? "ja-JP" : "en-US";
  const weekdayShort = useMemo(
    () => new Intl.DateTimeFormat(localeTag, { weekday: "short" }),
    [localeTag],
  );
  // The month calendar's copy (#2588). 2026-11-01 is a Sunday, so the seven
  // days after it give the names in the calendar's Sunday-first order.
  const calendarWeekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        weekdayShort.format(new Date(2026, 10, 1 + i)),
      ),
    [weekdayShort],
  );
  const calendarMonthFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(localeTag, { year: "numeric", month: "long" }),
    [localeTag],
  );
  const calendarDayFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(localeTag, {
        month: "long",
        day: "numeric",
        weekday: "short",
      }),
    [localeTag],
  );

  // The TipTap editor owns its draft and ignores initialContent changes once
  // mounted, so remount (key bump) exactly when the STORED content for the
  // open date changes from outside this editor: initial async load landing,
  // a sync refetch, an MCP write. Our own saves echo back through upsertDaily's
  // optimistic update — lastEmitted recognises them (its setState batches with
  // upsertDaily's, so the echo render sees both) and typing never remounts
  // (which would drop cursor + IME state). lastEmitted carries its date so an
  // unmount flush racing a date switch never leaks into the new date's
  // comparisons. "Adjust state during render"
  // (https://react.dev/learn/you-might-not-need-an-effect).
  //
  // #2289: "our own" is every emission this editor made, not just the last
  // one. Realtime echoes save 1 and the refetch it triggers can read the
  // server before save 2 lands, so save 1's body arrives AFTER save 2's
  // optimistic update. Against the last emission alone that read as an
  // outside change, and the remount dropped focus — on Mobile the keyboard
  // closed mid-sentence. The list is not pruned by what comes back: an
  // optimistic update matches the newest emission too, and this view cannot
  // tell it from a refetch, so seeing the newest proves nothing about the
  // older echoes still in flight. Only the cap drops them.
  //
  // The body stored when this editor first wrote counts as ours too: a read
  // that reached the server before that save comes back with it, later than
  // the save's optimistic update. The empty body of a day with no row is not
  // recorded, because a day being deleted or undone comes back to "" and that
  // one has to clear the editor.
  //
  // A body that really is new does not take the editor from under the caret
  // either. It is held until the caret leaves and the typing has been saved;
  // saved first, the stored body is our own emission and nothing is left to
  // swap. Typing on through a write from elsewhere therefore replaces the
  // day's text (not its 朝刊 / 宣言 / mood, see writeDailyText), as the last
  // writer always has on this screen.
  const selectedContent = selectedDaily?.content ?? "";
  // #2325: the list rows carry no body; the open day's body is on its way.
  // Nothing may write the day until it lands (the editor and the stars).
  // #2289: the same before the first list read lands, when no row does not
  // yet mean the day is empty. A caret put in an editor opened there lost its
  // focus to the skeleton as soon as the row arrived.
  const bodyPending =
    selectedDaily?.bodyLoaded === false ||
    (selectedDaily === undefined && isLoading);
  // #2582: only a failed FIRST read is shown. Once a list has been read, a
  // failed re-fetch keeps it on screen rather than trading it for a card.
  const firstLoadFailed = error != null && dailies.length === 0;
  const [emitted, setEmitted] = useState<{
    date: string;
    jsons: string[];
  } | null>(null);
  const lastEmitted = useMemo(
    () =>
      emitted === null
        ? null
        : { date: emitted.date, json: emitted.jsons[emitted.jsons.length - 1] },
    [emitted],
  );
  const recordEmitted = useCallback(
    (date: string, json: string, base: string) => {
      setEmitted((prev) => {
        const known = prev !== null && prev.date === date ? prev.jsons : [];
        const seed =
          base !== "" && base !== known[known.length - 1] ? [base] : [];
        return {
          date,
          jsons: [...known, ...seed, json].slice(-MAX_PENDING_EMITS),
        };
      });
    },
    [],
  );
  const [editorGen, setEditorGen] = useState(0);
  /*
   * #2336: the merges this screen has taken. A send that merged the day is not
   * an outside body to hold for the caret: typing on over it would write the
   * editor's text, without the other side's, over the merge. So the editor
   * restarts from it even under the caret. See handleEditorUpdate for a change
   * still in the old editor's debounce.
   */
  const [seenMergeSeq, setSeenMergeSeq] = useState(currentDailyMergeSeq);
  // Renders again once the caret has left the body, to read it afresh below.
  const [, recheckAfterBlur] = useReducer((n: number) => n + 1, 0);
  const handleEditorBlur = (event: FocusEvent<HTMLDivElement>) => {
    // A move inside the body (a table's own buttons) did not leave it.
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }
    recheckAfterBlur();
  };
  /*
   * The keystroke-to-debounce window (#1954), the Daily half of #1822.
   *
   * The editor emits only after its 800ms debounce, so for that whole window
   * `lastEmitted` still matches the stored body while the editor holds more.
   * The editor reports the change as it happens (`onDirty`), and this date
   * covers the gap until the emission takes over: an outside body arriving in
   * it is held rather than laid over the typing (`holdOutsideBody`). Keyed by
   * date because each date mounts its own editor.
   */
  const [dirtyDate, setDirtyDate] = useState<string | null>(null);
  const markDirty = useCallback(
    () => setDirtyDate(selectedDate),
    [selectedDate],
  );
  const dirty = dirtyDate === selectedDate;
  const [syncedFrom, setSyncedFrom] = useState<{
    date: string;
    content: string;
  }>({ date: selectedDate, content: selectedContent });

  // Semantic (not byte) comparison: the stored content round-trips through a
  // Postgres jsonb column, which reorders object keys — the refetched echo of
  // our own save comes back byte-different but document-identical, and a
  // byte-exact check here remounted the editor on every save echo (#300).
  //
  // Which of this date's emissions the stored body is, or -1 for none. The
  // last one is the body the editor holds; an earlier one is a stale echo.
  const echoIndex = useMemo(
    () =>
      emitted === null || emitted.date !== selectedDate
        ? -1
        : emitted.jsons.findLastIndex((json) =>
            jsonDocEquals(json, selectedContent),
          ),
    [emitted, selectedDate, selectedContent],
  );
  const outsideBody =
    syncedFrom.date === selectedDate &&
    syncedFrom.content !== selectedContent &&
    echoIndex === -1 &&
    // The same document in another key order (see above) with no emission to
    // match it against: the editor already shows it.
    !jsonDocEquals(syncedFrom.content, selectedContent);
  // Left out of sync on purpose: this is read again on every render, so the
  // body lands at the blur, or an emission that overtakes it settles it.
  const holdOutsideBody = outsideBody && (dirty || editorHasFocus());

  if (lastMerge && lastMerge.seq > seenMergeSeq) {
    setSeenMergeSeq(lastMerge.seq);
    if (lastMerge.date === selectedDate) {
      setEditorGen((g) => g + 1);
      setEmitted(null);
      setDirtyDate(null);
      setSyncedFrom({ date: selectedDate, content: selectedContent });
    }
  } else if (
    !holdOutsideBody &&
    (syncedFrom.date !== selectedDate || syncedFrom.content !== selectedContent)
  ) {
    if (outsideBody) {
      setEditorGen((g) => g + 1);
      // The remounted editor starts from the outside body, so the emissions
      // before it are history; the last one stays, as the body a merge writes
      // on top of (handleEditorUpdate).
      if (emitted !== null && emitted.jsons.length > 1) {
        setEmitted({ date: emitted.date, jsons: emitted.jsons.slice(-1) });
      }
    }
    setSyncedFrom({ date: selectedDate, content: selectedContent });
  }

  // The mood still comes off the 夕刊 section's first line — the line the
  // evening paper's issue number counts.
  const storedMood = useMemo(
    () => extractEveningSection(selectedContent).mood,
    [selectedContent],
  );
  const figures = useDayFigures(dataService, selectedDate);

  // The day's one text (#2123). A legacy plain-text body is turned into a
  // TipTap doc here, at read time (parseDailyDoc); nothing is persisted until
  // the editor emits an update (i.e. the user edited).
  const editorContent = readDailyText(selectedContent) ?? undefined;
  const editorKey = `${selectedDate}:${editorGen}`;

  const handleEditorUpdate = (json: string) => {
    // The emission takes over from the keystroke mark (#1954).
    setDirtyDate(null);
    // The old blur-commit skipped no-op saves; keep its spirit for the one
    // case TipTap still emits without visible content: typing then deleting
    // everything on a day that has no stored entry would otherwise mint an
    // empty DailyNode (and bump the sync cursor).
    //
    // "Visible content" is NOT "has text": a resolved `[[ ]]` link is an inline
    // atom carrying attrs only, so an excerpt-based check read a brand-new day
    // whose body is just a link as empty and skipped the save — losing both the
    // link text and the items_meta row its graph edge waits on (#371 left this
    // hole; the queued edge then never flushed).
    if (selectedContent === "" && !dailyContentHasRenderedContent(json)) {
      return;
    }
    // The date this callback closed over. The editor is remounted per date
    // (`key={editorKey}`), so an unmount flush fires the PREVIOUS instance's
    // callback — the one still holding the date it was rendered for.
    const date = selectedDate;
    // #2336: this editor has not seen a merge that landed. Its text goes on top
    // of the merge instead of replacing it. Not recorded as an emission, so the
    // result reads as an outside body and the new editor picks it up.
    const merge = dailyMergeSince(date, seenMergeSeq);
    if (merge !== null) {
      const from =
        lastEmitted?.date === date ? lastEmitted.json : syncedFrom.content;
      const edited = writeDailyText(from, json);
      const onMerge = mergeDocBlocks(from, edited, merge.body).merged;
      if (edited !== from && !sameDocContent(onMerge, merge.body)) {
        const settle = saveNotice.track("body", date);
        void upsertDaily(date, onMerge).then((saved) => settle(saved !== null));
      }
      return;
    }
    // The editor emitted the one text only (#2123): writeDailyText puts it
    // back under the「夕刊」heading and keeps the 朝刊 / 宣言 sections and the
    // mood line exactly as stored. The base is a ref read rather than this
    // render's content, so a star tap that landed in between is kept. A text
    // that reads the same as what is stored comes back as the very input —
    // then nothing is written (「保存し直すのは編集したときだけ」).
    const row = getDailyForDate(date);
    // Never build a save on a body this client does not have (#2325): the
    // light row's "" would carry the emptiness over the whole day.
    if (row?.bodyLoaded === false) return;
    const base = row?.content ?? "";
    const full = writeDailyText(base, json);
    if (full === base) return;
    recordEmitted(date, full, base);
    // null is a save the server refused; a held one (`queued`) resolves to its
    // node and is not a failure here (#3071). The text stays in the editor
    // either way, and its next emission tries again.
    const settle = saveNotice.track("body", date);
    void upsertDaily(date, full).then((saved) => {
      settle(saved !== null);
      flushPendingLinks(date, saved, full);
      // #372: drop inline-origin edges whose "[[ ]]" left the text. Edges the
      // flush just created are not candidates — their targets are in `full`
      // (the 朝刊 / 宣言 sections can carry links of their own, so the fold
      // must see the whole stored body, not just the editor's text).
      if (saved && !saved.queued) syncSavedBody(saved.id, full);
    });
  };

  /*
   * The mood stars (#1680, #2123). A tap writes the 夕刊 section's mood line
   * only: read the day's WHOLE stored content, swap the line through
   * mergeEveningSection, write it back — the same write the evening paper's
   * stars make, so the one text is never touched.
   *
   * The star is also the PUBLISH act (#2123, plan「Daily の★」): once the
   * content write lands, `evening_published_at` follows the mood line the way
   * the evening paper keeps it (web/src/briefing/hooks/useDailySections.ts) —
   * stamped when an unpublished day gets a star (a re-rating keeps the first
   * stamp), cleared when the star is cleared. Otherwise the issue number,
   * counted off the mood line, and the timestamp would disagree depending on
   * which screen the star was set on. The stamp is a second call because the
   * upsert carries content only; it needs the row id the upsert hands back.
   *
   * The base is `getDailyForDate` (a ref read) rather than this render's
   * `selectedContent`, because the undo / redo commands below run long after
   * the render that made them. Recording the write in `lastEmitted` makes its
   * echo read as our own, so the body editor is NOT remounted by a star tap —
   * a remount would drop the cursor and fire a flush mid-typing.
   *
   * Upserts skip the context's own create-undo: the command pushed here is
   * the one the user performed, and a second "createDaily" entry would make
   * one tap take two undos.
   */
  /**
   * The mood write over a body known to be the day's whole one. `speaks`: a
   * refusal is told here (the tap), not left to the undo manager.
   */
  const writeMoodOver = (
    date: string,
    current: string,
    mood: number | null,
    speaks: boolean,
  ): Promise<void> | null => {
    const full = mergeEveningSection(current, { mood });
    if (full === current) return null;
    recordEmitted(date, full, current);
    // Every star write is the day's newest save, the undo's and the redo's
    // too (#3084): each carries the whole day, so an older body save that
    // fails after it lost nothing. Only the tap speaks of its own refusal.
    const settle = saveNotice.track("mood", date, { quiet: !speaks });
    /*
     * #1750: hand the write back so an undo can wait for it and report its
     * own failure. `upsertDaily` swallows its rejection and resolves `null`
     * instead (it logs the error itself), so a failed write only reads as a
     * failure once that null is turned back into one.
     */
    const landed = upsertDaily(date, full, { skipUndo: true }).then((saved) => {
      if (!saved) throw new Error(`daily mood write failed (${date})`);
      if (!saved.queued) syncSavedBody(saved.id, full);
      return saved;
    });
    void landed.then(
      () => settle(true),
      () => settle(false),
    );
    // The stamp's failure is its own: the mood line DID save, so it does not
    // fail the undo either. The next tap heals a missing stamp, since
    // `stamped` is read off the row that write returns. It is told the way the
    // evening paper tells it (#3084), from the undo and the redo as well: the
    // undo manager only hears of the mood line.
    void landed.then(
      async (saved) => {
        // A held write has no row to stamp yet. The next tap heals it (see below).
        if (dataService === undefined || saved.queued) return;
        const stamped = (saved.eveningPublishedAt ?? null) !== null;
        try {
          if (mood !== null && !stamped) {
            await dataService.updateDailyUnified(saved.id, {
              eveningPublishedAt: new Date().toISOString(),
            });
          } else if (mood === null && stamped) {
            await dataService.updateDailyUnified(saved.id, {
              eveningPublishedAt: null,
            });
          }
        } catch (err: unknown) {
          console.error("[DailyView] publish stamp failed", err);
          saveNotice.publishFailed();
        }
      },
      // The write's own failure: see `result` below.
      () => {},
    );
    const result = landed.then(() => {});
    // The write's own failure is the caller's to report (upsertDaily already
    // logged it); this keeps the promise handled for callers that only pass
    // it on to an undo closure.
    void result.catch(() => {});
    return result;
  };

  const writeMood = (
    date: string,
    mood: number | null,
    speaks: boolean,
  ): Promise<void> | null => {
    const row = getDailyForDate(date);
    if (row?.bodyLoaded !== false) {
      return writeMoodOver(date, row?.content ?? "", mood, speaks);
    }
    // A light row (#2325): an undo / redo for a day the user has left, whose
    // body went back to the list's light form. Read the body first — the
    // mood line is merged into the whole of it — rather than write over "".
    if (dataService === undefined) {
      const refused = Promise.reject(
        new Error(`daily mood write: no body for ${date}`),
      );
      void refused.catch(() => {});
      return refused;
    }
    const run = dataService
      .getDailyByDateUnified(date)
      .then((fresh) => writeMoodOver(date, fresh?.content ?? "", mood, speaks))
      .then(() => {});
    void run.catch(() => {});
    return run;
  };

  // Stars: tap a star to set it, tap the lit one again to clear (the evening
  // paper's rule). One tap = one global undo entry.
  const handleSelectMood = (n: number) => {
    // The mood line is merged into the stored body (#2325: not here yet).
    if (bodyPending) return;
    const date = selectedDate;
    const prev = storedMood;
    const next = prev === n ? null : n;
    // Only the tap speaks (#3071). An undo / redo that fails is reported by
    // the undo manager itself, so a toast from here would say it twice.
    const landed = writeMood(date, next, true);
    if (!landed) return;
    pushUndo?.("daily", {
      label: "setDailyMood",
      // #1682 / #1750: wait for the write being reversed (a reversal that
      // lands first is overwritten by it), then report OUR write — a failed
      // one must not move the command onto the redo stack.
      undo: async () => {
        await afterSettled(landed);
        await writeMood(date, prev, false);
      },
      redo: async () => {
        await writeMood(date, next, false);
      },
    });
  };

  // ---- date label formatters (host-side; the shared parts stay pure) ----

  // The year is dropped for the current year and shown for any other (#2591),
  // so a day last December cannot be mistaken for one this year.
  const headingLabel = (iso: string, compact: boolean): string => {
    const d = parseIso(iso);
    const wd = weekdayShort.format(d);
    const withYear = d.getFullYear() !== new Date().getFullYear();
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const day = d.getDate();
    if (compact) {
      if (isJa) return `${withYear ? `${y}/` : ""}${m}/${day}（${wd}）`;
      return `${wd} ${m}/${day}${withYear ? `/${y}` : ""}`;
    }
    if (isJa) return `${withYear ? `${y}年` : ""}${m}月${day}日（${wd}）`;
    return `${wd}, ${d.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
    })}`;
  };

  // Ja reads "M月D日（曜）" like the heading; en keeps the short "Wd M/D". Both
  // add the year for a day outside this year, as the heading does (#2590).
  const entryDayLabel = (iso: string): string => headingLabel(iso, !isJa);

  const todayIso = useMemo(() => isoDay(0), []);

  // #283 desktop sidebar: persisted sort direction ("desc" = newest-first, the
  // prior default) + a non-persisted filter query. #369 adds the sort MODE —
  // also persisted, defaulting to "date" so the pre-#369 order is unchanged.
  const [dailySortDirection, setDailySortDirection] =
    useLocalStorage<DailyListDirection>(
      "life-editor:daily-sort-direction",
      "desc",
    );
  const [dailySortMode, setDailySortMode] = useLocalStorage<DailyListSortMode>(
    "life-editor:daily-sort-mode",
    "date",
  );
  const [dailyFilterQuery, setDailyFilterQuery] = useState("");

  // #369: three modes, so the picker (hidden at length <= 1) now renders.
  // "date" = the entry's own day, the other two = its edit timestamps. All
  // three are time axes, so one newest/oldest direction label covers them.
  const dailySortModes = useMemo(
    () => [
      { id: "date", label: t("materials.sidebar.sortDate") },
      { id: "updatedAt", label: t("materials.sidebar.sortUpdated") },
      { id: "createdAt", label: t("materials.sidebar.sortCreated") },
    ],
    [t],
  );

  // "desc" renders newest-first, "asc" oldest-first (filterAndSortDailyEntries).
  const dailyDirections = useMemo(
    () => [
      { id: "desc" as const, label: t("materials.sidebar.newest") },
      { id: "asc" as const, label: t("materials.sidebar.oldest") },
    ],
    [t],
  );

  // The list and the calendar say what the server holds (#3084): a day whose
  // save was refused is not "written" there, though the editor keeps its text.
  const panelEntries = useMemo<DailyEntriesPanelEntry[]>(() => {
    const enriched = storedDailies.map((d) => {
      const dayLabel = entryDayLabel(d.date);
      // Off the one text (#2123): the stored body now opens with the「夕刊」
      // heading (or an old 朝刊 section), which would otherwise be the
      // excerpt of every written day.
      // A light row (#2325) has no body yet; its head blocks give the same
      // first line.
      const excerpt = contentExcerpt(
        readDailyText(d.bodyLoaded === false ? d.headContent : d.content) ??
          undefined,
      );
      return {
        date: d.date,
        dayLabel,
        excerpt,
        isPinned: d.isPinned,
        selected: d.date === selectedDate,
        // searchText drives the filter: day label + the entry's body excerpt.
        searchText: `${dayLabel} ${excerpt ?? ""}`,
        // Sort keys for the timestamp modes (#369).
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      };
    });
    return filterAndSortDailyEntries(enriched, {
      mode: dailySortMode,
      direction: dailySortDirection,
      query: dailyFilterQuery,
    });
    // entryDayLabel depends only on locale (weekdayShort) — listed indirectly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    storedDailies,
    selectedDate,
    weekdayShort,
    dailySortMode,
    dailySortDirection,
    dailyFilterQuery,
  ]);

  // Days the calendar dots (#2588): the ones whose entry has a first line to
  // show, read the same way the list's excerpt is. A light row (#2325) has no
  // body, but its head blocks carry that first line. Stored rows, as the list.
  const markedDates = useMemo(
    () =>
      new Set(
        storedDailies
          .filter((d) =>
            contentExcerpt(
              readDailyText(
                d.bodyLoaded === false ? d.headContent : d.content,
              ) ?? undefined,
            ),
          )
          .map((d) => d.date),
      ),
    [storedDailies],
  );

  // "Write about today" reads wrong over a past (or future) day (#2592).
  const bodyPlaceholder = t(
    selectedDate === todayIso
      ? "materials.daily.placeholder"
      : "materials.daily.placeholderOtherDay",
  );

  /*
   * The question before a day goes (#1838).
   *
   * Delete entry called deleteDaily straight from the menu item, so one slip
   * on a kebab took a day of writing with nothing in between. Notes has asked
   * since #1345, and a daily is the same kind of thing: soft-deleted,
   * restorable from Trash, and still the only copy of what someone wrote that
   * evening. The in-app <ConfirmDialog> (#707), not the browser's own, for the
   * reason NotesView gives — a native dialog lands outside the theme and
   * freezes the page (#781).
   *
   * The day is named the way the entry list names it, so the question and the
   * row behind it read as the same date.
   */
  const {
    request: confirmRequest,
    ask: askConfirm,
    resolve: resolveConfirm,
  } = useConfirmDialog();

  const handleDeleteDaily = () => {
    void askConfirm({
      title: t("materials.daily.deleteConfirmTitle"),
      message: t("materials.daily.deleteConfirmBody", {
        day: entryDayLabel(selectedDate),
      }),
      confirmLabel: t("materials.daily.deleteConfirmAction"),
      cancelLabel: t("common.cancel"),
      danger: true,
    }).then((confirmed) => {
      if (!confirmed) return;
      // Asked for here, so nothing is held for the caret: the dialog may hand
      // the focus back to the body, and it must not keep showing a deleted day.
      setEditorGen((g) => g + 1);
      setSyncedFrom({ date: selectedDate, content: "" });
      deleteDaily(selectedDate);
    });
  };

  /*
   * The pin on the date row (#2596). Until now the pin lived only inside the
   * kebab, so a pinned day showed nothing of it on the page. The kebab keeps
   * its own pin row as well.
   *
   * One fixed name with aria-pressed carrying the state: a toggle whose name
   * flips with the state would be read as two different buttons. Disabled on
   * a day with no entry, because togglePin has no row to flip there and a
   * press would do nothing.
   */
  const pinned = selectedDaily?.isPinned === true;
  const pinToggle = (variant: "icon" | "boxed") => (
    <button
      type="button"
      onClick={() => togglePin(selectedDate)}
      aria-pressed={pinned}
      aria-label={t("materials.daily.pinToggle")}
      disabled={!selectedDaily}
      data-testid="daily-pin-toggle"
      className={cn(
        "grid shrink-0 place-items-center rounded-lumen-md",
        variant === "boxed" ? "h-8 w-8 border" : "h-7 w-7 border",
        // cn() is not tailwind-merge: border / background colours are switched
        // here, never stacked. The unpinned icon variant keeps a transparent
        // border so the box does not move when the pin turns on (#2920).
        pinned
          ? "border-lumen-accent bg-lumen-accent-subtle text-lumen-accent"
          : cn(
              variant === "boxed"
                ? "border-lumen-border bg-lumen-bg"
                : "border-transparent",
              "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
            ),
        "disabled:cursor-not-allowed disabled:text-lumen-text-tertiary disabled:hover:bg-transparent",
        // Same hit box as the kebab beside it (#1840).
        ICON_TAP_NARROW,
        FOCUS_RING,
      )}
    >
      <Pin
        size={variant === "boxed" ? 16 : 15}
        aria-hidden
        className={cn(pinned && "fill-current")}
      />
    </button>
  );

  // A single kebab that collapses the pin / delete actions behind one
  // affordance (#284). The menu opens right-anchored just beneath the trigger
  // (align="end" — a rightward panel would overflow the header's right edge).
  // Desktop / Mobile never render at once (isWide early-returns), so one open
  // state + one trigger ref is enough. Mobile now gains a delete entry point;
  // dailies are soft-deleted (Trash restore), so it is safe and matches desktop.
  const actionsMenu = (variant: "icon" | "boxed") => (
    <div className="relative shrink-0">
      <button
        ref={actionsTriggerRef}
        type="button"
        onClick={() => setActionsOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={actionsOpen}
        aria-label={t("materials.daily.moreActions")}
        className={cn(
          "grid shrink-0 place-items-center rounded-lumen-md",
          variant === "boxed"
            ? "h-8 w-8 border border-lumen-border bg-lumen-bg"
            : "h-7 w-7",
          "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
          // #1840 — on the shared string rather than inside the "boxed"
          // branch, so both variants carry it and a test can read it without
          // faking a viewport.
          ICON_TAP_NARROW,
          FOCUS_RING,
        )}
      >
        <MoreHorizontal size={variant === "boxed" ? 16 : 15} aria-hidden />
      </button>
      <Menu
        open={actionsOpen}
        onClose={() => setActionsOpen(false)}
        anchorRef={actionsTriggerRef}
        align="end"
        label={t("materials.daily.moreActions")}
      >
        <MenuItem
          icon={
            selectedDaily?.isPinned ? (
              <PinOff size={14} aria-hidden />
            ) : (
              <Pin size={14} aria-hidden />
            )
          }
          // togglePin flips an existing row and does nothing without one, so
          // on a day with no entry the item is disabled like the delete item
          // below and the pin toggle on the date row (#2872).
          disabled={!selectedDaily}
          onSelect={() => {
            togglePin(selectedDate);
            setActionsOpen(false);
          }}
        >
          {selectedDaily?.isPinned
            ? t("materials.daily.unpin")
            : t("materials.daily.pin")}
        </MenuItem>
        {/* #2596 — sets the one row that removes the day apart from the row
            that only changes it, as the note menu does (#2584). */}
        <div
          role="separator"
          data-testid="daily-menu-separator"
          className="my-1 h-px bg-lumen-border"
        />
        <MenuItem
          icon={<Trash2 size={14} aria-hidden />}
          variant="danger"
          // A day with no entry has nothing to delete. The old item ran a
          // no-op and said nothing, which reads as a broken button rather
          // than as an empty day.
          disabled={!selectedDaily}
          onSelect={() => {
            setActionsOpen(false);
            handleDeleteDaily();
          }}
        >
          {t("materials.daily.delete")}
        </MenuItem>
      </Menu>
      {/* Mounted here rather than at either return: Desktop and Mobile each
          draw this kebab exactly once, so the question has one home. The
          dialog portals, so where it sits in the tree costs nothing. */}
      {confirmRequest && (
        <ConfirmDialog
          open
          title={confirmRequest.title}
          message={confirmRequest.message}
          confirmLabel={confirmRequest.confirmLabel}
          cancelLabel={confirmRequest.cancelLabel}
          danger={confirmRequest.danger}
          closeLabel={t("common.close")}
          onConfirm={() => resolveConfirm(true)}
          onCancel={() => resolveConfirm(false)}
        />
      )}
    </div>
  );

  /*
   * Past entries — the detail panel's content at both widths (#876). Wide draws
   * it in the push-in rightSidebar; narrow draws the same nodes in the
   * hamburger's MobileDrawer, which mounts them only while it is open.
   *
   * Picking a day from here also CLOSES the drawer on narrow: it is a modal
   * overlay, so leaving it up would cover the entry it just opened. On wide the
   * panel is a pinned column and stays exactly where it was.
   */
  const selectDay = (date: string) => {
    setSelectedDate(date);
    if (!isWide) rightSidebar?.close();
  };
  // The defaults are the pre-#369 order, so anything else is a change the
  // folded "絞り込み" button has to own up to with its dot (#2589).
  const filterActive =
    dailyFilterQuery.trim() !== "" ||
    dailySortMode !== "date" ||
    dailySortDirection !== "desc";
  const loadingLabel = t("materials.daily.loading");
  const loadErrorFor = (message: string): LoadErrorCardProps | null =>
    firstLoadFailed
      ? { message, retryLabel: t("common.retry"), onRetry: reload }
      : null;
  const mainLoadError = loadErrorFor(t("materials.daily.loadFailedMain"));

  /*
   * 「この日の詳細」(#2627, after #2123 / D-20261006-main-7): the mood stars
   * and the day's figures, nothing else — the day's schedule list of #1046
   * stays gone, and the reflection is part of the body. They used to sit
   * under the body on every day; the prototype moved them behind a button on
   * the date row. Any day can be opened, so a blank day can still be rated.
   * The figures wait for their rows; until then (or without a DataService)
   * only the stars show.
   *
   * While the first list read has failed, the main area shows only the
   * failure card (#2582): no day has been read, so a star would rate a day
   * the screen cannot show. The button is disabled then, and a dialog left
   * open from before is taken down with it.
   *
   * Taken down by dropping the state, not by hiding it behind the flag: a
   * press during the first read (before it failed) would otherwise reopen the
   * dialog by itself once a retry succeeds. Dropped while rendering, as
   * syncedFrom is above, because react-hooks forbids a setState in an effect.
   */
  const detailsUnavailable = mainLoadError !== null;
  if (detailsUnavailable && detailsOpen) setDetailsOpen(false);
  const detailsButton = (variant: "icon" | "boxed") => (
    <button
      type="button"
      onClick={() => setDetailsOpen(true)}
      aria-haspopup="dialog"
      disabled={detailsUnavailable}
      data-testid="daily-details-open"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lumen-md px-2.5 text-xs font-medium",
        // cn() is not tailwind-merge: the two variants own their border and
        // fill outright, as the pin toggle beside it does.
        variant === "boxed"
          ? "h-8 border border-lumen-border bg-lumen-bg"
          : "h-7 border border-transparent",
        "whitespace-nowrap text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
        "disabled:cursor-not-allowed disabled:text-lumen-text-tertiary disabled:hover:bg-transparent",
        // A labelled button: the narrow floor is height only (mobile-scope
        // §3); the label already makes it wider than a finger.
        "max-md:min-h-11",
        FOCUS_RING,
      )}
    >
      {t("materials.daily.details")}
    </button>
  );
  const dayDetails = (
    <DailyDetailDialog
      open={detailsOpen}
      onClose={() => setDetailsOpen(false)}
      wide={isWide}
      mood={storedMood}
      onSelectMood={handleSelectMood}
      figures={
        figures === null
          ? []
          : [
              {
                id: "events",
                label: t("materials.daily.figureEvents"),
                value: String(figures.events),
              },
              {
                id: "todos",
                label: t("materials.daily.figureTodos"),
                value:
                  figures.todosTotal === 0
                    ? "—"
                    : `${figures.todosDone}/${figures.todosTotal}`,
              },
              {
                id: "goals",
                label: t("materials.daily.figureGoals"),
                value:
                  figures.goalsMoved === null
                    ? "—"
                    : String(figures.goalsMoved),
              },
            ]
      }
      labels={{
        title: t("materials.daily.detailsTitle"),
        close: t("common.close"),
        moodGroup: t("materials.daily.eveningMood"),
        moodStars: [1, 2, 3, 4, 5].map((n) =>
          t("briefing.evening.moodStar", { value: n }),
        ),
        moodHint: t("materials.daily.moodHint"),
        figuresGroup: t("materials.daily.figuresLabel"),
      }}
    />
  );

  const pastEntries = (
    <RightSidebarPortal>
      <div className="flex flex-col gap-2">
        <DailyEntriesPanel
          actions={{
            todayLabel: t("materials.daily.toToday"),
            // selectDay, so the drawer gets out of the way of today on narrow.
            onToday: () => selectDay(todayIso),
            isToday: selectedDate === todayIso,
            filterLabel: t("materials.daily.filterToggle"),
            filterActiveLabel: t("materials.daily.filterActive"),
            filterActive,
            filterPanel: (
              // Filter + sort (#283, modes added in #369, one button + chip
              // panel since #2577), folded under "絞り込み" since #2589.
              <SidebarListControls
                modes={dailySortModes}
                activeModeId={dailySortMode}
                onModeChange={(id) =>
                  setDailySortMode(id as DailyListSortMode)
                }
                sortLabel={t("materials.sidebar.sort")}
                modeGroupLabel={t("materials.sidebar.sortBy")}
                directionGroupLabel={t("materials.sidebar.sortOrder")}
                directions={dailyDirections}
                direction={dailySortDirection}
                onDirectionChange={setDailySortDirection}
                formatSummary={(mode, order) =>
                  t("materials.sidebar.sortSummary", { mode, order })
                }
                filter={{
                  value: dailyFilterQuery,
                  onChange: setDailyFilterQuery,
                  placeholder: t("materials.daily.filterPlaceholder"),
                  ariaLabel: t("materials.daily.filterLabel"),
                }}
              />
            ),
          }}
          // #2032: a hold on an entry row selected its excerpt and raised
          // iOS's callout. The rows only open a day, so a hold has nothing to
          // offer; narrow or any pointer that cannot hover.
          className="max-md:select-none max-md:[-webkit-touch-callout:none] [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]"
          calendar={{
            selectedDate,
            today: todayIso,
            markedDates,
            onSelectDate: selectDay,
            weekdayLabels: calendarWeekdays,
            formatMonthLabel: (year, month) =>
              calendarMonthFormat.format(new Date(year, month - 1, 1)),
            formatDayLabel: (date, marked) => {
              const [y, m, d] = date.split("-").map(Number);
              const day = calendarDayFormat.format(new Date(y, m - 1, d));
              return marked
                ? t("materials.daily.calendarDayWithEntry", { day })
                : day;
            },
            label: t("materials.daily.calendar"),
            prevMonthLabel: t("materials.daily.calendarPrev"),
            nextMonthLabel: t("materials.daily.calendarNext"),
          }}
          entriesHeading={t("materials.daily.entriesCount", {
            count: panelEntries.length,
          })}
          entries={panelEntries}
          onSelectEntry={selectDay}
          pinnedLabel={t("materials.daily.pinned")}
          searchEmpty={dailyFilterQuery.trim() !== ""}
          emptyMessage={
            dailyFilterQuery.trim()
              ? t("materials.daily.searchEmpty")
              : t("materials.daily.empty")
          }
          // Rows already on screen (a snapshot) are not traded for bars.
          isLoading={isLoading && dailies.length === 0}
          loadingLabel={loadingLabel}
          loadError={loadErrorFor(t("materials.daily.loadFailedList"))}
        />
      </div>
    </RightSidebarPortal>
  );

  // "‹ date ›" with the kebab on its right (#2591).
  // Desktop centres the date on a three-column grid so the right group's width
  // cannot push it off-centre; Mobile has no room for equal side columns, so
  // the date takes what the right group leaves.
  const stepDay = (offset: number) => {
    const d = parseIso(selectedDate);
    d.setDate(d.getDate() + offset);
    setSelectedDate(formatDateKey(d));
  };
  const stepButton = (offset: -1 | 1) => (
    <button
      type="button"
      onClick={() => stepDay(offset)}
      aria-label={t(
        offset < 0 ? "materials.daily.prevDay" : "materials.daily.nextDay",
      )}
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-lumen-md",
        "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
        FOCUS_RING,
      )}
    >
      {offset < 0 ? (
        <ChevronLeft size={18} aria-hidden />
      ) : (
        <ChevronRight size={18} aria-hidden />
      )}
    </button>
  );
  const dayHeader = (compact: boolean, actions: ReactNode) => (
    <div
      className={cn(
        "items-center gap-2",
        compact ? "flex" : "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
      )}
    >
      {!compact && <div />}
      <div
        className={cn(
          "flex items-center justify-center gap-1",
          compact && "min-w-0 flex-1",
        )}
      >
        {stepButton(-1)}
        <h1
          className={cn(
            "text-center font-bold leading-tight tracking-tight text-lumen-text",
            compact ? "text-sm" : "text-xl",
          )}
        >
          {headingLabel(selectedDate, compact)}
        </h1>
        {stepButton(1)}
      </div>
      <div
        className={cn(
          "flex items-center gap-2.5",
          compact ? "shrink-0" : "min-w-0 justify-end",
        )}
      >
        {actions}
      </div>
    </div>
  );

  // ---- Desktop --------------------------------------------------------

  if (isWide) {
    return (
      // PageContainer owns this tab's width + page gutter + scroll, so the
      // surface keeps only its own vertical rhythm + the editor's fill structure
      // — no width cap / gutter of its own. v2 §5 unifies materials to full width
      // (素の全幅): once #203 flips this tab from reading to full the editor spans
      // the gutter-padded full width. Until #203 merges it still renders in the
      // reading column.
      <div className="flex h-full min-h-0 flex-col">
        <div className="flex min-h-0 flex-1 flex-col">
          <EditorCard
            header={dayHeader(
              false,
              <>
                {detailsButton("icon")}
                {pinToggle("icon")}
                {actionsMenu("icon")}
              </>,
            )}
            editorKey={editorKey}
            date={selectedDate}
            initialContent={editorContent}
            bodyPending={bodyPending}
            pendingLabel={loadingLabel}
            loadError={mainLoadError}
            onEditorBlur={handleEditorBlur}
            onUpdate={handleEditorUpdate}
            onDirty={markDirty}
            placeholder={bodyPlaceholder}
            loadLinkTargets={loadLinkTargets}
            onNavigateToItem={onNavigateToItem}
            onResolvedLinkInserted={handleResolvedLinkInserted}
            attachments={attachments}
            uploadingFile={uploadingFile}
            uploadingLabel={t("attachment.uploading")}
          />
        </div>

        {pastEntries}
        {dayDetails}
      </div>
    );
  }

  // ---- Mobile ---------------------------------------------------------

  return (
    <div className="flex h-full min-h-0 flex-col px-4 pt-2">
      <div className="pb-3">
        {dayHeader(
          true,
          <>
            {detailsButton("boxed")}
            {pinToggle("boxed")}
            {actionsMenu("boxed")}
          </>,
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <EditorCard
          editorKey={editorKey}
          date={selectedDate}
          initialContent={editorContent}
          bodyPending={bodyPending}
          pendingLabel={loadingLabel}
          loadError={mainLoadError}
          onEditorBlur={handleEditorBlur}
          onUpdate={handleEditorUpdate}
          onDirty={markDirty}
          placeholder={bodyPlaceholder}
          loadLinkTargets={loadLinkTargets}
          onNavigateToItem={onNavigateToItem}
          onResolvedLinkInserted={handleResolvedLinkInserted}
          attachments={attachments}
          uploadingFile={uploadingFile}
          uploadingLabel={t("attachment.uploading")}
        />
      </div>

      {pastEntries}
      {dayDetails}
    </div>
  );
}
