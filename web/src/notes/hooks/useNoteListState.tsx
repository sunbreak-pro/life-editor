import { useCallback, useMemo, useState } from "react";
import {
  useNotesUnifiedContext,
  useWikiTagsUnifiedContext,
  useTranslation,
  buildTagGroups,
  tagGroupKey as groupKey,
  filterTagGroups,
  filterNotesBySearch,
  isNoteKeptOffline,
  sortNotesForList,
  buildDefaultNoteList,
  DEFAULT_NOTE_LIST_LIMIT,
  useFrozenNoteSortKey,
  TagHeadingIcon,
} from "@life-editor/shared";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";

/*
 * List half of the Notes host (extracted from NotesView.tsx — hooks split,
 * zero behavior change). Owns the persisted collapse state for tag-group
 * headings and the derived side-list pipeline both breakpoints render from,
 * plus the sort/filter control plumbing (mode picker entries, direction label,
 * tag-filter options).
 *
 * TWO LISTS since #2061. With no tag selected the sidebar draws the DEFAULT
 * list — search → pinned-first sort → the first 15, the rest behind "Other
 * items" (buildDefaultNoteList). Selecting a tag in the filter switches it to
 * the tag-grouped list (search → tag groups → sort → tag filter), which used
 * to be the default; clearing the filter switches back.
 */

// Collapse state for group headings — the tag groups and, since #2927, the
// default list's two groups (keys below). Persisted so a folded group stays
// folded across reloads. The group key (incl. the untagged sentinel) comes from
// shared — the #369 tag filter keys off the same identity.
// #718: renamed from the bare `note-tag-groups-collapsed`, which "reset
// settings" could not see (it sweeps the `life-editor` namespace by prefix).
// Values saved under the old name are carried over at startup by
// `migrateLegacyPreferenceKeys` — see shared/src/utils/.
const LS_TAG_GROUPS_COLLAPSED = "life-editor:note-tag-groups-collapsed";

/*
 * #2927: the default list's "Pinned" and "All" headings fold too, and their
 * keys go into the same saved set as the tag groups' rather than a storage key
 * of their own, which "reset settings" and the legacy-key migration would not
 * know about. Shaped like the untagged sentinel, which a `generateId`-shaped
 * tag id cannot match. The literals are what saved state holds, so renaming
 * one silently unfolds that heading for anyone who folded it.
 */
export const PINNED_LIST_GROUP_KEY = "__pinned__";
export const ALL_LIST_GROUP_KEY = "__all__";

/*
 * #1288's per-group row cap (`GROUP_ROW_CAP` / `rowCap`, and #1842's "show
 * fewer") is gone with #2061. It only ever applied while NO tag was selected,
 * and that state now draws the flat default list instead of tag groups — so the
 * cap had no list left to cap. The default list's own limit is the 15-row one
 * (DEFAULT_NOTE_LIST_LIMIT).
 */

function loadCollapsedGroups(): Set<string> {
  try {
    const saved = localStorage.getItem(LS_TAG_GROUPS_COLLAPSED);
    if (saved) return new Set(JSON.parse(saved) as string[]);
  } catch {
    // ignore malformed / unavailable storage
  }
  return new Set();
}

function saveCollapsedGroups(keys: Set<string>): void {
  try {
    localStorage.setItem(LS_TAG_GROUPS_COLLAPSED, JSON.stringify([...keys]));
  } catch {
    // ignore storage write failures (private mode / quota)
  }
}

