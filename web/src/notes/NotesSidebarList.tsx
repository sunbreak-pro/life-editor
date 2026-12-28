import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { DndContext, DragOverlay, pointerWithin } from "@dnd-kit/core";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Pin,
  Plus,
  Search,
} from "lucide-react";
import {
  Button,
  EmptyState,
  SidebarListControls,
  NoticePanel,
  LoadErrorCard,
  SkeletonList,
  tagGroupKey as groupKey,
  UNTAGGED_GROUP_KEY,
  BUSY_STALE,
  CARD_BTN_TAP,
  cn,
  type NoteNode,
  type NoteTagGroup,
  FOCUS_RING,
  FOCUS_RING_ON_ACCENT,
  FRAMED_FIELD_NARROW,
  ICON_TAP_NARROW,
  useTranslation,
} from "@life-editor/shared";
import {
  flatNoteDraggableId,
  noteDraggableId,
  tagCardsAutoScroll,
  type NoteTagDnd,
} from "./useNoteTagDnd";
import { NoteTagFilterPanel } from "./NoteTagFilterPanel";
import { TagDropTargets } from "./TagDropTargets";
import {
  DesktopNoteRow,
  DesktopTagHeading,
  GroupHeadingToggle,
} from "./NoteListRows";
import {
  ALL_LIST_GROUP_KEY,
  PINNED_LIST_GROUP_KEY,
} from "./hooks/useNoteListState";
import { OtherNotesFlyout, OtherNotesList } from "./OtherNotesPanel";
import { TreeDragGhost } from "../components/TreeDragGhost";
import { formatNoteUpdated } from "./formatNoteUpdated";

/*
 * The Desktop side list (extracted from NotesView.tsx — #588 split, zero
 * behavior change): search + sort + tag filter and the note rows.
 *
 * TWO LISTS since #2061. With no tag selected it draws the DEFAULT list: one
 * flat column, pinned notes first and then the current sort, 15 rows, and an
 * "Other items (N)" entry under the 15th that opens the rest — as a flyout on
 * the sidebar's left edge on wide, as a view inside the drawer on narrow
 * (OtherNotesPanel). Selecting a tag in the filter (#2059) switches it to the
 * tag-grouped list that used to be the default; clearing it switches back.
 * The host decides which (`listMode`) and computes both.
 *
 * #1286 removed the trash disclosure that used to sit under the divider. It
 * listed soft-deleted notes with restore / purge buttons — the same two actions
 * the Trash SECTION offers for every domain, so the app asked the user to learn
 * one recovery surface per place instead of one for the whole app. Recovery is
 * now Trash's job alone; the note list only lists live notes. (The Links
 * disclosure that used to sit above it moved to the note detail header in #884,
 * so the divider itself has nothing left to separate.)
 *
 * The host pushes this into the shared rightSidebar (wide-only) — the panel
 * well supplies padding + scroll, so this is frameless natural-flow content.
 *
 * Everything arrives as props, i18n included (§6.4): the derived list pipeline
 * is shared with the Mobile surface, so it has to stay in the host — computing
 * it here would give the two breakpoints separate copies of the same state.
 * The one exception is the sort panel's static copy (#2577), read here because
 * it carries no state of the list's.
 *
 * DnD: drag a note onto a tag heading = MOVE it there (#1687) — the tag of the
 * heading it came from goes, the tag it landed on arrives. The untagged bucket
 * is a target too, and dropping there removes only that one tag rather than
 * every tag the note has. No reorder / move-into: sort_order carries no meaning
 * across the many-to-many tag model. The default list has no headings, so its
 * rows drop onto a card per tag laid over the MAIN area while one is held
 * (#2579, moved out of this sidebar in #2882): that drop only adds, since the
 * row came from no tag. "Other items" rows do not drag — the flyout lies
 * outside the list's DndContext, and the narrow view replaces the list.
 */

/*
 * The loading rows (#2582): one bar for a title, a longer one for its
 * excerpt, repeated. SkeletonList has one bar height, so the pairs read as
 * rows through their widths alone.
 */
const LOADING_ROW_WIDTHS = ["62%", "88%"] as const;

