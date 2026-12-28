import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { Plus, Tag as TagIcon } from "lucide-react";
import {
  cn,
  ICON_TAP_NARROW,
  isImeComposing,
  ItemRoleBadge,
  pickDisplayAssignment,
  TagHeadingIcon,
  TagPill,
  TAP_TARGET,
  useToastOptional,
  useEscapeLayer,
  useTranslation,
  useWikiTagsUnifiedContext,
  type WikiTagUnified,
} from "@life-editor/shared";
import { useLongPress } from "../notes/useLongPress";

/*
 * TagPicker — reusable Tag UI for a single items_meta row (DU-F Step 6).
 *
 * Pattern: lives next to each row / inside the detail panel of the 4
 * roles (todo / event / note / daily). The legacy host context (e.g. the
 * host note context) is untouched — only the Tag layer talks to
 * WikiTagsUnifiedContext. itemId is `items_meta.id` for any role (id
 * 不変式 — see plan §採用アーキテクチャ).
 *
 * State strategy: assignments come from the Context's bulk-loaded
 * `getTagsForItem(itemId)` selector — one `wiki_tag_assignments` query
 * feeds every row, so a list of N rows no longer issues N fetches
 * (the former per-item `listTagsForItem` effect is gone). Mutations go
 * through the Context mutators, which keep the bulk cache in sync, so the
 * pills here update reactively.
 *
 * UI: pill list + Plus button. The picker dropdown shows existing tags
 * filtered by query + "Create new" affordance when the query has no
 * exact match.
 *
 * Kind cue (#412): with `itemRole`, the row's leading element is the shared
 * <ItemRoleBadge> — the SAME contract the tag editor's item list renders from
 * (shared components/items/itemRole), so the tag-side and item-side views of
 * the same assignment cannot drift into two visual languages. It REPLACES the
 * generic "Tags" caption rather than sitting next to it: the row's own
 * contents (colored pills + the "+ Tag" affordance) already say "tags"; what
 * the row could not say was WHICH KIND of thing it is tagging, which is what
 * matters once Phase 2 puts this same row on events / dailies / notes.
 * Callers that pass no `itemRole` keep the generic caption unchanged.
 *
 * Failures (#1667): a write that throws raises an error toast. Logging alone
 * left the picker looking as if nothing had been clicked.
 *
 * Right-click and long-press (#2007, #2395): `onTagContextMenu` and
 * `onTagLongPress` are opt-in. Only the note header passes them, one per width,
 * and it opens its tag edit panel from them. The Todo detail and the Schedule
 * sidebar pass nothing, so their chips keep the browser's own menu and their
 * markup is unchanged.
 */