export function useNoteListState() {
  const notes = useNotesUnifiedContext();
  const { allTags, getTagsForItem } = useWikiTagsUnifiedContext();
  const { t } = useTranslation();

  const [collapsedGroups, setCollapsedGroups] =
    useState<Set<string>>(loadCollapsedGroups);

  const toggleGroup = useCallback((key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      saveCollapsedGroups(next);
      return next;
    });
  }, []);

  /*
   * #2334: offline the list holds what can actually be opened: pinned notes,
   * whose bodies are stored on the device, and notes created offline (#2337).
   * Everything downstream reads this, so every list and count agrees. The
   * Provider keeps the whole list, and a reconnect brings the rest back.
   */
  const offline = !useOnlineStatus();
  const listNotes = useMemo(
    () => (offline ? notes.notes.filter(isNoteKeptOffline) : notes.notes),
    [offline, notes.notes],
  );

  /*
   * The search filter, applied before grouping so a query narrows every tag
   * heading at once.
   *
   * It used to be title-only, written out here, and the comment explaining
   * that was the bug (#1837): the list is body-free, so a word from a note's
   * body matched nothing and the panel answered "No notes match that search"
   * about a note that was open on the same screen. `bodyMatchIds` is the
   * server's answer to the same query, and the shared predicate ORs the two
   * so the title layer keeps answering instantly while the body layer catches
   * up.
   */
  const searchedNotes = useMemo(
    () =>
      filterNotesBySearch(listNotes, notes.searchQuery, notes.bodyMatchIds),
    [listNotes, notes.searchQuery, notes.bodyMatchIds],
  );

  // Flat assignment pool for the notes in view. getTagsForItem reads the
  // Provider's bulk cache synchronously (no N+1); buildTagGroups drops
  // deleted assignments / deleted-tag assignments itself.
  const assignments = useMemo(
    () => searchedNotes.flatMap((n) => getTagsForItem(n.id)),
    [searchedNotes, getTagsForItem],
  );

  const groups = useMemo(
    () =>
      buildTagGroups({
        notes: searchedNotes,
        tags: allTags,
        assignments,
        untaggedLabel: t("materials.notes.untagged"),
      }),
    [searchedNotes, allTags, assignments, t],
  );

  const setSearchQuery = notes.setSearchQuery;
  const searchActive = notes.searchQuery.trim() !== "";

  /*
   * The VAULT's emptiness, not the result set's (#1470) — this is what picks
   * between "No notes yet" (+ its create button) and the nothing-matched copy,
   * and no query should be able to make the app claim the vault is empty.
   */
  const hasNotes = listNotes.some((n) => !n.isDeleted);

  /*
   * #1470 — the query is on and NOTHING came back. Worth its own name because
   * "no groups" has two very different causes: an empty vault (nothing to show
   * yet) and a query nobody's notes match (plenty to show, just not for this
   * word). Reading the second as the first is the whole bug — the side list
   * answered a search with "No notes yet" and an accent create button, so the
   * one screen that had to say "try another word" instead offered to make a
   * note the user never asked for.
   */
  const searchEmpty =
    searchActive && hasNotes && groups.length === 0 && !notes.isSearching;

  // #283 sort controls (desktop sidebar). Mode ids map 1:1 to NoteSortMode.
  // The date labels live in materials.sidebar (shared with the Daily picker
  // since #369); "title" stays under materials.notes — a daily has no title.
  const sortModes = useMemo(
    () => [
      { id: "updatedAt", label: t("materials.sidebar.sortUpdated") },
      { id: "createdAt", label: t("materials.sidebar.sortCreated") },
      { id: "title", label: t("materials.notes.sortTitle") },
    ],
    [t],
  );

  // The note being edited holds the slot it had when it was selected (#366) —
  // otherwise each debounced save bumps updatedAt and yanks the row to the top
  // of its group mid-sentence under the default newest-first order.
  const frozenSortKey = useFrozenNoteSortKey(
    notes.selectedNote?.id ?? null,
    notes.notes,
  );

  // buildTagGroups re-sorts each group internally (pinned-first then title), so
  // the user's chosen sort is applied AFTER grouping — within each tag group,
  // preserving pinned-first. Group ORDER (by tag name) is left unchanged.
  const sortedGroups = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        notes: sortNotesForList(
          group.notes,
          notes.sortMode,
          notes.sortDirection,
          frozenSortKey,
        ),
      })),
    [groups, notes.sortMode, notes.sortDirection, frozenSortKey],
  );

  // Direction label must describe the REAL rendered order. For the date modes
  // the comparator's "asc" reads as newest-first (compareNotes quirk), so date
  // modes use newest/oldest; title uses ascending/descending.
  const isTitleSort = notes.sortMode === "title";
  const directionLabel = isTitleSort
    ? notes.sortDirection === "asc"
      ? t("materials.sidebar.ascending")
      : t("materials.sidebar.descending")
    : notes.sortDirection === "asc"
      ? t("materials.sidebar.newest")
      : t("materials.sidebar.oldest");

  /*
   * #369 tag filter, widened to MULTI-select in #1288. The grouped list already
   * shows every tag, but with a dozen tags you scroll past all of them to reach
   * one — collapsing the rest by hand is the only narrowing that existed. A
   * chip means "show this heading", which is the whole filter semantics under a
   * many-to-many tag model: "show notes carrying tag X" IS "show group X". Two
   * chips therefore show two headings (OR) — see filterTagGroups for why the
   * intersection is not the useful reading here.
   *
   * Deliberately NOT persisted (matching the Daily filter query, #283): a
   * filter that survives a reload hides notes with no visible cause.
   */
  const [tagFilters, setTagFilters] = useState<readonly string[]>([]);

  const toggleTagFilter = useCallback(
    (key: string) => {
      /*
       * #1470: with nothing matching the query the chips describe the VAULT
       * rather than the result set (see tagFilterOptions), so pressing one can
       * only mean "narrow by this tag instead of that word" — the mirror of
       * handleSearchChange dropping the chips when you type. Without it the
       * row restored below would be a control that does nothing.
       */
      if (searchEmpty) setSearchQuery("");
      setTagFilters((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
      );
    },
    [searchEmpty, setSearchQuery],
  );

  const clearTagFilters = useCallback(() => setTagFilters([]), []);

  /*
   * #1470: the chip row is the control you narrow WITH, so it cannot be derived
   * from the result set alone — a query matching nothing emptied `sortedGroups`,
   * which emptied the chips, which left the search box as the only way back
   * out. With no narrowed set left to describe there is still a vault to
   * describe, so the row falls back to every tag in it.
   *
   * Only in that state: while the query DOES match, chips that narrow to the
   * matches are the more useful row, and search + chip still combine.
   */
  const vaultGroups = useMemo(() => {
    if (!searchEmpty) return [];
    return buildTagGroups({
      notes: listNotes,
      tags: allTags,
      assignments: listNotes.flatMap((n) => getTagsForItem(n.id)),
      untaggedLabel: t("materials.notes.untagged"),
    });
  }, [searchEmpty, listNotes, allTags, getTagsForItem, t]);

  const optionGroups = searchEmpty ? vaultGroups : sortedGroups;

  const tagFilterOptions = useMemo(
    () =>
      optionGroups.map((group) => ({
        id: groupKey(group),
        label: group.tagName,
        count: group.notes.length,
        /*
         * #1365: the tag's OWN icon, resolved through <TagHeadingIcon> — the
         * single read path #1291 made for `wiki_tags.icon` (it calls
         * resolveTagIcon and falls back to the generic Tag glyph), tinted with
         * the tag colour.
         *
         * This slot used to hold a hand-rolled colour dot, which is why the
         * icon a user picks in the tag editor reached the group headings, the
         * master list and the detail's picker but stopped at these chips: the
         * dot never read `icon` at all. Drawing tags by hand anywhere is what
         * makes "everywhere" untrue, so the bespoke dot goes rather than
         * gaining an icon branch of its own.
         *
         * 12px is the chip glyph size TagPill settled on for `size="sm"` —
         * a step under the label so it reads as part of the name.
         */
        icon: (
          <TagHeadingIcon
            icon={group.tagIcon}
            color={group.tagColor}
            size={12}
          />
        ),
      })),
    [optionGroups],
  );

  // filterTagGroups falls back to the full list when every selection goes stale
  // — see its doc for why (a stale chip is unclickable, so it must not strand).
  const visibleGroups = useMemo(
    () => filterTagGroups(sortedGroups, tagFilters),
    [sortedGroups, tagFilters],
  );

  /*
   * #2061 — which list the sidebar draws. Tag groups only while a tag is
   * selected; otherwise the flat default list. The tag-grouped list used to be
   * the default, and #1288 had to cap every group to keep it scannable — the
   * default is now the list people open most, and the groups are what the tag
   * filter is for.
   */
  const listMode: "flat" | "grouped" =
    tagFilters.length > 0 ? "grouped" : "flat";

  /*
   * The default list (#2061): pinned first, then the current sort, 15 rows,
   * the rest offered as "Other items". Off the SAME searched notes as the
   * groups, so a query narrows both lists alike — and while a query is on the
   * cap is lifted: what a search matched is the answer, and hiding part of it
   * behind a second click would answer a narrower question than the one asked.
   */
  const defaultList = useMemo(
    () =>
      buildDefaultNoteList({
        notes: searchedNotes,
        sortMode: notes.sortMode,
        sortDirection: notes.sortDirection,
        frozen: frozenSortKey,
        limit: searchActive ? null : DEFAULT_NOTE_LIST_LIMIT,
      }),
    [
      searchedNotes,
      notes.sortMode,
      notes.sortDirection,
      frozenSortKey,
      searchActive,
    ],
  );

  // Only worth showing when there is more than one bucket to choose between.
  const showTagFilter = tagFilterOptions.length > 1;

  /*
   * Typing in the search box drops the tag filter. The two are alternative ways
   * to narrow the same list, and leaving both on makes the filter come back by
   * itself: a query that empties the soloed group removes its heading
   * (buildTagGroups drops empty ones), soloTagGroup falls back to everything —
   * and then clearing the query re-collapses the list to a tag the user never
   * re-selected. Resetting here keeps that visible (the chip un-presses as you
   * type) instead of leaving dead state behind. Cleared on the CHANGE, not in
   * an effect watching the derived groups (web lint bans setState in effects).
   */
  const handleSearchChange = useCallback(
    (value: string) => {
      setSearchQuery(value);
      setTagFilters([]);
    },
    [setSearchQuery],
  );

  return {
    collapsedGroups,
    toggleGroup,
    sortModes,
    directionLabel,
    tagFilters,
    toggleTagFilter,
    clearTagFilters,
    tagFilterOptions,
    visibleGroups,
    listMode,
    defaultNotes: defaultList.shown,
    otherNotes: defaultList.others,
    showTagFilter,
    handleSearchChange,
    hasNotes,
    listNotes,
    offline,
    searchActive,
    searchEmpty,
    /*
     * The body half of the query has not answered yet (#1837). The rows below
     * are the title matches, which are right as far as they go — so the list
     * is dimmed rather than replaced, and "nothing matched" is withheld until
     * the server has actually said so.
     */
    searchBusy: notes.isSearching,
    /*
     * The body half FAILED for this query (#1972). The rows are the title
     * matches, and the list says so rather than letting "nothing matched"
     * stand for bodies that were never searched. `=== true` because a host
     * built before the flag existed simply has no such field.
     */
    searchFailed: notes.bodySearchFailed === true,
  };
}