export interface NotesSidebarListLabels {
  searchPlaceholder: string;
  sort: string;
  toggleDirection: string;
  tagFilter: string;
  empty: string;
  /** Shown instead of `empty` when a query matched nothing (#1470). */
  searchEmpty: string;
  /** The body search failed; only title matches are shown (#1972). */
  bodySearchFailed: string;
  addCta: string;
  /** The empty list's create button's spoken name; its text stays `addCta` (#2806). */
  addAria: string;
  collapseGroup: string;
  expandGroup: string;
  deleteNote: string;
  /** A row's "…" button on narrow (#2032; one button since #2291). */
  rowActions: string;
  assignTagHint: string;
  /** Drop every tag-filter selection at once (#1288). */
  clearTagFilter: string;
  /** The filter button's accessible name while N tags are selected (#2059). */
  tagFilterSelected: (count: number) => string;
  /** Accessible name for the panel of tag options (#2059). */
  tagFilterPanel: string;
  /** "Other items (N)" — the entry under the default list's 15th row (#2061). */
  otherItems: (count: number) => string;
  /** Closes the wide "Other items" flyout (#2061). */
  closeOtherItems: string;
  /** Leaves the narrow "Other items" view for the list (#2061). */
  backToList: string;
  /** The default list's two group headings (#2576); the count sits beside. */
  pinnedHeading: string;
  allHeading: string;
  /** A row's third line (#2576): "Updated today HH:MM" / "Updated M/D". */
  updatedToday: (time: string) => string;
  updatedOn: (date: string) => string;
  /** The grey text an empty title shows (#2581). */
  untitled?: string;
  /** The badge on the note "+" just made, and its group's name (#2581). */
  newBadge?: string;
  newHeading?: string;
  /**
   * The failed-load card's copy and its button (#2582). Optional, like the
   * #2581 pair, so a host that renders the list on its own still compiles; the
   * card needs both these and `onRetry` to replace the plain danger band.
   */
  loadFailedList?: string;
  retryLabel?: string;
  /** The list skeleton's spoken name while the notes load (#2582). */
  loadingLabel?: string;
}

/** What a row shows under its title besides the date (#2576). */
export interface NoteRowDetails {
  excerpt?: string;
  /** The note's live tags, first one drawn as a chip and the rest as "+n". */
  tags: readonly { name: string; color: string | null; icon: string | null }[];
}

export interface NotesSidebarListProps {
  labels: NotesSidebarListLabels;

  // Search + sort + tag filter (host-owned, shared with the Mobile surface).
  searchQuery: string;
  onSearchChange: (value: string) => void;
  sortModes: { id: string; label: string }[];
  sortMode: string;
  onSortModeChange: (id: string) => void;
  sortDirection: "asc" | "desc";
  onToggleDirection: () => void;
  directionLabel: string;
  showTagFilter: boolean;
  tagFilterOptions: {
    id: string;
    label: string;
    count: number;
    icon: ReactNode;
  }[];
  /** Selected tag-group keys; empty = no filter (#1288). */
  tagFilters: readonly string[];
  onToggleTagFilter: (id: string) => void;
  onClearTagFilters: () => void;

  /**
   * Which list to draw (#2061): the flat default list, or the tag groups
   * (while a tag is selected).
   */
  listMode: "flat" | "grouped";
  /** The default list's rows — the first 15, or every match while searching. */
  defaultNotes: NoteNode[];
  /** What the default list leaves past its 15th row ("Other items"). */
  otherNotes: NoteNode[];
  /**
   * How "Other items" opens (#2061): a flyout on the sidebar's left edge
   * (wide), or a view that replaces the list inside the drawer (narrow).
   */
  othersPresentation: "flyout" | "inline";

  // The list itself.
  error: string | null;
  /** The first read of the notes is still running (#2582). */
  isLoading?: boolean;
  /** Reads the notes again — the failed-load card's button (#2582). */
  onRetry?: () => void;
  /** Whether the VAULT holds any note — not whether the query matched (#1470). */
  hasNotes: boolean;
  /** A query is on and nothing matched it (#1470). */
  searchEmpty: boolean;
  /** The body half of the query is still in flight (#1837). */
  searchBusy?: boolean;
  /** The body half of the query failed — only title matches below (#1972). */
  searchFailed?: boolean;
  visibleGroups: NoteTagGroup[];
  collapsedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  selectedNoteId: string | null;
  onSelectNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  /**
   * Right-click on a tag row — a filter option or a group heading (#1677). The
   * id handed back is the TAG id: an option carries a group key, which is the
   * tag id for every group but the untagged bucket, and that bucket is
   * filtered out here rather than at the host. Undefined on narrow, where no
   * row attaches a contextmenu listener at all.
   */
  onTagContextMenu?: (tagId: string, event: ReactMouseEvent) => void;
  /** Right-click on a note row (#1677). Undefined on narrow. */
  onNoteContextMenu?: (noteId: string, event: ReactMouseEvent) => void;
  /** Long-press on a tag heading (#2008) — narrow only, undefined on Desktop. */
  onTagLongPress?: (tagId: string) => void;
  /**
   * The pencil on a note row (#2032) — narrow only, undefined on Desktop. When
   * it is set the rows are touch rows: they do not drag and a hold on them
   * answers nothing.
   */
  onEditNote?: (noteId: string) => void;
  /** A row's excerpt and tags (#2576); without it the rows show the date only. */
  rowDetails?: (node: NoteNode) => NoteRowDetails;
  /**
   * The note "+" just made (#2581), until the user moves on to another note.
   * Its row carries the "New" badge, and the default list draws it alone in
   * a group above "Pinned" and "All".
   */
  freshNoteId?: string | null;
  onCreateNote: () => void;
  dnd: NoteTagDnd;
  /**
   * The main area's container the tag cards are portaled into while a row
   * of the default list is held (#2882). Without it no cards are drawn.
   */
  tagDropHost?: HTMLElement | null;