interface TagPickerProps {
  itemId: string;
  /** Show a leading caption before the pills (detail-panel only). */
  showLabel?: boolean;
  /**
   * Raw `items_meta.role` of the item being tagged. When set (and showLabel),
   * the caption becomes the shared kind badge. Unknown values are safe — they
   * render the badge's neutral fallback.
   */
  itemRole?: string;
  size?: "sm" | "md";
  /**
   * `contextmenu` on an assigned tag's chip (#2007). Absent → no listener and
   * no wrapper, so the browser's own menu is left alone.
   */
  onTagContextMenu?: (tagId: string, event: ReactMouseEvent) => void;
  /**
   * A hold on an assigned tag's chip (#2395), the touch stand-in for the
   * right-click. Hands over the chip's frame, which is what the panel hangs
   * under and gives the focus back to.
   */
  onTagLongPress?: (tagId: string, chip: HTMLElement) => void;
  /**
   * Below the breakpoint, keep the chips on one line that scrolls sideways
   * instead of wrapping (#2291: two tags made the note's sticky header 157px,
   * 19% of a phone screen). The "+ Tag" button and its picker stay outside
   * the scrolling strip, so the picker is not clipped by it. Desktop wraps as
   * before.
   */
  singleRow?: boolean;
  /**
   * The add button's words, always shown and its spoken name too (#2401: the
   * todo detail's 「＋ タグを付ける」). Absent, the button keeps its own: the
   * short word while nothing is assigned, the plus alone after that.
   */
  addLabel?: string;
  /**
   * Stage instead of write (#2447). Given, the chips are these tag ids and a
   * pick or a removal only reports the next list; the host writes it from its
   * own save press, so a cancelled edit throws the tag changes away with the
   * rest. Creating a new tag still creates it, because the tag itself is not
   * part of the item's draft — only putting it on the item is.
   */
  staged?: {
    tagIds: readonly string[];
    onChange: (tagIds: string[]) => void;
    /**
     * With `colorChoice` (#3013): the tag the draft says colours the item, and
     * where a press on a chip reports. Absent, a press writes on the spot.
     */
    colorTagId?: string | null;
    onColorChange?: (tagId: string) => void;
  };
  /**
   * #3013: the chips also choose which tag colours the item on the calendar.
   * Two tags or more, each chip is a radio in one group; one tag, its chip
   * shows the colour square instead of the glyph; none, nothing about colour.
   * Only the event and todo editors pass it, so the note heading and the other
   * hosts keep their chips as they were.
   */
  colorChoice?: boolean;
}

/**
 * The frame around a chip whose host asked for its right-click or its hold. A
 * wrapper rather than a TagPill prop: the chip is shared across hosts, and only
 * one wants these. A component because the hold is a hook per chip.
 *
 * `tabIndex={-1}` because the focus comes back here when the panel closes
 * (#2395), and the chip has nothing else to hold it but its remove button, where
 * the next Enter would take the tag off. It stays out of the Tab order: a
 * keyboard reaches the panel from that button with the menu key, whose
 * `contextmenu` bubbles up to this frame.
 */
function ChipFrame({
  tagId,
  onTagContextMenu,
  onTagLongPress,
  children,
}: {
  tagId: string;
  onTagContextMenu?: (tagId: string, event: ReactMouseEvent) => void;
  onTagLongPress?: (tagId: string, chip: HTMLElement) => void;
  children: ReactNode;
}) {
  const frameRef = useRef<HTMLSpanElement | null>(null);
  const handleHold = useCallback(
    (id: string) => {
      if (frameRef.current) onTagLongPress?.(id, frameRef.current);
    },
    [onTagLongPress],
  );
  const longPress = useLongPress(onTagLongPress ? handleHold : undefined, tagId);
  return (
    <span
      ref={frameRef}
      tabIndex={-1}
      className={cn(
        // The pill inside paints to the edge and would cover an inset ring.
        "focus-ring-outside inline-flex rounded-lumen-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent",
        // The whole chip is the hold's target, at the 44px touch floor, and the
        // hold must not select the label or raise iOS's callout (as #2032 found
        // on the sidebar rows).
        longPress &&
          "items-center select-none [-webkit-touch-callout:none] max-md:min-h-11",
      )}
      data-tag-id={tagId}
      {...longPress}
      onContextMenu={
        onTagContextMenu
          ? (event) => onTagContextMenu(tagId, event)
          : // Android also fires `contextmenu` on the hold; iOS does not.
            (event) => event.preventDefault()
      }
    >
      {children}
    </span>
  );
}

/*
 * One colour write per item at a time, and only the newest choice waits
 * (#3013). The write is two statements (clear the old mark, set the new one),
 * and a held arrow key chooses faster than one lands: two overlapping writes
 * can interleave, the later one is then refused by the one-mark-per-item
 * constraint, and an earlier chip would stay chosen with nothing said.
 * Keyed by item rather than held in a ref: the constraint is per item, so two
 * pickers on one item share the line too. An item is in the map only while
 * one of its writes is under way.
 */
const waitingColorWrites = new Map<string, (() => Promise<void>) | null>();

