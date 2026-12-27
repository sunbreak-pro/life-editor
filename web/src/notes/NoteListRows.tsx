import {
  memo,
  useId,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  ChevronRight,
  ChevronDown,
  Lock,
  MoreHorizontal,
  Pin,
  Trash2,
} from "lucide-react";
import {
  TagHeadingIcon,
  tagGroupKey as groupKey,
  cn,
  type NoteNode,
  type NoteTagGroup,
  FOCUS_RING,
  ICON_TAP_NARROW,
} from "@life-editor/shared";
import { tagDroppableId, UNTAGGED_DROP_ID } from "./useNoteTagDnd";
import { useLongPress } from "./useLongPress";

/*
 * Desktop side-list rows for the Notes tab (extracted from NotesView.tsx —
 * hooks split, zero behavior change): the draggable note row and the droppable
 * tag heading. Both are presentational; the DnD wiring (sensors + handlers)
 * stays host-side in NotesView via useNoteTagDnd.
 */

// ---- Desktop draggable note row -------------------------------------------

// memo: the sidebar re-renders on things the rows do not care about (sidebar
// resize, trash/add toggles, isWide flips). Every prop is a primitive or an
// identity-stable object, so a pure parent re-render bails out here. Drag state
// still arrives through @dnd-kit's context, which memo does not block.
export const DesktopNoteRow = memo(function DesktopNoteRow({
  node,
  dragId,
  selected,
  onSelect,
  onDelete,
  onContextMenu,
  onEdit,
  editLabel,
  deleteLabel,
  dragHintLabel,
  draggable = true,
  deleteDisabledReason,
  createdOfflineLabel,
  excerpt,
  updatedLabel,
  tagName,
  tagColor,
  tagIcon,
  extraTagCount = 0,
  untitledLabel = "",
  isNew = false,
  newLabel,
}: {
  node: NoteNode;
  dragId: string;
  selected: boolean;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  /**
   * Right-click on the row (#1677). Undefined on narrow, where the row must
   * leave the platform its own long-press. Takes the id so the host can keep
   * ONE handler identity and not break this row memo.
   */
  onContextMenu?: (id: string, event: MouseEvent) => void;
  /**
   * The row's "…" button (#2032, one button since #2291). Defined on narrow
   * only, and it is what turns the row into a touch row: no drag, no text
   * selection, no platform menu on a hold, no bin of its own. Takes the id for
   * the same memo reason as above.
   */
  onEdit?: (id: string) => void;
  /** Label for the "…" button; required whenever `onEdit` is passed. */
  editLabel?: string;
  deleteLabel: string;
  dragHintLabel: string;
  /**
   * False for an "Other items" row (#2061): nothing it could be dropped on is
   * drawn beside it, so it is not a drag source at all — no sensors, no tab
   * stop announcing a drag, no drag hint as its name. The default list's rows
   * drag since #2579, onto the tag cards drawn in the main area (#2882).
   */
  draggable?: boolean;
  /** While offline: the bin is off, and this says why (#2337). */
  deleteDisabledReason?: string;
  /** The mark on a note still waiting to be sent (#2337). */
  createdOfflineLabel?: string;
  /**
   * The rows' second and third lines (#2576): the body's first line, "Updated
   * …", and the first tag. Primitives rather than a details object, so the
   * memo above keeps comparing by value. A locked note never gets an excerpt
   * — its body is not read, and the row hides one if it is handed one.
   */
  excerpt?: string;
  updatedLabel?: string;
  tagName?: string;
  tagColor?: string | null;
  tagIcon?: string | null;
  /** Tags past the first, drawn as "+n" beside its chip. */
  extraTagCount?: number;
  /**
   * The grey text an empty title shows, already translated (#2581). It used
   * to be an English untitled literal, so a Japanese list said it in
   * English. The host always passes it.
   */
  untitledLabel?: string;
  /**
   * The note "+" just made (#2581): its title line gets the `newLabel` badge
   * until the user moves on to another note.
   */
  isNew?: boolean;
  newLabel?: string;
}) {
  // #2032: on a phone a hold that drifted a few px picked the row up, and the
  // hold itself selected the title. The drag (#312) is a pointer gesture for
  // Desktop; narrow edits a note's tags through the pencil's sheet instead.
  const touchRow = onEdit !== undefined;
  const dragOff = touchRow || !draggable;
  // dragId is group-scoped: the same note renders under every tag heading it
  // has, and @dnd-kit needs globally-unique draggable ids.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: dragId,
    disabled: dragOff,
  });
  // Not spread at all on a touch row: `disabled` stops the sensors, but the
  // attributes would still make the row a tab stop that announces a drag.
  const dragProps = dragOff ? {} : { ...attributes, ...listeners };
  const shownExcerpt = node.hasPassword ? undefined : excerpt || undefined;
  // The button is NAMED by its title line, as it was when that line was all
  // it held; the excerpt and the date describe it rather than rename it.
  const titleLineId = useId();
  const detailsId = useId();
  const hasMeta = updatedLabel !== undefined || tagName !== undefined;
  const untitled = node.title === "";
  const shownTitle = node.title || untitledLabel;

  return (
    // Grip removed (#312): the whole row is the drag activator now — press-drag
    // anywhere onto a tag heading assigns that tag. @dnd-kit's PointerSensor has
    // a 5px activation distance (useNoteTagDnd), so a plain click still falls
    // through to the inner select/delete buttons; only a >5px drag picks the row
    // up. `attributes`+`listeners` (tabIndex + keydown) make the row keyboard-
    // draggable, decoupled from the inner buttons' own Enter/click. We override
    // role back to "listitem" (attributes default it to "button") so the row
    // keeps the <ul> list semantics and the inner buttons aren't nested inside
    // an interactive role. No cursor-grab on the row (#554): the inner buttons
    // cover most of it with their own cursor, so a row-level grab cursor
    // flickers grab/default as the pointer crosses them.
    <li
      ref={setNodeRef}
      {...dragProps}
      // After the listener spread: @dnd-kit does not set one, but a prop it
      // gains later must not silently replace the menu.
      onContextMenu={
        onContextMenu
          ? (e) => onContextMenu(node.id, e)
          : touchRow
            ? // Android fires contextmenu on a hold (the #2008 heading has the
              // same guard). A hold on this row answers nothing.
              (e) => e.preventDefault()
            : undefined
      }
      role="listitem"
      // The hint describes the drag, which a touch row does not have.
      aria-label={dragOff ? undefined : dragHintLabel}
      className={cn(
        // items-start since #2576: the row is three lines tall, and the pin
        // and the right-hand button belong beside the TITLE, not the middle.
        "group relative flex items-start gap-2 rounded-lumen-md border px-2",
        // A hold must not start a text selection or iOS's callout (#2032).
        touchRow && "select-none [-webkit-touch-callout:none]",
        // #2576: content height (three lines), floored at the old 36px mouse
        // row; below `md` the floor is 44 (min-h-11, #1560). Floors only, so
        // `cn`'s plain string join never has two of the same utility to settle
        // (#830).
        "min-h-[36px] py-1.5 text-sm max-md:min-h-11",
        // #2291: a touch row grows with a title clamped to two lines.
        touchRow && "max-md:py-1",
        isDragging && "opacity-40",
        selected
          ? "border-lumen-accent bg-lumen-accent-subtle"
          : "border-transparent hover:bg-lumen-hover",
        FOCUS_RING,
      )}
    >
      {/*
       * The left glyph slot (#1287). It used to hold a document icon on EVERY
       * row — identical on all of them, so it carried no information and only
       * cost the width. The pin does: it is the one thing a row can differ by
       * at a glance, and it used to sit after the title where it moved with the
       * text length and was easy to miss.
       *
       * The <span> is always drawn, pinned or not. Reserving the width is what
       * keeps every title starting at the same x — a slot that collapses when
       * empty would ripple the whole list sideways around the pinned rows.
       */}
      <span
        aria-hidden={!node.isPinned}
        // h-5 = the title line's box (text-sm), so the pin sits on line 1.
        className="flex h-5 w-[14px] shrink-0 items-center justify-center"
      >
        {node.isPinned && (
          <Pin size={13} aria-label="Pinned" className="text-lumen-accent" />
        )}
      </span>

      <button
        type="button"
        onClick={() => onSelect(node.id)}
        aria-labelledby={titleLineId}
        aria-describedby={shownExcerpt || hasMeta ? detailsId : undefined}
        className={cn(
          // #1560: this button IS the tap target the audit measured at 22.5,
          // and a row floored at 44 with a 22.5 button inside it is still a
          // 22.5 tap target. `self-stretch` fills the floored row; below `md`
          // only, so the Desktop row keeps the content-height box it has had.
          // A column since #2576: title line, excerpt, then updated + tag.
          // The padding holds the inset focus ring off the text and the tag
          // chip; the equal negative margin keeps both where they were.
          "-m-1 flex min-w-0 flex-1 flex-col items-stretch gap-0.5 rounded-lumen-sm p-1 text-left max-md:self-stretch max-md:justify-center",
          // #2291: in the 332px drawer one line held about eight characters,
          // so notes that start alike could not be told apart. Two lines on a
          // touch row; Desktop keeps the single truncated line.
          touchRow && "max-md:whitespace-normal",
          FOCUS_RING,
        )}
      >
        <span
          id={titleLineId}
          className="flex min-h-5 min-w-0 items-center gap-1.5"
        >
          <span
            className={cn(
              touchRow
                ? "truncate max-md:line-clamp-2 max-md:whitespace-normal max-md:break-words"
                : "truncate",
              node.isPinned ? "font-medium" : "",
              // #2581: the placeholder is grey, like the title field's, so it
              // does not read as a title someone typed.
              untitled
                ? "text-lumen-text-tertiary"
                : selected
                  ? "text-lumen-accent"
                  : "text-lumen-text",
            )}
          >
            {shownTitle}
          </span>
          {isNew && newLabel && (
            <span
              data-testid="note-row-new-badge"
              className="shrink-0 rounded-lumen-sm bg-lumen-accent-subtle px-1 text-[11px] font-semibold text-lumen-accent"
            >
              {newLabel}
            </span>
          )}
          {node.hasPassword && (
            <Lock
              size={12}
              aria-label="Password protected"
              className="shrink-0 text-lumen-text-tertiary"
            />
          )}
          {/* The unsent text exists only on this device until the mark goes. */}
          {node.createdOffline && createdOfflineLabel && (
            <span className="shrink-0 rounded-lumen-sm border border-lumen-border px-1 text-xs text-lumen-text-secondary">
              {createdOfflineLabel}
            </span>
          )}
        </span>
        <span id={detailsId} className="contents">
          {shownExcerpt && (
            <span
              data-testid="note-row-excerpt"
              className="truncate text-xs text-lumen-text-secondary"
            >
              {shownExcerpt}
            </span>
          )}
          {hasMeta && (
            <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-lumen-text-tertiary">
              {updatedLabel !== undefined && (
                <span className="shrink-0 tabular-nums">{updatedLabel}</span>
              )}
              {tagName !== undefined && (
                <span
                  data-testid="note-row-tag"
                  className="flex min-w-0 items-center gap-1 rounded-full border border-lumen-border bg-lumen-bg-secondary px-1.5 text-lumen-text-secondary"
                >
                  <TagHeadingIcon
                    icon={tagIcon ?? null}
                    color={tagColor ?? null}
                    size={11}
                  />
                  <span className="truncate">{tagName}</span>
                </span>
              )}
              {tagName !== undefined && extraTagCount > 0 && (
                <span className="shrink-0 tabular-nums">+{extraTagCount}</span>
              )}
            </span>
          )}
        </span>
      </button>

      {/* #2032 — the edit a Desktop right-click opens (#1677). #2291: the
          pencil and the bin used to sit here side by side, 50px each, and
          left the title about 129px of a 332px drawer. They are one "…"
          button now; the sheet it opens has the rename, the tags and the
          delete. Only drawn on a touch row, so it is always visible and
          always thumb-sized, with no hover state to hide behind. */}
      {onEdit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onEdit(node.id);
          }}
          aria-haspopup="dialog"
          aria-label={`${editLabel ?? ""}: ${shownTitle}`}
          className={cn(
            "flex min-h-11 min-w-11 shrink-0 items-center justify-center text-lumen-text-tertiary hover:text-lumen-accent",
            // #2673: a touch row is a phone's, so this is the size it gets.
            ICON_TAP_NARROW,
            FOCUS_RING,
          )}
        >
          <MoreHorizontal size={16} aria-hidden />
        </button>
      )}

      {!onEdit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(node.id);
          }}
          aria-label={`${deleteLabel}: ${shownTitle}`}
          disabled={deleteDisabledReason !== undefined}
          title={deleteDisabledReason}
          className={cn(
            // md:mt — centred on the 20px title line of a row aligned to the top.
            "shrink-0 text-lumen-text-tertiary opacity-0 transition-opacity md:mt-[3px]",
            "hover:text-lumen-danger focus-visible:opacity-100 group-hover:opacity-100",
            "disabled:cursor-not-allowed disabled:hover:text-lumen-text-tertiary disabled:group-hover:opacity-50",
            /*
             * #1840 — opacity: 0 hides a button from the eye and from nobody
             * else. At 390px a tap on the row's right edge landed on this bin
             * and opened a delete confirm the user had no way to see coming
             * (measured with elementFromPoint, not inferred).
             *
             * It is shown rather than removed. Since #2291 a touch row (narrow)
             * has no bin at all — its "…" sheet deletes — so what is left here
             * is a wide row on a pointer that cannot hover (a tablet), hence the
             * pointer query; the width one stays for a row drawn wide in a
             * narrow window.
             */
            "max-md:opacity-100 [@media(hover:none)]:opacity-100",
            ICON_TAP_NARROW,
            FOCUS_RING,
          )}
        >
          <Trash2 size={14} aria-hidden />
        </button>
      )}
    </li>
  );
});