  /**
   * The saved-templates disclosure (#1180), built by the host because it owns
   * the DataService the templates are read and written through. Rendered above
   * Trash — both are collections this tab keeps out of the main list.
   */
  templatesSlot?: ReactNode;

  /**
   * Pins a full-width create button under the list (#2933). The narrow drawer
   * turns it on. Off, the create button is a "+" beside the search box (#2926),
   * so the list always has exactly one of the two.
   */
  pinnedCreate?: boolean;
}

export function NotesSidebarList({
  labels,
  searchQuery,
  onSearchChange,
  sortModes,
  sortMode,
  onSortModeChange,
  sortDirection,
  onToggleDirection,
  directionLabel,
  showTagFilter,
  tagFilterOptions,
  tagFilters,
  onToggleTagFilter,
  onClearTagFilters,
  listMode,
  defaultNotes: matchedDefaultNotes,
  otherNotes: matchedOtherNotes,
  othersPresentation,
  error,
  isLoading = false,
  onRetry,
  hasNotes,
  searchEmpty,
  searchBusy = false,
  searchFailed = false,
  visibleGroups,
  collapsedGroups,
  onToggleGroup,
  selectedNoteId,
  onSelectNote,
  onDeleteNote,
  onTagContextMenu,
  onNoteContextMenu,
  onTagLongPress,
  onEditNote,
  rowDetails,
  freshNoteId = null,
  onCreateNote,
  dnd,
  tagDropHost = null,
  templatesSlot,
  pinnedCreate = false,
}: NotesSidebarListProps) {
  /*
   * #2581: the default list draws the note "+" just made on its own, above
   * the other groups, so it is the first row whatever the sort says. It is
   * taken out of the rows below (and out of their counts) rather than drawn
   * twice. Only while the list's matches hold it, so a later query that does
   * not match it hides it like any other row.
   */
  const freshNote =
    listMode === "flat" && freshNoteId !== null
      ? (matchedDefaultNotes.find((n) => n.id === freshNoteId) ??
        matchedOtherNotes.find((n) => n.id === freshNoteId))
      : undefined;
  const defaultNotes = freshNote
    ? matchedDefaultNotes.filter((n) => n.id !== freshNote.id)
    : matchedDefaultNotes;
  const otherNotes = freshNote
    ? matchedOtherNotes.filter((n) => n.id !== freshNote.id)
    : matchedOtherNotes;

  /*
   * Whether "Other items" is open (#2061). Local UI state, not persisted: it
   * answers "I am looking past the 15th row right now". It can only SHOW while
   * there is something past the 15th row of the default list — a search lifts
   * the cap and a tag switches to the grouped list, and either takes the
   * others away — and the handlers that cause those two also close it, so it
   * does not come back by itself when the query or the tag is cleared.
   */
  const { t } = useTranslation();
  const bandRootRef = useStuckBandHeights();
  const [othersOpen, setOthersOpen] = useState(false);
  const othersId = useId();
  // The trigger as STATE (a callback ref), not a ref object: the flyout is
  // anchored off it during render, and refs are not read during render.
  const [othersTrigger, setOthersTrigger] = useState<HTMLButtonElement | null>(
    null,
  );
  const othersShown =
    othersOpen && listMode === "flat" && otherNotes.length > 0;

  /*
   * Closing by its own way out (close / back / Esc) puts the focus back on the
   * trigger. Through an effect rather than inline, because on narrow the
   * trigger is not in the tree while the others view is — it comes back with
   * the list on the next commit.
   */
  const refocusTrigger = useRef(false);
  useEffect(() => {
    // Waits for the trigger element too: on narrow it re-registers through
    // its callback ref one render after the view closes.
    if (othersShown || !refocusTrigger.current || !othersTrigger) return;
    refocusTrigger.current = false;
    othersTrigger.focus();
  }, [othersShown, othersTrigger]);
  const dismissOthers = () => {
    refocusTrigger.current = true;
    setOthersOpen(false);
  };
  const closeOthersQuietly = () => setOthersOpen(false);

  const handleSearchChange = (value: string) => {
    closeOthersQuietly();
    onSearchChange(value);
  };
  const handleToggleTagFilter = (id: string) => {
    closeOthersQuietly();
    onToggleTagFilter(id);
  };

  /*
   * A filter option's id is a GROUP KEY (useNoteListState), which is the tag's
   * own id for every group except the untagged bucket's sentinel. So the tag
   * menu gets the id as-is, and the bucket — which has no tag to rename or
   * delete — falls through to the browser's own menu, exactly as the Connect
   * rail lets its untagged row do.
   */
  const optionContextMenu = onTagContextMenu
    ? (id: string, event: ReactMouseEvent) => {
        if (id === UNTAGGED_GROUP_KEY) return;
        onTagContextMenu(id, event);
      }
    : undefined;

  // The note the tag cards are for (#2882): the held row's, then the one
  // landing in its card after the drop.
  const tagDropNoteId = dnd.activeId ?? dnd.landing?.noteId ?? null;
  const tagDropNoteTitle = dnd.activeNote?.title ?? dnd.landing?.noteTitle;

  // One clock read per render, so every row agrees on what "today" is.
  const now = new Date();
  /**
   * The second and third lines of a row, plus the title line's placeholder
   * and "New" badge (#2581), as the row's primitive props.
   */
  const detailProps = (node: NoteNode) => {
    const details = rowDetails?.(node);
    const [first, ...rest] = details?.tags ?? [];
    return {
      excerpt: details?.excerpt,
      updatedLabel: formatNoteUpdated(node.updatedAt, now, labels),
      tagName: first?.name,
      tagColor: first?.color,
      tagIcon: first?.icon,
      extraTagCount: rest.length,
      untitledLabel: labels.untitled,
      isNew: node.id === freshNoteId,
      newLabel: labels.newBadge,
    };
  };

  /**
   * A row of the default list (a drag source since #2579) or of "Other
   * items" (never one). A touch row drops the drag on its own (#2032).
   */
  const flatRow = (
    node: NoteNode,
    onSelect: (id: string) => void,
    draggable = true,
  ) => (
    <DesktopNoteRow
      key={node.id}
      node={node}
      dragId={flatNoteDraggableId(node.id)}
      draggable={draggable}
      selected={selectedNoteId === node.id}
      onSelect={onSelect}
      onDelete={onDeleteNote}
      onContextMenu={onNoteContextMenu}
      onEdit={onEditNote}
      editLabel={labels.rowActions}
      deleteLabel={labels.deleteNote}
      dragHintLabel={labels.assignTagHint}
      {...detailProps(node)}
    />
  );

  // Picking a note out of "Other items" opens it, and the list it came from
  // gets out of the way of the note — the flyout lies over the main area.
  const selectFromOthers = (id: string) => {
    closeOthersQuietly();
    onSelectNote(id);
  };
  const othersTitle = labels.otherItems(otherNotes.length);
  const othersRows = otherNotes.map((node) =>
    flatRow(node, selectFromOthers, false),
  );
  const othersInline = othersShown && othersPresentation === "inline";

  // #2582: the card needs its copy and a way to read again; a host without
  // them keeps the plain danger band.
  const retryCard =
    Boolean(error) &&
    onRetry !== undefined &&
    labels.loadFailedList !== undefined &&
    labels.retryLabel !== undefined
      ? {
          message: labels.loadFailedList,
          retryLabel: labels.retryLabel,
          onRetry,
        }
      : null;

  /*
   * #2576: the default list in two groups, "Pinned" over "All". A pinned note
   * is drawn in the first group only. The counts take in every match, the
   * rows past the 15th included: a heading names its group, not the slice of
   * it drawn here. With nothing pinned there is one group.
   */
  const pinnedRows = defaultNotes.filter((n) => n.isPinned);
  const restRows = defaultNotes.filter((n) => !n.isPinned);
  const pinnedCount =
    pinnedRows.length + otherNotes.filter((n) => n.isPinned).length;
  const restCount =
    restRows.length + otherNotes.filter((n) => !n.isPinned).length;
  // #2927: both groups fold like a tag group, in the tag groups' saved set.
  // The counts above stay drawn while folded; a search leaves the fold alone.
  const pinnedCollapsed = collapsedGroups.has(PINNED_LIST_GROUP_KEY);
  const restCollapsed = collapsedGroups.has(ALL_LIST_GROUP_KEY);

  /*
   * #2577: the order chips need BOTH directions' copy, and the host hands only
   * the current one (`directionLabel`), so the other is read here. The mapping
   * is useNoteListState's: for the date modes the comparator's "asc" reads as
   * newest-first. The host's label still wins for the active chip, so the
   * button can never say something the host did not.
   */
  const isTitleSort = sortMode === "title";
  const sortDirections = (["asc", "desc"] as const).map((id) => ({
    id,
    label:
      id === sortDirection
        ? directionLabel
        : t(
            isTitleSort
              ? id === "asc"
                ? "materials.sidebar.ascending"
                : "materials.sidebar.descending"
              : id === "asc"
                ? "materials.sidebar.newest"
                : "materials.sidebar.oldest",
          ),
  }));

  const searchField = (
    <div
      className={cn(
        "flex h-8 items-center gap-2 rounded-lumen-md border border-lumen-border bg-lumen-surface-sunken px-2.5",
        CARD_BTN_TAP,
      )}
    >
      <Search
        size={13}
        aria-hidden
        className="shrink-0 text-lumen-text-tertiary"
      />
      <input
        value={searchQuery}
        onChange={(e) => handleSearchChange(e.target.value)}
        placeholder={labels.searchPlaceholder}
        aria-label={labels.searchPlaceholder}
        className={cn(
          "min-w-0 flex-1 bg-transparent text-[12.5px] max-md:text-sm text-lumen-text placeholder:text-lumen-text-tertiary focus:outline-none",
          FRAMED_FIELD_NARROW,
        )}
      />
    </div>
  );

  return (
    <div ref={bandRootRef} className="flex flex-col gap-2">
      {/* Search + sort (#283; one button + chip panel since #2577). The search
          box rides in the controls' slot so narrow can put the sort button to
          its right. Folder-create is gone — organization is tags now.

          #2926: without the narrow drawer's pinned bar, create is a "+" on the
          search box's own line. It used to be a pill at the main column's top
          right (#302), apart from the list it adds to. The square takes the
          field's height at both of its sizes: a media query's rem is the
          browser's default font size, not the app's font step, so with that
          default raised a window past 768px still draws this wide sidebar at
          the phone's heights. Filled, so it reads as the list's one primary
          action. */}
      <SidebarListControls
        search={
          pinnedCreate ? (
            searchField
          ) : (
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">{searchField}</div>
              <button
                type="button"
                onClick={onCreateNote}
                aria-label={labels.addAria}
                title={labels.addAria}
                className={cn(
                  "inline-flex size-8 shrink-0 items-center justify-center rounded-lumen-md bg-lumen-accent text-lumen-on-accent transition-opacity hover:opacity-90",
                  ICON_TAP_NARROW,
                  FOCUS_RING_ON_ACCENT,
                )}
              >
                <Plus size={14} aria-hidden />
              </button>
            </div>
          )
        }
        modes={sortModes}
        activeModeId={sortMode}
        onModeChange={onSortModeChange}
        sortLabel={labels.sort}
        modeGroupLabel={t("materials.sidebar.sortBy")}
        directionGroupLabel={t("materials.sidebar.sortOrder")}
        directions={sortDirections}
        direction={sortDirection}
        onDirectionChange={(next) => {
          if (next !== sortDirection) onToggleDirection();
        }}
        formatSummary={(mode, order) =>
          t("materials.sidebar.sortSummary", { mode, order })
        }
      />

      {/* Tag filter (#369, multi-select since #1288). Since #2059 a button
          that opens the tag panel in place, where it used to be a chip row
          drawn at all times; each option is still a heading to show. The
          panel's heading and clear text are static copy, read here like the
          sort panel's (#2577). On narrow the chips are back as an always-on
          row (#2578), so a thumb filters without opening anything first.
          `othersPresentation` is the host's one wide / narrow switch this
          list receives, so it picks the layout too rather than a second prop
          that could disagree with it. */}
      {showTagFilter && (
        <div>
          <NoteTagFilterPanel
            layout={othersPresentation === "inline" ? "row" : "panel"}
            options={tagFilterOptions}
            value={tagFilters}
            onToggle={handleToggleTagFilter}
            onClear={onClearTagFilters}
            onOptionContextMenu={optionContextMenu}
            labels={{
              button: labels.tagFilter,
              buttonSelected: labels.tagFilterSelected,
              panel: labels.tagFilterPanel,
              clear: labels.clearTagFilter,
              heading: t("materials.notes.tagFilterHeading"),
              clearText: t("materials.notes.tagFilterClearShort"),
              all: t("materials.notes.tagFilterAll"),
            }}
          />
        </div>
      )}

      {searchFailed && (
        // #1972: a failed body search used to look exactly like "no body
        // matched". Warning, not danger: the list below is still right about
        // titles. `status`, because it follows typing, and an alert per
        // debounced keystroke would talk over the user.
        <NoticePanel
          message={labels.bodySearchFailed}
          tone="warning"
          role="status"
          icon={null}
        />
      )}

      {error &&
        !isLoading &&
        (retryCard ? (
          // #2582: the shared failed-load card, so the list can be read again
          // without leaving the tab. Hidden while a retry is loading, where
          // the skeleton below is the answer.
          <LoadErrorCard
            message={retryCard.message}
            retryLabel={retryCard.retryLabel}
            onRetry={retryCard.onRetry}
          />
        ) : (
          // No glyph: this band sits in a dense sidebar column where the
          // extra 16px pushes the first tag heading off the fold.
          <NoticePanel message={error} tone="danger" icon={null} />
        ))}

      {/*
       * The list. While the body half of a search is still in flight the
       * rows below are the title matches — right as far as they go, and one
       * query behind. They are dimmed rather than replaced, and `aria-busy`
       * says the same thing to anything not looking at the dimming. Never
       * `aria-busy` on its own (#1804): a state nobody can see is not one.
       */}
      <div
        // A real box, not `display: contents`: opacity needs one to apply to.
        // The margins keep a focused row clear of the stuck bands
        // (useStuckBandHeights). The top one is for the rows only: a heading
        // is the band itself. It names the `li` too, a Tab stop of its own
        // where a row can be dragged.
        className={cn(
          "[&_*]:scroll-mb-[var(--note-list-bottom-band,0px)] [&_li,&_li_*]:scroll-mt-[var(--note-list-top-band,0px)]",
          searchBusy && BUSY_STALE,
        )}
        aria-busy={searchBusy || undefined}
      >
        {isLoading ? (
          /*
           * #2582: the prototype's two-bar rows, a title and its excerpt, in
           * place of the list. Before this the list column was not drawn at
           * all while loading, and an empty `notes` here would otherwise read
           * as "no notes yet" with a create button. The same goes for a failed
           * first read: the card above says nothing was read, so the empty
           * state is left out rather than claim the vault is empty.
           */
          <SkeletonList
            rows={10}
            rowHeight={12}
            gap={8}
            widths={LOADING_ROW_WIDTHS}
            label={labels.loadingLabel}
            className="px-1 py-2"
          />
        ) : retryCard && !hasNotes ? null : searchEmpty ? (
          /*
           * #1470: a query nobody's notes match is not an empty vault. This used
           * to fall through to the branch below, so the list answered a typo
           * with "No notes yet" and an accent CREATE button — an offer to make a
           * note out of the search term while the term was still in the box, and
           * the wrong statement about a vault that is full. No CTA of its own:
           * the answer to "nothing matched" is another word, and the list's
           * own create button is still there for anyone who did mean to create.
           */
          <EmptyState
            icon={<Search aria-hidden />}
            message={labels.searchEmpty}
          />
        ) : !hasNotes ? (
          <EmptyState
            icon={<FileText aria-hidden />}
            message={labels.empty}
            cta={{
              label: labels.addCta,
              ariaLabel: labels.addAria,
              onClick: onCreateNote,
            }}
          />
        ) : othersInline ? (
          /* #2061, narrow: "Other items" replaces the list inside the drawer,
             with a back button to return to it. */
          <OtherNotesList
            id={othersId}
            variant="inline"
            title={othersTitle}
            dismissLabel={labels.backToList}
            onDismiss={dismissOthers}
          >
            {othersRows}
          </OtherNotesList>
        ) : listMode === "flat" ? (
          /* #2061 — the default list: pinned → current sort, 15 rows, in the
             two #2576 groups. Its own DndContext since #2579, for the drop
             onto the tag cards (over the main area since #2882). */
          <DndContext
            sensors={dnd.sensors}
            collisionDetection={pointerWithin}
            autoScroll={{ canScroll: tagCardsAutoScroll }}
            onDragStart={dnd.handleDragStart}
            onDragOver={dnd.handleDragOver}
            onDragEnd={dnd.handleDragEnd}
            onDragCancel={dnd.handleDragCancel}
          >
            {/* #2882: the cards go to the main area, through a portal from
                inside this DndContext so their droppables stay in it. They
                stay up past the drop while the note lands in its card. */}
            {tagDropHost && tagDropNoteId !== null && (
              <TagDropTargets
                host={tagDropHost}
                noteId={tagDropNoteId}
                overTagId={dnd.overTagId}
                landing={dnd.landing}
                labels={{
                  title: t("materials.notes.tagDropTitle"),
                  lead: t("materials.notes.tagDropLead", {
                    title: tagDropNoteTitle || t("materials.notes.untitled"),
                  }),
                  release: t("materials.notes.tagDropRelease"),
                  added: (tag) => t("materials.notes.tagDropAdded", { tag }),
                  cardRelease: t("materials.notes.tagDropCardRelease"),
                  carried: t("materials.notes.tagDropCarried"),
                  landed: t("materials.notes.tagDropLanded"),
                  noTags: t("materials.notes.tagDropNoTags"),
                }}
              />
            )}
            <div className="flex flex-col gap-1">
              {freshNote && (
                // #2581: a group of its own with no heading — the row's badge
                // already says what it is.
                <section
                  aria-label={labels.newHeading}
                  data-testid="note-list-fresh-group"
                  className="flex flex-col gap-1"
                >
                  <ul className="flex flex-col gap-0.5">
                    {flatRow(freshNote, onSelectNote)}
                  </ul>
                </section>
              )}
              {pinnedCount > 0 && (
                <section
                  aria-label={labels.pinnedHeading}
                  className={cn(
                    "flex flex-col gap-1",
                    freshNote !== undefined &&
                      "mt-3 border-t border-lumen-border pt-3",
                  )}
                >
                  <ListGroupHeading
                    icon={
                      <Pin
                        size={15}
                        aria-hidden
                        className="shrink-0 text-lumen-accent"
                      />
                    }
                    label={labels.pinnedHeading}
                    count={pinnedCount}
                    collapsed={pinnedCollapsed}
                    onToggle={() => onToggleGroup(PINNED_LIST_GROUP_KEY)}
                    collapseLabel={labels.collapseGroup}
                    expandLabel={labels.expandGroup}
                  />
                  {!pinnedCollapsed && (
                    <ul className="flex flex-col gap-0.5">
                      {pinnedRows.map((node) => flatRow(node, onSelectNote))}
                    </ul>
                  )}
                </section>
              )}
              {restCount > 0 && (
                <section
                  aria-label={labels.allHeading}
                  className={cn(
                    "flex flex-col gap-1",
                    // The rule and the 0.75rem between the two groups.
                    (pinnedCount > 0 || freshNote !== undefined) &&
                      "mt-3 border-t border-lumen-border pt-3",
                  )}
                >
                  <ListGroupHeading
                    icon={
                      <FileText
                        size={15}
                        aria-hidden
                        className="shrink-0 text-lumen-text-secondary"
                      />
                    }
                    label={labels.allHeading}
                    count={restCount}
                    collapsed={restCollapsed}
                    onToggle={() => onToggleGroup(ALL_LIST_GROUP_KEY)}
                    collapseLabel={labels.collapseGroup}
                    expandLabel={labels.expandGroup}
                  />
                  {!restCollapsed && (
                    <ul className="flex flex-col gap-0.5">
                      {restRows.map((node) => flatRow(node, onSelectNote))}
                    </ul>
                  )}
                </section>
              )}
              {otherNotes.length > 0 && (
                <button
                  ref={setOthersTrigger}
                  type="button"
                  onClick={() => setOthersOpen((v) => !v)}
                  aria-expanded={othersShown}
                  aria-controls={othersId}
                  className={cn(
                    "flex h-8 w-full items-center justify-between gap-2 rounded-lumen-md px-2 text-left text-xs text-lumen-text-secondary hover:bg-lumen-hover max-md:min-h-11",
                    othersShown && "bg-lumen-hover text-lumen-text",
                    FOCUS_RING,
                  )}
                >
                  <span className="min-w-0 truncate">{othersTitle}</span>
                  {/* Points where the list will appear: left of the sidebar on
                    wide, onward inside the drawer on narrow. */}
                  {othersPresentation === "flyout" ? (
                    <ChevronLeft size={14} aria-hidden className="shrink-0" />
                  ) : (
                    <ChevronRight size={14} aria-hidden className="shrink-0" />
                  )}
                </button>
              )}
            </div>
            {/* #2882: over a card the drop is the landing's to draw, so the
                ghost does not fly back to the row first. Decided while the
                card is under the pointer: @dnd-kit reads the setting a render
                late, at the drop. Pointer-transparent, so the wheel under
                the held row scrolls the cards rather than this list. */}
            <DragOverlay
              className="pointer-events-none"
              dropAnimation={dnd.overTagId !== null ? null : undefined}
            >
              {dnd.activeNote ? (
                // #2579: the held row tilts a little, as the prototype draws
                // it; the ghost itself already carries the shadow.
                <div className="rotate-[-0.8deg]">
                  <TreeDragGhost title={dnd.activeNote.title} />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        ) : (
          <DndContext
            sensors={dnd.sensors}
            collisionDetection={pointerWithin}
            onDragStart={dnd.handleDragStart}
            onDragOver={dnd.handleDragOver}
            onDragEnd={dnd.handleDragEnd}
            onDragCancel={dnd.handleDragCancel}
          >
            {/* The tag-grouped list — only with a tag selected since #2061, so
                every group here is one the user asked to see and is drawn
                whole (#1288's per-group cap went with the unfiltered state it
                was for). */}
            <ul className="flex flex-col gap-1.5">
              {visibleGroups.map((group) => {
                const key = groupKey(group);
                const collapsed = collapsedGroups.has(key);
                return (
                  <li key={key} className="flex flex-col gap-px">
                    <DesktopTagHeading
                      group={group}
                      collapsed={collapsed}
                      onToggle={onToggleGroup}
                      onContextMenu={onTagContextMenu}
                      onLongPress={onTagLongPress}
                      collapseLabel={labels.collapseGroup}
                      expandLabel={labels.expandGroup}
                    />
                    {!collapsed && (
                      <ul className="flex flex-col gap-0.5">
                        {group.notes.map((node) => (
                          <DesktopNoteRow
                            key={`${key}-${node.id}`}
                            node={node}
                            dragId={noteDraggableId(key, node.id)}
                            selected={selectedNoteId === node.id}
                            onSelect={onSelectNote}
                            onDelete={onDeleteNote}
                            onContextMenu={onNoteContextMenu}
                            onEdit={onEditNote}
                            editLabel={labels.rowActions}
                            deleteLabel={labels.deleteNote}
                            dragHintLabel={labels.assignTagHint}
                            {...detailProps(node)}
                          />
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
            <DragOverlay>
              {dnd.activeNote ? (
                <TreeDragGhost title={dnd.activeNote.title} />
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      {/* #2061, wide: "Other items" opens on the sidebar's left edge, over the
          main area. Anchored to the sidebar the trigger sits in. */}
      {othersShown && othersPresentation === "flyout" && (
        <OtherNotesFlyout
          id={othersId}
          title={othersTitle}
          dismissLabel={labels.closeOtherItems}
          anchor={othersTrigger?.closest("aside") ?? null}
          ignoreOutside={othersTrigger}
          onDismiss={dismissOthers}
          onOutsidePress={closeOthersQuietly}
        >
          {othersRows}
        </OtherNotesFlyout>
      )}

      {pinnedCreate ? (
        // One sticky box for both: the templates row and the create bar used
        // to pin separately to the same edge, and the row's higher z-index
        // painted over the button (#2940). `-mx-3` runs the box across the
        // well's side padding. The well has no bottom padding, so the stuck box
        // already meets its bottom edge (#2966); `-mb-3` covers the portal
        // target's 12px at the end of the list, where the box stops sticking
        // and would otherwise sit that far above the edge. The opaque fill
        // keeps the rows from showing through as they scroll under it.
        <div
          data-stuck-band="bottom"
          className="sticky bottom-0 z-10 -mx-3 -mb-3 bg-lumen-bg-subsidebar"
        >
          {templatesSlot && <div className="px-3">{templatesSlot}</div>}
          <div className="border-t border-lumen-border p-3">
            <Button
              size="lg"
              className="w-full"
              leadingIcon={<Plus aria-hidden className="size-4" />}
              onClick={onCreateNote}
            >
              {labels.addAria}
            </Button>
          </div>
        </div>
      ) : (
        templatesSlot
      )}

      {/*
       * The Notes-local tag edit entry (#310) was removed in #409: the tag
       * master now lives in the app shell's left sidebar (above ⌘K), reachable
       * from every section including this one. Two doors to the same panel is
       * one too many, and the panel's scope outgrew this sidebar anyway — it
       * lists items of every kind (todos / events / notes / dailies), so
       * presenting it as a Notes feature misdescribed it.
       */}
    </div>
  );
}

/**
 * Publishes the heights of the list's two stuck bands as CSS variables on the
 * root, for the list box's scroll margins (#3176).
 *
 * The browser scrolls a focused row into the scroller's box, and a row under
 * a sticky band is already inside that box, so Tab left the row where nobody
 * could see it. The bands' heights are not constants: the templates row folds
 * open, and both follow the font-size setting.
 *
 * The scroll margin goes on the rows rather than a scroll padding on the
 * scroller: that box belongs to every section's detail panel, and a padding
 * there would also move the list when a button inside the band is focused.
 */
function useStuckBandHeights(): (el: HTMLDivElement | null) => void {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bandsRef = useRef<(HTMLElement | null)[]>([]);
  const observerRef = useRef<ResizeObserver | null>(null);

  // No dependency list: the bands come and go with the slot, the width and the
  // list mode. An unchanged pair returns before anything is measured.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const bottom =
      Array.from(root.children).find(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && el.dataset.stuckBand === "bottom",
      ) ?? null;
    const top = root.querySelector<HTMLElement>('[data-stuck-band="top"]');
    const [prevTop, prevBottom] = bandsRef.current;
    if (prevTop === top && prevBottom === bottom) return;
    bandsRef.current = [top, bottom];

    const publish = () => {
      root.style.setProperty(
        "--note-list-top-band",
        `${top?.offsetHeight ?? 0}px`,
      );
      root.style.setProperty(
        "--note-list-bottom-band",
        `${bottom?.offsetHeight ?? 0}px`,
      );
    };
    publish();
    observerRef.current?.disconnect();
    observerRef.current =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(publish);
    if (top) observerRef.current?.observe(top);
    if (bottom) observerRef.current?.observe(bottom);
  });

  return useCallback((el: HTMLDivElement | null) => {
    rootRef.current = el;
    if (el) return;
    // Forgotten with the root, so a remount (StrictMode runs one) measures and
    // observes again instead of taking the old pair for the current one.
    observerRef.current?.disconnect();
    observerRef.current = null;
    bandsRef.current = [];
  }, []);
}

/**
 * A group heading of the default list (#2576). Sticky, so the group a row
 * belongs to stays named while the list scrolls under it. Since #2927 it is
 * the tag headings' toggle, without their colour, drop target or hold menu.
 */
function ListGroupHeading({
  icon,
  label,
  count,
  collapsed,
  onToggle,
  collapseLabel,
  expandLabel,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  collapseLabel: string;
  expandLabel: string;
}) {
  return (
    // The toggle has no fill of its own, so the opaque one is here. `-mx-3`
    // runs it across the well's side padding, as the create box below does
    // (#2966), so rows do not show beside the heading while it is stuck.
    <div
      data-stuck-band="top"
      className="sticky top-0 z-[1] -mx-3 shrink-0 bg-lumen-bg-subsidebar px-3"
    >
      <GroupHeadingToggle
        icon={icon}
        name={label}
        count={count}
        collapsed={collapsed}
        onToggle={onToggle}
        collapseLabel={collapseLabel}
        expandLabel={expandLabel}
      />
    </div>
  );
}
