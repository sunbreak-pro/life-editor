import type { JSX } from "react";
import { ArrowRight, Pencil, Repeat, Trash2 } from "lucide-react";
import {
  cn,
  emojiChipStyle,
  ITEM_ROLE_ICON,
  ITEM_ROLE_ICON_CLASS,
  ItemActionPopover,
  TagHeadingIcon,
  useTranslation,
  type ItemAction,
  type ItemRole,
  type TagHubItem,
} from "@life-editor/shared";
import { canDeleteItem, canRenameItem } from "./useConnectItemWrites";

/*
 * The tag hub's row panel (#2998): what a right-click on a note, a daily or an
 * event opens on Desktop, in place of leaving for the item's screen. The same
 * stacked panel a click on a Schedule event opens (#2935) — the row's kind,
 * title, day and tags on top, "Rename" and "Delete" under them, and the way
 * out to the item at the bottom.
 *
 * The host decides when it opens (Desktop, not a todo) and owns every write:
 * this file reads the row and says what was asked for.
 */

/** Wide enough for a two-line title and a row of tag chips (prototype). */
const PANEL_WIDTH = 288;

/** The chip's face per kind: the opaque wash of the hue its icon is painted. */
const KIND_CHIP_CLASS: Record<ItemRole, string> = {
  task: "bg-lumen-accent-subtle",
  event: "bg-lumen-info-subtle",
  note: "bg-lumen-chip-mint-bg",
  daily: "bg-lumen-warning-subtle",
};

/** A tag the row carries, as the rail draws it. */
export interface ConnectItemMenuTag {
  id: string;
  name: string;
  color: string | null;
  icon: string | null;
}

export interface ConnectItemMenuProps {
  item: TagHubItem;
  /** Viewport point of the right-click; the popover keeps itself on screen. */
  position: { x: number; y: number };
  tags: readonly ConnectItemMenuTag[];
  /** A day key → the day the row prints at its left edge. */
  formatDay: (dayKey: string) => string;
  onRename: (title: string) => void;
  /** The host asks before it deletes; the panel is already closing. */
  onDelete: () => void;
  onGoTo: () => void;
  onClose: () => void;
}

export function ConnectItemMenu({
  item,
  position,
  tags,
  formatDay,
  onRename,
  onDelete,
  onGoTo,
  onClose,
}: ConnectItemMenuProps): JSX.Element {
  const { t } = useTranslation();
  const kindName = item.repeats
    ? t("connect.row.repeats")
    : t(`itemRole.${item.role}`);
  const KindIcon = item.repeats ? Repeat : ITEM_ROLE_ICON[item.role];
  // A daily's title IS its day, so the line under it would say it twice.
  const day =
    item.role !== "daily" && item.dayKey ? formatDay(item.dayKey) : null;
  const time = item.allDay ? t("connect.row.allDay") : item.time;
  const when = [day, time].filter(Boolean).join(" ");
  const title = item.title.trim() || t("common.untitled");

  const actions: ItemAction[] = [
    ...(canRenameItem(item)
      ? [
          {
            id: "rename",
            label: t("connect.itemMenu.rename"),
            icon: <Pencil />,
            inlineInput: {
              value: item.title,
              ariaLabel:
                item.role === "note"
                  ? t("connect.itemMenu.rename")
                  : t("connect.itemMenu.editTitle"),
              onCommit: onRename,
            },
          },
        ]
      : []),
    // canDeleteItem never passes a todo; the check narrows the role for the key.
    ...(canDeleteItem(item) && item.role !== "task"
      ? [
          {
            id: "delete",
            label: t(`connect.itemMenu.delete.${item.role}`),
            icon: <Trash2 />,
            danger: true,
            onSelect: onDelete,
          },
        ]
      : []),
  ];

  return (
    <ItemActionPopover
      position={position}
      width={PANEL_WIDTH}
      label={t("connect.itemMenu.dialogLabel", {
        title,
        kind: t(`itemRole.${item.role}`),
      })}
      summary={
        <div
          data-connect-item-menu=""
          className="flex flex-col gap-1.5 text-[0.8125rem]"
        >
          <span
            data-connect-item-kind={item.role}
            className={cn(
              "inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
              KIND_CHIP_CLASS[item.role],
              ITEM_ROLE_ICON_CLASS[item.role],
            )}
          >
            <KindIcon size={11} aria-hidden className="shrink-0" />
            {kindName}
          </span>
          <p className="line-clamp-2 font-semibold text-lumen-text">{title}</p>
          {when && (
            <p className="tabular-nums text-lumen-text-secondary">{when}</p>
          )}
          {tags.length > 0 && (
            <ul className="flex flex-wrap gap-1">
              {tags.map((tag) => (
                <li
                  key={tag.id}
                  className="inline-flex items-center gap-1 rounded-full border border-lumen-border bg-lumen-bg-secondary px-2 py-0.5 text-lumen-text"
                  style={emojiChipStyle(tag.icon, tag.color)}
                >
                  <TagHeadingIcon icon={tag.icon} color={tag.color} size={12} />
                  {tag.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      }
      actions={actions}
      onEditDetail={onGoTo}
      editDetailLabel={t(`connect.row.goTo.${item.role}`)}
      editDetailIcon={<ArrowRight />}
      onClose={onClose}
    />
  );
}