// ---- Desktop droppable tag heading ----------------------------------------

// memo for the same reason as the row above. Narrower in effect: `group` is
// rebuilt whenever the list re-sorts (i.e. on note selection), so this one only
// bails out on the resize / toggle re-renders. Headings are few either way.
export const DesktopTagHeading = memo(function DesktopTagHeading({
  group,
  collapsed,
  onToggle,
  onContextMenu,
  onLongPress,
  collapseLabel,
  expandLabel,
}: {
  group: NoteTagGroup;
  collapsed: boolean;
  onToggle: (key: string) => void;
  /** Right-click on the heading (#1677). Undefined on narrow and on untagged. */
  onContextMenu?: (tagId: string, event: MouseEvent) => void;
  /** Long-press on the heading (#2008). Narrow only; never on untagged. */
  onLongPress?: (tagId: string) => void;
  collapseLabel: string;
  expandLabel: string;
}) {
  const isUntagged = group.tagId === null;
  // Untagged is a real target since #1687: dropping there removes the tag of
  // the heading the row was dragged out of (not every tag it has).
  const { setNodeRef, isOver } = useDroppable({
    id: isUntagged ? UNTAGGED_DROP_ID : tagDroppableId(group.tagId!),
  });

  const tagId = group.tagId;
  const color = group.tagColor;
  // Untagged has nothing to rename, so it gets no hold either (#2008).
  const longPress = useLongPress(
    tagId !== null ? onLongPress : undefined,
    tagId ?? "",
  );
  return (
    <div
      ref={setNodeRef}
      {...longPress}
      // The untagged bucket is not a tag: nothing here can rename or delete
      // it, so it keeps the browser menu (the same rule the Connect rail
      // applies with its own `isUntagged` guard).
      onContextMenu={
        onContextMenu && tagId !== null
          ? (e) => onContextMenu(tagId, e)
          : longPress
            ? // Android fires contextmenu on the same hold (#2008). The hold
              // is ours, so the platform's own response to it is stopped.
              (e) => e.preventDefault()
            : undefined
      }
      className={cn(
        "rounded-lumen-md",
        isOver && "bg-lumen-accent-subtle ring-1 ring-inset ring-lumen-accent",
        // A hold must not start a text selection or iOS's callout under the
        // sheet it opens.
        longPress && "select-none [-webkit-touch-callout:none]",
      )}
    >
      <GroupHeadingToggle
        icon={<TagHeadingIcon icon={group.tagIcon} color={color} />}
        name={group.tagName}
        bandColor={color}
        count={group.notes.length}
        collapsed={collapsed}
        onToggle={() => onToggle(groupKey(group))}
        collapseLabel={collapseLabel}
        expandLabel={expandLabel}
      />
    </div>
  );
});