function enqueueColorWrite(itemId: string, write: () => Promise<void>): void {
  const running = waitingColorWrites.has(itemId);
  waitingColorWrites.set(itemId, write);
  if (running) return;
  void (async () => {
    for (;;) {
      const next = waitingColorWrites.get(itemId);
      if (!next) break;
      waitingColorWrites.set(itemId, null);
      try {
        await next();
      } catch (err) {
        console.error("setDisplayColorTag failed", err);
      }
    }
    waitingColorWrites.delete(itemId);
  })();
}

export function TagPicker({
  itemId,
  showLabel = false,
  itemRole,
  size = "sm",
  onTagContextMenu,
  onTagLongPress,
  singleRow = false,
  addLabel,
  staged,
  colorChoice = false,
}: TagPickerProps) {
  const wiki = useWikiTagsUnifiedContext();
  const { t } = useTranslation();
  const toast = useToastOptional();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  // The "+ Tag" button, so the picker can hand the focus back to it (#1841).
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // Assignments for this row come from the Context's bulk cache (one
  // query for the whole list, bucketed by itemId). `loading` follows the
  // Context's initial bulk load.
  const liveAssignments = wiki.getTagsForItem(itemId);
  const loading = wiki.loading;
  // #2447: a staged list draws as the chips would once it is saved. The
  // assignment id is the tag id, which is unique per item all the same.
  const stagedIds = staged?.tagIds;
  const assignments = useMemo(
    () =>
      stagedIds
        ? stagedIds.map((tagId) => ({ id: tagId, tagId }))
        : liveAssignments,
    [stagedIds, liveAssignments],
  );

  // Close picker on click-outside (keeps the picker self-contained — no
  // global click listener registry).
  //
  // In the CAPTURE phase (#2448). <Modal>'s panel stops `mousedown` so a press
  // inside it does not reach the backdrop's close, and React dispatches portal
  // events from document.body — so in the Desktop event editor a bubble-phase
  // listener here never heard a press at all, and the menu stayed open.
  // Capture on `document` runs before the event gets to body. Fixed here
  // rather than in <Modal> (the way BottomSheet did for #470): there, every
  // popover that opens a Modal would start closing when the Modal is clicked.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setPickerOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick, true);
    return () => document.removeEventListener("mousedown", onDocClick, true);
  }, [pickerOpen]);

  /*
   * Escape closes the picker and stops there (#1952).
   *
   * The handler used to sit on the search field alone, so it had two holes.
   * With the focus on a candidate row Escape did nothing at all. Inside the
   * Schedule detail modal it never reached the field in the first place: the
   * modal listens on `document` in the capture phase and closed itself, picker
   * and all. Joining the dialog layer stack makes the topmost surface the only
   * one Escape reaches, wherever the focus is inside it, so the first press
   * closes the picker and the second closes the modal. Same fix as the tag icon
   * picker (#1342). The hook carries the IME guard, so the Escape that cancels
   * a conversion in the search field reaches neither surface.
   */
  const closePicker = useCallback(() => setPickerOpen(false), []);
  useEscapeLayer({ open: pickerOpen, onEscape: closePicker });

  /*
   * Hand the focus back when the picker closes (#1841).
   *
   * Escape used to leave `document.activeElement` on <body>, so the next Tab
   * restarted from the top of the page and the row the user was tagging was
   * gone from under them. Same cleanup the removed command palette ran
   * (#1874), and the same two guards:
   *
   *   - a focus that has already landed somewhere else is not ours to move.
   *     Clicking outside the picker to close it means the user is looking at
   *     whatever they clicked.
   *   - a detached trigger is skipped. Focusing one does nothing, in silence,
   *     and this picker is drawn inside menus that unmount with it.
   *
   * The palette's other half -- reading the opener during render, because
   * autoFocus may take it first -- is not needed here: the opener is this
   * component's own button and nothing else can claim it.
   */
  useEffect(() => {
    if (!pickerOpen) return;
    return () => {
      const now = document.activeElement;
      if (now && now !== document.body) return;
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
    };
  }, [pickerOpen]);

  const roleLabels = useMemo(
    () => ({
      task: t("itemRole.task"),
      event: t("itemRole.event"),
      note: t("itemRole.note"),
      daily: t("itemRole.daily"),
      unknown: t("itemRole.unknown"),
    }),
    [t],
  );

  const tagsById = useMemo(() => {
    const map = new Map<string, WikiTagUnified>();
    for (const t of wiki.allTags) map.set(t.id, t);
    return map;
  }, [wiki.allTags]);

  const assignedTagIds = useMemo(
    () => new Set(assignments.map((a) => a.tagId)),
    [assignments],
  );

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return wiki.allTags
      .filter((t) => !assignedTagIds.has(t.id))
      .filter((t) => (q ? t.name.toLowerCase().includes(q) : true))
      .slice(0, 8);
  }, [wiki.allTags, assignedTagIds, query]);

  const exactMatch = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return wiki.allTags.find((t) => t.name.toLowerCase() === q) ?? null;
  }, [wiki.allTags, query]);

  const handleAssign = async (tagId: string) => {
    if (staged) {
      if (!staged.tagIds.includes(tagId))
        staged.onChange([...staged.tagIds, tagId]);
      setQuery("");
      return;
    }
    try {
      // The Context mutator updates the bulk cache, so the pills here
      // re-render without a local copy.
      await wiki.assignTagToItem(itemId, tagId);
      setQuery("");
    } catch (err) {
      console.error("assignTagToItem failed", err);
      toast?.showToast("danger", t("materials.tags.assignFailed"));
    }
  };

  const handleUnassign = async (assignmentId: string) => {
    if (staged) {
      // In a staged list the assignment id IS the tag id (see `assignments`).
      staged.onChange(staged.tagIds.filter((id) => id !== assignmentId));
      return;
    }
    try {
      await wiki.unassignTagFromItem(assignmentId);
    } catch (err) {
      console.error("unassignTagFromItem failed", err);
      toast?.showToast("danger", t("materials.tags.unassignFailed"));
    }
  };

  const handleCreateAndAssign = async () => {
    const name = query.trim();
    if (!name) return;
    try {
      const tag = await wiki.createTag(name, null);
      await handleAssign(tag.id);
    } catch (err) {
      console.error("createTag failed", err);
      toast?.showToast("danger", t("materials.tags.createFailed"));
    }
  };

  /*
   * #3013: the tag that colours the item. A staged host keeps its own answer
   * in the draft; otherwise it is the live pick, or the earliest-assigned tag
   * the calendar falls back to — what the calendar is already drawing.
   */
  const colorMode: "choose" | "swatch" | null = !colorChoice
    ? null
    : assignments.length >= 2
      ? "choose"
      : assignments.length === 1
        ? "swatch"
        : null;
  const colorTagId =
    colorMode !== "choose"
      ? null
      : staged?.colorTagId !== undefined
        ? staged.colorTagId
        : (pickDisplayAssignment(liveAssignments, itemId)?.tagId ?? null);
  const chooseColor = (tagId: string) => {
    if (staged?.onColorChange) {
      staged.onColorChange(tagId);
      return;
    }
    enqueueColorWrite(itemId, () => wiki.setDisplayColorTag(itemId, tagId));
  };

  /*
   * The radios in the order they are drawn, which is the arrows' order. The
   * native radios this replaced moved by arrow key, so the group keeps the
   * radio-group keys: one tab stop, and the arrows choose a neighbour. Space
   * and Enter are the button's own click.
   */
  const choiceTagIds =
    colorMode === "choose"
      ? assignments.map((a) => a.tagId).filter((id) => tagsById.has(id))
      : [];
  const tabStopTagId =
    colorTagId !== null && choiceTagIds.includes(colorTagId)
      ? colorTagId
      : (choiceTagIds[0] ?? null);
  const moveChoice = (
    tagId: string,
    event: ReactKeyboardEvent<HTMLButtonElement>,
  ) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const n = choiceTagIds.length;
    const to = (choiceTagIds.indexOf(tagId) + step + n) % n;
    // Found in the DOM rather than by ref: the radios belong to TagPill.
    const radios = event.currentTarget
      .closest('[role="radiogroup"]')
      ?.querySelectorAll<HTMLElement>('[role="radio"]');
    radios?.[to]?.focus();
    chooseColor(choiceTagIds[to]);
  };

  const pills = loading
    ? null
    : assignments.map((a) => {
        const tag = tagsById.get(a.tagId);
        if (!tag) return null;
        const pill = (
          <TagPill
            key={a.id}
            name={tag.name}
            color={tag.color}
            icon={tag.icon}
            size={size}
            removeLabel={t("materials.tags.pickerRemove", { name: tag.name })}
            onRemove={() => void handleUnassign(a.id)}
            // #2291: the X was 32px and 14px from the "+", and it removes
            // without asking. A touch-floor square below the breakpoint.
            touch="narrow"
            swatch={colorMode === "swatch"}
            choice={
              colorMode === "choose"
                ? {
                    checked: tag.id === colorTagId,
                    label: t("itemActions.displayColorPick", {
                      name: tag.name,
                    }),
                    onChoose: () => chooseColor(tag.id),
                    tabIndex: tag.id === tabStopTagId ? 0 : -1,
                    onKeyDown: (event) => moveChoice(tag.id, event),
                  }
                : undefined
            }
          />
        );
        if (!onTagContextMenu && !onTagLongPress) return pill;
        return (
          <ChipFrame
            key={a.id}
            tagId={tag.id}
            onTagContextMenu={onTagContextMenu}
            onTagLongPress={onTagLongPress}
          >
            {pill}
          </ChipFrame>
        );
      });

  // On a phone the add button is a "+" with no name beside it.
  const bareAdd = !addLabel && (assignments.length > 0 || loading);
  // #3013: the chips that choose a colour are one radio group. The name is
  // spoken only; the screen shows no caption for it.
  const group =
    colorMode === "choose"
      ? {
          role: "radiogroup",
          "aria-label": t("itemActions.displayColorLegend"),
        }
      : undefined;

  return (
    <div
      ref={containerRef}
      // What the edit panel opens under (#2395): this row's bottom edge, whichever
      // line of a wrapped row the chip itself is on.
      data-tag-row={onTagContextMenu || onTagLongPress ? "" : undefined}
      className={cn(
        "relative inline-flex flex-wrap items-center gap-1",
        // A chip's X is taller than the chip, so wrapped lines sit far enough
        // apart on a phone that two of them never overlap (#2673).
        singleRow
          ? "max-md:flex max-md:min-w-0 max-md:flex-nowrap"
          : "max-md:gap-y-3",
      )}
    >
      {showLabel &&
        (itemRole ? (
          <ItemRoleBadge role={itemRole} labels={roleLabels} />
        ) : (
          <span className="inline-flex items-center gap-1 text-xs text-lumen-text-secondary">
            <TagIcon size={14} aria-hidden />
            {t("materials.tags.pickerLabel")}
          </span>
        ))}
      {loading && <span className="text-xs text-lumen-text-secondary">…</span>}
      {singleRow ? (
        <span
          {...group}
          className="contents max-md:flex max-md:min-h-11 max-md:min-w-0 max-md:items-center max-md:gap-1 max-md:overflow-x-auto max-md:overflow-y-hidden max-md:whitespace-nowrap max-md:[&>*]:shrink-0"
        >
          {pills}
        </span>
      ) : group ? (
        <span
          {...group}
          className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-1 max-md:gap-y-3"
        >
          {pills}
        </span>
      ) : (
        pills
      )}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setPickerOpen((v) => !v)}
        aria-label={addLabel ?? t("materials.tags.pickerAdd")}
        aria-expanded={pickerOpen}
        // TAP_TARGET is 1.75rem, which is 31.5px — the app's icon floor, not
        // a thumb's (#1840). The narrow-width floor is added here rather than
        // to TAP_TARGET itself, which every icon button in the app shares. The
        // bare "+" takes the icon-only floor; with its name showing it is a
        // labelled button and keeps 2.75rem (#2673).
        className={`${TAP_TARGET} ${bareAdd ? ICON_TAP_NARROW : "max-md:min-h-11 max-md:min-w-11"} gap-1 rounded-md border border-dashed border-lumen-border px-2 py-1 text-xs text-lumen-text-secondary hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent`}
      >
        <Plus size={14} aria-hidden />
        {addLabel ? (
          <span>{addLabel}</span>
        ) : (
          // Wide widths always name the button (#2617): a bare "+" after the
          // chips did not read as "add a tag". Narrow widths keep the bare "+"
          // once a tag is on, so the single-row strip keeps the width #2474 /
          // #2291 won back for the chips.
          <span className={bareAdd ? "max-md:hidden" : undefined}>
            {t("materials.tags.pickerLabelShort")}
          </span>
        )}
      </button>

      {pickerOpen && (
        <div
          role="dialog"
          aria-label={t("materials.tags.pickerDialog")}
          className="absolute z-20 left-0 top-full mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-md border border-lumen-border bg-lumen-bg p-2 shadow-lg"
        >
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isImeComposing(e)) {
                e.preventDefault();
                if (exactMatch && !assignedTagIds.has(exactMatch.id)) {
                  void handleAssign(exactMatch.id);
                } else if (!exactMatch && query.trim()) {
                  void handleCreateAndAssign();
                }
              }
            }}
            placeholder={t("materials.tags.pickerSearch")}
            className="w-full rounded-md border border-lumen-border bg-lumen-bg-secondary px-2 py-1 text-sm text-lumen-text focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent"
          />
          <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto">
            {candidates.length === 0 && !query.trim() && (
              <li className="px-2 py-1 text-xs text-lumen-text-secondary">
                {t("materials.tags.pickerNoCandidates")}
              </li>
            )}
            {candidates.map((tag) => (
              <li key={tag.id}>
                <button
                  type="button"
                  // Keep the focus in the field (#1841). Assigning a tag drops
                  // it out of the candidate list, so the row the pointer just
                  // pressed unmounts -- and a browser that had moved the focus
                  // onto it drops that focus to <body>, where Escape no longer
                  // closes anything. Same guard TimeRangeField's list uses.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void handleAssign(tag.id)}
                  // #2291: the 44px touch floor below the breakpoint (#1512).
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-lumen-text hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent max-md:min-h-11"
                >
                  {/* The same glyph the chip above will draw once this tag is
                      assigned, so the candidate and the result are recognisably
                      the same tag (#1291). It replaces the colour dot, which
                      only appeared for tags that had a colour. */}
                  <TagHeadingIcon icon={tag.icon} color={tag.color} size={14} />
                  <span>{tag.name}</span>
                </button>
              </li>
            ))}
            {query.trim() && !exactMatch && (
              <li>
                <button
                  type="button"
                  // The row the issue was filed about: creating clears the
                  // query, which is the condition that draws this row at all,
                  // so it unmounts under the pointer. Same guard, same reason.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => void handleCreateAndAssign()}
                  className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-sm text-lumen-accent hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-lumen-accent max-md:min-h-11"
                >
                  <Plus size={14} aria-hidden />
                  <span>
                    {t("materials.tags.pickerCreate", { name: query.trim() })}
                  </span>
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