// ---- Collapsible group heading row ----------------------------------------

/**
 * The toggle a collapsible group heading is drawn with. One component for the
 * tag headings and the default list's "Pinned" / "All" (#2927), so the arrow,
 * the count and the rule sit at the same x in both lists.
 */
export function GroupHeadingToggle({
  icon,
  name,
  bandColor = null,
  count,
  collapsed,
  onToggle,
  collapseLabel,
  expandLabel,
}: {
  /** The leading glyph, 15px like TagHeadingIcon's default. */
  icon: ReactNode;
  name: string;
  /** A tag's colour tints the name's band; null draws the neutral band. */
  bandColor?: string | null;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  collapseLabel: string;
  expandLabel: string;
}): ReactElement {
  // Divider-style heading (#311): [icon] [color-band name] [count] ——rule.
  // The former chevron+dot+flat-name folder look is gone; the name sits in a
  // rounded color band (same tint math as TagPill) and a rule fills the row.
  const bandStyle = bandColor
    ? { backgroundColor: `${bandColor}22`, borderColor: `${bandColor}66` }
    : undefined;

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-label={collapsed ? expandLabel : collapseLabel}
      className={cn(
        "flex w-full items-center gap-2 rounded-lumen-md px-1 py-1.5 text-left hover:bg-lumen-hover",
        FOCUS_RING,
      )}
    >
      {icon}
      <span
        className={cn(
          "min-w-0 shrink truncate rounded-full border px-2.5 py-0.5 text-sm font-semibold text-lumen-text",
          bandColor ? "" : "border-lumen-border bg-lumen-bg-secondary",
        )}
        style={bandStyle}
      >
        {name}
      </span>
      <span className="shrink-0 text-xs font-medium tabular-nums text-lumen-text-tertiary">
        {count}
      </span>
      <span aria-hidden className="h-px min-w-4 flex-1 bg-lumen-border" />
      {collapsed ? (
        <ChevronRight
          size={14}
          aria-hidden
          className="shrink-0 text-lumen-text-tertiary"
        />
      ) : (
        <ChevronDown
          size={14}
          aria-hidden
          className="shrink-0 text-lumen-text-tertiary"
        />
      )}
    </button>
  );
}
